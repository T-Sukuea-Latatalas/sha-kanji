import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import {
  HomophoneOption,
  KanjiEntry,
  LearnedSample,
  TrainingMode,
  TrainingQuestion,
} from '../types/kanji';
import {
  buildTrainingQuestions,
  judgeReadingAnswer,
  judgeWordHandwritingCandidates,
  judgeWritingAnswer,
  replaceWordWithKatakana,
  splitWordChars,
} from '../utils/kanjiLogic';
import { KanjiCanvas, KanjiCanvasHandle } from './KanjiCanvas';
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
  const canvasRefs = useRef<Array<KanjiCanvasHandle | null>>([]);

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

  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      set.add(e.kanji);
      splitWordChars(e.word).forEach((ch) => set.add(ch));
    });
    return Array.from(set);
  }, [entries]);

  const currentQuestion = sessionQuestions[currentIndex] ?? null;
  const currentWordChars = useMemo(
    () => (currentQuestion ? splitWordChars(currentQuestion.entry.word) : []),
    [currentQuestion]
  );
  const isFinished = started && currentIndex >= sessionQuestions.length;

  const clearAllCanvases = () => {
    canvasRefs.current.forEach((r) => r?.clear());
  };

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
      const perCharCandidates: string[][] = [];
      for (let idx = 0; idx < currentWordChars.length; idx++) {
        const handle = canvasRefs.current[idx];
        const canvas = handle?.getCanvas();
        const strokes = handle?.getStrokeCount() ?? 0;
        if (!canvas || strokes === 0) {
          perCharCandidates.push([]);
          continue;
        }
        const res = await recognizeHandwriting({
          canvas,
          strokeCount: strokes,
          knownKanjiList,
          learnedSamples,
          useTesseract: true,
        });
        perCharCandidates.push(res.candidates.map((c) => c.kanji));
      }

      const verdict = judgeWordHandwritingCandidates(
        currentQuestion.entry.word,
        perCharCandidates
      );
      setPredictedWordText(verdict.predictedWord);
      setTextAnswer(verdict.predictedWord);
      recordOutcome(verdict.allMatched);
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

  const renderPromptContent = (q: TrainingQuestion) => {
    if (q.mode === 'writing') {
      const segs = replaceWordWithKatakana(
        q.entry.example,
        q.entry.word,
        q.entry.katakana
      );
      return (
        <p className="font-kyokasho text-2xl leading-relaxed text-[var(--text-ink)]">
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
        </p>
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
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            読み・書き・同音異義・誤字訂正の四種で、覚えた語彙を確かに定着させます。
          </p>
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
                {chapters.map(([num, title]) => (
                  <option key={num} value={num}>
                    第{num}章　{title}
                  </option>
                ))}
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

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-5">
            <span className="text-xs text-[var(--text-muted)]">
              選択中：{activeModeInfo.label}（{activeModeInfo.desc}）
            </span>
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

      {isFinished && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <h2 className="font-kyokasho text-2xl font-semibold text-[var(--text-ink)]">
            特訓が終わりました
          </h2>
          <p className="mt-3 font-mono text-4xl font-semibold tabular-nums text-[var(--accent-ai)]">
            {correctCount} / {sessionQuestions.length}
          </p>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            {wrongList.length === 0
              ? '全問正解です。確かな力が身についています。'
              : `もう一度確かめたい問題が ${wrongList.length} 問あります。`}
          </p>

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
              {currentQuestion.mode === 'writing' &&
                `カタカナの部分に入る正しい語彙（${currentWordChars.length}文字）を答えてください。`}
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
                  <div
                    className={`mx-auto grid gap-4 ${
                      currentWordChars.length === 1
                        ? 'max-w-[260px] grid-cols-1'
                        : currentWordChars.length === 2
                          ? 'max-w-[520px] grid-cols-2'
                          : 'max-w-[740px] grid-cols-2 sm:grid-cols-3'
                    }`}
                  >
                    {currentWordChars.map((_, idx) => (
                      <KanjiCanvas
                        key={`${currentQuestion.id}-cell-${idx}`}
                        ref={(el) => {
                          canvasRefs.current[idx] = el;
                        }}
                        wordCell
                        cellLabel={`${idx + 1}文字目`}
                        darkMode={darkMode}
                        sizeLabel={`解答の ${idx + 1} 文字目を書く升目`}
                      />
                    ))}
                  </div>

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
                {currentQuestion.explanation}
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
