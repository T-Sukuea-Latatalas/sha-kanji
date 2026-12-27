import { hiraganaToKatakana, splitWordChars } from './kanjiLogic';

export interface KanjiApiVariant {
  written: string;
  pronounced: string;
  priorities?: string[];
}

interface KanjiApiWordEntry {
  variants?: KanjiApiVariant[];
}

const READING_CACHE_KEY = 'sha_word_katakana_cache_v1';
const memoryCache = new Map<string, string>();
const inFlightWords = new Map<string, Promise<KanjiApiVariant[]>>();
const charVariantsCache = new Map<string, KanjiApiVariant[]>();
let storageLoaded = false;

/**
 * Instant offline readings for common words (including all attached spreadsheet terms).
 * Context-sensitive single-kanji verbs are matched cleanly via kanjiapi.dev when available.
 */
export const BUILTIN_WORD_READINGS: Record<string, string> = {
  // User's attached 4-column sample words
  示唆: 'シサ',
  頻繁: 'ヒンパン',
  破綻: 'ハタン',
  浸透: 'シントウ',
  徹底: 'テッテイ',
  放棄: 'ホウキ',
  提唱: 'テイショウ',
  過剰: 'カジョウ',
  輪郭: 'リンカク',
  膨大: 'ボウダイ',
  // Built-in catalog words
  写実: 'シャジツ',
  永遠: 'エイエン',
  山川: 'サンセン',
  登山: 'トザン',
  水源: 'スイゲン',
  核心: 'カクシン',
  宣言: 'センゲン',
  意欲: 'イヨク',
  思索: 'シサク',
  文章: 'ブンショウ',
  学問: 'ガクモン',
  知恵: 'チエ',
  書写: 'ショシャ',
  発見: 'ハッケン',
  明確: 'メイカク',
  人格: 'ジンカク',
  日常: 'ニチジョウ',
  本質: 'ホンシツ',
  道具: 'ドウグ',
  道路: 'ドウロ',
  公正: 'コウセイ',
  時間: 'ジカン',
  交流: 'コウリュウ',
  生活: 'セイカツ',
  協力: 'キョウリョク',
};

// Godan verb dictionary ending -> allowed conjugated first kana characters
const GODAN_CONJUGATIONS: Record<string, string> = {
  う: 'わいおえっ',
  く: 'かきけこい',
  ぐ: 'がぎげごい',
  す: 'さしせそ',
  つ: 'たちてとっ',
  ぬ: 'なにねのん',
  ぶ: 'ばびべぼん',
  む: 'まみめもん',
  る: 'らりれろっ',
};

// Ichidan / adjective endings allowed after a single kanji stem
const OTHER_CONJUGATIONS: Record<string, string[]> = {
  い: ['く', 'かっ', 'け', 'さ', 'み', 'い'],
  る: ['れ', 'ら', 'た', 'て', 'な', 'ま', 'よ', 'ろ', 'る'],
};

function isKanaChar(ch: string): boolean {
  return /[\u3040-\u309F\u30A0-\u30FF]/.test(ch);
}

/**
 * Extract immediately following hiragana/katakana right after `word` in `example`.
 */
export function extractFollowingKana(example: string, word: string): string {
  const target = word.trim();
  if (!target || !example) return '';
  const idx = example.indexOf(target);
  if (idx < 0) return '';
  const after = example.slice(idx + target.length);
  let out = '';
  for (const ch of after) {
    if (isKanaChar(ch)) {
      out += ch;
    } else {
      break;
    }
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * Pure matching logic choosing the best katakana reading from kanjiapi.dev variants.
 * Prefers exact written match, then okurigana-matched stem (e.g. 覆 + われて -> 覆う -> オオ).
 */
export function matchWordReadingFromVariants(
  word: string,
  variants: KanjiApiVariant[],
  followingKana: string = ''
): string | null {
  const cleanWord = word.trim();
  if (!cleanWord || variants.length === 0) return null;

  const priorityScore = (v: KanjiApiVariant): number => {
    const p = v.priorities ?? [];
    let score = 0;
    if (p.includes('ichi1') || p.includes('news1')) score += 100;
    if (p.includes('ichi2') || p.includes('news2')) score += 50;
    if (p.length > 0) score += 20;
    return score;
  };

  // 1. For multi-character words (2+ chars), exact written match wins immediately
  if (splitWordChars(cleanWord).length >= 2) {
    const exact = variants
      .filter((v) => v.written === cleanWord && v.pronounced)
      .sort((a, b) => priorityScore(b) - priorityScore(a));
    if (exact.length > 0) {
      return hiraganaToKatakana(exact[0].pronounced);
    }
  }

  // 2. Okurigana-aware stem match for single kanji (or inflected words followed by kana)
  if (followingKana.length > 0) {
    const candidates: Array<{ stem: string; score: number }> = [];

    for (const v of variants) {
      if (!v.written || !v.pronounced || !v.written.startsWith(cleanWord)) continue;
      if (v.written.length <= cleanWord.length) continue;

      const suffix = v.written.slice(cleanWord.length);
      // Only handle pure-kana okurigana suffixes
      if (!Array.from(suffix).every(isKanaChar)) continue;
      if (!v.pronounced.endsWith(suffix)) continue;

      const stem = v.pronounced.slice(0, v.pronounced.length - suffix.length);
      if (!stem) continue;

      // Exact prefix match (e.g. 絡 + む === 絡む)
      if (followingKana.startsWith(suffix)) {
        candidates.push({
          stem,
          score: 300 + suffix.length * 10 + priorityScore(v),
        });
        continue;
      }

      // Godan / ichidan / i-adjective inflection match (e.g. 覆 + われ matches 覆う)
      if (suffix.length === 1) {
        const nextKana = followingKana[0];
        const godan = GODAN_CONJUGATIONS[suffix];
        const other = OTHER_CONJUGATIONS[suffix];
        if ((godan && godan.includes(nextKana)) || (other && other.includes(nextKana))) {
          candidates.push({
            stem,
            score: 200 + priorityScore(v),
          });
        }
      } else if (followingKana[0] === suffix[0]) {
        candidates.push({
          stem,
          score: 180 + priorityScore(v),
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      return hiraganaToKatakana(candidates[0].stem);
    }
  }

  // 3. Exact written match fallback (for single-char nouns like 輪, 道, 心, etc.)
  const exactAny = variants
    .filter((v) => v.written === cleanWord && v.pronounced)
    .sort((a, b) => priorityScore(b) - priorityScore(a));
  if (exactAny.length > 0) {
    return hiraganaToKatakana(exactAny[0].pronounced);
  }

  return null;
}

function loadStorageCacheOnce(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(READING_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        if (typeof v === 'string' && v.trim()) {
          memoryCache.set(k, v);
        }
      });
    }
  } catch {
    // ignore storage errors
  }
}

function saveToCache(cacheKey: string, katakana: string): void {
  memoryCache.set(cacheKey, katakana);
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, string> = {};
    let count = 0;
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
      count += 1;
      if (count >= 600) break;
    }
    window.localStorage.setItem(READING_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function buildCacheKey(word: string, followingKana: string): string {
  return splitWordChars(word).length === 1 && followingKana
    ? `${word}|${followingKana[0]}`
    : word;
}

export function getCachedWordKatakana(
  word: string,
  example: string = '',
  explicitReading: string = ''
): string | null {
  const cleanWord = word.trim();
  if (!cleanWord) return null;
  if (explicitReading.trim()) {
    return hiraganaToKatakana(explicitReading.trim());
  }

  loadStorageCacheOnce();
  const following = extractFollowingKana(example, cleanWord);
  const key = buildCacheKey(cleanWord, following);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  // Instant built-in dictionary lookup (multi-char words or exact hits)
  if (BUILTIN_WORD_READINGS[cleanWord]) {
    return BUILTIN_WORD_READINGS[cleanWord];
  }
  return null;
}

async function fetchCharVariants(char: string): Promise<KanjiApiVariant[]> {
  if (charVariantsCache.has(char)) {
    return charVariantsCache.get(char)!;
  }
  if (inFlightWords.has(char)) {
    return inFlightWords.get(char)!;
  }

  const promise = (async () => {
    try {
      const res = await fetch(
        `https://kanjiapi.dev/v1/words/${encodeURIComponent(char)}`
      );
      if (!res.ok) return [];
      const data: KanjiApiWordEntry[] = await res.json();
      const variants: KanjiApiVariant[] = [];
      for (const item of data) {
        if (Array.isArray(item.variants)) {
          for (const v of item.variants) {
            if (v && typeof v.written === 'string' && typeof v.pronounced === 'string') {
              variants.push(v);
            }
          }
        }
      }
      charVariantsCache.set(char, variants);
      return variants;
    } catch {
      return [];
    } finally {
      inFlightWords.delete(char);
    }
  })();

  inFlightWords.set(char, promise);
  return promise;
}

/**
 * Resolve katakana reading for a single word inside an example sentence.
 * Order: explicit -> memory/localStorage cache -> built-in map -> kanjiapi.dev free CORS dictionary.
 */
export async function resolveWordKatakana(
  word: string,
  example: string = '',
  explicitReading: string = ''
): Promise<string | null> {
  const instant = getCachedWordKatakana(word, example, explicitReading);
  if (instant) return instant;

  const cleanWord = word.trim();
  const firstChar = splitWordChars(cleanWord)[0];
  if (!firstChar) return null;

  const following = extractFollowingKana(example, cleanWord);
  const key = buildCacheKey(cleanWord, following);
  const variants = await fetchCharVariants(firstChar);
  const resolved = matchWordReadingFromVariants(cleanWord, variants, following);
  if (resolved) {
    saveToCache(key, resolved);
    return resolved;
  }

  return null;
}

/**
 * Resolve katakana readings for multiple words in one sentence concurrently.
 */
export async function resolveWordsKatakana(
  words: string[],
  example: string = '',
  explicitReading: string = ''
): Promise<Record<string, string>> {
  const explicitParts = explicitReading
    .split(/[、,，/／・;；|\s\u3000]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: Record<string, string> = {};
  await Promise.all(
    words.map(async (w, idx) => {
      const explicitForWord =
        explicitParts.length === words.length ? explicitParts[idx] : words.length === 1 ? explicitReading : '';
      const kata = await resolveWordKatakana(w, example, explicitForWord);
      if (kata) {
        out[w] = kata;
      }
    })
  );
  return out;
}
