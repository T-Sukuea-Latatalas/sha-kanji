import { BUNDLED_ANIMCJK_GLYPHS, SUBANIMJ_CODEPOINTS } from '../data/animCjkBundled';
import { BUNDLED_KANJI_STROKES } from '../data/kanjiStrokes';
import { getKanjiVgHex } from './kanjiLogic';

export interface StrokeAnimationData {
  viewBox: number;
  outlines: string[];
  medians: string[];
  source: 'subanimj' | 'animcjk' | 'kanjivg' | 'bundled' | 'none';
}

const remoteStrokeCache = new Map<string, string[]>();
const remoteAnimCache = new Map<string, StrokeAnimationData>();

/**
 * AnimCJK / subAnimJ の SVG テキストから、筆画ごとの外郭パスと中心線（軌跡）を抽出する。
 * 属性の並び順の違いや分割パス（例：d3a / d3b）にも安全に対応する。
 */
export function parseAnimCjkSvg(
  svgText: string
): { outlines: string[]; medians: string[] } | null {
  const oMap = new Map<number, string>();
  const mMap = new Map<number, string>();

  const pathTagRe = /<path\b([^>]*)>/g;
  let tag: RegExpExecArray | null;
  while ((tag = pathTagRe.exec(svgText)) !== null) {
    const attrs = tag[1];
    const dMatch = attrs.match(/\bd="([^"]+)"/);
    if (!dMatch) continue;
    const d = dMatch[1];

    const idMatch = attrs.match(/\bid="z\d+d(\d+)(?:[a-z])?"/);
    if (idMatch) {
      const idx = Number(idMatch[1]);
      if (!oMap.has(idx)) {
        oMap.set(idx, d);
      } else {
        // 分割された輪郭パスは同じ画の輪郭として連結する
        oMap.set(idx, `${oMap.get(idx)} ${d}`);
      }
      continue;
    }

    const clipMatch = attrs.match(/clip-path="url\(#z\d+c(\d+)\)"/);
    if (clipMatch) {
      const idx = Number(clipMatch[1]);
      if (!mMap.has(idx)) {
        mMap.set(idx, d);
      } else {
        mMap.set(idx, `${mMap.get(idx)} ${d}`);
      }
    }
  }

  const maxIdx = Math.max(0, ...oMap.keys(), ...mMap.keys());
  const outlines: string[] = [];
  const medians: string[] = [];
  for (let i = 1; i <= maxIdx; i++) {
    const o = oMap.get(i);
    const med = mMap.get(i);
    if (o && med) {
      outlines.push(o);
      medians.push(med);
    }
  }

  if (outlines.length === 0) return null;
  return { outlines, medians };
}

function isKanaCodePoint(cp: number): boolean {
  return (cp >= 0x3040 && cp <= 0x309f) || (cp >= 0x30a0 && cp <= 0x30ff);
}

/**
 * 筆順アニメーション用の高精度ベクタデータ（subAnimJ / animCJK）を取得する。
 * 標準語彙は内蔵データから即時表示し、未収録の漢字・仮名は GitHub Raw から補完する。
 */
export async function loadStrokeAnimationData(
  char: string
): Promise<StrokeAnimationData> {
  const ch = char.trim().charAt(0);
  if (!ch) {
    return { viewBox: 1024, outlines: [], medians: [], source: 'none' };
  }

  const bundled = BUNDLED_ANIMCJK_GLYPHS[ch];
  if (bundled && bundled.outlines.length > 0) {
    return {
      viewBox: 1024,
      outlines: bundled.outlines,
      medians: bundled.medians,
      source: bundled.src,
    };
  }

  const cached = remoteAnimCache.get(ch);
  if (cached) return cached;

  const cp = ch.codePointAt(0);
  if (cp !== undefined) {
    const candidates: Array<{ url: string; source: 'subanimj' | 'animcjk' }> = [];

    if (SUBANIMJ_CODEPOINTS.has(cp)) {
      candidates.push({
        url: `https://raw.githubusercontent.com/k1LoW/subAnimJ/main/svgsJa/${cp}.svg`,
        source: 'subanimj',
      });
    }

    if (isKanaCodePoint(cp)) {
      candidates.push({
        url: `https://raw.githubusercontent.com/parsimonhi/animCJK/master/svgsJaKana/${cp}.svg`,
        source: 'animcjk',
      });
    } else {
      candidates.push({
        url: `https://raw.githubusercontent.com/parsimonhi/animCJK/master/svgsJa/${cp}.svg`,
        source: 'animcjk',
      });
    }

    for (const candidate of candidates) {
      try {
        const res = await fetch(candidate.url);
        if (!res.ok) continue;
        const svgText = await res.text();
        const parsed = parseAnimCjkSvg(svgText);
        if (parsed) {
          const result: StrokeAnimationData = {
            viewBox: 1024,
            outlines: parsed.outlines,
            medians: parsed.medians,
            source: candidate.source,
          };
          remoteAnimCache.set(ch, result);
          return result;
        }
      } catch {
        // 通信不可時は次の候補へ静かにフォールバックする
      }
    }
  }

  // animCJK 未収録の稀字のみ KanjiVG / 内蔵線データにフォールバック
  const fallback = await loadKanjiStrokePaths(ch);
  if (fallback.paths.length > 0) {
    return {
      viewBox: 109,
      outlines: [],
      medians: fallback.paths,
      source: fallback.source,
    };
  }

  return { viewBox: 1024, outlines: [], medians: [], source: 'none' };
}

/**
 * 漢字の書き順SVGパス（109x109座標系）を取得する（四角号碼検出などの解析用途）。
 */
export function getBundledStrokePaths(kanji: string): string[] | null {
  return BUNDLED_KANJI_STROKES[kanji] ?? null;
}

export async function loadKanjiStrokePaths(kanji: string): Promise<{
  paths: string[];
  source: 'bundled' | 'kanjivg' | 'none';
}> {
  if (!kanji) return { paths: [], source: 'none' };

  const bundled = BUNDLED_KANJI_STROKES[kanji];
  if (bundled && bundled.length > 0) {
    return { paths: bundled, source: 'bundled' };
  }

  const cached = remoteStrokeCache.get(kanji);
  if (cached && cached.length > 0) {
    return { paths: cached, source: 'kanjivg' };
  }

  try {
    const hex = getKanjiVgHex(kanji);
    const res = await fetch(
      `https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@master/kanji/${hex}.svg`
    );
    if (!res.ok) return { paths: [], source: 'none' };
    const svgText = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const paths = Array.from(doc.querySelectorAll('path[d]'))
      .map((el) => el.getAttribute('d') ?? '')
      .filter((d) => d.length > 0);
    if (paths.length > 0) {
      remoteStrokeCache.set(kanji, paths);
      return { paths, source: 'kanjivg' };
    }
  } catch {
    // 通信不可環境では内蔵データ無しとして静かに返す
  }

  return { paths: [], source: 'none' };
}
