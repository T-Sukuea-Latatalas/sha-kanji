import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  Loader2,
  PenTool,
} from 'lucide-react';
import { Handedness, KanjiEntry, LearnedSample, RecognitionCandidate } from '../types/kanji';
import { KanjiCanvas, KanjiCanvasHandle, KanjiSquareSize } from './KanjiCanvas';
import { StrokeOrderViewer } from './StrokeOrderViewer';
import {
  resolveSelectedCandidate,
  splitExampleByWord,
  splitVocabWords,
  splitWordChars,
} from '../utils/kanjiLogic';
import {
  CanvasFeatures,
  recognizeHandwriting,
  recordLearnedSample,
} from '../utils/handwritingEngine';
import { resolveCharMetadata } from '../data/charMetadata';
import {
  AutoCharMetadata,
  getCachedAutoCharMetadata,
  resolveAutoCharMetadata,
} from '../utils/charMetaResolver';

interface PracticeViewProps {
  entries: KanjiEntry[];
  selectedEntry: KanjiEntry;
  onSelectEntry: (entry: KanjiEntry) => void;
  learnedSamples: LearnedSample[];
  onLearnedSamplesChange: (next: LearnedSample[]) => void;
  onLearnedSampleAdded?: (sample: LearnedSample) => void;
  handedness: Handedness;
  darkMode: boolean;
  onRecordStudyEvent: (event: 'practice' | 'learned') => void;
}

type StageMode = 'write' | 'strokeOrder';

interface CharRecognitionResult {
  char: string;
  candidates: RecognitionCandidate[];
  ocrUsed: boolean;
  notice?: string;
  features: CanvasFeatures;
  strokeCount: number;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  entries,
  selectedEntry,
  onSelectEntry,
  learnedSamples,
  onLearnedSamplesChange,
  onLearnedSampleAdded,
  handedness,
  darkMode,
  onRecordStudyEvent,
}) => {
  const canvasRefs = useRef<Array<KanjiCanvasHandle | null>>([]);
  const ocrTimersRef = useRef<Record<number, number>>({});
  const ocrSeqRef = useRef<Record<number, number>>({});
  const practiceRecordedRef = useRef<string | null>(null);

  const [stageMode, setStageMode] = useState<StageMode>('write');
  const [showWatermark, setShowWatermark] = useState(true);
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.16);
  const [showDiagonals, setShowDiagonals] = useState(false);
  const [activeCharIndex, setActiveCharIndex] = useState(0);

  const [recognizingCells, setRecognizingCells] = useState<Record<number, boolean>>({});
  const [charResults, setCharResults] = useState<Record<number, CharRecognitionResult>>({});
  const [selectedChars, setSelectedChars] = useState<Record<number, string>>({});
  const [dynamicCharMeta, setDynamicCharMeta] = useState<
    Record<string, AutoCharMetadata>
  >({});
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const vocabWords = useMemo(() => splitVocabWords(selectedEntry.word), [selectedEntry.word]);
  const wordSlots = useMemo(
    () =>
      vocabWords.flatMap((word, wordIdx) =>
        splitWordChars(word).map((ch, charInWordIdx) => ({
          ch,
          word,
          wordIdx,
          charInWordIdx,
        }))
      ),
    [vocabWords]
  );
  const wordChars = useMemo(() => wordSlots.map((s) => s.ch), [wordSlots]);
  const safeActiveIdx = Math.min(activeCharIndex, Math.max(0, wordChars.length - 1));
  const activeChar = wordChars[safeActiveIdx] ?? '';

  const currentIdx = useMemo(
    () => entries.findIndex((e) => e.id === selectedEntry.id),
    [entries, selectedEntry.id]
  );

  // Per-character metadata dynamically follows whichever box is clicked
  const activeBaseMeta = useMemo(
    () => resolveCharMetadata(activeChar, selectedEntry, entries),
    [activeChar, selectedEntry, entries]
  );
  const activeMeta = useMemo(() => {
    if (activeBaseMeta.isExact) return activeBaseMeta;
    const dyn = dynamicCharMeta[activeChar] ?? getCachedAutoCharMetadata(activeChar);
    if (!dyn) return activeBaseMeta;
    return {
      ...activeBaseMeta,
      radical: dyn.radical || activeBaseMeta.radical,
      radicalName: dyn.radicalName || activeBaseMeta.radicalName,
      radicalStrokes: dyn.radicalStrokes || activeBaseMeta.radicalStrokes,
      strokes: dyn.strokes || activeBaseMeta.strokes,
      fourCorner: dyn.fourCorner || activeBaseMeta.fourCorner,
    };
  }, [activeBaseMeta, dynamicCharMeta, activeChar]);

  useEffect(() => {
    if (!activeChar || activeBaseMeta.isExact) return;
    if (dynamicCharMeta[activeChar] || getCachedAutoCharMetadata(activeChar)) return;
    let alive = true;
    void resolveAutoCharMetadata(activeChar).then((resolved) => {
      if (!alive || resolved.source === 'none') return;
      setDynamicCharMeta((prev) => ({
        ...prev,
        [activeChar]: resolved,
      }));
    });
    return () => {
      alive = false;
    };
  }, [activeChar, activeBaseMeta.isExact, dynamicCharMeta]);

  // Include every character across all vocabulary words for instant template matching
  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      splitVocabWords(e.word).forEach((w) => {
        splitWordChars(w).forEach((ch) => set.add(ch));
      });
    });
    return Array.from(set);
  }, [entries]);

  // Example sentence keeps the actual vocabulary word (NOT katakana) highlighted in red
  const exampleSegments = useMemo(
    () => splitExampleByWord(selectedEntry.example, selectedEntry.word),
    [selectedEntry.example, selectedEntry.word]
  );

  const cancelAllOcrTimers = useCallback(() => {
    Object.values(ocrTimersRef.current).forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    ocrTimersRef.current = {};
  }, []);

  // Reset canvases, results, and pending timers whenever entry changes
  useEffect(() => {
    cancelAllOcrTimers();
    ocrSeqRef.current = {};
    practiceRecordedRef.current = null;
    canvasRefs.current.forEach((ref) => ref?.clear());
    setActiveCharIndex(0);
    setCharResults({});
    setSelectedChars({});
    setRecognizingCells({});
    setFeedbackBanner(null);
  }, [selectedEntry.id, cancelAllOcrTimers]);

  useEffect(() => {
    return () => cancelAllOcrTimers();
  }, [cancelAllOcrTimers]);

  const handlePrev = useCallback(() => {
    if (entries.length === 0) return;
    const nextIdx = currentIdx <= 0 ? entries.length - 1 : currentIdx - 1;
    onSelectEntry(entries[nextIdx]);
  }, [entries, currentIdx, onSelectEntry]);

  const handleNext = useCallback(() => {
    if (entries.length === 0) return;
    const nextIdx = currentIdx >= entries.length - 1 ? 0 : currentIdx + 1;
    onSelectEntry(entries[nextIdx]);
  }, [entries, currentIdx, onSelectEntry]);

  // Allow Left/Right arrow keys to switch vocabulary when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePrev, handleNext]);

  const handleClearAll = () => {
    cancelAllOcrTimers();
    ocrSeqRef.current = {};
    canvasRefs.current.forEach((ref) => ref?.clear());
    setCharResults({});
    setSelectedChars({});
    setRecognizingCells({});
    setFeedbackBanner(null);
  };

  /**
   * Automatically recognize a cell right after a stroke/undo/clear:
   * 1) Run instant local template + learned sample matching immediately.
   * 2) Schedule a debounced Tesseract.js OCR pass to refine candidates with staleness guard.
   */
  const handleCellStrokeChange = useCallback(
    (idx: number, strokeCount: number) => {
      if (ocrTimersRef.current[idx] !== undefined) {
        window.clearTimeout(ocrTimersRef.current[idx]);
        delete ocrTimersRef.current[idx];
      }

      const nextSeq = (ocrSeqRef.current[idx] ?? 0) + 1;
      ocrSeqRef.current[idx] = nextSeq;

      // Reset manual pick whenever strokes change so the new highest-% match is auto-selected
      setSelectedChars((prev) => {
        if (!(idx in prev)) return prev;
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      });

      if (strokeCount <= 0) {
        setCharResults((prev) => {
          if (!(idx in prev)) return prev;
          const copy = { ...prev };
          delete copy[idx];
          return copy;
        });
        setRecognizingCells((prev) => {
          if (!prev[idx]) return prev;
          const copy = { ...prev };
          delete copy[idx];
          return copy;
        });
        return;
      }

      const targetHandle = canvasRefs.current[idx];
      const canvas = targetHandle?.getCanvas();
      const targetChar = wordChars[idx] ?? '';
      if (!canvas) return;

      // Record practice once per vocabulary visit when the user begins writing
      if (practiceRecordedRef.current !== selectedEntry.id) {
        practiceRecordedRef.current = selectedEntry.id;
        onRecordStudyEvent('practice');
      }

      // Phase 1: Instant local match (template + learned samples)
      void recognizeHandwriting({
        canvas,
        strokeCount,
        knownKanjiList,
        learnedSamples,
        useTesseract: false,
      }).then((fastResult) => {
        if (ocrSeqRef.current[idx] !== nextSeq) return;
        setCharResults((prev) => ({
          ...prev,
          [idx]: {
            char: targetChar,
            candidates: fastResult.candidates,
            ocrUsed: false,
            features: fastResult.features,
            strokeCount,
          },
        }));
      });

      // Phase 2: Debounced Tesseract.js OCR refinement
      setRecognizingCells((prev) => ({ ...prev, [idx]: true }));
      ocrTimersRef.current[idx] = window.setTimeout(() => {
        delete ocrTimersRef.current[idx];
        const liveHandle = canvasRefs.current[idx];
        const liveCanvas = liveHandle?.getCanvas();
        const liveStrokes = liveHandle?.getStrokeCount() ?? 0;
        if (!liveCanvas || liveStrokes <= 0) {
          setRecognizingCells((prev) => {
            const copy = { ...prev };
            delete copy[idx];
            return copy;
          });
          return;
        }

        void recognizeHandwriting({
          canvas: liveCanvas,
          strokeCount: liveStrokes,
          knownKanjiList,
          learnedSamples,
          useTesseract: true,
        })
          .then((ocrResult) => {
            if (ocrSeqRef.current[idx] !== nextSeq) return;
            setCharResults((prev) => ({
              ...prev,
              [idx]: {
                char: targetChar,
                candidates: ocrResult.candidates,
                ocrUsed: ocrResult.ocrUsed,
                notice: ocrResult.notice,
                features: ocrResult.features,
                strokeCount: liveStrokes,
              },
            }));
          })
          .finally(() => {
            if (ocrSeqRef.current[idx] !== nextSeq) return;
            setRecognizingCells((prev) => {
              const copy = { ...prev };
              delete copy[idx];
              return copy;
            });
          });
      }, 650);
    },
    [knownKanjiList, learnedSamples, onRecordStudyEvent, selectedEntry.id, wordChars]
  );

  const handleConfirmLearn = (kanjiChar: string, targetIdx: number = safeActiveIdx) => {
    const targetResult = charResults[targetIdx];
    if (!targetResult || !kanjiChar.trim()) return;
    const ch = Array.from(kanjiChar.trim())[0];
    const updated = recordLearnedSample({
      kanji: ch,
      features: targetResult.features,
      strokeCount: targetResult.strokeCount,
      currentSamples: learnedSamples,
    });
    onLearnedSamplesChange(updated);
    const newest = updated[updated.length - 1];
    if (newest && onLearnedSampleAdded) {
      onLearnedSampleAdded(newest);
    }
    onRecordStudyEvent('learned');
    const totalForChar = updated.filter((s) => s.kanji === ch).length;
    setFeedbackBanner(
      `${targetIdx + 1}文字目「${ch}」を記憶しました（${totalForChar} 件）。`
    );
  };

  const stageOrderClass = handedness === 'right' ? 'lg:order-2' : 'lg:order-1';
  const deckOrderClass = handedness === 'right' ? 'lg:order-1' : 'lg:order-2';

  const scrollNeedsHint = wordChars.length > 4;
  const squareSize: KanjiSquareSize =
    wordChars.length === 1
      ? 'xl'
      : wordChars.length === 2
        ? 'lg'
        : wordChars.length === 3
          ? 'md'
          : 'sm';
  const candGridClass =
    squareSize === 'sm' ? 'grid-cols-5 sm:grid-cols-6' : 'grid-cols-3';

  return (
    <div className="space-y-5">
      {/* Prominent Top Vocabulary Switcher Bar */}
      <section className="space-y-3 border-b border-[var(--border-hairline)] pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-kyokasho text-2xl font-semibold tracking-tight text-[var(--text-ink)] sm:text-3xl">
            学び場
          </h1>
        </div>

        <nav
          aria-label="語彙の切り替え"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 sm:px-4"
        >
          <button
            type="button"
            onClick={handlePrev}
            aria-label="前の語彙へ"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-ai)] hover:text-[var(--accent-ai)] whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>前の語彙</span>
          </button>

          <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-center text-xs sm:text-sm text-[var(--text-muted)]">
            <span className="truncate">
              {selectedEntry.chapterTitle &&
              selectedEntry.chapterTitle !== `第${selectedEntry.chapter}章`
                ? `第${selectedEntry.chapter}章 · ${selectedEntry.chapterTitle}`
                : `第${selectedEntry.chapter}章`}
            </span>
            <span aria-hidden="true" className="hidden sm:inline">/</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--text-ink)] whitespace-nowrap">
              {currentIdx + 1} / {entries.length}
            </span>
          </div>

          <button
            type="button"
            onClick={handleNext}
            aria-label="次の語彙へ"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-ai)] hover:text-[var(--accent-ai)] whitespace-nowrap shrink-0"
          >
            <span>次の語彙</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      </section>

      {/* Main Two-Column Practice Workspace */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Vertical Writing Cells Column (4 fixed-size squares fit on screen) */}
        <div
          className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-6 ${stageOrderClass}`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
              <button
                type="button"
                onClick={() => setStageMode('write')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  stageMode === 'write'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                書く
              </button>
              <button
                type="button"
                onClick={() => setStageMode('strokeOrder')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  stageMode === 'strokeOrder'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                書き順
              </button>
            </div>

            {stageMode === 'write' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowWatermark((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
                >
                  {showWatermark ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  透かし
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] whitespace-nowrap"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  全消去
                </button>
              </div>
            )}
          </div>

          {stageMode === 'write' ? (
            <div className="space-y-3">
              {/* Fixed-height scroll viewport holding exactly 4 fixed-size squares */}
              <div
                data-testid="practice-vertical-scroll"
                className="flex max-h-[624px] flex-col gap-2.5 overflow-y-auto pr-1 sm:max-h-[656px]"
              >
                {wordChars.map((ch, idx) => {
                  const res = charResults[idx];
                  const candidates = res?.candidates ?? [];
                  const selectedCand = resolveSelectedCandidate(candidates, selectedChars[idx]);
                  const isBusy = Boolean(recognizingCells[idx]);
                  const simPct = selectedCand?.similarityPercent ?? 0;

                  const sideContent = selectedCand ? (
                    <div
                      data-testid={`cell-read-result-${idx}`}
                      className="space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span
                            className={`font-kyokasho text-3xl font-semibold leading-none ${
                              selectedCand.kanji === ch
                                ? 'text-[var(--accent-tokiwa)]'
                                : 'text-[var(--text-ink)]'
                            }`}
                          >
                            {selectedCand.kanji}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums text-[var(--text-ink)]">
                            {simPct}%
                            {isBusy && (
                              <Loader2
                                className="h-3 w-3 animate-spin text-[var(--text-muted)]"
                                aria-label="読み取り中"
                              />
                            )}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveCharIndex(idx);
                            handleConfirmLearn(selectedCand.kanji, idx);
                          }}
                          title="選択中の文字を学習記録に記憶"
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-tokiwa)] transition-colors hover:opacity-85 whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3 w-3" />
                          記憶
                        </button>
                      </div>

                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            selectedCand.kanji === ch
                              ? 'bg-[var(--accent-tokiwa)]'
                              : 'bg-[var(--accent-ai)]'
                          }`}
                          style={{ width: `${simPct}%` }}
                        />
                      </div>

                      {candidates.length > 0 && (
                        <div
                          data-testid={`cell-candidates-${idx}`}
                          className={`grid gap-1 pt-0.5 ${candGridClass}`}
                        >
                          {candidates.slice(0, 6).map((cand) => {
                            const isSelected = cand.kanji === selectedCand.kanji;
                            return (
                              <button
                                key={cand.kanji}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveCharIndex(idx);
                                  setSelectedChars((prev) => ({
                                    ...prev,
                                    [idx]: cand.kanji,
                                  }));
                                }}
                                className={`flex flex-col items-center justify-center rounded-md border px-0.5 transition-colors ${
                                  squareSize === 'sm' ? 'py-0.5' : 'py-1.5'
                                } ${
                                  isSelected
                                    ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                                }`}
                              >
                                <span
                                  className={`font-kyokasho leading-tight ${
                                    squareSize === 'sm' ? 'text-base' : 'text-xl'
                                  }`}
                                >
                                  {cand.kanji}
                                </span>
                                <span
                                  className={`font-mono leading-none tabular-nums opacity-80 ${
                                    squareSize === 'sm' ? 'text-[9px]' : 'text-[10px] mt-0.5'
                                  }`}
                                >
                                  {cand.similarityPercent ?? 0}%
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : isBusy ? (
                    <div className="pt-2 text-[var(--text-muted)]">
                      <Loader2 className="h-4 w-4 animate-spin" aria-label="読み取り中" />
                    </div>
                  ) : null;

                  const slot = wordSlots[idx];
                  const cellLabel =
                    vocabWords.length > 1 && slot
                      ? `${slot.wordIdx + 1}語目 ${slot.charInWordIdx + 1}文字目`
                      : `${idx + 1}文字目`;
                  return (
                    <KanjiCanvas
                      key={`${selectedEntry.id}-${idx}-${ch}`}
                      ref={(el) => {
                        canvasRefs.current[idx] = el;
                      }}
                      verticalRow
                      squareSize={squareSize}
                      sideContent={sideContent}
                      active={idx === safeActiveIdx}
                      cellLabel={cellLabel}
                      watermarkChar={ch}
                      watermarkOpacity={showWatermark ? watermarkOpacity : 0}
                      showDiagonals={showDiagonals}
                      darkMode={darkMode}
                      sizeLabel={`${idx + 1}文字目を書く升目`}
                      onInteract={() => setActiveCharIndex(idx)}
                      onStrokeChange={(count) => handleCellStrokeChange(idx, count)}
                    />
                  );
                })}
              </div>

              {feedbackBanner && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-3 py-2 text-xs text-[var(--accent-tokiwa)]"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{feedbackBanner}</span>
                </div>
              )}

              {scrollNeedsHint && (
                <p className="text-right text-[11px] text-[var(--text-muted)] tabular-nums">
                  全 {wordChars.length} 字
                </p>
              )}

              {/* Compact writing guide controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)]">
                <label className="flex flex-1 min-w-[160px] items-center gap-2.5">
                  <span className="whitespace-nowrap">透かしの濃さ</span>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={5}
                    value={Math.round((showWatermark ? watermarkOpacity : 0) * 100)}
                    onChange={(e) => {
                      const val = Number(e.target.value) / 100;
                      setShowWatermark(val > 0);
                      setWatermarkOpacity(val > 0 ? val : 0.16);
                    }}
                    className="h-1.5 flex-1 cursor-pointer accent-[var(--accent-ai)]"
                  />
                  <span className="w-9 text-right font-mono tabular-nums text-[var(--text-ink)]">
                    {Math.round((showWatermark ? watermarkOpacity : 0) * 100)}%
                  </span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={showDiagonals}
                    onChange={(e) => setShowDiagonals(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-ai)]"
                  />
                  ななめ補助線
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {wordChars.length > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {wordChars.map((ch, idx) => {
                    const selected = idx === safeActiveIdx;
                    return (
                      <button
                        key={`so-tab-${idx}-${ch}`}
                        type="button"
                        onClick={() => setActiveCharIndex(idx)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 font-kyokasho text-lg transition-colors ${
                          selected
                            ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] font-semibold text-[var(--accent-ai)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span className="font-sans text-[11px] opacity-75">{idx + 1}</span>
                        <span>{ch}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <StrokeOrderViewer kanji={activeChar} darkMode={darkMode} />
            </div>
          )}
        </div>

        {/* Right / Left Deck: Vertical Example Sentence + Small Red Meaning + Live Learning Panel */}
        <div className={`space-y-5 lg:col-span-6 ${deckOrderClass}`}>
          {/* Vertical Example Panel (NO standalone target word display; target word in red inside sentence) */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
            <div
              data-testid="vertical-example-area"
              className="flex min-h-[280px] items-stretch justify-center overflow-x-auto rounded-lg bg-[var(--bg-canvas)] px-5 py-7 lg:min-h-[380px]"
            >
              <div className="flex flex-row items-start justify-center gap-6">
                {/* Small red meaning positioned directly beside the vertical example sentence */}
                <p
                  data-testid="example-meaning-red"
                  className="max-h-[340px] font-kyokasho text-xs leading-[1.85] tracking-[0.04em] text-[var(--accent-shu)]"
                  style={{
                    writingMode: 'vertical-rl',
                    textOrientation: 'mixed',
                  }}
                >
                  {selectedEntry.meaning}
                </p>

                {/* Thin vertical separator */}
                <div
                  aria-hidden="true"
                  className="w-px self-stretch bg-[var(--border-hairline)]/80"
                />

                {/* Vertical example sentence with actual vocabulary word in red (not katakana) */}
                <p
                  data-testid="example-sentence-vertical"
                  className="max-h-[340px] font-kyokasho text-2xl leading-[2] tracking-[0.08em] text-[var(--text-ink)] sm:text-[26px]"
                  style={{
                    writingMode: 'vertical-rl',
                    textOrientation: 'mixed',
                  }}
                >
                  {exampleSegments.map((seg, i) =>
                    seg.isTarget ? (
                      <span
                        key={i}
                        className="font-semibold text-[var(--accent-shu)]"
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    )
                  )}
                </p>
              </div>
            </div>

            {/* Dynamic per-character structural metadata (updates when clicking each box) */}
            <div
              data-testid="active-char-meta"
              className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-muted)]"
            >
              <span className="font-semibold text-[var(--accent-ai)]">
                {safeActiveIdx + 1}文字目「<span className="font-kyokasho">{activeMeta.char}</span>」
              </span>
              <span aria-hidden="true">·</span>
              <span>
                部首{' '}
                <strong className="font-kyokasho font-semibold text-[var(--text-ink)]">
                  {activeMeta.radical}
                </strong>
                {activeMeta.radicalName ? `（${activeMeta.radicalName}）` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                総画 {activeMeta.strokes > 0 ? `${activeMeta.strokes}画` : '—'}
              </span>
              {activeMeta.fourCorner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    四角号碼 {activeMeta.fourCorner}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeMeta.unicode}</span>
            </div>
            {selectedEntry.note && (
              <p className="mt-2.5 border-t border-[var(--border-hairline)] pt-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
                書き方の要点：{selectedEntry.note}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
