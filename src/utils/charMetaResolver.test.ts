import assert from 'node:assert/strict';
import test from 'node:test';
import { getRadicalInfo, normalizeRadicalChar } from '../data/charMetadata';
import {
  getCachedAutoCharMetadata,
  parseKanjiVgMetadata,
  resolveAutoCharMetadata,
} from './charMetaResolver';

test('normalizeRadicalChar normalizes CJK radical supplements and variants', () => {
  assert.equal(normalizeRadicalChar('⻌'), '辶');
  assert.equal(normalizeRadicalChar('⺡'), '氵');
  assert.equal(normalizeRadicalChar('⺘'), '扌');
  assert.equal(normalizeRadicalChar('⺅'), '亻');
  assert.equal(normalizeRadicalChar('⻍'), '辶');
  assert.equal(normalizeRadicalChar('木'), '木');
});

test('getRadicalInfo returns Japanese name and stroke count', () => {
  assert.deepEqual(getRadicalInfo('⻌'), {
    radical: '辶',
    name: 'しんにょう',
    strokes: 3,
  });
  assert.deepEqual(getRadicalInfo('頁'), {
    radical: '頁',
    name: 'おおがい',
    strokes: 9,
  });
  assert.deepEqual(getRadicalInfo('車'), {
    radical: '車',
    name: 'くるま',
    strokes: 7,
  });
});

test('parseKanjiVgMetadata extracts general radical and stroke paths', () => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 109 109">
      <g kvg:element="過">
        <g kvg:element="咼">
          <path d="M10,10 L50,10"/>
          <path d="M10,20 L50,20"/>
        </g>
        <g kvg:element="⻌" kvg:original="辶" kvg:radical="general">
          <path d="M5,40 L20,60"/>
          <path d="M20,60 L90,85"/>
        </g>
      </g>
    </svg>
  `;
  const parsed = parseKanjiVgMetadata(svg);
  assert.ok(parsed);
  assert.equal(parsed.radical, '辶');
  assert.equal(parsed.strokeCount, 4);
  assert.equal(parsed.paths.length, 4);
});

test('parseKanjiVgMetadata falls back to tradit when general radical is absent (e.g. 放)', () => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 109 109">
      <g kvg:element="放">
        <g kvg:element="方" kvg:radical="nelson">
          <path d="M10,10 L20,20"/>
        </g>
        <g kvg:element="攵" kvg:original="攴" kvg:radical="tradit">
          <path d="M50,10 L60,40"/>
          <path d="M55,25 L80,25"/>
        </g>
      </g>
    </svg>
  `;
  const parsed = parseKanjiVgMetadata(svg);
  assert.ok(parsed);
  assert.equal(parsed.radical, '攵');
  assert.equal(parsed.strokeCount, 3);
});

test('getCachedAutoCharMetadata resolves built-in characters immediately', () => {
  const meta = getCachedAutoCharMetadata('写');
  assert.ok(meta);
  assert.equal(meta.source, 'builtin');
  assert.equal(meta.radical, '冖');
  assert.equal(meta.radicalName, 'わかんむり');
  assert.equal(meta.radicalStrokes, 2);
  assert.equal(meta.strokes, 5);
  assert.equal(meta.fourCorner, '37127');
});

test('resolveAutoCharMetadata returns empty metadata for non-kanji characters', async () => {
  const res = await resolveAutoCharMetadata('あ');
  assert.equal(res.source, 'none');
  assert.equal(res.radical, '');
  assert.equal(res.strokes, 0);
  assert.equal(res.fourCorner, '');
});
