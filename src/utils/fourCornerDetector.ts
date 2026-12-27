import { KanjiEntry, StrokePath } from '../types/kanji';
import { loadKanjiStrokePaths } from './kanjiVgLoader';

export interface Point2D {
  x: number;
  y: number;
}

export type CornerName = '左上' | '右上' | '左下' | '右下' | '付加';

export interface CornerFeatureDetail {
  corner: CornerName;
  digit: string;
  label: string;
}

export interface FourCornerDetectionResult {
  code: string;
  corners: CornerFeatureDetail[];
  source: 'catalog' | 'strokes' | 'canvas' | 'none';
  note: string;
}

export const FOUR_CORNER_DIGIT_LABELS: Record<string, string> = {
  '0': '頭',
  '1': '横',
  '2': '垂',
  '3': '点',
  '4': '叉',
  '5': '挿',
  '6': '方',
  '7': '角',
  '8': '八',
  '9': '小',
};

const SVG_CMD_RE = /([MmLlHhVvCcSsQqTtZz])|(-?\d*\.?\d+(?:e[-+]?\d+)?)/g;

/**
 * SVG path `d` 属性を折れ線（座標点列の配列）へ変換する
 */
export function parseSvgPathToPolylines(d: string, curveSamples = 8): Point2D[][] {
  const tokens = d.match(SVG_CMD_RE);
  if (!tokens) return [];

  const polylines: Point2D[][] = [];
  let current: Point2D[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';

  const readNum = (): number => parseFloat(tokens[i++] ?? '0');
  const isCmd = (tok?: string) => !!tok && /^[A-Za-z]$/.test(tok);

  const pushPoint = (x: number, y: number) => {
    if (current.length === 0) {
      current.push({ x, y });
    } else {
      const prev = current[current.length - 1];
      if (Math.hypot(x - prev.x, y - prev.y) > 0.05) {
        current.push({ x, y });
      }
    }
  };

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      i++;
      continue;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      if (current.length > 0) {
        polylines.push(current);
        current = [];
      }
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      pushPoint(x, y);
      cmd = isRel ? 'l' : 'L';
      lastCmd = 'M';
      continue;
    }

    if (upper === 'L') {
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      cx = x;
      cy = y;
      pushPoint(x, y);
      lastCmd = upper;
      continue;
    }

    if (upper === 'H') {
      const x = readNum() + (isRel ? cx : 0);
      cx = x;
      pushPoint(cx, cy);
      lastCmd = upper;
      continue;
    }

    if (upper === 'V') {
      const y = readNum() + (isRel ? cy : 0);
      cy = y;
      pushPoint(cx, cy);
      lastCmd = upper;
      continue;
    }

    if (upper === 'C') {
      const x1 = readNum() + (isRel ? cx : 0);
      const y1 = readNum() + (isRel ? cy : 0);
      const x2 = readNum() + (isRel ? cx : 0);
      const y2 = readNum() + (isRel ? cy : 0);
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      const x0 = cx;
      const y0 = cy;
      for (let s = 1; s <= curveSamples; s++) {
        const t = s / curveSamples;
        const mt = 1 - t;
        const px =
          mt * mt * mt * x0 +
          3 * mt * mt * t * x1 +
          3 * mt * t * t * x2 +
          t * t * t * x;
        const py =
          mt * mt * mt * y0 +
          3 * mt * mt * t * y1 +
          3 * mt * t * t * y2 +
          t * t * t * y;
        pushPoint(px, py);
      }
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x;
      cy = y;
      lastCmd = 'C';
      continue;
    }

    if (upper === 'S') {
      const x1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cx - lastCtrlX : cx;
      const y1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cy - lastCtrlY : cy;
      const x2 = readNum() + (isRel ? cx : 0);
      const y2 = readNum() + (isRel ? cy : 0);
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      const x0 = cx;
      const y0 = cy;
      for (let s = 1; s <= curveSamples; s++) {
        const t = s / curveSamples;
        const mt = 1 - t;
        const px =
          mt * mt * mt * x0 +
          3 * mt * mt * t * x1 +
          3 * mt * t * t * x2 +
          t * t * t * x;
        const py =
          mt * mt * mt * y0 +
          3 * mt * mt * t * y1 +
          3 * mt * t * t * y2 +
          t * t * t * y;
        pushPoint(px, py);
      }
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x;
      cy = y;
      lastCmd = 'S';
      continue;
    }

    if (upper === 'Q') {
      const x1 = readNum() + (isRel ? cx : 0);
      const y1 = readNum() + (isRel ? cy : 0);
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      const x0 = cx;
      const y0 = cy;
      for (let s = 1; s <= curveSamples; s++) {
        const t = s / curveSamples;
        const mt = 1 - t;
        const px = mt * mt * x0 + 2 * mt * t * x1 + t * t * x;
        const py = mt * mt * y0 + 2 * mt * t * y1 + t * t * y;
        pushPoint(px, py);
      }
      lastCtrlX = x1;
      lastCtrlY = y1;
      cx = x;
      cy = y;
      lastCmd = 'Q';
      continue;
    }

    if (upper === 'T') {
      const x1 = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cx - lastCtrlX : cx;
      const y1 = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cy - lastCtrlY : cy;
      const x = readNum() + (isRel ? cx : 0);
      const y = readNum() + (isRel ? cy : 0);
      const x0 = cx;
      const y0 = cy;
      for (let s = 1; s <= curveSamples; s++) {
        const t = s / curveSamples;
        const mt = 1 - t;
        const px = mt * mt * x0 + 2 * mt * t * x1 + t * t * x;
        const py = mt * mt * y0 + 2 * mt * t * y1 + t * t * y;
        pushPoint(px, py);
      }
      lastCtrlX = x1;
      lastCtrlY = y1;
      cx = x;
      cy = y;
      lastCmd = 'T';
      continue;
    }

    if (upper === 'Z') {
      pushPoint(sx, sy);
      cx = sx;
      cy = sy;
      lastCmd = 'Z';
      if (current.length > 0) {
        polylines.push(current);
        current = [];
      }
      cmd = '';
      continue;
    }

    // 未対応のコマンドは読み飛ばす
    i++;
  }

  if (current.length > 0) {
    polylines.push(current);
  }

  return polylines;
}

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dx: number;
  dy: number;
  len: number;
  strokeIndex: number;
}

function segmentsIntersect(a: Segment, b: Segment): boolean {
  if (a.strokeIndex === b.strokeIndex) return false;
  const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
  const rX = a.x2 - a.x1;
  const rY = a.y2 - a.y1;
  const sX = b.x2 - b.x1;
  const sY = b.y2 - b.y1;
  const denom = cross(rX, rY, sX, sY);
  if (Math.abs(denom) < 1e-4) return false;
  const qpX = b.x1 - a.x1;
  const qpY = b.y1 - a.y1;
  const t = cross(qpX, qpY, sX, sY) / denom;
  const u = cross(qpX, qpY, rX, rY) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function pointInBox(p: Point2D, minX: number, maxX: number, minY: number, maxY: number): boolean {
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}

function normalizePolylines(polylines: Point2D[][]): {
  strokes: Point2D[][];
  aspect: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const stroke of polylines) {
    for (const pt of stroke) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return { strokes: [], aspect: 1 };
  }

  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const aspect = w / h;

  // 極端に横長（一など）や縦長（川など）の文字はアスペクト比を軽く保つ
  const scaleX = aspect < 0.35 ? 40 / w : 100 / w;
  const scaleY = aspect > 3.0 ? 35 / h : 100 / h;
  const offsetX = aspect < 0.35 ? 30 : 0;
  const offsetY = aspect > 3.0 ? 32.5 : 0;

  const strokes = polylines.map((stroke) =>
    stroke.map((pt) => ({
      x: (pt.x - minX) * scaleX + offsetX,
      y: (pt.y - minY) * scaleY + offsetY,
    }))
  );

  return { strokes, aspect };
}

function classifyRegion(
  segments: Segment[],
  strokes: Point2D[][],
  box: { minX: number; maxX: number; minY: number; maxY: number },
  isTop: boolean
): string {
  const localSegs = segments.filter((s) => {
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    return (
      pointInBox({ x: s.x1, y: s.y1 }, box.minX, box.maxX, box.minY, box.maxY) ||
      pointInBox({ x: s.x2, y: s.y2 }, box.minX, box.maxX, box.minY, box.maxY) ||
      pointInBox({ x: mx, y: my }, box.minX, box.maxX, box.minY, box.maxY)
    );
  });

  if (localSegs.length === 0) {
    return '0';
  }

  let horizLen = 0;
  let vertLen = 0;
  let slashLen = 0; // 左下向き払い
  let backLen = 0; // 右下向き点・払い
  let totalLen = 0;

  const strokeIds = new Set<number>();
  for (const s of localSegs) {
    strokeIds.add(s.strokeIndex);
    totalLen += s.len;
    const adx = Math.abs(s.dx);
    const ady = Math.abs(s.dy);
    const ratio = Math.min(adx, ady) / Math.max(0.01, Math.max(adx, ady));

    if (adx > ady && ratio < 0.48) {
      horizLen += s.len;
    } else if (ady > adx && ratio < 0.48) {
      vertLen += s.len;
    } else {
      // 斜め方向（左上→右下が backLen、右上→左下が slashLen）
      if (s.dx * s.dy >= 0) {
        backLen += s.len;
      } else {
        slashLen += s.len;
      }
    }
  }

  // 交差判定（4: 叉 / 5: 挿）
  let intersections = 0;
  let horizCrossCount = 0;
  const crossedHorizSet = new Set<number>();
  for (let i = 0; i < localSegs.length; i++) {
    for (let j = i + 1; j < localSegs.length; j++) {
      const a = localSegs[i];
      const b = localSegs[j];
      if (!segmentsIntersect(a, b)) continue;
      intersections++;
      const aHoriz = Math.abs(a.dx) > Math.abs(a.dy) * 1.6;
      const bHoriz = Math.abs(b.dx) > Math.abs(b.dy) * 1.6;
      if (aHoriz) crossedHorizSet.add(a.strokeIndex);
      if (bHoriz) crossedHorizSet.add(b.strokeIndex);
    }
  }
  horizCrossCount = crossedHorizSet.size;

  if (horizCrossCount >= 2 && vertLen > horizLen * 0.25) {
    return '5'; // 挿（縦画が複数の横画を貫く）
  }
  if (intersections >= 1 && strokeIds.size >= 2 && totalLen > 24) {
    return '4'; // 叉（線同士が交差）
  }

  // 折れ角・方形の判定（6: 方 / 7: 角）
  let sharpCorners = 0;
  for (const id of strokeIds) {
    const pts = strokes[id];
    if (!pts || pts.length < 3) continue;
    for (let k = 1; k < pts.length - 1; k++) {
      if (!pointInBox(pts[k], box.minX, box.maxX, box.minY, box.maxY)) continue;
      const v1x = pts[k].x - pts[k - 1].x;
      const v1y = pts[k].y - pts[k - 1].y;
      const v2x = pts[k + 1].x - pts[k].x;
      const v2y = pts[k + 1].y - pts[k].y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 3 || l2 < 3) continue;
      const cosA = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (cosA < 0.35 && cosA > -0.65) {
        sharpCorners++;
      }
    }
  }

  const hasHoriz = horizLen > totalLen * 0.22;
  const hasVert = vertLen > totalLen * 0.22;
  if (sharpCorners >= 2 && strokeIds.size >= 2 && hasHoriz && hasVert) {
    return '6'; // 方（囲み・角が複数）
  }
  if (hasHoriz && hasVert && strokeIds.size <= 3 && totalLen > 20) {
    // 折れ角または L 字
    return '7'; // 角
  }

  // 頭（0: 点の上に横画がある形）
  if (isTop && backLen > 0 && horizLen > 12 && strokeIds.size >= 2) {
    const shortStrokes = Array.from(strokeIds).filter((id) => {
      const pts = strokes[id];
      if (!pts || pts.length < 2) return true;
      let len = 0;
      for (let k = 1; k < pts.length; k++) {
        len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
      }
      return len < 26;
    });
    if (shortStrokes.length > 0 && horizLen >= vertLen) {
      return '0';
    }
  }

  // 八（8）と小（9）
  if (slashLen > totalLen * 0.2 && backLen > totalLen * 0.2) {
    if (vertLen > totalLen * 0.15) return '9'; // 小
    return '8'; // 八
  }

  // 単独・優勢方向
  if (horizLen >= vertLen && horizLen >= slashLen && horizLen >= backLen) {
    return '1'; // 横
  }
  if (vertLen >= horizLen && vertLen >= slashLen && vertLen >= backLen) {
    return '2'; // 垂
  }
  if (slashLen > backLen) {
    return '2'; // 左払いも 2（垂）
  }
  if (backLen > 0) {
    return '3'; // 点・右払い
  }

  return '1';
}

/**
 * 筆画座標（折れ線群）から四角号碼（5桁）を幾何学的に算出する
 */
export function computeFourCornerFromStrokes(
  rawPolylines: Point2D[][],
  source: 'strokes' | 'canvas' = 'strokes'
): FourCornerDetectionResult {
  const valid = rawPolylines.filter((p) => p.length > 0);
  if (valid.length === 0) {
    return {
      code: '',
      corners: [],
      source: 'none',
      note: '筆画が検出できませんでした。',
    };
  }

  const { strokes, aspect } = normalizePolylines(valid);
  const segments: Segment[] = [];

  strokes.forEach((stroke, strokeIndex) => {
    if (stroke.length === 1) {
      const p = stroke[0];
      segments.push({
        x1: p.x,
        y1: p.y,
        x2: p.x + 2,
        y2: p.y + 2,
        dx: 2,
        dy: 2,
        len: 2.8,
        strokeIndex,
      });
      return;
    }
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1];
      const b = stroke[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.2) continue;
      segments.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        dx: b.x - a.x,
        dy: b.y - a.y,
        len,
        strokeIndex,
      });
    }
  });

  // 極端に横長の1本画（一など）は四角号碼規則どおり 10000
  if (strokes.length === 1 && aspect > 3.0) {
    const code = '10000';
    return {
      code,
      corners: makeCornerDetails(code),
      source,
      note: '筆形から自動算出した目安です。',
    };
  }

  const d1 = classifyRegion(segments, strokes, { minX: 0, maxX: 52, minY: 0, maxY: 48 }, true);
  const d2 = classifyRegion(segments, strokes, { minX: 48, maxX: 100, minY: 0, maxY: 48 }, true);
  const d3 = classifyRegion(segments, strokes, { minX: 0, maxX: 52, minY: 52, maxY: 100 }, false);
  const d4 = classifyRegion(segments, strokes, { minX: 48, maxX: 100, minY: 52, maxY: 100 }, false);
  const d5 = classifyRegion(segments, strokes, { minX: 25, maxX: 75, minY: 22, maxY: 66 }, false);

  const code = `${d1}${d2}${d3}${d4}${d5}`;
  return {
    code,
    corners: makeCornerDetails(code),
    source,
    note: '筆形から自動算出した目安です。辞書の番号と異なる場合があります。',
  };
}

/**
 * KanjiCanvas の StrokePath 配列から四角号碼を検出する
 */
export function computeFourCornerFromCanvasStrokes(
  strokePaths: StrokePath[]
): FourCornerDetectionResult {
  const polylines: Point2D[][] = strokePaths.map((stroke) =>
    stroke.map((pt) => ({ x: pt.x, y: pt.y }))
  );
  return computeFourCornerFromStrokes(polylines, 'canvas');
}

function makeCornerDetails(code: string): CornerFeatureDetail[] {
  const names: CornerName[] = ['左上', '右上', '左下', '右下', '付加'];
  return names.map((corner, idx) => {
    const digit = code[idx] ?? '0';
    return {
      corner,
      digit,
      label: FOUR_CORNER_DIGIT_LABELS[digit] ?? '未定',
    };
  });
}

/**
 * 漢字1文字の四角号碼をサイト内で検出する。
 * 収録済み語彙に辞書値があればそれを返し、未収録字は筆画（SVG）から幾何学的に算出する。
 */
export async function detectFourCornerForKanji(
  char: string,
  catalogEntries: KanjiEntry[] = []
): Promise<FourCornerDetectionResult> {
  const ch = char.trim().charAt(0);
  if (!ch) {
    return {
      code: '',
      corners: [],
      source: 'none',
      note: '漢字を1文字入力してください。',
    };
  }

  const matched = catalogEntries.find(
    (e) => Array.from(e.word)[0] === ch && /^[0-9]{5}$/.test(e.fourCorner)
  );
  if (matched) {
    return {
      code: matched.fourCorner,
      corners: makeCornerDetails(matched.fourCorner),
      source: 'catalog',
      note: `収録語彙「${matched.word}」の登録値を表示しています。`,
    };
  }

  const { paths } = await loadKanjiStrokePaths(ch);
  if (paths.length === 0) {
    return {
      code: '',
      corners: [],
      source: 'none',
      note: `「${ch}」の筆画データが見つかりませんでした。書いて検索から検出するか、直接入力してください。`,
    };
  }

  const polylines = paths.flatMap((d) => parseSvgPathToPolylines(d));
  return computeFourCornerFromStrokes(polylines, 'strokes');
}
