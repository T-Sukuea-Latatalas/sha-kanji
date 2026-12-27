import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, RotateCcw, XCircle } from 'lucide-react';
import {
  HomophoneOption,
  KanjiEntry,
  LearnedSample,
  RecognitionCandidate,
  TrainingMode,
  TrainingQuestion,
} from '../types/kanji';
import {
  buildTrainingQuestions,
  judgeReadingAnswer,
  judgeWritingAnswer,
  replaceWordsWithKatakana,
  resolveSelectedCandidate,
  splitVocabWords,
  splitWordChars,
} from '../utils/kanjiLogic';
import {
  getCachedWordKatakana,
  resolveWordsKatakana,
} from '../utils/readingResolver';
import { KanjiCanvas, KanjiCanvasHandle, KanjiSquareSize } from './KanjiCanvas';
import { recognizeHandwriting } from '../utils/handwritingEngine';

interface TrainingViewProps {
  entries: KanjiEntry[];
  learnedSamples: LearnedSample[];
  onOpenInPractice: (entry: KanjiEntry) => void;
  darkMode: boolean;
  initialMode?: TrainingMode;
  onRecordStudyEvent: (event: 'training_correct' | 'training_wrong') => void;
}

const MODE_LABELS: Array<{ value: TrainingMode; label: string; desc: string }> = [
  { value: 'reading', label: '読み', desc: '例文の熟語の読みをひらがなで答える' },
  { value: 'writing', label: '書き', desc: 'カタカナで示した語彙をすべて書く・入力する' },
  { value: 'homophone', label: '同音異義', desc: '同じ漢字を使う語句を一つ選ぶ' },
  { value: 'typo', label: '誤字訂正', desc: '文中の誤った表記を指摘して直す' },
];

export const TrainingView: React.FC<TrainingViewProps> = ({
  entries,
  learnedSamples,
  onOpenInPractice,
  darkMode,
  initialMode,
  onRecordStudyEvent,
}) => {
  const [mode, setMode] = useState<TrainingMode>(initialMode ?? 'reading');
  const [chapterFilter, setChapterFilter] = useState<number | null>(null);
  const [questionLimit, setQuestionLimit] = useState<number>(5);
  const [sessionQuestions, setSessionQuestions] = useState<TrainingQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [started, setStarted] = useState(false);

  const [textAnswer, setTextAnswer] = useState('');
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [wrongList, setWrongList] = useState<TrainingQuestion[]>([]);
  const [correctCount, setCorrectCount] = useState(0);

  const [useCanvasForWriting, setUseCanvasForWriting] = useState(true);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recognizeNotice, setRecognizeNotice] = useState<string | null>(null);
  const [predictedWordText, setPredictedWordText] = useState<string | null>(null);
  const [activeCellIdx, setActiveCellIdx] = useState(0);
  const [cellCandidates, setCellCandidates] = useState<Record<number, RecognitionCandidate[]>>({});
  const [selectedChars, setSelectedChars] = useState<Record<number, string>>({});
  const [recognizingCells, setRecognizingCells] = useState<Record<number, boolean>>({});
  const canvasRefs = useRef<Array<KanjiCanvasHandle | null>>([]);
  const ocrTimersRef = useRef<Record<number, number>>({});
  const ocrSeqRef = useRef<Record<number, number>>({});

  useEffect(() => {
    if (initialMode && !started) {
      setMode(initialMode);
    }
  }, [initialMode, started]);

  const chapters = useMemo(
    () =>
      Array.from(new Map(entries.map((e) => [e.chapter, e.chapterTitle])).entries()).sort(
        (a, b) => a[0] - b[0]
      ),
    [entries]
  );

  const [resolvedKatakanaMap, setResolvedKatakanaMap] = useState<Record<string, Record<string, string>>>({});
  const [resolvingKatakana, setResolvingKatakana] = useState(false);

  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      splitVocabWords(e.word).forEach((w) => {
        splitWordChars(w).forEach((ch) => set.add(ch));
      });
    });
    return Array.from(set);
  }, [entries]);

  const currentQuestion = sessionQuestions[currentIndex] ?? null;
  const currentWords = useMemo(
    () => (currentQuestion ? splitVocabWords(currentQuestion.entry.word) : []),
    [currentQuestion]
  );
  const currentWordSlots = useMemo(
    () =>
      currentWords.flatMap((word, wordIdx) =>
        splitWordChars(word).map((ch, charInWordIdx) => ({
          ch,
          word,
          wordIdx,
          charInWordIdx,
        }))
      ),
    [currentWords]
  );
  const currentWordChars = useMemo(
    () => currentWordSlots.map((s) => s.ch),
    [currentWordSlots]
  );
  const isFinished = started && currentIndex >= sessionQuestions.length;

  // Automatically resolve katakana readings for writing mode (and prefetch next question)
  useEffect(() => {
    if (!started || !currentQuestion || currentQuestion.mode !== 'writing') return;
    let alive = true;
    const q = currentQuestion;
    const words = splitVocabWords(q.entry.word);
    if (words.length === 0) return;

    // 1. Apply instant cached / built-in readings synchronously when available
    const instant: Record<string, string> = {};
    let allInstant = true;
    for (const w of words) {
      const explicit = words.length === 1 ? q.entry.katakana || q.entry.reading : '';
      const hit = getCachedWordKatakana(w, q.entry.example, explicit);
      if (hit) {
        instant[w] = hit;
      } else {
        allInstant = false;
      }
    }
    if (Object.keys(instant).length > 0) {
      setResolvedKatakanaMap((prev) => ({
        ...prev,
        [q.id]: { ...(prev[q.id] ?? {}), ...instant },
      }));
    }

    // 2. Fetch missing readings via free CORS kanjiapi.dev dictionary
    if (!allInstant) {
      setResolvingKatakana(true);
      resolveWordsKatakana(words, q.entry.example, q.entry.reading)
        .then((fetched) => {
          if (!alive) return;
          if (Object.keys(fetched).length > 0) {
            setResolvedKatakanaMap((prev) => ({
              ...prev,
              [q.id]: { ...(prev[q.id] ?? {}), ...fetched },
            }));
          }
        })
        .finally(() => {
          if (alive) setResolvingKatakana(false);
        });
    } else {
      setResolvingKatakana(false);
    }

    // 3. Background prefetch next question
    const nextQ = sessionQuestions[currentIndex + 1];
    if (nextQ && nextQ.mode === 'writing') {
      const nextWords = splitVocabWords(nextQ.entry.word);
      void resolveWordsKatakana(nextWords, nextQ.entry.example, nextQ.entry.reading).then(
        (fetched) => {
          if (!alive || Object.keys(fetched).length === 0) return;
          setResolvedKatakanaMap((prev) => ({
            ...prev,
            [nextQ.id]: { ...(prev[nextQ.id] ?? {}), ...fetched },
          }));
        }
      );
    }

    return () => {
      alive = false;
    };
  }, [started, currentQuestion, currentIndex, sessionQuestions]);

  const cancelAllOcrTimers = useCallback(() => {
    Object.values(ocrTimersRef.current).forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    ocrTimersRef.current = {};
  }, []);

  useEffect(() => {
    return () => cancelAllOcrTimers();
  }, [cancelAllOcrTimers]);

  const clearAllCanvases = () => {
    cancelAllOcrTimers();
    ocrSeqRef.current = {};
    canvasRefs.current.forEach((r) => r?.clear());
    setCellCandidates({});
    setSelectedChars({});
    setRecognizingCells({});
    setActiveCellIdx(0);
  };

  const handleCellStrokeChange = useCallback(
    (idx: number, strokeCount: number) => {
      if (ocrTimersRef.current[idx] !== undefined) {
        window.clearTimeout(ocrTimersRef.current[idx]);
        delete ocrTimersRef.current[idx];
      }

      const nextSeq = (ocrSeqRef.current[idx] ?? 0) + 1;
      ocrSeqRef.current[idx] = nextSeq;

      // Reset manual override on new stroke so highest-% candidate is auto-selected
      setSelectedChars((prev) => {
        if (!(idx in prev)) return prev;
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      });

      if (strokeCount <= 0) {
        setCellCandidates((prev) => {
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

      const canvas = canvasRefs.current[idx]?.getCanvas();
      if (!canvas) return;

      // Phase 1: Instant template + learned matching
      void recognizeHandwriting({
        canvas,
        strokeCount,
        knownKanjiList,
        learnedSamples,
        useTesseract: false,
      }).then((fastRes) => {
        if (ocrSeqRef.current[idx] !== nextSeq) return;
        setCellCandidates((prev) => ({
          ...prev,
          [idx]: fastRes.candidates,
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
          .then((res) => {
            if (ocrSeqRef.current[idx] !== nextSeq) return;
            setCellCandidates((prev) => ({
              ...prev,
              [idx]: res.candidates,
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
    [knownKanjiList, learnedSamples]
  );

  const composedWritingWord = useMemo(
    () =>
      currentWordChars
        .map((_, idx) => {
          const picked = resolveSelectedCandidate(cellCandidates[idx] ?? [], selectedChars[idx]);
          return picked?.kanji ?? '';
        })
        .join(''),
    [currentWordChars, cellCandidates, selectedChars]
  );

  const startSession = (customQuestions?: TrainingQuestion[]) => {
    const qs =
      customQuestions ??
      buildTrainingQuestions(entries, mode, chapterFilter, questionLimit);
    setSessionQuestions(qs);
    setCurrentIndex(0);
    setCorrectCount(0);
    setWrongList([]);
    setTextAnswer('');
    setSelectedChoice(null);
    setAnswered(false);
    setIsCorrect(false);
    setPredictedWordText(null);
    setRecognizeNotice(null);
    setStarted(true);
    clearAllCanvases();
  };

  const resetToSetup = () => {
    clearAllCanvases();
    setStarted(false);
    setSessionQuestions([]);
    setCurrentIndex(0);
    setAnswered(false);
    setTextAnswer('');
    setSelectedChoice(null);
    setPredictedWordText(null);
    setRecognizeNotice(null);
  };

  const recordOutcome = (correct: boolean) => {
    if (!currentQuestion) return;
    setAnswered(true);
    setIsCorrect(correct);
    onRecordStudyEvent(correct ? 'training_correct' : 'training_wrong');
    if (correct) {
      setCorrectCount((prev) => prev + 1);
    } else {
      setWrongList((prev) => [...prev, currentQuestion]);
    }
  };

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentQuestion || answered || !textAnswer.trim()) return;

    const ok =
      currentQuestion.mode === 'reading'
        ? judgeReadingAnswer(textAnswer, currentQuestion.answer)
        : judgeWritingAnswer(textAnswer, currentQuestion.entry);
    recordOutcome(ok);
  };

  const handleSubmitWordHandwriting = async () => {
    if (!currentQuestion || answered) return;
    const anyInk = currentWordChars.some((_, idx) => canvasRefs.current[idx]?.hasInk());
    if (!anyInk) {
      setRecognizeNotice('升目に語彙を書いてから判定を押してください。');
      return;
    }

    setRecognizeNotice(null);
    setIsRecognizing(true);
    try {
      const nextCandidatesMap: Record<number, RecognitionCandidate[]> = { ...cellCandidates };
      const chosenChars: string[] = [];

      for (let idx = 0; idx < currentWordChars.length; idx++) {
        const handle = canvasRefs.current[idx];
        const canvas = handle?.getCanvas();
        const strokes = handle?.getStrokeCount() ?? 0;
        if (!canvas || strokes === 0) {
          chosenChars.push('？');
          continue;
        }

        let cands = nextCandidatesMap[idx] ?? [];
        if (cands.length === 0) {
          const res = await recognizeHandwriting({
            canvas,
            strokeCount: strokes,
            knownKanjiList,
            learnedSamples,
            useTesseract: true,
          });
          cands = res.candidates;
          nextCandidatesMap[idx] = cands;
        }

        const chosen = resolveSelectedCandidate(cands, selectedChars[idx]);
        chosenChars.push(chosen?.kanji ?? '？');
      }

      setCellCandidates(nextCandidatesMap);
      const predictedWord = chosenChars.join('');
      setPredictedWordText(predictedWord);
      setTextAnswer(predictedWord);
      recordOutcome(predictedWord === currentWordChars.join(''));
    } finally {
      setIsRecognizing(false);
    }
  };

  const handlePickHomophone = (opt: HomophoneOption) => {
    if (!currentQuestion || answered) return;
    setSelectedChoice(opt.kanji);
    recordOutcome(opt.isCorrect);
  };

  const handlePickTypo = (choice: string) => {
    if (!currentQuestion || answered) return;
    setSelectedChoice(choice);
    recordOutcome(choice === currentQuestion.answer);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => prev + 1);
    setTextAnswer('');
    setSelectedChoice(null);
    setAnswered(false);
    setIsCorrect(false);
    setPredictedWordText(null);
    setRecognizeNotice(null);
    clearAllCanvases();
  };

  const getQuestionKatakanaMap = (q: TrainingQuestion): Record<string, string> => {
    const words = splitVocabWords(q.entry.word);
    const cached: Record<string, string> = {};
    for (const w of words) {
      const explicit = words.length === 1 ? q.entry.katakana || q.entry.reading : '';
      const hit = getCachedWordKatakana(w, q.entry.example, explicit);
      if (hit) cached[w] = hit;
    }
    return { ...cached, ...(resolvedKatakanaMap[q.id] ?? {}) };
  };

  const renderPromptContent = (q: TrainingQuestion) => {
    if (q.mode === 'writing') {
      const words = splitVocabWords(q.entry.word);
      const kataMap = getQuestionKatakanaMap(q);
      const segs = replaceWordsWithKatakana(q.entry.example, words, kataMap);
      const anyKata = words.some((w) => Boolean(kataMap[w]));
      return (
        <div className="space-y-2">
          <p
            data-testid="training-writing-prompt"
            className="font-kyokasho text-2xl leading-relaxed text-[var(--text-ink)]"
          >
            {segs.map((seg, i) =>
              seg.isTarget ? (
                <span
                  key={i}
                  className="mx-0.5 border-b-2 border-[var(--accent-ai)] px-1 font-sans font-semibold text-[var(--accent-ai)]"
                >
                  {seg.text}
                </span>
              ) : (
                <span key={i}>{seg.text}</span>
              )
            )}
            {resolvingKatakana && !anyKata && (
              <Loader2
                className="ml-2 inline-block h-4 w-4 animate-spin text-[var(--text-muted)]"
                aria-label="読みを取得中"
              />
            )}
          </p>
          {q.entry.meaning && (
            <p className="text-sm text-[var(--accent-shu)]">意味：{q.entry.meaning}</p>
          )}
        </div>
      );
    }

    if (q.mode === 'reading') {
      const parts = q.entry.example.split(q.entry.word);
      return (
        <p className="font-kyokasho text-2xl leading-relaxed text-[var(--text-ink)]">
          {parts.map((part, i) => (
            <React.Fragment key={i}>
              {part}
              {i < parts.length - 1 && (
                <span className="mx-0.5 border-b-2 border-[var(--accent-ai)] px-0.5 font-semibold text-[var(--accent-ai)]">
                  {q.entry.word}
                </span>
              )}
            </React.Fragment>
          ))}
        </p>
      );
    }

    if (q.mode === 'homophone' && q.highlightToken) {
      const parts = q.prompt.split(q.highlightToken);
      return (
        <p className="font-kyokasho text-2xl leading-relaxed text-[var(--text-ink)]">
          {parts.map((part, i) => (
            <React.Fragment key={i}>
              {part}
              {i < parts.length - 1 && (
                <span className="mx-0.5 border-b-2 border-[var(--accent-ai)] px-1 font-sans font-semibold text-[var(--accent-ai)]">
                  {q.highlightToken}
                </span>
              )}
            </React.Fragment>
          ))}
        </p>
      );
    }

    return (
      <p className="font-kyokasho text-2xl leading-relaxed text-[var(--text-ink)]">
        {q.prompt}
      </p>
    );
  };

  const activeModeInfo = MODE_LABELS.find((m) => m.value === mode)!;

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">特訓</h1>
        </div>

        {started && (
          <button
            type="button"
            onClick={resetToSetup}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
          >
            条件を選び直す
          </button>
        )}
      </section>

      {!started && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-6">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">特訓の種類を選ぶ</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {MODE_LABELS.map((item) => {
                const active = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setMode(item.value)}
                    className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50'
                    }`}
                  >
                    <span
                      className={`text-lg font-semibold ${
                        active ? 'text-[var(--accent-ai)]' : 'text-[var(--text-ink)]'
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                      {item.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-hairline)] pt-5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
              出題範囲
              <select
                value={chapterFilter ?? ''}
                onChange={(e) =>
                  setChapterFilter(e.target.value ? Number(e.target.value) : null)
                }
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-normal text-[var(--text-ink)]"
              >
                <option value="">すべての章</option>
                {chapters.map(([num, title]) => {
                  const defaultLabel = `第${num}章`;
                  return (
                    <option key={num} value={num}>
                      {title && title !== defaultLabel ? `${defaultLabel}　${title}` : defaultLabel}
                    </option>
                  );
                })}
              </select>
            </label>

            <div className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
              <span>出題数</span>
              <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                {[5, 10, 24].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setQuestionLimit(num)}
                    className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      questionLimit === num
                        ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {num === 24 ? '全問' : `${num}問`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-4 border-t border-[var(--border-hairline)] pt-5">
            <button
              type="button"
              onClick={() => startSession()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-ai)] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] whitespace-nowrap"
            >
              特訓を始める
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {isFinished && sessionQuestions.length === 0 && (
        <section className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <h2 className="font-kyokasho text-xl font-semibold text-[var(--text-ink)]">
            この条件で出題できる問題がありません
          </h2>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            現在の語彙形式では「書き」の特訓をご利用ください。
          </p>
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={resetToSetup}
              className="rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] whitespace-nowrap"
            >
              別の特訓を選ぶ
            </button>
          </div>
        </section>
      )}

      {isFinished && sessionQuestions.length > 0 && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <h2 className="font-kyokasho text-2xl font-semibold text-[var(--text-ink)]">
            特訓が終わりました
          </h2>
          <p className="mt-3 font-mono text-4xl font-semibold tabular-nums text-[var(--accent-ai)]">
            {correctCount} / {sessionQuestions.length}
          </p>
          {wrongList.length > 0 && (
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              間違い {wrongList.length} 問
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {wrongList.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(wrongList)}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-shu)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:opacity-90 whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                間違えた {wrongList.length} 問を解き直す
              </button>
            )}
            <button
              type="button"
              onClick={() => startSession()}
              className="rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] whitespace-nowrap"
            >
              もう一度挑む
            </button>
            <button
              type="button"
              onClick={resetToSetup}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
            >
              別の特訓を選ぶ
            </button>
          </div>
        </section>
      )}

      {started && !isFinished && currentQuestion && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-4 text-xs text-[var(--text-muted)]">
            <span>{activeModeInfo.label}</span>
            <span className="font-mono tabular-nums">
              {currentIndex + 1} / {sessionQuestions.length} 問 · 正解 {correctCount}
            </span>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              {currentQuestion.mode === 'reading' && '下線部の熟語の読みをひらがなで答えてください。'}
              {currentQuestion.mode === 'writing' && (() => {
                const kataMap = getQuestionKatakanaMap(currentQuestion);
                const hasAnyKata = currentWords.some((w) => Boolean(kataMap[w]));
                if (currentWords.length > 1) {
                  return hasAnyKata
                    ? `カタカナの部分に入る ${currentWords.length} つの語彙（合計 ${currentWordChars.length}文字）を答えてください。`
                    : `空欄に入る ${currentWords.length} つの語彙（合計 ${currentWordChars.length}文字）を答えてください。`;
                }
                return hasAnyKata
                  ? `カタカナの部分に入る正しい語彙（${currentWordChars.length}文字）を答えてください。`
                  : `空欄に入る正しい語彙（${currentWordChars.length}文字）を答えてください。`;
              })()}
              {currentQuestion.mode === 'homophone' && 'カタカナの部分と同じ漢字を使う熟語を一つ選んでください。'}
              {currentQuestion.mode === 'typo' && '次の文の中に誤った表記が一箇所あります。誤っている語句を選んでください。'}
            </div>
            {renderPromptContent(currentQuestion)}
          </div>

          {currentQuestion.mode === 'reading' && (
            <form onSubmit={handleSubmitText} className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                disabled={answered}
                value={textAnswer}
                onChange={(e) => setTextAnswer(e.target.value)}
                placeholder="ひらがなで入力"
                aria-label="読みの解答入力欄"
                className="flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-base text-[var(--text-ink)] disabled:opacity-60"
              />
              {!answered && (
                <button
                  type="submit"
                  disabled={!textAnswer.trim()}
                  className="rounded-lg bg-[var(--accent-ai)] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
                >
                  判定する
                </button>
              )}
            </form>
          )}

          {currentQuestion.mode === 'writing' && (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setUseCanvasForWriting(true)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    useCanvasForWriting
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  語彙を書いて答える
                </button>
                <button
                  type="button"
                  onClick={() => setUseCanvasForWriting(false)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    !useCanvasForWriting
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  入力で答える
                </button>
              </div>

              {!useCanvasForWriting ? (
                <form onSubmit={handleSubmitText} className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    disabled={answered}
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    placeholder="漢字で語彙を入力"
                    aria-label="書きの解答入力欄"
                    className="flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-base text-[var(--text-ink)] disabled:opacity-60"
                  />
                  {!answered && (
                    <button
                      type="submit"
                      disabled={!textAnswer.trim()}
                      className="rounded-lg bg-[var(--accent-ai)] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
                    >
                      判定する
                    </button>
                  )}
                </form>
              ) : (
                <div className="space-y-4">
                  {(() => {
                    const trainingSquareSize: KanjiSquareSize =
                      currentWordChars.length === 1
                        ? 'xl'
                        : currentWordChars.length === 2
                          ? 'lg'
                          : currentWordChars.length <= 4
                            ? 'md'
                            : 'sm';
                    const candGridClass =
                      trainingSquareSize === 'sm' ? 'grid-cols-5 sm:grid-cols-6' : 'grid-cols-3';

                    return (
                      <div
                        className={`grid gap-3 ${
                          currentWordChars.length === 1
                            ? 'mx-auto max-w-2xl grid-cols-1'
                            : 'grid-cols-1 lg:grid-cols-2'
                        }`}
                      >
                        {currentWordChars.map((_, idx) => {
                          const cands = cellCandidates[idx] ?? [];
                          const selectedCand = resolveSelectedCandidate(cands, selectedChars[idx]);
                          const isBusy = Boolean(recognizingCells[idx]);
                          const simPct = selectedCand?.similarityPercent ?? 0;

                          const sideContent = selectedCand ? (
                            <div
                              data-testid={`training-cell-result-${idx}`}
                              className="space-y-1.5"
                            >
                              <div className="flex items-baseline gap-2 min-w-0">
                                <span
                                  className={`font-kyokasho font-semibold leading-none text-[var(--text-ink)] ${
                                    trainingSquareSize === 'sm' ? 'text-3xl' : 'text-4xl'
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

                              <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                                <div
                                  className="h-full rounded-full bg-[var(--accent-ai)] transition-all"
                                  style={{ width: `${simPct}%` }}
                                />
                              </div>

                              {cands.length > 0 && (
                                <div
                                  data-testid={`training-cell-candidates-${idx}`}
                                  className={`grid gap-1 pt-0.5 ${candGridClass}`}
                                >
                                  {cands.slice(0, 6).map((cand) => {
                                    const isSelected = cand.kanji === selectedCand.kanji;
                                    return (
                                      <button
                                        key={cand.kanji}
                                        type="button"
                                        disabled={answered}
                                        aria-pressed={isSelected}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActiveCellIdx(idx);
                                          setSelectedChars((prev) => ({
                                            ...prev,
                                            [idx]: cand.kanji,
                                          }));
                                        }}
                                        className={`flex flex-col items-center justify-center rounded-md border px-0.5 transition-colors disabled:opacity-60 ${
                                          trainingSquareSize === 'sm' ? 'py-0.5' : 'py-1.5'
                                        } ${
                                          isSelected
                                            ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                                        }`}
                                      >
                                        <span
                                          className={`font-kyokasho leading-tight ${
                                            trainingSquareSize === 'sm' ? 'text-base' : 'text-xl'
                                          }`}
                                        >
                                          {cand.kanji}
                                        </span>
                                        <span
                                          className={`font-mono leading-none tabular-nums opacity-80 ${
                                            trainingSquareSize === 'sm'
                                              ? 'text-[9px]'
                                              : 'text-[10px] mt-0.5'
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

                          const slot = currentWordSlots[idx];
                          const cellLabel =
                            currentWords.length > 1 && slot
                              ? `${slot.wordIdx + 1}語目 ${slot.charInWordIdx + 1}文字目`
                              : `${idx + 1}文字目`;
                          return (
                            <KanjiCanvas
                              key={`${currentQuestion.id}-cell-${idx}`}
                              ref={(el) => {
                                canvasRefs.current[idx] = el;
                              }}
                              verticalRow
                              squareSize={trainingSquareSize}
                              sideContent={sideContent}
                              active={idx === activeCellIdx}
                              cellLabel={cellLabel}
                              darkMode={darkMode}
                              sizeLabel={`解答の ${idx + 1} 文字目を書く升目`}
                              onInteract={() => setActiveCellIdx(idx)}
                              onStrokeChange={(count) => handleCellStrokeChange(idx, count)}
                            />
                          );
                        })}
                      </div>
                    );
                  })()}

                  {composedWritingWord && !answered && (
                    <div
                      data-testid="training-composed-word"
                      className="text-center text-sm text-[var(--text-muted)]"
                    >
                      入力：
                      <span className="ml-1 font-kyokasho text-xl font-semibold text-[var(--text-ink)] tracking-widest">
                        {currentWordChars
                          .map((_, idx) => {
                            const picked = resolveSelectedCandidate(
                              cellCandidates[idx] ?? [],
                              selectedChars[idx]
                            );
                            return picked?.kanji ?? '＿';
                          })
                          .join('')}
                      </span>
                    </div>
                  )}

                  {recognizeNotice && (
                    <p className="text-center text-xs text-[var(--accent-shu)]">{recognizeNotice}</p>
                  )}

                  {!answered && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={isRecognizing}
                        onClick={handleSubmitWordHandwriting}
                        className="rounded-lg bg-[var(--accent-ai)] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-60 whitespace-nowrap"
                      >
                        {isRecognizing ? '判定中…' : '書いた語彙で判定する'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {currentQuestion.mode === 'homophone' && Array.isArray(currentQuestion.choices) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(currentQuestion.choices as HomophoneOption[]).map((opt) => {
                const picked = selectedChoice === opt.kanji;
                let style =
                  'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50 text-[var(--text-ink)]';
                if (answered) {
                  if (opt.isCorrect) {
                    style =
                      'border-[var(--accent-tokiwa)] bg-[var(--accent-tokiwa-soft)] text-[var(--accent-tokiwa)]';
                  } else if (picked && !opt.isCorrect) {
                    style =
                      'border-[var(--accent-shu)] bg-[var(--accent-shu-soft)] text-[var(--accent-shu)]';
                  } else {
                    style =
                      'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]';
                  }
                }
                return (
                  <button
                    key={opt.kanji}
                    type="button"
                    disabled={answered}
                    onClick={() => handlePickHomophone(opt)}
                    className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${style}`}
                  >
                    <span className="font-kyokasho text-lg font-semibold">
                      {answered ? opt.kanji : opt.label}
                    </span>
                    <span className="mt-1 text-xs opacity-80">
                      {answered ? `${opt.label}・${opt.meaning}` : opt.meaning}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {currentQuestion.mode === 'typo' && Array.isArray(currentQuestion.choices) && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(currentQuestion.choices as string[]).map((choice) => {
                const picked = selectedChoice === choice;
                const isTarget = choice === currentQuestion.answer;
                let style =
                  'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-ai)]/50 text-[var(--text-ink)]';
                if (answered) {
                  if (isTarget) {
                    style =
                      'border-[var(--accent-tokiwa)] bg-[var(--accent-tokiwa-soft)] text-[var(--accent-tokiwa)]';
                  } else if (picked && !isTarget) {
                    style =
                      'border-[var(--accent-shu)] bg-[var(--accent-shu-soft)] text-[var(--accent-shu)]';
                  } else {
                    style =
                      'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]';
                  }
                }
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={answered}
                    onClick={() => handlePickTypo(choice)}
                    className={`font-kyokasho rounded-xl border px-4 py-3 text-center text-base font-semibold transition-colors ${style}`}
                  >
                    {choice}
                  </button>
                );
              })}
            </div>
          )}

          {answered && (
            <div
              role="status"
              className={`rounded-xl border p-5 space-y-3 ${
                isCorrect
                  ? 'border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)]'
                  : 'border-[var(--accent-shu)]/40 bg-[var(--accent-shu-soft)]'
              }`}
            >
              <div
                className={`flex items-center gap-2 text-base font-semibold ${
                  isCorrect ? 'text-[var(--accent-tokiwa)]' : 'text-[var(--accent-shu)]'
                }`}
              >
                {isCorrect ? (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    <span>正解</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-5 w-5" />
                    <span>不正解（正解：{currentQuestion.answer}）</span>
                  </>
                )}
              </div>
              {predictedWordText && (
                <p className="text-xs text-[var(--text-muted)]">
                  読み取った語彙：<strong className="font-kyokasho text-sm text-[var(--text-ink)]">{predictedWordText}</strong>
                </p>
              )}
              <p className="text-sm leading-relaxed text-[var(--text-ink)]">
                {currentQuestion.mode === 'writing' && !currentQuestion.entry.reading
                  ? (() => {
                      const kataMap = getQuestionKatakanaMap(currentQuestion);
                      const summary = currentWords
                        .map((w) => (kataMap[w] ? `${w}（${kataMap[w]}）` : w))
                        .join('・');
                      return `正しくは「${summary}」と書きます。`;
                    })()
                  : currentQuestion.explanation}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenInPractice(currentQuestion.entry)}
                  className="text-xs font-medium text-[var(--accent-ai)] hover:underline"
                >
                  「{currentQuestion.entry.word}」を学び場で書き直す
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-ai)] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] whitespace-nowrap"
                >
                  {currentIndex + 1 >= sessionQuestions.length ? '結果を見る' : '次の問題へ'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
