import { LearnedSample, RecognitionCandidate } from '../types/kanji';
import {
  computeCosineSimilarity,
  computeSimilarityPercent,
  fuseRecognitionCandidates,
  sortCandidatesBySimilarity,
} from './kanjiLogic';

const LEARNED_STORAGE_KEY = 'sha_kanji_learned_samples_v1';
const GRID_SIZE = 16;

// Lazy Tesseract worker reference
let tesseractWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;
let lastProgressCallback: ((status: string, progress: number) => void) | null = null;

export function loadLearnedSamples(): LearnedSample[] {
  try {
    const raw = window.localStorage.getItem(LEARNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LearnedSample =>
        item &&
        typeof item.kanji === 'string' &&
        Array.isArray(item.grid) &&
        item.grid.length === GRID_SIZE * GRID_SIZE
    );
  } catch {
    return [];
  }
}

export function saveLearnedSamples(samples: LearnedSample[]): void {
  try {
    // Keep up to 240 most recent samples to stay comfortably inside localStorage quota
    const trimmed = samples.slice(-240);
    window.localStorage.setItem(LEARNED_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearLearnedSamples(): void {
  try {
    window.localStorage.removeItem(LEARNED_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface CanvasFeatures {
  grid: number[];
  aspectRatio: number;
  centroidX: number;
  centroidY: number;
  inkPixels: number;
}

/**
 * HTML5 Canvas の描画領域から外接矩形を自動切り出しし、
 * 16x16 の正規化密度特徴ベクトルを抽出する。
 */
export function extractCanvasFeatures(canvas: HTMLCanvasElement): CanvasFeatures {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const empty: CanvasFeatures = {
    grid: new Array(GRID_SIZE * GRID_SIZE).fill(0),
    aspectRatio: 1,
    centroidX: 0.5,
    centroidY: 0.5,
    inkPixels: 0,
  };
  if (!ctx) return empty;

  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let inkPixels = 0;

  // Detect whether the canvas is a transparent drawing layer (like KanjiCanvas)
  // so light-colored ink in dark mode is recognized identically to dark ink.
  let hasTransparency = false;
  const cornerIdx = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  for (const ci of cornerIdx) {
    if (data[ci + 3] < 245) {
      hasTransparency = true;
      break;
    }
  }
  if (!hasTransparency) {
    for (let i = 3; i < data.length; i += 64) {
      if (data[i] < 245) {
        hasTransparency = true;
        break;
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const alpha = data[idx + 3];
      const luminance = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const isInk = hasTransparency ? alpha > 40 : alpha > 40 && luminance < 220;
      if (isInk) {
        inkPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (inkPixels === 0 || maxX < minX || maxY < minY) {
    return empty;
  }

  const boxW = Math.max(1, maxX - minX + 1);
  const boxH = Math.max(1, maxY - minY + 1);
  const side = Math.max(boxW, boxH);
  const pad = Math.round(side * 0.1);
  const cropSide = side + pad * 2;
  const offsetX = minX - Math.floor((cropSide - boxW) / 2);
  const offsetY = minY - Math.floor((cropSide - boxH) / 2);

  // Build the 16x16 density grid directly from ImageData (exact box-pooling) so thin
  // strokes and out-of-bounds padded crops never disappear under Canvas2D drawImage downscaling.
  const rawGrid = new Array(GRID_SIZE * GRID_SIZE).fill(0);
  let sumWeight = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = minY; y <= maxY; y++) {
    const rowOff = y * width * 4;
    const ny = (y - offsetY) / cropSide;
    const gy = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(ny * GRID_SIZE)));
    for (let x = minX; x <= maxX; x++) {
      const idx = rowOff + x * 4;
      const alpha = data[idx + 3];
      const luminance = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const isInk = hasTransparency ? alpha > 40 : alpha > 40 && luminance < 220;
      if (!isInk) continue;

      const weight = hasTransparency ? alpha / 255 : (alpha / 255) * (1 - (luminance / 255) * 0.85);
      const nx = (x - offsetX) / cropSide;
      const gx = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(nx * GRID_SIZE)));
      rawGrid[gy * GRID_SIZE + gx] += weight;
      sumWeight += weight;
      sumX += weight * nx;
      sumY += weight * ny;
    }
  }

  // Gentle 3x3 smoothing tolerates natural 1-cell position jitter between hand strokes and textbook fonts
  const grid = new Array(GRID_SIZE * GRID_SIZE).fill(0);
  const cellArea = Math.max(1, (cropSide / GRID_SIZE) ** 2);
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      let acc = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= GRID_SIZE) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= GRID_SIZE) continue;
          const k = dx === 0 && dy === 0 ? 1 : dx === 0 || dy === 0 ? 0.35 : 0.15;
          acc += rawGrid[yy * GRID_SIZE + xx] * k;
        }
      }
      grid[y * GRID_SIZE + x] = Number((acc / cellArea).toFixed(4));
    }
  }

  return {
    grid,
    aspectRatio: Number((boxW / boxH).toFixed(3)),
    centroidX: sumWeight > 0 ? Number((sumX / sumWeight).toFixed(3)) : 0.5,
    centroidY: sumWeight > 0 ? Number((sumY / sumWeight).toFixed(3)) : 0.5,
    inkPixels,
  };
}

// Cache template grids for kanji characters so comparison is instant
const templateGridCache = new Map<string, number[]>();

export function getKanjiTemplateGrid(kanji: string): number[] {
  const cached = templateGridCache.get(kanji);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Array(GRID_SIZE * GRID_SIZE).fill(0);

  ctx.clearRect(0, 0, 96, 96);
  ctx.fillStyle = '#181B1F';
  ctx.font = '600 76px "UD Digi Kyokasho N-R", "YuKyokasho", "Klee One", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(kanji, 48, 50);

  const feats = extractCanvasFeatures(canvas);
  templateGridCache.set(kanji, feats.grid);
  return feats.grid;
}

/**
 * Tesseract.js 用に白背景・黒インク・余白付き画像へ整える（ダークモードの白インクも黒へ変換）
 */
function prepareOcrImage(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const mask = document.createElement('canvas');
  mask.width = sourceCanvas.width;
  mask.height = sourceCanvas.height;
  const maskCtx = mask.getContext('2d');
  if (maskCtx) {
    maskCtx.drawImage(sourceCanvas, 0, 0);
    maskCtx.globalCompositeOperation = 'source-in';
    maskCtx.fillStyle = '#181B1F';
    maskCtx.fillRect(0, 0, mask.width, mask.height);
    maskCtx.globalCompositeOperation = 'source-over';
  }

  const out = document.createElement('canvas');
  out.width = 256;
  out.height = 256;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(maskCtx ? mask : sourceCanvas, 20, 20, out.width - 40, out.height - 40);
  return out;
}

async function getTesseractWorker(
  onProgress?: (status: string, progress: number) => void
): Promise<import('tesseract.js').Worker> {
  lastProgressCallback = onProgress ?? null;
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = (async () => {
      const { createWorker, PSM } = await import('tesseract.js');
      const worker = await createWorker('jpn', 1, {
        logger: (m: { status: string; progress: number }) => {
          if (lastProgressCallback) {
            const labelMap: Record<string, string> = {
              'loading tesseract core': '認識核を読み込み中…',
              'initializing tesseract': '認識準備中…',
              'loading language traineddata': '日本語字形データを読み込み中…',
              'initializing api': '認識機能を初期化中…',
              'recognizing text': '文字を読み取り中…',
            };
            lastProgressCallback(labelMap[m.status] ?? '解析中…', m.progress ?? 0);
          }
        },
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_CHAR,
      });
      return worker;
    })();
  }
  return tesseractWorkerPromise;
}

export interface RecognitionResult {
  candidates: RecognitionCandidate[];
  ocrUsed: boolean;
  ocrRawText: string;
  notice?: string;
  features: CanvasFeatures;
}

/**
 * Tesseract.js OCR・基準字形照合・自己学習サンプル照合を組み合わせて手書き漢字を認識する
 */
export async function recognizeHandwriting(params: {
  canvas: HTMLCanvasElement;
  strokeCount: number;
  knownKanjiList: string[];
  learnedSamples: LearnedSample[];
  useTesseract?: boolean;
  onProgress?: (status: string, progress: number) => void;
}): Promise<RecognitionResult> {
  const {
    canvas,
    strokeCount,
    knownKanjiList,
    learnedSamples,
    useTesseract = true,
    onProgress,
  } = params;

  const features = extractCanvasFeatures(canvas);
  if (features.inkPixels === 0) {
    return {
      candidates: [],
      ocrUsed: false,
      ocrRawText: '',
      notice: 'まずは升目に文字を書いてから判定してください。',
      features,
    };
  }

  // 1. Local template matching against all known kanji
  const templateScores = knownKanjiList.map((kanji) => ({
    kanji,
    score: computeCosineSimilarity(features.grid, getKanjiTemplateGrid(kanji)),
  }));

  // 2. Tesseract.js recognition (single character mode, Japanese)
  let ocrChars: string[] = [];
  let ocrRawText = '';
  let ocrUsed = false;
  let notice: string | undefined;

  if (useTesseract) {
    try {
      const prepared = prepareOcrImage(canvas);
      const worker = await getTesseractWorker(onProgress);
      const result = await worker.recognize(prepared);
      ocrRawText = (result.data.text ?? '').trim();
      ocrUsed = true;

      // Extract unique kanji / kana characters from OCR result
      const chars = Array.from(ocrRawText.replace(/[\s\r\n、。,.]/g, ''));
      ocrChars = Array.from(new Set(chars));
    } catch {
      notice =
        '外部の字形データに接続できなかったため、手元の字形照合と学習済み記録で判定しました。';
    }
  }

  // 1. Ensure OCR-proposed characters also have real shape similarity computed
  const knownSet = new Set(knownKanjiList);
  const extendedTemplateScores = [...templateScores];
  for (const ch of ocrChars) {
    if (ch && !knownSet.has(ch)) {
      knownSet.add(ch);
      extendedTemplateScores.push({
        kanji: ch,
        score: computeCosineSimilarity(features.grid, getKanjiTemplateGrid(ch)),
      });
    }
  }

  const rawCandidates = fuseRecognitionCandidates({
    ocrChars,
    queryGrid: features.grid,
    queryStrokeCount: strokeCount,
    learnedSamples,
    templateScores: extendedTemplateScores,
  });

  // Compute honest 0-100% shape closeness against the recognized character's
  // textbook template and any user-learned samples for that same character.
  // Down-rank OCR guesses whose visual shape barely matches the ink (< 25%).
  const candidates: RecognitionCandidate[] = sortCandidatesBySimilarity(
    rawCandidates.map((cand) => {
      const templatePct = computeSimilarityPercent(
        features.grid,
        getKanjiTemplateGrid(cand.kanji)
      );
      let bestLearnedPct = 0;
      for (const sample of learnedSamples) {
        if (sample.kanji === cand.kanji) {
          const pct = computeSimilarityPercent(features.grid, sample.grid);
          if (pct > bestLearnedPct) bestLearnedPct = pct;
        }
      }
      const similarityPercent = Math.max(templatePct, bestLearnedPct);
      const shapeFactor = similarityPercent < 25 ? 0.25 : similarityPercent < 35 ? 0.6 : 1;
      return {
        ...cand,
        score: Number((cand.score * shapeFactor).toFixed(4)),
        similarityPercent,
      };
    })
  );

  return {
    candidates,
    ocrUsed,
    ocrRawText,
    notice,
    features,
  };
}

/**
 * 利用者が確認・修正した文字を学習記録に追加して永続化する
 */
export function recordLearnedSample(params: {
  kanji: string;
  features: CanvasFeatures;
  strokeCount: number;
  currentSamples: LearnedSample[];
}): LearnedSample[] {
  const { kanji, features, strokeCount, currentSamples } = params;
  const clean = kanji.trim();
  if (!clean || features.inkPixels === 0) return currentSamples;

  const newSample: LearnedSample = {
    id: `learned-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kanji: clean[0],
    grid: features.grid,
    strokeCount,
    aspectRatio: features.aspectRatio,
    centroidX: features.centroidX,
    centroidY: features.centroidY,
    createdAt: Date.now(),
  };

  const next = [...currentSamples, newSample];
  saveLearnedSamples(next);
  return next;
}
