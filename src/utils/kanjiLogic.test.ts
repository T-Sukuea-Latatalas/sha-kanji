import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrainingQuestions,
  computeCosineSimilarity,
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
  sortKanjiEntries,
  splitWordChars,
} from './kanjiLogic';
import { KANJI_CATALOG } from '../data/kanjiCatalog';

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
    (byUnicode[0].kanji.codePointAt(0) ?? 0) <=
      (byUnicode[byUnicode.length - 1].kanji.codePointAt(0) ?? 0)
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
  assert.equal(judgeWritingAnswer('写', KANJI_CATALOG[0]), true);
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
  const parsed = csvToEntries(csv);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].kanji, '写');
  assert.equal(parsed[0].word, '写実');
  assert.equal(parsed[0].fourCorner, '37127');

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

