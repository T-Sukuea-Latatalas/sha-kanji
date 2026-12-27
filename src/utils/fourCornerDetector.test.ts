import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED_KANJI_STROKES } from '../data/kanjiStrokes';
import { BUILTIN_KANJI_ENTRIES } from '../data/kanjiCatalog';
import {
  computeFourCornerFromCanvasStrokes,
  computeFourCornerFromStrokes,
  detectFourCornerForKanji,
  parseSvgPathToPolylines,
} from './fourCornerDetector';

test('parseSvgPathToPolylines handles M, L, H, V, C, Z commands', () => {
  const lines = parseSvgPathToPolylines('M 10 20 L 50 20 H 80 V 60 C 80 70, 70 80, 60 80 Z');
  assert.equal(lines.length, 1);
  assert.ok(lines[0].length >= 10);
  assert.deepEqual(lines[0][0], { x: 10, y: 20 });
  const last = lines[0][lines[0].length - 1];
  assert.equal(last.x, 10);
  assert.equal(last.y, 20);
});

test('computeFourCornerFromStrokes detects horizontal stroke 一 as 10000', () => {
  const res = computeFourCornerFromStrokes([
    [
      { x: 10, y: 55 },
      { x: 95, y: 55 },
    ],
  ]);
  assert.equal(res.code, '10000');
  assert.equal(res.corners.length, 5);
  assert.equal(res.source, 'strokes');
});

test('computeFourCornerFromStrokes returns valid 5-digit codes for bundled kanji', () => {
  for (const ch of ['写', '永', '川', '山', '水', '心', '言']) {
    const paths = BUNDLED_KANJI_STROKES[ch];
    assert.ok(paths && paths.length > 0, `expected bundled strokes for ${ch}`);
    const polylines = paths.flatMap((d) => parseSvgPathToPolylines(d));
    const res = computeFourCornerFromStrokes(polylines);
    assert.match(res.code, /^[0-9]{5}$/, `invalid code for ${ch}: ${res.code}`);
    assert.equal(res.corners.length, 5);
    assert.equal(res.source, 'strokes');
  }
});

test('computeFourCornerFromCanvasStrokes handles empty and drawn strokes', () => {
  const empty = computeFourCornerFromCanvasStrokes([]);
  assert.equal(empty.code, '');
  assert.equal(empty.source, 'none');

  const drawn = computeFourCornerFromCanvasStrokes([
    [
      { x: 50, y: 50, t: 1 },
      { x: 450, y: 50, t: 20 },
    ],
    [
      { x: 50, y: 50, t: 30 },
      { x: 50, y: 450, t: 60 },
    ],
    [
      { x: 450, y: 50, t: 70 },
      { x: 450, y: 450, t: 100 },
    ],
    [
      { x: 50, y: 450, t: 110 },
      { x: 450, y: 450, t: 140 },
    ],
  ]);
  assert.match(drawn.code, /^[0-9]{5}$/);
  assert.equal(drawn.source, 'canvas');
});

test('detectFourCornerForKanji prefers catalog entry when present', async () => {
  const res = await detectFourCornerForKanji('写', BUILTIN_KANJI_ENTRIES);
  assert.equal(res.code, '37127');
  assert.equal(res.source, 'catalog');
  assert.equal(res.corners.length, 5);
});
