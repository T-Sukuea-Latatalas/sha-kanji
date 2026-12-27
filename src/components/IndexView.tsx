import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  HelpCircle,
  Loader2,
  PenTool,
  ScanSearch,
  Search,
  X,
} from 'lucide-react';
import {
  Handedness,
  IndexSortMode,
  KanjiEntry,
  LearnedSample,
  RecognitionCandidate,
  SortDirection,
} from '../types/kanji';
import {
  filterKanjiEntries,
  getUnicodeHex,
  katakanaToHiragana,
  sortKanjiEntries,
  splitVocabWords,
  splitWordChars,
} from '../utils/kanjiLogic';
import {
  computeFourCornerFromCanvasStrokes,
  detectFourCornerForKanji,
  FourCornerDetectionResult,
} from '../utils/fourCornerDetector';
import { KanjiCanvas, KanjiCanvasHandle } from './KanjiCanvas';
import { recognizeHandwriting } from '../utils/handwritingEngine';
import {
  getRadicalInfo,
  normalizeRadicalChar,
  resolveCharMetadata,
} from '../data/charMetadata';
import {
  AutoCharMetadata,
  getCachedAutoCharMetadata,
  resolveAutoCharMetadataBatch,
} from '../utils/charMetaResolver';
import {
  getCachedWordKatakana,
  resolveWordKatakana,
} from '../utils/readingResolver';
import { expandEntriesForIndex } from '../utils/indexExpansion';

interface IndexViewProps {
  entries: KanjiEntry[];
  learnedSamples: LearnedSample[];
  onPickEntry: (entry: KanjiEntry) => void;
  handedness: Handedness;
  darkMode: boolean;
  initialOpenDraw?: boolean;
}

const SORT_OPTIONS: Array<{ value: IndexSortMode; label: string }> = [
  { value: 'chapter', label: '章ごと' },
  { value: 'radical', label: '部首順' },
  { value: 'strokes', label: '総画順' },
  { value: 'reading', label: '読み順' },
  { value: 'fourCorner', label: '四角号碼順' },
  { value: 'unicode', label: 'Unicode順' },
];

export const IndexView: React.FC<IndexViewProps> = ({
  entries,
  learnedSamples,
  onPickEntry,
  handedness,
  darkMode,
  initialOpenDraw = false,
}) => {
  // Sorting state
  const [sortMode, setSortMode] = useState<IndexSortMode>('chapter');
  const [direction, setDirection] = useState<SortDirection>('asc');

  // Integrated search / filter state
  const [query, setQuery] = useState('');
  const [radical, setRadical] = useState('');
  const [strokesInput, setStrokesInput] = useState('');
  const [fourCorner, setFourCorner] = useState('');
  const [showDrawPanel, setShowDrawPanel] = useState(initialOpenDraw);
  const [showFcGuide, setShowFcGuide] = useState(false);

  // Handwriting auto-recognition & Four-Corner detector state
  const canvasRef = useRef<KanjiCanvasHandle | null>(null);
  const ocrTimerRef = useRef<number | null>(null);
  const ocrSeqRef = useRef<number>(0);

  const [isRecognizing, setIsRecognizing] = useState(false);
  const [drawCandidates, setDrawCandidates] = useState<RecognitionCandidate[]>([]);
  const [drawNotice, setDrawNotice] = useState<string | null>(null);
  const [fcResult, setFcResult] = useState<FourCornerDetectionResult | null>(null);
  const [fcLookupChar, setFcLookupChar] = useState('');
  const [fcLookupBusy, setFcLookupBusy] = useState(false);
  const [fcLookupResult, setFcLookupResult] = useState<FourCornerDetectionResult | null>(null);

  useEffect(() => {
    if (initialOpenDraw) setShowDrawPanel(true);
  }, [initialOpenDraw]);

  useEffect(() => {
    return () => {
      if (ocrTimerRef.current !== null) {
        window.clearTimeout(ocrTimerRef.current);
      }
    };
  }, []);

  // Expand multi-word spreadsheet entries (e.g. "覆、絡") into separate cards strictly for IndexView
  const expandedItems = useMemo(() => expandEntriesForIndex(entries), [entries]);

  const [autoCharMetaMap, setAutoCharMetaMap] = useState<Record<string, AutoCharMetadata>>({});
  const [autoReadingMap, setAutoReadingMap] = useState<Record<string, string>>({});
  const [isAutoDetecting, setIsAutoDetecting] = useState(false);

  // Auto-detect missing radical, stroke count, Four-Corner code (for ALL chars of each word), and reading
  useEffect(() => {
    const missingCharsSet = new Set<string>();
    const missingReadingItems: typeof expandedItems = [];

    for (const item of expandedItems) {
      for (const ch of item.allChars) {
        const baseMeta = resolveCharMetadata(ch, item.entry, entries);
        const hasAllCharMeta =
          Boolean(baseMeta.radical && baseMeta.radical !== '—') &&
          baseMeta.strokes > 0 &&
          Boolean(baseMeta.fourCorner);

        if (!hasAllCharMeta) {
          const cached = getCachedAutoCharMetadata(ch);
          if (!cached) {
            missingCharsSet.add(ch);
          }
        }
      }

      if (!item.explicitReading && item.word) {
        const cachedReading = getCachedWordKatakana(item.word, item.rawEntry.example, '');
        if (!cachedReading) {
          missingReadingItems.push(item);
        }
      }
    }

    const missingChars = Array.from(missingCharsSet);
    if (missingChars.length === 0 && missingReadingItems.length === 0) {
      setIsAutoDetecting(false);
      return;
    }

    let alive = true;
    setIsAutoDetecting(true);

    const charTask =
      missingChars.length > 0
        ? resolveAutoCharMetadataBatch(missingChars, 6).then((resolved) => {
            if (!alive || Object.keys(resolved).length === 0) return;
            setAutoCharMetaMap((prev) => ({ ...prev, ...resolved }));
          })
        : Promise.resolve();

    const readingTask =
      missingReadingItems.length > 0
        ? (async () => {
            const out: Record<string, string> = {};
            const concurrency = 4;
            let cursor = 0;
            const workers = Array.from(
              { length: Math.min(concurrency, missingReadingItems.length) },
              async () => {
                while (cursor < missingReadingItems.length) {
                  const item = missingReadingItems[cursor++];
                  const kata = await resolveWordKatakana(item.word, item.rawEntry.example, '');
                  if (kata) {
                    out[item.key] = katakanaToHiragana(kata);
                  }
                }
              }
            );
            await Promise.all(workers);
            if (!alive || Object.keys(out).length === 0) return;
            setAutoReadingMap((prev) => ({ ...prev, ...out }));
          })()
        : Promise.resolve();

    void Promise.allSettled([charTask, readingTask]).finally(() => {
      if (alive) setIsAutoDetecting(false);
    });

    return () => {
      alive = false;
    };
  }, [expandedItems, entries]);

  // Sorting/grouping strictly follows character #1, while card body displays metadata for ALL characters (2nd+ included)
  const indexedEntries = useMemo(() => {
    const resolveSingleCharInfo = (ch: string, entryForMeta: KanjiEntry) => {
      const meta = resolveCharMetadata(ch, entryForMeta, entries);
      const autoMeta = autoCharMetaMap[ch] ?? getCachedAutoCharMetadata(ch);
      const rawRadical =
        (meta.radical !== '—' ? meta.radical : '') ||
        autoMeta?.radical ||
        (entryForMeta.kanji === ch && entryForMeta.radical !== '—' ? entryForMeta.radical : '');
      const normalizedRadical = normalizeRadicalChar(rawRadical);
      const radInfo = normalizedRadical ? getRadicalInfo(normalizedRadical) : null;

      return {
        char: ch,
        radical: normalizedRadical,
        radicalName:
          meta.radicalName ||
          autoMeta?.radicalName ||
          radInfo?.name ||
          (entryForMeta.kanji === ch ? entryForMeta.radicalName : ''),
        radicalStrokes:
          meta.radicalStrokes > 0
            ? meta.radicalStrokes
            : autoMeta?.radicalStrokes ||
              radInfo?.strokes ||
              (entryForMeta.kanji === ch ? entryForMeta.radicalStrokes : 0),
        strokes:
          meta.strokes > 0
            ? meta.strokes
            : autoMeta?.strokes || (entryForMeta.kanji === ch ? entryForMeta.strokes : 0),
        fourCorner:
          meta.fourCorner ||
          autoMeta?.fourCorner ||
          (entryForMeta.kanji === ch ? entryForMeta.fourCorner : ''),
        unicode: getUnicodeHex(ch),
      };
    };

    return expandedItems.map((item) => {
      const charInfos = item.allChars.map((ch) => resolveSingleCharInfo(ch, item.entry));
      const firstInfo = charInfos[0] ?? resolveSingleCharInfo(item.firstChar, item.entry);

      let resolvedReading = item.explicitReading;
      if (!resolvedReading) {
        if (autoReadingMap[item.key]) {
          resolvedReading = autoReadingMap[item.key];
        } else {
          const cachedKata = getCachedWordKatakana(item.word, item.rawEntry.example, '');
          if (cachedKata) {
            resolvedReading = katakanaToHiragana(cachedKata);
          }
        }
      }

      return {
        ...item.entry,
        kanji: item.firstChar,
        reading: resolvedReading,
        katakana: item.entry.katakana || resolvedReading,
        radical: firstInfo.radical,
        radicalName: firstInfo.radicalName,
        radicalStrokes: firstInfo.radicalStrokes,
        strokes: firstInfo.strokes,
        fourCorner: firstInfo.fourCorner,
        _cardKey: item.key,
        _wordIdx: item.wordIdx,
        _wordCount: item.wordCount,
        _charInfos: charInfos,
        _raw: item.rawEntry,
      };
    });
  }, [expandedItems, entries, autoCharMetaMap, autoReadingMap]);

  const uniqueRadicals = useMemo(
    () =>
      Array.from(
        new Map(
          indexedEntries
            .filter((e) => e.radical.trim().length > 0 && e.radical !== '—')
            .map((e) => [e.radical, e.radicalName])
        ).entries()
      ).sort((a, b) => a[0].localeCompare(b[0], 'ja')),
    [indexedEntries]
  );

  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      splitVocabWords(e.word).forEach((w) => {
        splitWordChars(w).forEach((ch) => set.add(ch));
      });
    });
    return Array.from(set);
  }, [entries]);

  const parsedStrokes = strokesInput.trim() ? parseInt(strokesInput.trim(), 10) : null;

  const filtered = useMemo(
    () =>
      filterKanjiEntries(indexedEntries, {
        query,
        radical,
        strokes: Number.isFinite(parsedStrokes) ? parsedStrokes : null,
        fourCornerPrefix: fourCorner,
      }) as typeof indexedEntries,
    [indexedEntries, query, radical, parsedStrokes, fourCorner]
  );

  const sorted = useMemo(
    () => sortKanjiEntries(filtered, sortMode, direction) as typeof indexedEntries,
    [filtered, sortMode, direction]
  );

  const groups = useMemo(() => {
    const radicalDisplayMap = new Map<string, string>();
    for (const [rad, name] of uniqueRadicals) {
      if (!radicalDisplayMap.has(rad)) {
        radicalDisplayMap.set(rad, name);
      }
    }

    const map = new Map<string, typeof indexedEntries>();
    const getGroupKey = (entry: (typeof indexedEntries)[number]): string => {
      switch (sortMode) {
        case 'chapter': {
          const defaultLabel = `第${entry.chapter}章`;
          return entry.chapterTitle && entry.chapterTitle !== defaultLabel
            ? `${defaultLabel}　${entry.chapterTitle}`
            : defaultLabel;
        }
        case 'radical': {
          if (!entry.radical || entry.radical === '—') return '部首未設定';
          const radName = radicalDisplayMap.get(entry.radical) ?? entry.radicalName;
          return radName
            ? `部首「${entry.radical}」（${radName}${entry.radicalStrokes > 0 ? `·${entry.radicalStrokes}画` : ''}）`
            : `部首「${entry.radical}」${entry.radicalStrokes > 0 ? `（${entry.radicalStrokes}画）` : ''}`;
        }
        case 'strokes':
          return entry.strokes > 0 ? `${entry.strokes}画` : '画数未設定';
        case 'reading': {
          const head = entry.reading.charAt(0);
          return head ? `「${head}」の段` : '読みなし';
        }
        case 'fourCorner':
          return entry.fourCorner ? `号碼 ${entry.fourCorner.slice(0, 2)}xx` : '号碼未設定';
        case 'unicode':
          return `符号 ${getUnicodeHex(entry.kanji).slice(0, 4)}xx`;
      }
    };

    for (const item of sorted) {
      const key = getGroupKey(item);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }

    return Array.from(map.entries());
  }, [sorted, sortMode, uniqueRadicals]);

  const hasFilters = Boolean(query || radical || strokesInput || fourCorner);

  const handleResetFilters = () => {
    setQuery('');
    setRadical('');
    setStrokesInput('');
    setFourCorner('');
  };

  // Auto-recognize handwriting in draw search as the user draws/undoes/clears
  const handleDrawStrokeChange = useCallback(
    (strokeCount: number) => {
      if (ocrTimerRef.current !== null) {
        window.clearTimeout(ocrTimerRef.current);
        ocrTimerRef.current = null;
      }

      const nextSeq = ocrSeqRef.current + 1;
      ocrSeqRef.current = nextSeq;

      if (strokeCount <= 0) {
        setDrawCandidates([]);
        setDrawNotice(null);
        setFcResult(null);
        setIsRecognizing(false);
        return;
      }

      const canvas = canvasRef.current?.getCanvas();
      if (!canvas) return;

      // Immediate fast shape match
      void recognizeHandwriting({
        canvas,
        strokeCount,
        knownKanjiList,
        learnedSamples,
        useTesseract: false,
      }).then((fastRes) => {
        if (ocrSeqRef.current !== nextSeq) return;
        setDrawCandidates(fastRes.candidates);
      });

      // Debounced OCR refinement
      setIsRecognizing(true);
      setDrawNotice(null);
      ocrTimerRef.current = window.setTimeout(() => {
        ocrTimerRef.current = null;
        const liveCanvas = canvasRef.current?.getCanvas();
        const liveStrokes = canvasRef.current?.getStrokeCount() ?? 0;
        if (!liveCanvas || liveStrokes <= 0) {
          setIsRecognizing(false);
          return;
        }
        void recognizeHandwriting({
          canvas: liveCanvas,
          strokeCount: liveStrokes,
          knownKanjiList,
          learnedSamples,
          useTesseract: true,
        })
          .then((res) => {
            if (ocrSeqRef.current !== nextSeq) return;
            setDrawCandidates(res.candidates);
            if (res.notice) setDrawNotice(res.notice);
          })
          .finally(() => {
            if (ocrSeqRef.current !== nextSeq) return;
            setIsRecognizing(false);
          });
      }, 650);
    },
    [knownKanjiList, learnedSamples]
  );

  const handleDetectDrawFourCorner = () => {
    const strokes = canvasRef.current?.getStrokes() ?? [];
    const res = computeFourCornerFromCanvasStrokes(strokes);
    setFcResult(res);
  };

  const handleLookupFourCorner = async () => {
    const ch = fcLookupChar.trim();
    if (!ch) return;
    setFcLookupBusy(true);
    try {
      const res = await detectFourCornerForKanji(ch, entries);
      setFcLookupResult(res);
    } finally {
      setFcLookupBusy(false);
    }
  };

  const applyCandidate = (ch: string) => {
    setQuery(ch);
  };

  const drawOrderClass = handedness === 'right' ? 'md:order-2' : 'md:order-1';
  const candOrderClass = handedness === 'right' ? 'md:order-1' : 'md:order-2';

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div className="flex items-baseline gap-3">
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">索引</h1>
          {isAutoDetecting && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              自動検出中…
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowDrawPanel((prev) => !prev)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
            showDrawPanel
              ? 'bg-[var(--accent-ai)] text-white'
              : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <PenTool className="h-4 w-4" />
          書いて検索
        </button>
      </section>

      {/* Optional Handwriting Search Panel (auto-reads & shows %) */}
      {showDrawPanel && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:items-start">
            <div className={`md:col-span-5 ${drawOrderClass}`}>
              <KanjiCanvas
                ref={canvasRef}
                compact
                darkMode={darkMode}
                sizeLabel="検索したい漢字を書く升目"
                onStrokeChange={handleDrawStrokeChange}
              />
              <button
                type="button"
                onClick={handleDetectDrawFourCorner}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                <ScanSearch className="h-4 w-4 text-[var(--accent-ai)]" />
                四角号碼を検出
              </button>
            </div>

            <div className={`space-y-4 md:col-span-7 ${candOrderClass}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--text-ink)]">手書き候補</h2>
                {isRecognizing && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    読み取り中…
                  </span>
                )}
              </div>

              {drawNotice && (
                <p className="rounded-lg bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  {drawNotice}
                </p>
              )}

              {drawCandidates.length > 0 ? (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-4">
                  {drawCandidates.map((cand) => {
                    const inCatalog = entries.some((e) => e.word.includes(cand.kanji));
                    return (
                      <button
                        key={cand.kanji}
                        type="button"
                        onClick={() => applyCandidate(cand.kanji)}
                        className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2.5 transition-colors ${
                          inCatalog
                            ? 'border-[var(--accent-ai)]/40 bg-[var(--accent-ai-soft)] text-[var(--text-ink)] hover:border-[var(--accent-ai)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span className="font-kyokasho text-2xl leading-none">{cand.kanji}</span>
                        <span className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-ink)]">
                          {cand.similarityPercent ?? 0}%
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {inCatalog ? '絞り込む' : '反映'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  候補はまだありません
                </div>
              )}

              {fcResult && (
                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[var(--text-ink)]">
                      検出した四角号碼
                    </div>
                    {fcResult.code && (
                      <span className="font-mono text-lg font-semibold tabular-nums tracking-widest text-[var(--accent-ai)]">
                        {fcResult.code}
                      </span>
                    )}
                  </div>
                  {fcResult.corners.length > 0 && (
                    <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
                      {fcResult.corners.map((c) => (
                        <div
                          key={c.corner}
                          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-1.5"
                        >
                          <div className="text-[10px] text-[var(--text-muted)]">{c.corner}</div>
                          <div className="font-mono text-sm font-semibold text-[var(--text-ink)]">
                            {c.digit}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">{c.label}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--text-muted)]">{fcResult.note}</p>
                  {fcResult.code && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setFourCorner(fcResult.code)}
                        className="rounded-md bg-[var(--accent-ai)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)]"
                      >
                        この号碼で絞り込む
                      </button>
                      <button
                        type="button"
                        onClick={() => setFourCorner(fcResult.code.slice(0, 2))}
                        className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]"
                      >
                        先頭2桁（{fcResult.code.slice(0, 2)}）で探す
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Integrated Search & Filter Bar */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            読み・語彙・意味で検索
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="例：しゃじつ、心、本質"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 pl-9 pr-3 text-sm font-normal text-[var(--text-ink)]"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            部首
            <select
              value={radical}
              onChange={(e) => setRadical(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-normal text-[var(--text-ink)]"
            >
              <option value="">指定なし</option>
              {uniqueRadicals.map(([rad, name]) => (
                <option key={rad} value={rad}>
                  {rad}（{name}）
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            総画数
            <input
              type="number"
              min={1}
              max={30}
              value={strokesInput}
              onChange={(e) => setStrokesInput(e.target.value)}
              placeholder="例：5"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm font-normal tabular-nums text-[var(--text-ink)] placeholder:font-sans"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <span className="flex items-center justify-between">
              <span>四角号碼（前方一致）</span>
              <button
                type="button"
                onClick={() => setShowFcGuide((p) => !p)}
                className="inline-flex items-center gap-1 text-[11px] font-normal text-[var(--accent-ai)] hover:underline"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                見方
              </button>
            </span>
            <input
              type="text"
              maxLength={5}
              value={fourCorner}
              onChange={(e) => setFourCorner(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="例：37127 や 60"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm font-normal tabular-nums text-[var(--text-ink)] placeholder:font-sans"
            />
          </label>
        </div>

        {showFcGuide && (
          <div className="mt-4 rounded-lg bg-[var(--bg-canvas)] p-4 text-xs leading-relaxed text-[var(--text-muted)] space-y-4">
            <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-semibold text-[var(--text-ink)]">
                  漢字から四角号碼を検出
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  maxLength={2}
                  value={fcLookupChar}
                  onChange={(e) => setFcLookupChar(e.target.value)}
                  placeholder="例：永"
                  aria-label="四角号碼を検出する漢字"
                  className="w-20 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-kyokasho text-sm text-center text-[var(--text-ink)]"
                />
                <button
                  type="button"
                  disabled={fcLookupBusy || !fcLookupChar.trim()}
                  onClick={handleLookupFourCorner}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-ai)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  {fcLookupBusy ? '検出中…' : '検出する'}
                </button>
              </div>
            </div>

            {fcLookupResult && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    {fcLookupResult.code ? (
                      <span className="font-mono text-base font-semibold tabular-nums tracking-widest text-[var(--accent-ai)]">
                        {fcLookupResult.code}
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--accent-shu)]">検出できませんでした</span>
                    )}
                    {fcLookupResult.corners.length > 0 && (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {fcLookupResult.corners.map((c) => `${c.corner}:${c.label}`).join(' · ')}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{fcLookupResult.note}</div>
                </div>
                {fcLookupResult.code && (
                  <button
                    type="button"
                    onClick={() => setFourCorner(fcLookupResult.code)}
                    className="rounded-md border border-[var(--accent-ai)]/40 bg-[var(--accent-ai-soft)] px-3 py-1 text-xs font-medium text-[var(--accent-ai)] hover:border-[var(--accent-ai)] whitespace-nowrap"
                  >
                    検索欄に入れる
                  </button>
                )}
              </div>
            )}

            <div>
              <div className="font-semibold text-[var(--text-ink)]">
                四角号碼の数字の目安（左上・右上・左下・右下の順）
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 font-mono sm:grid-cols-5">
                <span>0：頭（点と横棒）</span>
                <span>1：横（横棒・はね）</span>
                <span>2：垂（縦棒・払い）</span>
                <span>3：点（点・右払い）</span>
                <span>4：叉（交差する線）</span>
                <span>5：挿（縦が横を貫く）</span>
                <span>6：方（四角い囲み）</span>
                <span>7：角（折れた角）</span>
                <span>8：八（ハの字）</span>
                <span>9：小（小さな開き）</span>
              </div>
            </div>
          </div>
        )}

        {hasFilters && (
          <div className="mt-3.5 flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="tabular-nums">一致 {sorted.length} 件</span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[var(--accent-ai)] hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              条件をすべて消す
            </button>
          </div>
        )}
      </section>

      {/* Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1"
          role="tablist"
          aria-label="索引の並び順"
        >
          {SORT_OPTIONS.map((opt) => {
            const active = sortMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSortMode(opt.value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-ai)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
        >
          {direction === 'asc' ? (
            <ArrowUpNarrowWide className="h-4 w-4 text-[var(--accent-ai)]" />
          ) : (
            <ArrowDownWideNarrow className="h-4 w-4 text-[var(--accent-ai)]" />
          )}
          {direction === 'asc' ? '昇順' : '降順'}
        </button>
      </div>

      {/* Grouped Vocabulary Cards */}
      {groups.length > 0 ? (
        <div className="space-y-8">
          {groups.map(([groupLabel, items]) => (
            <section key={groupLabel} className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-[var(--border-hairline)] pb-2">
                <h2 className="font-kyokasho text-sm font-semibold text-[var(--text-ink)]">
                  {groupLabel}
                </h2>
                <span className="text-xs tabular-nums text-[var(--text-muted)]">
                  {items.length} 語
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((entry) => (
                  <button
                    key={entry._cardKey}
                    type="button"
                    data-testid={`index-card-${entry.word}`}
                    onClick={() => onPickEntry(entry._raw)}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-ai)]/50"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-kyokasho text-2xl font-semibold leading-snug text-[var(--text-ink)] tracking-wide">
                        {entry.word}
                      </span>
                      {entry.reading && (
                        <span className="text-xs text-[var(--text-muted)] shrink-0">
                          {entry.reading}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-muted)] line-clamp-2">
                      {entry.meaning}
                    </p>
                    <div className="mt-auto space-y-1 border-t border-[var(--border-hairline)] pt-2">
                      {entry._charInfos.map((info, ci) => (
                        <div
                          key={`${entry._cardKey}-c${ci}`}
                          className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${
                            ci === 0 ? 'text-[var(--text-ink)]/80' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {entry._charInfos.length > 1 && (
                            <span
                              className={`inline-flex h-4 w-4 items-center justify-center rounded font-kyokasho text-[10px] font-semibold ${
                                ci === 0
                                  ? 'bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {info.char}
                            </span>
                          )}
                          {info.radical && info.radical !== '—' && (
                            <>
                              <span>部首 {info.radical}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          {info.strokes > 0 && (
                            <>
                              <span className="tabular-nums">{info.strokes}画</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          {info.fourCorner && (
                            <>
                              <span className="font-mono tabular-nums">{info.fourCorner}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="font-mono tabular-nums">{info.unicode}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-12 text-center">
          <p className="text-sm font-medium text-[var(--text-ink)]">
            条件に合う語彙が見つかりません
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            読みや四角号碼の桁を短くするか、「条件をすべて消す」からお試しください。
          </p>
        </div>
      )}
    </div>
  );
};
