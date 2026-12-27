import {
  IndexSortMode,
  KanjiEntry,
  LearnedSample,
  RecognitionCandidate,
  SortDirection,
  TrainingMode,
  TrainingQuestion,
} from '../types/kanji';

/**
 * ひらがなをカタカナに変換する
 */
export function hiraganaToKatakana(text: string): string {
  return text.replace(/[\u3041-\u3096]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) + 0x60)
  );
}

/**
 * カタカナをひらがなに変換する
 */
export function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30A1-\u30F6]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0x60)
  );
}

/**
 * 読みの照合・並べ替え用に正規化する（空白除去・ひらがな統一・小書き平準化）
 */
export function normalizeReading(text: string): string {
  return katakanaToHiragana(text.trim().replace(/[\s\u3000・.．]/g, ''));
}

/**
 * Unicode符号を "U+5199" 形式で返す
 */
export function getUnicodeHex(char: string): string {
  const code = char.codePointAt(0);
  if (code === undefined) return '';
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * KanjiVG ファイル名向けの5桁16進小文字を返す
 */
export function getKanjiVgHex(char: string): string {
  const code = char.codePointAt(0);
  if (code === undefined) return '';
  return code.toString(16).toLowerCase().padStart(5, '0');
}

export interface SentenceSegment {
  text: string;
  isTarget: boolean;
}

/**
 * 例文の中で指定熟語（word）の部分だけをカタカナ表記（katakana）に置き換えて分割配列で返す
 */
export function replaceWordWithKatakana(
  example: string,
  word: string,
  katakana?: string
): SentenceSegment[] {
  const targetKata = katakana && katakana.trim() ? katakana.trim() : word;
  if (!word || !example.includes(word)) {
    return [{ text: example, isTarget: false }];
  }

  const parts = example.split(word);
  const segments: SentenceSegment[] = [];
  parts.forEach((part, idx) => {
    if (part.length > 0) {
      segments.push({ text: part, isTarget: false });
    }
    if (idx < parts.length - 1) {
      segments.push({ text: targetKata, isTarget: true });
    }
  });
  return segments;
}

/**
 * 例文の中で指定語彙（word）をカタカナに置換せず、そのまま強調区間として分割配列で返す
 */
export function splitExampleByWord(example: string, word: string): SentenceSegment[] {
  const target = (word ?? '').trim();
  if (!target || !example.includes(target)) {
    return [{ text: example, isTarget: false }];
  }

  const parts = example.split(target);
  const segments: SentenceSegment[] = [];
  parts.forEach((part, idx) => {
    if (part.length > 0) {
      segments.push({ text: part, isTarget: false });
    }
    if (idx < parts.length - 1) {
      segments.push({ text: target, isTarget: true });
    }
  });
  return segments;
}

/**
 * 6種の索引順（既定値：章ごと）で並べ替える
 */
export function sortKanjiEntries(
  entries: KanjiEntry[],
  mode: IndexSortMode,
  direction: SortDirection = 'asc'
): KanjiEntry[] {
  const copy = [...entries];
  const factor = direction === 'asc' ? 1 : -1;

  copy.sort((a, b) => {
    let cmp = 0;
    switch (mode) {
      case 'chapter':
        cmp = a.chapter - b.chapter;
        if (cmp === 0) cmp = a.id.localeCompare(b.id, 'ja');
        return cmp * factor;

      case 'radical':
        cmp = a.radicalStrokes - b.radicalStrokes;
        if (cmp === 0) cmp = a.radical.localeCompare(b.radical, 'ja');
        if (cmp === 0) cmp = a.strokes - b.strokes;
        if (cmp === 0) cmp = a.reading.localeCompare(b.reading, 'ja');
        return cmp * factor;

      case 'strokes':
        cmp = a.strokes - b.strokes;
        if (cmp === 0) cmp = a.reading.localeCompare(b.reading, 'ja');
        return cmp * factor;

      case 'reading': {
        const ra = normalizeReading(a.reading);
        const rb = normalizeReading(b.reading);
        cmp = ra.localeCompare(rb, 'ja');
        if (cmp === 0) cmp = a.strokes - b.strokes;
        return cmp * factor;
      }

      case 'fourCorner': {
        const fa = a.fourCorner.padEnd(5, '0');
        const fb = b.fourCorner.padEnd(5, '0');
        cmp = fa.localeCompare(fb);
        if (cmp === 0) cmp = a.strokes - b.strokes;
        return cmp * factor;
      }

      case 'unicode': {
        const ua = a.word.codePointAt(0) ?? 0;
        const ub = b.word.codePointAt(0) ?? 0;
        cmp = ua - ub;
        return cmp * factor;
      }
    }
  });

  return copy;
}

export interface KanjiFilterCriteria {
  query?: string;
  radical?: string;
  strokes?: number | null;
  fourCornerPrefix?: string;
  chapter?: number | null;
}

/**
 * 読み・部首・総画・四角号碼・章で語彙を絞り込む
 */
export function filterKanjiEntries(
  entries: KanjiEntry[],
  criteria: KanjiFilterCriteria
): KanjiEntry[] {
  const q = (criteria.query ?? '').trim();
  const qNorm = normalizeReading(q);
  const fc = (criteria.fourCornerPrefix ?? '').trim().replace(/[^0-9]/g, '');

  return entries.filter((entry) => {
    if (criteria.chapter && entry.chapter !== criteria.chapter) {
      return false;
    }

    if (criteria.radical && entry.radical !== criteria.radical) {
      return false;
    }

    if (criteria.strokes !== null && criteria.strokes !== undefined && criteria.strokes > 0) {
      if (entry.strokes !== criteria.strokes) {
        return false;
      }
    }

    if (fc.length > 0 && !entry.fourCorner.startsWith(fc)) {
      return false;
    }

    if (q.length > 0) {
      const readingHit = normalizeReading(entry.reading).includes(qNorm);
      const onHit = entry.onYomi.some((r) => normalizeReading(r).includes(qNorm));
      const kunHit = entry.kunYomi.some((r) => normalizeReading(r.replace('.', '')).includes(qNorm));
      const textHit =
        entry.kanji.includes(q) ||
        entry.word.includes(q) ||
        entry.meaning.includes(q) ||
        entry.example.includes(q) ||
        entry.radical.includes(q) ||
        entry.radicalName.includes(q) ||
        entry.fourCorner.startsWith(q);
      if (!readingHit && !onHit && !kunHit && !textHit) {
        return false;
      }
    }

    return true;
  });
}

/**
 * 読みの正誤判定（ひらがな・カタカナ・空白揺れを吸収）
 */
export function judgeReadingAnswer(input: string, correctReading: string): boolean {
  const normInput = normalizeReading(input);
  const normAnswer = normalizeReading(correctReading);
  return normInput.length > 0 && normInput === normAnswer;
}

/**
 * 書きの正誤判定（語彙完全一致）
 */
export function judgeWritingAnswer(input: string, entry: KanjiEntry): boolean {
  const cleaned = input.trim().replace(/[\s\u3000]/g, '');
  if (!cleaned) return false;
  return cleaned === entry.word;
}

/**
 * 語彙をUnicode文字単位の配列へ分割する
 */
export function splitWordChars(word: string): string[] {
  return Array.from(word.trim().replace(/[\s\u3000]/g, ''));
}

/**
 * 漢字1文字かどうかを判定する
 */
export function isKanjiChar(ch: string): boolean {
  return /\p{Script=Han}/u.test(ch);
}

/**
 * 各升目の手書き認識候補リストから語彙全体の正誤を判定する
 */
export function judgeWordHandwritingCandidates(
  targetWord: string,
  perCharCandidates: string[][]
): { allMatched: boolean; charMatches: boolean[]; predictedWord: string } {
  const targetChars = splitWordChars(targetWord);
  const charMatches = targetChars.map((ch, idx) => {
    const cands = perCharCandidates[idx] ?? [];
    return cands.slice(0, 3).includes(ch);
  });
  const predictedWord = targetChars
    .map((_, idx) => perCharCandidates[idx]?.[0] ?? '？')
    .join('');
  return {
    allMatched: targetChars.length > 0 && charMatches.every(Boolean),
    charMatches,
    predictedWord,
  };
}

/**
 * 特訓の問題配列を生成する
 */
export function buildTrainingQuestions(
  entries: KanjiEntry[],
  mode: TrainingMode,
  chapterFilter: number | null = null,
  limit: number = 10
): TrainingQuestion[] {
  const scoped = chapterFilter
    ? entries.filter((e) => e.chapter === chapterFilter)
    : entries;

  let pool: KanjiEntry[];
  if (mode === 'homophone') {
    pool = scoped.filter((e) => Boolean(e.homophone));
  } else if (mode === 'typo') {
    pool = scoped.filter((e) => Boolean(e.typo));
  } else {
    pool = scoped;
  }

  const sliced = pool.slice(0, Math.min(limit, pool.length));

  return sliced.map((entry, idx) => {
    if (mode === 'reading') {
      return {
        id: `q-read-${entry.id}-${idx}`,
        mode,
        entry,
        prompt: entry.example,
        answer: entry.reading,
        highlightToken: entry.word,
        explanation: `「${entry.word}」の読みは「${entry.reading}」です。意味：${entry.meaning}`,
      };
    }

    if (mode === 'writing') {
      return {
        id: `q-write-${entry.id}-${idx}`,
        mode,
        entry,
        prompt: entry.example,
        answer: entry.word,
        highlightToken: entry.katakana || hiraganaToKatakana(entry.reading),
        explanation: `正しくは「${entry.word}」（${entry.reading}）と書きます。部首「${entry.radical}」・${entry.strokes}画・四角号碼 ${entry.fourCorner} です。`,
      };
    }

    if (mode === 'homophone' && entry.homophone) {
      return {
        id: `q-homo-${entry.id}-${idx}`,
        mode,
        entry,
        prompt: entry.homophone.promptPhrase,
        answer: entry.homophone.options.find((o) => o.isCorrect)?.kanji ?? entry.word,
        choices: entry.homophone.options,
        highlightToken: entry.homophone.targetKatakana,
        explanation: entry.homophone.explanation,
      };
    }

    const typo = entry.typo!;
    return {
      id: `q-typo-${entry.id}-${idx}`,
      mode: 'typo',
      entry,
      prompt: typo.sentence,
      answer: typo.wrongWord,
      choices: typo.choices,
      highlightToken: typo.wrongWord,
      explanation: typo.explanation,
    };
  });
}

/**
 * 256次元グリッドベクトル間のコサイン類似度（0〜1）
 */
export function computeCosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denom = Math.sqrt(normA * normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

/**
 * 256次元グリッドベクトル間の一致度を 0〜100 の整数パーセントで返す
 */
export function computeSimilarityPercent(a: number[], b: number[]): number {
  const sim = computeCosineSimilarity(a, b);
  return Math.max(0, Math.min(100, Math.round(sim * 100)));
}

/**
 * 候補配列を一致度（similarityPercent）の降順、同率なら総合 score 降順で並べ替える
 */
export function sortCandidatesBySimilarity(
  candidates: RecognitionCandidate[]
): RecognitionCandidate[] {
  return [...candidates].sort(
    (a, b) => (b.similarityPercent ?? 0) - (a.similarityPercent ?? 0) || b.score - a.score
  );
}

/**
 * 明示的に選ばれた候補があればそれを、無ければ一致度が最も高い候補を返す
 */
export function resolveSelectedCandidate(
  candidates: RecognitionCandidate[],
  manualSelection?: string | null
): RecognitionCandidate | null {
  if (candidates.length === 0) return null;
  if (manualSelection) {
    const matched = candidates.find((c) => c.kanji === manualSelection);
    if (matched) return matched;
  }
  return sortCandidatesBySimilarity(candidates)[0] ?? null;
}

/**
 * 入力特徴と学習済みサンプル群・OCR候補・基準テンプレートを統合して順位付けする
 */
export function fuseRecognitionCandidates(params: {
  ocrChars: string[];
  queryGrid: number[];
  queryStrokeCount: number;
  learnedSamples: LearnedSample[];
  templateScores: Array<{ kanji: string; score: number }>;
}): RecognitionCandidate[] {
  const { ocrChars, queryGrid, queryStrokeCount, learnedSamples, templateScores } = params;
  const map = new Map<
    string,
    { score: number; sources: Set<'ocr' | 'learned' | 'template'>; learnedCount: number }
  >();

  const ensure = (kanji: string) => {
    let item = map.get(kanji);
    if (!item) {
      item = { score: 0, sources: new Set(), learnedCount: 0 };
      map.set(kanji, item);
    }
    return item;
  };

  // 1. Tesseract.js OCR 候補の加点（順位が高いほど強い）
  ocrChars.forEach((ch, idx) => {
    const clean = ch.trim();
    if (!clean) return;
    const item = ensure(clean);
    const ocrWeight = Math.max(0.18, 0.52 - idx * 0.1);
    item.score += ocrWeight;
    item.sources.add('ocr');
  });

  // 2. 基準フォント形状照合の加点
  templateScores.forEach(({ kanji, score }) => {
    const item = ensure(kanji);
    item.score += score * 0.42;
    item.sources.add('template');
  });

  // 3. 利用者の自己学習サンプル照合の加点（学習件数が多いほど信頼度上昇）
  const bestByKanji = new Map<string, { sim: number; count: number }>();
  for (const sample of learnedSamples) {
    const rawSim = computeCosineSimilarity(queryGrid, sample.grid);
    const strokeDiff = Math.abs(sample.strokeCount - queryStrokeCount);
    const strokePenalty = queryStrokeCount > 0 ? Math.max(0.65, 1 - strokeDiff * 0.08) : 1;
    const weighted = rawSim * strokePenalty;

    const existing = bestByKanji.get(sample.kanji);
    if (!existing) {
      bestByKanji.set(sample.kanji, { sim: weighted, count: 1 });
    } else {
      existing.sim = Math.max(existing.sim, weighted);
      existing.count += 1;
    }
  }

  bestByKanji.forEach(({ sim, count }, kanji) => {
    if (sim < 0.25) return;
    const item = ensure(kanji);
    const countBoost = Math.min(0.18, count * 0.03);
    item.score += sim * 0.65 + countBoost;
    item.sources.add('learned');
    item.learnedCount = count;
  });

  return Array.from(map.entries())
    .map(([kanji, meta]) => ({
      kanji,
      score: Math.min(1, Number(meta.score.toFixed(4))),
      sources: Array.from(meta.sources),
      learnedCount: meta.learnedCount > 0 ? meta.learnedCount : undefined,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

/**
 * 1行のCSV文字列を引用符を考慮して解析する
 */
export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * スプレッドシートの2次元配列を KanjiEntry[] に変換する
 */
export function sheetValuesToEntries(
  rows: string[][],
  source: 'sheet' | 'custom' = 'sheet'
): KanjiEntry[] {
  if (rows.length === 0) return [];
  const first = rows[0].map((c) => (c ?? '').trim());
  const hasHeader =
    first.includes('漢字') || first.includes('熟語') || first.includes('章');
  const dataRows = hasHeader ? rows.slice(1) : rows;

  const entries: KanjiEntry[] = [];
  dataRows.forEach((cols, index) => {
    const kanji = (cols[2] ?? '').trim();
    const word = (cols[3] ?? '').trim();
    if (!kanji && !word) return;

    const reading = (cols[4] ?? '').trim() || word;
    const chapterNum = parseInt((cols[0] ?? '1').trim(), 10);
    const strokesNum = parseInt((cols[9] ?? '0').trim(), 10);
    const targetKanji = kanji || word[0];
    const targetWord = word || kanji;

    entries.push({
      id: `${source}-${index + 1}-${targetKanji}-${targetWord}`,
      chapter: Number.isFinite(chapterNum) && chapterNum > 0 ? chapterNum : 1,
      chapterTitle: (cols[1] ?? '').trim() || `第${Number.isFinite(chapterNum) && chapterNum > 0 ? chapterNum : 1}章`,
      kanji: targetKanji,
      word: targetWord,
      reading,
      katakana: hiraganaToKatakana(reading),
      meaning: (cols[5] ?? '').trim() || '表計算から取り込まれた語彙',
      example: (cols[6] ?? '').trim() || `${targetWord}を使った例文です。`,
      radical: (cols[7] ?? '').trim() || '一',
      radicalName: (cols[8] ?? '').trim() || 'いち',
      radicalStrokes: 1,
      strokes: Number.isFinite(strokesNum) && strokesNum > 0 ? strokesNum : 1,
      fourCorner: (cols[10] ?? '').trim() || '00000',
      onYomi: [hiraganaToKatakana(reading)],
      kunYomi: [],
      note: (cols[11] ?? '').trim() || undefined,
      source,
    });
  });

  return entries;
}

/**
 * KanjiEntry[] をスプレッドシートの2次元配列（ヘッダー行つき）に変換する
 */
export function entriesToSheetValues(entries: KanjiEntry[]): string[][] {
  const header = [
    '章',
    '章題',
    '漢字',
    '熟語',
    '読み',
    '意味',
    '例文',
    '部首',
    '部首名',
    '総画',
    '四角号碼',
    '備考',
  ];
  const body = entries.map((e) => [
    String(e.chapter),
    e.chapterTitle,
    e.kanji,
    e.word,
    e.reading,
    e.meaning,
    e.example,
    e.radical,
    e.radicalName,
    String(e.strokes),
    e.fourCorner,
    e.note ?? '',
  ]);
  return [header, ...body];
}

/**
 * KanjiEntry[] を CSV テキストに変換する
 */
export function entriesToCsv(entries: KanjiEntry[]): string {
  const escape = (val: string) => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  return entriesToSheetValues(entries)
    .map((row) => row.map(escape).join(','))
    .join('\n');
}

/**
 * CSV テキストを KanjiEntry[] に変換する
 */
export function csvToEntries(csvText: string): KanjiEntry[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const rows = lines.map(parseCsvLine);
  return sheetValuesToEntries(rows, 'custom');
}

/**
 * Google スプレッドシートのURLまたはID文字列からIDを抽出する
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}
