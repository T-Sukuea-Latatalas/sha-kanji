import assert from 'node:assert/strict';
import test from 'node:test';
import { KanjiEntry } from '../types/kanji';
import { expandEntriesForIndex } from './indexExpansion';
import { computeStudyTotals, getRecentDaysSummary } from './studyStats';
import { isValidPasscode, isValidTapPattern, serializeTapPattern, sha256Hex } from './adminAuth';

function makeEntry(partial: Partial<KanjiEntry> & { id: string; word: string }): KanjiEntry {
  return {
    chapter: 0,
    chapterTitle: '第0章',
    kanji: partial.word[0] ?? '',
    reading: '',
    katakana: '',
    meaning: '意味',
    example: '例文',
    radical: '',
    radicalName: '',
    radicalStrokes: 0,
    strokes: 0,
    fourCorner: '',
    onYomi: [],
    kunYomi: [],
    ...partial,
  };
}

test('expandEntriesForIndex keeps single-word entry as one item with all chars', () => {
  const entry = makeEntry({ id: 'e1', word: '示唆', reading: 'しさ' });
  const expanded = expandEntriesForIndex([entry]);
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].key, 'e1');
  assert.equal(expanded[0].word, '示唆');
  assert.equal(expanded[0].firstChar, '示');
  assert.deepEqual(expanded[0].allChars, ['示', '唆']);
  assert.equal(expanded[0].explicitReading, 'しさ');
});

test('expandEntriesForIndex splits multi-word entry into separate cards keeping parent rawEntry', () => {
  const entry = makeEntry({
    id: 'e2',
    word: '覆、絡',
    reading: 'おお、から',
    example: '山は新緑に覆われ、複雑な事情が絡む。',
  });
  const expanded = expandEntriesForIndex([entry]);
  assert.equal(expanded.length, 2);
  assert.equal(expanded[0].word, '覆');
  assert.equal(expanded[0].firstChar, '覆');
  assert.equal(expanded[0].explicitReading, 'おお');
  assert.equal(expanded[0].rawEntry, entry);
  assert.equal(expanded[1].word, '絡');
  assert.equal(expanded[1].firstChar, '絡');
  assert.equal(expanded[1].explicitReading, 'から');
  assert.equal(expanded[1].rawEntry, entry);
  assert.notEqual(expanded[0].key, expanded[1].key);
});

test('getRecentDaysSummary and computeStudyTotals support 14-day analytics', () => {
  const logs = {
    '2026-12-27': {
      dateKey: '2026-12-27',
      practiceCount: 4,
      trainingAnswered: 5,
      trainingCorrect: 4,
      learnedCount: 2,
    },
    '2026-12-20': {
      dateKey: '2026-12-20',
      practiceCount: 2,
      trainingAnswered: 5,
      trainingCorrect: 5,
      learnedCount: 1,
    },
  };
  const series = getRecentDaysSummary(logs, 14, new Date(2026, 11, 27));
  assert.equal(series.length, 14);
  assert.equal(series[series.length - 1].isToday, true);
  assert.equal(series[series.length - 1].totalActions, 11);

  const totals = computeStudyTotals(logs);
  assert.equal(totals.activeDays, 2);
  assert.equal(totals.totalPractice, 6);
  assert.equal(totals.totalTrainingAnswered, 10);
  assert.equal(totals.totalTrainingCorrect, 9);
  assert.equal(totals.accuracyPercent, 90);
  assert.equal(totals.totalLearned, 3);
});

test('adminAuth helpers validate pattern, passcode, and hash deterministically', async () => {
  assert.equal(isValidTapPattern([0, 4, 8]), false);
  assert.equal(isValidTapPattern([0, 4, 8, 2]), true);
  assert.equal(serializeTapPattern([0, 4, 8, 2]), '0-4-8-2');

  assert.equal(isValidPasscode('12345').valid, false);
  assert.equal(isValidPasscode('secure-pass').valid, true);

  const h1 = await sha256Hex('0-4-8-2');
  const h2 = await sha256Hex('0-4-8-2');
  const h3 = await sha256Hex('0-4-8-1');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});
