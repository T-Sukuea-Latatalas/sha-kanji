import {
  CHAR_METADATA_MAP,
  getRadicalInfo,
} from '../data/charMetadata';
import {
  computeFourCornerFromStrokes,
  parseSvgPathToPolylines,
} from './fourCornerDetector';
import { getKanjiVgHex, getUnicodeHex } from './kanjiLogic';

export interface AutoCharMetadata {
  char: string;
  radical: string;
  radicalName: string;
  radicalStrokes: number;
  strokes: number;
  fourCorner: string;
  unicode: string;
  source: 'builtin' | 'auto' | 'none';
}

export interface ParsedKanjiVgMeta {
  radical: string;
  strokeCount: number;
  paths: string[];
}

const CHAR_META_CACHE_KEY = 'sha_char_meta_cache_v1';
const memoryCache = new Map<string, AutoCharMetadata>();
const inFlightMap = new Map<string, Promise<AutoCharMetadata>>();
let storageLoaded = false;

/**
 * Pure regex parser for KanjiVG SVG files (works in both browser and Node.js).
 * Extracts the radical character (`general` -> `tradit` -> `nelson`) and all stroke `d` paths.
 */
export function parseKanjiVgMetadata(svgText: string): ParsedKanjiVgMeta | null {
  if (!svgText || !svgText.includes('<svg')) return null;

  const extractRadicalByKind = (kind: string): string => {
    const gTagRe = /<g\b([^>]*)>/g;
    let m: RegExpExecArray | null;
    while ((m = gTagRe.exec(svgText)) !== null) {
      const attrs = m[1];
      if (!new RegExp(`kvg:radical="${kind}"`).test(attrs)) continue;
      const elMatch = attrs.match(/kvg:element="([^"]+)"/);
      if (elMatch?.[1]) return elMatch[1];
      const origMatch = attrs.match(/kvg:original="([^"]+)"/);
      if (origMatch?.[1]) return origMatch[1];
    }
    return '';
  };

  const rawRadical =
    extractRadicalByKind('general') ||
    extractRadicalByKind('tradit') ||
    extractRadicalByKind('nelson');

  const radicalInfo = getRadicalInfo(rawRadical);

  const paths: string[] = [];
  const pathTagRe = /<path\b([^>]*)>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pathTagRe.exec(svgText)) !== null) {
    const dMatch = pm[1].match(/\bd="([^"]+)"/);
    if (dMatch?.[1]) {
      paths.push(dMatch[1]);
    }
  }

  if (!radicalInfo.radical && paths.length === 0) return null;

  return {
    radical: radicalInfo.radical,
    strokeCount: paths.length,
    paths,
  };
}

function loadStorageCacheOnce(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(CHAR_META_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        if (!v || typeof v !== 'object') return;
        const item = v as Partial<AutoCharMetadata>;
        if (typeof item.char === 'string' && (item.radical || item.strokes || item.fourCorner)) {
          const radInfo = getRadicalInfo(item.radical ?? '');
          memoryCache.set(k, {
            char: item.char,
            radical: radInfo.radical,
            radicalName: radInfo.name || item.radicalName || '',
            radicalStrokes: radInfo.strokes || item.radicalStrokes || 0,
            strokes: typeof item.strokes === 'number' ? item.strokes : 0,
            fourCorner: typeof item.fourCorner === 'string' ? item.fourCorner : '',
            unicode: typeof item.unicode === 'string' ? item.unicode : getUnicodeHex(item.char),
            source: 'auto',
          });
        }
      });
    }
  } catch {
    // ignore storage errors
  }
}

function saveToStorageCache(char: string, meta: AutoCharMetadata): void {
  memoryCache.set(char, meta);
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, AutoCharMetadata> = {};
    let count = 0;
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
      count += 1;
      if (count >= 600) break;
    }
    window.localStorage.setItem(CHAR_META_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function isKanjiChar(ch: string): boolean {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return false;
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0x3400 && cp <= 0x4dbf) || // Extension A
    (cp >= 0x20000 && cp <= 0x2a6df) || // Extension B
    (cp >= 0xf900 && cp <= 0xfaff) // Compatibility Ideographs
  );
}

/**
 * Synchronous lookup from built-in table or in-memory/localStorage cache.
 */
export function getCachedAutoCharMetadata(char: string): AutoCharMetadata | null {
  const ch = Array.from(char.trim())[0] ?? '';
  if (!ch) return null;

  const builtIn = CHAR_METADATA_MAP[ch];
  if (builtIn) {
    const radInfo = getRadicalInfo(builtIn.radical);
    return {
      char: ch,
      radical: radInfo.radical,
      radicalName: builtIn.radicalName || radInfo.name,
      radicalStrokes: radInfo.strokes,
      strokes: builtIn.strokes,
      fourCorner: builtIn.fourCorner,
      unicode: getUnicodeHex(ch),
      source: 'builtin',
    };
  }

  loadStorageCacheOnce();
  return memoryCache.get(ch) ?? null;
}

/**
 * Auto-detect radical (name & strokes), total stroke count, and Four-Corner code
 * for any kanji using free CORS-enabled KanjiVG SVG + kanjiapi.dev.
 */
export async function resolveAutoCharMetadata(char: string): Promise<AutoCharMetadata> {
  const ch = Array.from(char.trim())[0] ?? '';
  const unicode = getUnicodeHex(ch);
  const empty: AutoCharMetadata = {
    char: ch,
    radical: '',
    radicalName: '',
    radicalStrokes: 0,
    strokes: 0,
    fourCorner: '',
    unicode,
    source: 'none',
  };

  if (!ch || !isKanjiChar(ch)) {
    return empty;
  }

  const cached = getCachedAutoCharMetadata(ch);
  if (cached) return cached;

  if (inFlightMap.has(ch)) {
    return inFlightMap.get(ch)!;
  }

  const promise = (async (): Promise<AutoCharMetadata> => {
    try {
      const hex = getKanjiVgHex(ch);
      const [vgSettled, apiSettled] = await Promise.allSettled([
        fetch(`https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@master/kanji/${hex}.svg`).then(
          async (res) => (res.ok ? res.text() : '')
        ),
        fetch(`https://kanjiapi.dev/v1/kanji/${encodeURIComponent(ch)}`).then(async (res) =>
          res.ok ? res.json() : null
        ),
      ]);

      const svgText = vgSettled.status === 'fulfilled' ? vgSettled.value : '';
      const apiData =
        apiSettled.status === 'fulfilled'
          ? (apiSettled.value as { stroke_count?: number } | null)
          : null;

      const parsedVg = svgText ? parseKanjiVgMetadata(svgText) : null;
      const radInfo = getRadicalInfo(parsedVg?.radical ?? '');

      const apiStrokes =
        typeof apiData?.stroke_count === 'number' && apiData.stroke_count > 0
          ? apiData.stroke_count
          : 0;
      const strokes = apiStrokes || parsedVg?.strokeCount || 0;

      let fourCorner = '';
      if (parsedVg && parsedVg.paths.length > 0) {
        const polylines = parsedVg.paths.flatMap((d) => parseSvgPathToPolylines(d));
        const fc = computeFourCornerFromStrokes(polylines, 'strokes');
        if (/^[0-9]{5}$/.test(fc.code)) {
          fourCorner = fc.code;
        }
      }

      if (!radInfo.radical && strokes === 0 && !fourCorner) {
        return empty;
      }

      const result: AutoCharMetadata = {
        char: ch,
        radical: radInfo.radical,
        radicalName: radInfo.name,
        radicalStrokes: radInfo.strokes,
        strokes,
        fourCorner,
        unicode,
        source: 'auto',
      };
      saveToStorageCache(ch, result);
      return result;
    } catch {
      return empty;
    } finally {
      inFlightMap.delete(ch);
    }
  })();

  inFlightMap.set(ch, promise);
  return promise;
}

/**
 * Resolve metadata for multiple unique kanji characters with bounded concurrency.
 */
export async function resolveAutoCharMetadataBatch(
  chars: string[],
  concurrency: number = 6
): Promise<Record<string, AutoCharMetadata>> {
  const unique = Array.from(
    new Set(chars.map((c) => Array.from(c.trim())[0] ?? '').filter((c) => isKanjiChar(c)))
  );
  const out: Record<string, AutoCharMetadata> = {};
  if (unique.length === 0) return out;

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, unique.length));

  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < unique.length) {
      const idx = cursor++;
      const ch = unique[idx];
      const meta = await resolveAutoCharMetadata(ch);
      if (meta.source !== 'none') {
        out[ch] = meta;
      }
    }
  });

  await Promise.all(workers);
  return out;
}
