import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrainingQuestions,
  computeCosineSimilarity,
  computeSimilarityPercent,
  csvToEntries,
  entriesToCsv,
  extractSpreadsheetId,
  filterKanjiEntries,
  fuseRecognitionCandidates,
  getKanjiVgHex,
  getUnicodeHex,
  hiraganaToKatakana,
  isKanjiChar,
  judgeReadingAnswer,
  judgeWordHandwritingCandidates,
  judgeWritingAnswer,
  katakanaToHiragana,
  replaceWordWithKatakana,
  resolveSelectedCandidate,
  sortCandidatesBySimilarity,
  sortKanjiEntries,
  splitExampleByWord,
  splitWordChars,
} from './kanjiLogic';
import { KANJI_CATALOG } from '../data/kanjiCatalog';
import { CHAR_METADATA_MAP, resolveCharMetadata } from '../data/charMetadata';

test('kana conversions work symmetrically', () => {
  assert.equal(hiraganaToKatakana('しゃじつ'), 'シャジツ');
  assert.equal(katakanaToHiragana('エイエン'), 'えいえん');
});

test('replaceWordWithKatakana replaces only target compound word', () => {
  const segs = replaceWordWithKatakana(
    '彼は目の前の風景を写実的に描いた。',
    '写実',
    'シャジツ'
  );
  assert.equal(segs.length, 3);
  assert.deepEqual(segs[0], { text: '彼は目の前の風景を', isTarget: false });
  assert.deepEqual(segs[1], { text: 'シャジツ', isTarget: true });
  assert.deepEqual(segs[2], { text: '的に描いた。', isTarget: false });
});

test('splitExampleByWord keeps original vocabulary word without katakana conversion', () => {
  const segs = splitExampleByWord('彼は目の前の風景を写実的に描いた。', '写実');
  assert.equal(segs.length, 3);
  assert.deepEqual(segs[0], { text: '彼は目の前の風景を', isTarget: false });
  assert.deepEqual(segs[1], { text: '写実', isTarget: true });
  assert.deepEqual(segs[2], { text: '的に描いた。', isTarget: false });
});

test('computeSimilarityPercent returns rounded 0-100 similarity scores', () => {
  assert.equal(computeSimilarityPercent([1, 0, 1, 0], [1, 0, 1, 0]), 100);
  assert.equal(computeSimilarityPercent([1, 0, 1, 0], [0, 1, 0, 1]), 0);
  assert.equal(computeSimilarityPercent([], []), 0);
  const partial = computeSimilarityPercent([1, 1, 0, 0], [1, 0, 0, 0]);
  assert.equal(partial, 71);
});

test('Unicode and KanjiVG hex codes format properly', () => {
  assert.equal(getUnicodeHex('写'), 'U+5199');
  assert.equal(getKanjiVgHex('写'), '05199');
});

test('sortKanjiEntries supports all 6 sort orders and directions', () => {
  const byChapter = sortKanjiEntries(KANJI_CATALOG, 'chapter', 'asc');
  assert.equal(byChapter[0].chapter, 1);

  const byStrokesAsc = sortKanjiEntries(KANJI_CATALOG, 'strokes', 'asc');
  assert.ok(byStrokesAsc[0].strokes <= byStrokesAsc[byStrokesAsc.length - 1].strokes);

  const byStrokesDesc = sortKanjiEntries(KANJI_CATALOG, 'strokes', 'desc');
  assert.ok(byStrokesDesc[0].strokes >= byStrokesDesc[byStrokesDesc.length - 1].strokes);

  const byReadingAsc = sortKanjiEntries(KANJI_CATALOG, 'reading', 'asc');
  const byReadingDesc = sortKanjiEntries(KANJI_CATALOG, 'reading', 'desc');
  assert.notEqual(byReadingAsc[0].kanji, byReadingDesc[0].kanji);

  const byFourCorner = sortKanjiEntries(KANJI_CATALOG, 'fourCorner', 'asc');
  assert.ok(byFourCorner[0].fourCorner <= byFourCorner[byFourCorner.length - 1].fourCorner);

  const byUnicode = sortKanjiEntries(KANJI_CATALOG, 'unicode', 'asc');
  assert.ok(
    (byUnicode[0].word.codePointAt(0) ?? 0) <=
      (byUnicode[byUnicode.length - 1].word.codePointAt(0) ?? 0)
  );

  const byRadical = sortKanjiEntries(KANJI_CATALOG, 'radical', 'asc');
  assert.ok(byRadical[0].radicalStrokes <= byRadical[byRadical.length - 1].radicalStrokes);
});

test('filterKanjiEntries filters by query, radical, strokes, and fourCorner prefix', () => {
  const byReading = filterKanjiEntries(KANJI_CATALOG, { query: 'しゃじつ' });
  assert.equal(byReading.length, 1);
  assert.equal(byReading[0].kanji, '写');

  const byRadical = filterKanjiEntries(KANJI_CATALOG, { radical: '心' });
  assert.ok(byRadical.length >= 3);
  assert.ok(byRadical.every((e) => e.radical === '心'));

  const byStrokes = filterKanjiEntries(KANJI_CATALOG, { strokes: 2 });
  assert.ok(byStrokes.some((e) => e.kanji === '人'));
  assert.ok(byStrokes.some((e) => e.kanji === '力'));

  const byFc = filterKanjiEntries(KANJI_CATALOG, { fourCornerPrefix: '37' });
  assert.ok(byFc.some((e) => e.kanji === '写'));
});

test('training question builders and judges cover all 4 modes', () => {
  const readQs = buildTrainingQuestions(KANJI_CATALOG, 'reading', null, 5);
  assert.equal(readQs.length, 5);
  assert.equal(judgeReadingAnswer('シャジツ', 'しゃじつ'), true);
  assert.equal(judgeReadingAnswer('しゃじっ', 'しゃじつ'), false);

  const writeQs = buildTrainingQuestions(KANJI_CATALOG, 'writing', null, 5);
  assert.equal(writeQs.length, 5);
  assert.equal(judgeWritingAnswer('写実', KANJI_CATALOG[0]), true);
  assert.equal(judgeWritingAnswer('写', KANJI_CATALOG[0]), false);
  assert.equal(judgeWritingAnswer('永', KANJI_CATALOG[0]), false);

  const homoQs = buildTrainingQuestions(KANJI_CATALOG, 'homophone', null, 5);
  assert.equal(homoQs.length, 5);
  assert.ok(Array.isArray(homoQs[0].choices));

  const typoQs = buildTrainingQuestions(KANJI_CATALOG, 'typo', null, 5);
  assert.equal(typoQs.length, 5);
  assert.ok(Array.isArray(typoQs[0].choices));
});

test('cosine similarity and self-learning recognition fusion boost learned characters', () => {
  const gridA = [1, 0, 1, 0];
  const gridB = [1, 0, 1, 0];
  const gridC = [0, 1, 0, 1];
  assert.equal(computeCosineSimilarity(gridA, gridB), 1);
  assert.equal(computeCosineSimilarity(gridA, gridC), 0);

  const fused = fuseRecognitionCandidates({
    ocrChars: ['永'],
    queryGrid: gridA,
    queryStrokeCount: 5,
    learnedSamples: [
      {
        id: 's1',
        kanji: '写',
        grid: gridA,
        strokeCount: 5,
        aspectRatio: 1,
        centroidX: 0.5,
        centroidY: 0.5,
        createdAt: Date.now(),
      },
      {
        id: 's2',
        kanji: '写',
        grid: gridA,
        strokeCount: 5,
        aspectRatio: 1,
        centroidX: 0.5,
        centroidY: 0.5,
        createdAt: Date.now(),
      },
    ],
    templateScores: [{ kanji: '水', score: 0.3 }],
  });

  assert.equal(fused[0].kanji, '写');
  assert.ok(fused[0].sources.includes('learned'));
  assert.equal(fused[0].learnedCount, 2);
});

test('CSV round-trip and spreadsheet ID extraction work accurately', () => {
  const sample = KANJI_CATALOG.slice(0, 3);
  const csv = entriesToCsv(sample);
  assert.equal(csv.split('\n')[0], '章,語彙,文（漢字）,語彙意味');
  const parsed = csvToEntries(csv);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].kanji, '写');
  assert.equal(parsed[0].word, '写実');
  assert.equal(parsed[0].example, sample[0].example);
  assert.equal(parsed[0].meaning, sample[0].meaning);

  // Legacy 12-column format stays readable
  const legacyCsv = [
    '章,章題,漢字,熟語,読み,意味,例文,部首,部首名,総画,四角号碼,備考',
    '1,自然と思索,写,写実,しゃじつ,ありのままの姿を忠実にうつし取ること。,彼は目の前の風景を写実的に描いた。,冖,わかんむり,5,37127,',
  ].join('\n');
  const legacyParsed = csvToEntries(legacyCsv);
  assert.equal(legacyParsed.length, 1);
  assert.equal(legacyParsed[0].kanji, '写');
  assert.equal(legacyParsed[0].reading, 'しゃじつ');
  assert.equal(legacyParsed[0].fourCorner, '37127');

  assert.equal(
    extractSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'
    ),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(extractSpreadsheetId('invalid'), null);
});

test('4-column spreadsheet with chapter 0 parses accurately and builds writing prompts', () => {
  const userCsv = [
    '章,語彙,文（漢字）,語彙意味',
    '0,示唆,この実験結果が示唆する事柄。,それとなくほのめかすこと',
    '0,頻繁,事例が頻繁に発生する。,しばしば行われること',
    '0,覆,山は新緑に覆われている。,一面に広がって全体を包む',
    '0,膨大,膨大な時間をかけて完成した。,ふくれあがり大きくなること',
  ].join('\r\n');

  const parsed = csvToEntries(userCsv);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].chapter, 0);
  assert.equal(parsed[0].chapterTitle, '第0章');
  assert.equal(parsed[0].word, '示唆');
  assert.equal(parsed[0].kanji, '示');
  assert.equal(parsed[0].reading, '');
  assert.equal(parsed[0].example, 'この実験結果が示唆する事柄。');
  assert.equal(parsed[0].meaning, 'それとなくほのめかすこと');
  assert.equal(parsed[2].word, '覆');
  assert.equal(parsed[2].kanji, '覆');

  const chapter0Filtered = filterKanjiEntries(parsed, { chapter: 0 });
  assert.equal(chapter0Filtered.length, 4);
  assert.equal(filterKanjiEntries(parsed, { chapter: 1 }).length, 0);

  const readQs = buildTrainingQuestions(parsed, 'reading', 0, 10);
  assert.equal(readQs.length, 0);

  const writeQs = buildTrainingQuestions(parsed, 'writing', 0, 10);
  assert.equal(writeQs.length, 4);
  assert.equal(writeQs[0].highlightToken, '＿＿');
  assert.equal(writeQs[2].highlightToken, '＿');
});

test('multi-word vocabulary cells and bracketed example words extract and replace accurately', () => {
  const multiCsv = [
    '章,語彙,文（漢字）,語彙意味',
    '0,覆、絡,山は新緑に覆われ、複雑な事情が絡む。,包むことと結びつくこと',
    '0,,この実験結果が【示唆】する【頻繁】な事柄。,ほのめかしと頻度',
  ].join('\n');

  const parsed = csvToEntries(multiCsv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].word, '覆、絡');
  assert.equal(parsed[0].kanji, '覆');
  assert.equal(parsed[1].word, '示唆、頻繁');
  assert.equal(parsed[1].example, 'この実験結果が示唆する頻繁な事柄。');
  assert.equal(parsed[1].kanji, '示');

  // Judge accepts multi-word with or without delimiter
  assert.equal(judgeWritingAnswer('覆絡', parsed[0]), true);
  assert.equal(judgeWritingAnswer('覆、絡', parsed[0]), true);
  assert.equal(judgeWritingAnswer('覆 絡', parsed[0]), true);
  assert.equal(judgeWritingAnswer('絡覆', parsed[0]), false);

  // Example highlighting extracts both words
  const segs = splitExampleByWord(parsed[0].example, parsed[0].word);
  assert.deepEqual(
    segs.filter((s) => s.isTarget).map((s) => s.text),
    ['覆', '絡']
  );
});

test('splitWordChars, isKanjiChar, and judgeWordHandwritingCandidates evaluate compound words', () => {
  assert.deepEqual(splitWordChars(' 写実 '), ['写', '実']);
  assert.equal(isKanjiChar('写'), true);
  assert.equal(isKanjiChar('あ'), false);

  const ok = judgeWordHandwritingCandidates('写実', [
    ['写', '与'],
    ['木', '実'],
  ]);
  assert.equal(ok.allMatched, true);
  assert.deepEqual(ok.charMatches, [true, true]);
  assert.equal(ok.predictedWord, '写木');

  const partial = judgeWordHandwritingCandidates('写実', [
    ['写'],
    ['永', '水', '火'],
  ]);
  assert.equal(partial.allMatched, false);
  assert.deepEqual(partial.charMatches, [true, false]);
  assert.equal(partial.predictedWord, '写永');
});

test('sortCandidatesBySimilarity and resolveSelectedCandidate prefer highest percent with manual override', () => {
  const cands = [
    { kanji: '永', score: 0.9, sources: ['ocr' as const], similarityPercent: 62 },
    { kanji: '水', score: 0.5, sources: ['template' as const], similarityPercent: 88 },
    { kanji: '本', score: 0.7, sources: ['template' as const], similarityPercent: 88 },
  ];
  const sorted = sortCandidatesBySimilarity(cands);
  assert.deepEqual(
    sorted.map((c) => c.kanji),
    ['本', '水', '永']
  );
  assert.equal(resolveSelectedCandidate(cands)?.kanji, '本');
  assert.equal(resolveSelectedCandidate(cands, '永')?.kanji, '永');
  assert.equal(resolveSelectedCandidate(cands, '無')?.kanji, '本');
  assert.equal(resolveSelectedCandidate([]), null);
});

test('resolveCharMetadata provides accurate per-character metadata for every built-in vocabulary kanji', () => {
  const entry = KANJI_CATALOG[0]; // 写実
  const meta1 = resolveCharMetadata('写', entry, KANJI_CATALOG);
  const meta2 = resolveCharMetadata('実', entry, KANJI_CATALOG);
  assert.equal(meta1.radical, '冖');
  assert.equal(meta1.strokes, 5);
  assert.equal(meta1.unicode, 'U+5199');
  assert.equal(meta2.radical, '宀');
  assert.equal(meta2.strokes, 8);
  assert.equal(meta2.unicode, 'U+5B9F');

  for (const e of KANJI_CATALOG) {
    for (const ch of Array.from(e.word)) {
      assert.ok(CHAR_METADATA_MAP[ch], `missing metadata for ${ch}`);
      const resolved = resolveCharMetadata(ch, e, KANJI_CATALOG);
      assert.equal(resolved.isExact, true);
      assert.ok(resolved.strokes > 0);
      assert.ok(resolved.radicalStrokes > 0, `missing radicalStrokes for ${ch}`);
    }
  }

  const tozan = KANJI_CATALOG.find((e) => e.word === '登山')!;
  const tozanFirst = resolveCharMetadata('登', tozan, KANJI_CATALOG);
  assert.equal(tozanFirst.radical, '癶');
  assert.equal(tozanFirst.radicalStrokes, 5);
  assert.equal(tozanFirst.strokes, 12);
  assert.equal(tozanFirst.fourCorner, '12108');
  assert.equal(tozanFirst.unicode, 'U+767B');
});

