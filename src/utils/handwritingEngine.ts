import { LearnedSample, RecognitionCandidate } from '../types/kanji';
import { computeCosineSimilarity, fuseRecognitionCandidates } from './kanjiLogic';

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

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const alpha = data[idx + 3];
      const luminance = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      // Transparent background canvas (drawn strokes have alpha > 40) OR white background with dark ink
      const isInk = alpha > 40 && luminance < 220;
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

  // Render cropped normalized square to offscreen 16x16 canvas
  const off = document.createElement('canvas');
  off.width = GRID_SIZE;
  off.height = GRID_SIZE;
  const offCtx = off.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return empty;

  offCtx.clearRect(0, 0, GRID_SIZE, GRID_SIZE);
  offCtx.imageSmoothingEnabled = true;
  offCtx.drawImage(canvas, offsetX, offsetY, cropSide, cropSide, 0, 0, GRID_SIZE, GRID_SIZE);

  const small = offCtx.getImageData(0, 0, GRID_SIZE, GRID_SIZE).data;
  const grid: number[] = [];
  let sumWeight = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const i = (y * GRID_SIZE + x) * 4;
      const a = small[i + 3] / 255;
      const lum = (0.299 * small[i] + 0.587 * small[i + 1] + 0.114 * small[i + 2]) / 255;
      const weight = a * (1 - lum * 0.85);
      grid.push(Number(weight.toFixed(4)));
      sumWeight += weight;
      sumX += weight * (x / (GRID_SIZE - 1));
      sumY += weight * (y / (GRID_SIZE - 1));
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
 * Tesseract.js 用に白背景・黒インク・余白付き画像へ整える
 */
function prepareOcrImage(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = 256;
  out.height = 256;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);

  // Draw source centered with clean padding
  ctx.drawImage(sourceCanvas, 20, 20, out.width - 40, out.height - 40);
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

  const candidates = fuseRecognitionCandidates({
    ocrChars,
    queryGrid: features.grid,
    queryStrokeCount: strokeCount,
    learnedSamples,
    templateScores,
  });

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
