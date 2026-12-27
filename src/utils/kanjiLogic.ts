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

const VOCAB_WORD_DELIMITER_RE = /[、,，/／・;；|｜\r\n\s\u3000]+/;

/**
 * 語彙欄の文字列を複数単語に分割する（区切り：、 , / ／ ・ 空白 改行など）
 */
export function splitVocabWords(rawWord: string): string[] {
  const cleaned = (rawWord ?? '').trim();
  if (!cleaned) return [];
  const seen = new Set<string>();
  const words: string[] = [];
  for (const part of cleaned.split(VOCAB_WORD_DELIMITER_RE)) {
    const token = part.trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    words.push(token);
  }
  return words;
}

/**
 * 例文内の【】・「」・『』で囲まれた複数語彙を抽出する
 */
export function extractBracketedWordsFromExample(example: string): string[] {
  const text = (example ?? '').trim();
  if (!text) return [];
  const seen = new Set<string>();
  const found: string[] = [];
  const regex = /[【「『]([^【】「」『』]{1,20})[】」』]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const token = match[1].trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    found.push(token);
  }
  return found;
}

/**
 * 例文から【】などの囲み記号だけを取り除いた文を返す
 */
export function stripBracketMarkers(example: string): string {
  return (example ?? '').replace(/[【】]/g, '');
}

/**
 * 例文の中で複数の語彙をそれぞれ区間分割して返す（長い語句を優先して重複一致を防止）
 */
export function splitExampleByWords(
  example: string,
  words: string[],
  replacements?: Record<string, string>
): SentenceSegment[] {
  const cleanWords = words.map((w) => w.trim()).filter(Boolean);
  if (!example || cleanWords.length === 0) {
    return [{ text: example, isTarget: false }];
  }

  // Build ordered list sorted by word length descending for greedy matching
  const indexedWords = cleanWords
    .map((word, targetIndex) => ({ word, targetIndex }))
    .sort((a, b) => b.word.length - a.word.length);

  const segments: SentenceSegment[] = [];
  let cursor = 0;
  let plainBuf = '';

  const flushPlain = () => {
    if (plainBuf.length > 0) {
      segments.push({ text: plainBuf, isTarget: false });
      plainBuf = '';
    }
  };

  while (cursor < example.length) {
    const hit = indexedWords.find(({ word }) => example.startsWith(word, cursor));
    if (hit) {
      flushPlain();
      const repl = replacements?.[hit.word];
      segments.push({
        text: repl !== undefined && repl !== '' ? repl : hit.word,
        isTarget: true,
      });
      cursor += hit.word.length;
    } else {
      plainBuf += example[cursor];
      cursor += 1;
    }
  }
  flushPlain();

  return segments.length > 0 ? segments : [{ text: example, isTarget: false }];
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
  return splitExampleByWords(example, [word], { [word]: targetKata });
}

/**
 * 例文の中で指定語彙（word / 複数語彙）をカタカナに置換せず、そのまま強調区間として分割配列で返す
 */
export function splitExampleByWord(example: string, word: string): SentenceSegment[] {
  const targets = splitVocabWords(word);
  return splitExampleByWords(example, targets);
}

/**
 * 例文の中で複数語彙をそれぞれのカタカナ表記（未確定時は空欄＿）に置換して返す
 */
export function replaceWordsWithKatakana(
  example: string,
  words: string[],
  katakanaByWord: Record<string, string>
): SentenceSegment[] {
  const replacements: Record<string, string> = {};
  for (const w of words) {
    const kata = katakanaByWord[w]?.trim();
    replacements[w] = kata || '＿'.repeat(splitWordChars(w).length);
  }
  return splitExampleByWords(example, words, replacements);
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
        if (!ra && !rb) return a.word.localeCompare(b.word, 'ja') * factor;
        if (!ra) return 1;
        if (!rb) return -1;
        cmp = ra.localeCompare(rb, 'ja');
        if (cmp === 0) cmp = a.strokes - b.strokes;
        return cmp * factor;
      }

      case 'fourCorner': {
        const rawA = a.fourCorner.trim();
        const rawB = b.fourCorner.trim();
        if (!rawA && !rawB) return a.word.localeCompare(b.word, 'ja') * factor;
        if (!rawA) return 1;
        if (!rawB) return -1;
        const fa = rawA.padEnd(5, '0');
        const fb = rawB.padEnd(5, '0');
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
    if (
      criteria.chapter !== null &&
      criteria.chapter !== undefined &&
      entry.chapter !== criteria.chapter
    ) {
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
 * 書きの正誤判定（単一・複数語彙の区切り記号や空白揺れを吸収）
 */
export function judgeWritingAnswer(input: string, entry: KanjiEntry): boolean {
  const cleanedInput = input.trim().replace(new RegExp(VOCAB_WORD_DELIMITER_RE.source, 'g'), '');
  const cleanedTarget = entry.word
    .trim()
    .replace(new RegExp(VOCAB_WORD_DELIMITER_RE.source, 'g'), '');
  if (!cleanedInput || !cleanedTarget) return false;
  return cleanedInput === cleanedTarget;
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
  const scoped =
    chapterFilter !== null && chapterFilter !== undefined
      ? entries.filter((e) => e.chapter === chapterFilter)
      : entries;

  let pool: KanjiEntry[];
  if (mode === 'homophone') {
    pool = scoped.filter((e) => Boolean(e.homophone));
  } else if (mode === 'typo') {
    pool = scoped.filter((e) => Boolean(e.typo));
  } else if (mode === 'reading') {
    pool = scoped.filter((e) => e.reading.trim().length > 0);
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
      const katakanaToken = entry.katakana || hiraganaToKatakana(entry.reading);
      const readingText = entry.reading ? `（${entry.reading}）` : '';
      const metaParts = [
        entry.radical ? `部首「${entry.radical}」` : '',
        entry.strokes > 0 ? `${entry.strokes}画` : '',
        entry.fourCorner ? `四角号碼 ${entry.fourCorner}` : '',
      ].filter(Boolean);
      const metaSuffix = metaParts.length > 0 ? `${metaParts.join('・')} です。` : '';
      return {
        id: `q-write-${entry.id}-${idx}`,
        mode,
        entry,
        prompt: entry.example,
        answer: entry.word,
        highlightToken: katakanaToken || '＿'.repeat(splitWordChars(entry.word).length),
        explanation: `正しくは「${entry.word}」${readingText}と書きます。${metaSuffix}`.trim(),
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
 * ヘッダーセル文字列を正規化して比較しやすくする（空白・全角括弧の違いを吸収）
 */
function normalizeHeaderCell(raw: string): string {
  return (raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\s\u3000]/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .trim();
}

/**
 * スプレッドシートの2次元配列を KanjiEntry[] に変換する
 * 対応形式:
 * 1) 4列形式（既定）: 章, 語彙, 文（漢字）, 語彙意味
 * 2) 従来12列形式（後方互換）: 章, 章題, 漢字, 熟語, 読み, 意味, 例文, 部首, 部首名, 総画, 四角号碼, 備考
 */
export function sheetValuesToEntries(
  rows: string[][],
  source: 'sheet' | 'custom' = 'sheet'
): KanjiEntry[] {
  if (rows.length === 0) return [];

  const firstNormalized = rows[0].map(normalizeHeaderCell);
  const findCol = (aliases: string[]): number =>
    firstNormalized.findIndex((h) => aliases.includes(h));

  const headerTokens = [
    '章',
    '語彙',
    '熟語',
    '漢字',
    '文(漢字)',
    '文',
    '例文',
    '語彙意味',
    '意味',
    '読み',
  ];
  const hasHeader = firstNormalized.some((h) => headerTokens.includes(h));
  const dataRows = hasHeader ? rows.slice(1) : rows;

  // Detect 4-column simple format vs legacy 12-column format
  const colChapter = hasHeader ? findCol(['章']) : 0;
  const colWord = hasHeader ? findCol(['語彙', '熟語']) : -1;
  const colKanji = hasHeader ? findCol(['漢字', '代表字']) : -1;
  const colExample = hasHeader ? findCol(['文(漢字)', '例文', '文']) : -1;
  const colMeaning = hasHeader ? findCol(['語彙意味', '意味']) : -1;
  const colReading = hasHeader ? findCol(['読み', 'よみ']) : -1;
  const colChapterTitle = hasHeader ? findCol(['章題']) : -1;
  const colRadical = hasHeader ? findCol(['部首']) : -1;
  const colRadicalName = hasHeader ? findCol(['部首名']) : -1;
  const colStrokes = hasHeader ? findCol(['総画', '画数']) : -1;
  const colFourCorner = hasHeader ? findCol(['四角号碼']) : -1;
  const colNote = hasHeader ? findCol(['備考']) : -1;

  const isLegacyHeaderless = !hasHeader && rows[0].length >= 6;
  const isLegacyHeader =
    hasHeader && (colKanji >= 0 || colReading >= 0 || colChapterTitle >= 0);

  const cell = (cols: string[], idx: number): string =>
    idx >= 0 ? (cols[idx] ?? '').trim() : '';

  const entries: KanjiEntry[] = [];
  dataRows.forEach((cols, index) => {
    let chapterRaw = '';
    let chapterTitleRaw = '';
    let kanjiRaw = '';
    let wordRaw = '';
    let readingRaw = '';
    let meaningRaw = '';
    let exampleRaw = '';
    let radicalRaw = '';
    let radicalNameRaw = '';
    let strokesRaw = '';
    let fourCornerRaw = '';
    let noteRaw = '';

    if (hasHeader && !isLegacyHeader) {
      // 4-column (or custom header) format: 章, 語彙, 文（漢字）, 語彙意味
      chapterRaw = cell(cols, colChapter >= 0 ? colChapter : 0);
      wordRaw = cell(cols, colWord >= 0 ? colWord : 1);
      exampleRaw = cell(cols, colExample >= 0 ? colExample : 2);
      meaningRaw = cell(cols, colMeaning >= 0 ? colMeaning : 3);
      readingRaw = cell(cols, colReading);
      chapterTitleRaw = cell(cols, colChapterTitle);
      radicalRaw = cell(cols, colRadical);
      radicalNameRaw = cell(cols, colRadicalName);
      strokesRaw = cell(cols, colStrokes);
      fourCornerRaw = cell(cols, colFourCorner);
      noteRaw = cell(cols, colNote);
    } else if (isLegacyHeader) {
      chapterRaw = cell(cols, colChapter);
      chapterTitleRaw = cell(cols, colChapterTitle);
      kanjiRaw = cell(cols, colKanji);
      wordRaw = cell(cols, colWord);
      readingRaw = cell(cols, colReading);
      meaningRaw = cell(cols, colMeaning);
      exampleRaw = cell(cols, colExample);
      radicalRaw = cell(cols, colRadical);
      radicalNameRaw = cell(cols, colRadicalName);
      strokesRaw = cell(cols, colStrokes);
      fourCornerRaw = cell(cols, colFourCorner);
      noteRaw = cell(cols, colNote);
    } else if (isLegacyHeaderless) {
      chapterRaw = cell(cols, 0);
      chapterTitleRaw = cell(cols, 1);
      kanjiRaw = cell(cols, 2);
      wordRaw = cell(cols, 3);
      readingRaw = cell(cols, 4);
      meaningRaw = cell(cols, 5);
      exampleRaw = cell(cols, 6);
      radicalRaw = cell(cols, 7);
      radicalNameRaw = cell(cols, 8);
      strokesRaw = cell(cols, 9);
      fourCornerRaw = cell(cols, 10);
      noteRaw = cell(cols, 11);
    } else {
      // Headerless 4-column fallback: 章, 語彙, 文（漢字）, 語彙意味
      chapterRaw = cell(cols, 0);
      wordRaw = cell(cols, 1);
      exampleRaw = cell(cols, 2);
      meaningRaw = cell(cols, 3);
    }

    const bracketedFromExample = extractBracketedWordsFromExample(exampleRaw);
    const parsedWords = wordRaw ? splitVocabWords(wordRaw) : bracketedFromExample;
    if (!kanjiRaw && parsedWords.length === 0) return;

    const normalizedWords = parsedWords.length > 0 ? parsedWords : [kanjiRaw];
    const targetWord = normalizedWords.join('、');
    const firstWord = normalizedWords[0];
    const firstChar = splitWordChars(firstWord)[0] ?? firstWord;
    const targetKanji = kanjiRaw || firstChar;
    const cleanExample = exampleRaw ? stripBracketMarkers(exampleRaw) : targetWord;
    const parsedChapter = parseInt(chapterRaw, 10);
    const chapterNum =
      Number.isFinite(parsedChapter) && parsedChapter >= 0 ? parsedChapter : 0;
    const parsedStrokes = parseInt(strokesRaw, 10);
    const strokesNum =
      Number.isFinite(parsedStrokes) && parsedStrokes > 0 ? parsedStrokes : 0;
    const cleanFourCorner = fourCornerRaw.replace(/[^0-9]/g, '');

    entries.push({
      id: `${source}-${index + 1}-${chapterNum}-${targetWord}`,
      chapter: chapterNum,
      chapterTitle: chapterTitleRaw || `第${chapterNum}章`,
      kanji: targetKanji,
      word: targetWord,
      reading: readingRaw,
      katakana: readingRaw ? hiraganaToKatakana(readingRaw) : '',
      meaning: meaningRaw || '',
      example: cleanExample,
      radical: radicalRaw,
      radicalName: radicalNameRaw,
      radicalStrokes: radicalRaw ? 1 : 0,
      strokes: strokesNum,
      fourCorner: cleanFourCorner,
      onYomi: readingRaw ? [hiraganaToKatakana(readingRaw)] : [],
      kunYomi: [],
      note: noteRaw || undefined,
      source,
    });
  });

  return entries;
}

/**
 * KanjiEntry[] をスプレッドシートの2次元配列（4列ヘッダー行つき）に変換する
 * 形式: 章, 語彙, 文（漢字）, 語彙意味
 */
export function entriesToSheetValues(entries: KanjiEntry[]): string[][] {
  const header = ['章', '語彙', '文（漢字）', '語彙意味'];
  const body = entries.map((e) => [
    String(e.chapter),
    e.word,
    e.example,
    e.meaning,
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
