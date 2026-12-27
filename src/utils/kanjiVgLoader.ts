import { BUNDLED_KANJI_STROKES } from '../data/kanjiStrokes';
import { getKanjiVgHex } from './kanjiLogic';

const remoteStrokeCache = new Map<string, string[]>();

/**
 * 漢字の書き順SVGパス（109x109座標系）を取得する。
 * 内蔵データを即時に返し、未収録字のみ KanjiVG CDN から補完する。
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
