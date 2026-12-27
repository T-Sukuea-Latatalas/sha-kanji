import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED_ANIMCJK_GLYPHS, SUBANIMJ_CODEPOINTS } from '../data/animCjkBundled';
import { KANJI_CATALOG } from '../data/kanjiCatalog';
import { loadStrokeAnimationData, parseAnimCjkSvg } from './kanjiVgLoader';

test('parseAnimCjkSvg extracts outlines and medians regardless of attribute order', () => {
  const sample = `
    <svg viewBox="0 0 1024 1024">
      <path id="z20889d1" d="M 10 10 L 20 20 Z"/>
      <path id="z20889d2" d="M 30 30 L 40 40 Z"/>
      <defs>
        <clipPath id="z20889c1"><use href="#z20889d1"/></clipPath>
        <clipPath id="z20889c2"><use href="#z20889d2"/></clipPath>
      </defs>
      <path style="--d:1s;" clip-path="url(#z20889c1)" d="M 12 12 L 18 18"/>
      <path d="M 32 32 L 38 38" clip-path="url(#z20889c2)"/>
    </svg>
  `;
  const parsed = parseAnimCjkSvg(sample);
  assert.ok(parsed);
  assert.equal(parsed.outlines.length, 2);
  assert.equal(parsed.medians.length, 2);
  assert.equal(parsed.medians[1], 'M 32 32 L 38 38');
});

test('all built-in vocabulary kanji have bundled AnimCJK/subAnimJ outlines and medians', () => {
  const missing: string[] = [];
  for (const entry of KANJI_CATALOG) {
    for (const ch of Array.from(entry.word)) {
      const g = BUNDLED_ANIMCJK_GLYPHS[ch];
      if (!g || g.outlines.length === 0 || g.outlines.length !== g.medians.length) {
        missing.push(ch);
      }
    }
  }
  assert.deepEqual(missing, []);
  assert.ok(SUBANIMJ_CODEPOINTS.size > 100);
});

test('loadStrokeAnimationData returns instant bundled Japanese textbook data', async () => {
  const sha = await loadStrokeAnimationData('写');
  assert.equal(sha.viewBox, 1024);
  assert.equal(sha.outlines.length, 5);
  assert.equal(sha.medians.length, 5);

  const sho = await loadStrokeAnimationData('書');
  assert.equal(sho.source, 'subanimj');
  assert.equal(sho.outlines.length, 10);
});
