import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_WORD_READINGS,
  extractFollowingKana,
  matchWordReadingFromVariants,
} from './readingResolver';

test('extractFollowingKana captures kana immediately following target word', () => {
  assert.equal(extractFollowingKana('山は新緑に覆われている。', '覆'), 'われてい');
  assert.equal(extractFollowingKana('複雑な事情が絡む。', '絡'), 'む');
  assert.equal(extractFollowingKana('この実験結果が示唆する事柄。', '示唆'), 'する');
  assert.equal(extractFollowingKana('輪郭が浮かび上がる。', '輪郭'), 'が');
});

test('matchWordReadingFromVariants resolves compounds and conjugated single-kanji stems', () => {
  assert.equal(
    matchWordReadingFromVariants('示唆', [
      { written: '示唆', pronounced: 'しさ', priorities: ['news1'] },
    ]),
    'シサ'
  );
  assert.equal(
    matchWordReadingFromVariants(
      '覆',
      [
        { written: '覆う', pronounced: 'おおう', priorities: ['ichi1', 'news1'] },
        { written: '覆', pronounced: 'ふく', priorities: [] },
      ],
      'われてい'
    ),
    'オオ'
  );
  assert.equal(
    matchWordReadingFromVariants(
      '絡',
      [
        { written: '絡む', pronounced: 'からむ', priorities: ['ichi1', 'news2'] },
        { written: '絡', pronounced: 'らく', priorities: [] },
      ],
      'む'
    ),
    'カラ'
  );
  assert.equal(BUILTIN_WORD_READINGS['頻繁'], 'ヒンパン');
  assert.equal(BUILTIN_WORD_READINGS['膨大'], 'ボウダイ');
});
