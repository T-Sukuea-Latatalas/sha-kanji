import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStudyEvent,
  buildDailyQuests,
  getLast7DaysSummary,
  getLocalDateKey,
  getStudyStreakDays,
  validateUserName,
} from './studyStats';

test('getLocalDateKey formats YYYY-MM-DD cleanly', () => {
  const dt = new Date(2026, 11, 26); // Dec 26, 2026
  assert.equal(getLocalDateKey(dt), '2026-12-26');
});

test('applyStudyEvent increments practice, training, and learned counts', () => {
  let logs = applyStudyEvent({}, 'practice', '2026-12-26');
  logs = applyStudyEvent(logs, 'practice', '2026-12-26');
  logs = applyStudyEvent(logs, 'training_correct', '2026-12-26');
  logs = applyStudyEvent(logs, 'training_wrong', '2026-12-26');
  logs = applyStudyEvent(logs, 'learned', '2026-12-26');

  const today = logs['2026-12-26'];
  assert.equal(today.practiceCount, 2);
  assert.equal(today.trainingAnswered, 2);
  assert.equal(today.trainingCorrect, 1);
  assert.equal(today.learnedCount, 1);
});

test('getLast7DaysSummary returns 7 ordered days ending on reference date', () => {
  const ref = new Date(2026, 11, 26);
  const logs = applyStudyEvent({}, 'practice', '2026-12-26');
  const summary = getLast7DaysSummary(logs, ref);
  assert.equal(summary.length, 7);
  assert.equal(summary[0].dateKey, '2026-12-20');
  assert.equal(summary[6].dateKey, '2026-12-26');
  assert.equal(summary[6].isToday, true);
  assert.equal(summary[6].totalActions, 1);
});

test('getStudyStreakDays counts consecutive days including yesterday if today empty', () => {
  const ref = new Date(2026, 11, 26);
  let logs = applyStudyEvent({}, 'practice', '2026-12-25');
  logs = applyStudyEvent(logs, 'training_correct', '2026-12-24');
  assert.equal(getStudyStreakDays(logs, ref), 2);

  logs = applyStudyEvent(logs, 'practice', '2026-12-26');
  assert.equal(getStudyStreakDays(logs, ref), 3);
});

test('buildDailyQuests marks quests completed when targets reached', () => {
  const quests = buildDailyQuests({
    dateKey: '2026-12-26',
    practiceCount: 3,
    trainingAnswered: 2,
    trainingCorrect: 2,
    learnedCount: 1,
  });
  assert.equal(quests[0].completed, true);
  assert.equal(quests[1].completed, false);
  assert.equal(quests[2].completed, true);
});

test('validateUserName trims valid names and rejects empty or oversized input', () => {
  assert.equal(validateUserName('   ').valid, false);
  assert.deepEqual(validateUserName(' 墨客 '), { valid: true, value: '墨客' });
  assert.equal(validateUserName('あ'.repeat(25)).valid, false);
});

