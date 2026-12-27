import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  PenTool,
  ScanText,
} from 'lucide-react';
import { Handedness, KanjiEntry, LearnedSample, RecognitionCandidate } from '../types/kanji';
import { KanjiCanvas, KanjiCanvasHandle } from './KanjiCanvas';
import { StrokeOrderViewer } from './StrokeOrderViewer';
import {
  getUnicodeHex,
  replaceWordWithKatakana,
  splitWordChars,
} from '../utils/kanjiLogic';
import {
  CanvasFeatures,
  recognizeHandwriting,
  recordLearnedSample,
} from '../utils/handwritingEngine';

interface PracticeViewProps {
  entries: KanjiEntry[];
  selectedEntry: KanjiEntry;
  onSelectEntry: (entry: KanjiEntry) => void;
  learnedSamples: LearnedSample[];
  onLearnedSamplesChange: (next: LearnedSample[]) => void;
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
  handedness,
  darkMode,
  onRecordStudyEvent,
}) => {
  const canvasRefs = useRef<Array<KanjiCanvasHandle | null>>([]);
  const [stageMode, setStageMode] = useState<StageMode>('write');
  const [showWatermark, setShowWatermark] = useState(true);
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.18);
  const [showDiagonals, setShowDiagonals] = useState(false);
  const [revealWord, setRevealWord] = useState(false);
  const [activeCharIndex, setActiveCharIndex] = useState(0);

  const [isRecognizing, setIsRecognizing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [charResults, setCharResults] = useState<Record<number, CharRecognitionResult>>({});
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [customLearnChar, setCustomLearnChar] = useState('');

  const wordChars = useMemo(() => splitWordChars(selectedEntry.word), [selectedEntry.word]);
  const safeActiveIdx = Math.min(activeCharIndex, Math.max(0, wordChars.length - 1));
  const activeChar = wordChars[safeActiveIdx] ?? selectedEntry.kanji;

  const currentIdx = useMemo(
    () => entries.findIndex((e) => e.id === selectedEntry.id),
    [entries, selectedEntry.id]
  );

  // Include every character across all vocabulary words so non-primary kanji match cleanly
  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      set.add(e.kanji);
      splitWordChars(e.word).forEach((ch) => set.add(ch));
    });
    return Array.from(set);
  }, [entries]);

  const learnedCountForActive = useMemo(
    () => learnedSamples.filter((s) => s.kanji === activeChar).length,
    [learnedSamples, activeChar]
  );

  const exampleSegments = useMemo(
    () =>
      replaceWordWithKatakana(
        selectedEntry.example,
        selectedEntry.word,
        selectedEntry.katakana
      ),
    [selectedEntry]
  );

  useEffect(() => {
    canvasRefs.current.forEach((ref) => ref?.clear());
    setActiveCharIndex(0);
    setCharResults({});
    setFeedbackBanner(null);
    setRevealWord(false);
    setCustomLearnChar('');
  }, [selectedEntry.id]);

  const handleClearAll = () => {
    canvasRefs.current.forEach((ref) => ref?.clear());
    setCharResults({});
    setFeedbackBanner(null);
  };

  const handleRecognizeWord = async () => {
    const targets = wordChars
      .map((char, idx) => ({
        char,
        idx,
        handle: canvasRefs.current[idx],
      }))
      .filter((t) => t.handle && t.handle.hasInk());

    if (targets.length === 0) {
      setFeedbackBanner('まず升目に文字を書いてから「語彙を読む」を押してください。');
      return;
    }

    setIsRecognizing(true);
    setFeedbackBanner(null);
    const nextResults: Record<number, CharRecognitionResult> = { ...charResults };
    let recordedAnyInk = false;

    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const canvas = t.handle?.getCanvas();
        const strokes = t.handle?.getStrokeCount() ?? 0;
        if (!canvas) continue;
        setProgressText(`${t.idx + 1}文字目を読み取り中…（${i + 1}/${targets.length}）`);

        const result = await recognizeHandwriting({
          canvas,
          strokeCount: strokes,
          knownKanjiList,
          learnedSamples,
          useTesseract: true,
          onProgress: (status) => setProgressText(`${t.idx + 1}文字目：${status}`),
        });

        nextResults[t.idx] = {
          char: t.char,
          candidates: result.candidates,
          ocrUsed: result.ocrUsed,
          notice: result.notice,
          features: result.features,
          strokeCount: strokes,
        };
        if (result.features.inkPixels > 0) {
          recordedAnyInk = true;
        }
      }

      setCharResults(nextResults);
      if (targets[0]) {
        setActiveCharIndex(targets[0].idx);
      }
      if (recordedAnyInk) {
        onRecordStudyEvent('practice');
      }
    } finally {
      setIsRecognizing(false);
      setProgressText('');
    }
  };

  const activeResult = charResults[safeActiveIdx] ?? null;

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
    onRecordStudyEvent('learned');
    const totalForChar = updated.filter((s) => s.kanji === ch).length;
    setFeedbackBanner(
      `${targetIdx + 1}文字目「${ch}」の手書きの特徴を記憶しました（この字の記録 ${totalForChar} 件）。`
    );
    setCustomLearnChar('');
  };

  const handlePrev = () => {
    if (entries.length === 0) return;
    const nextIdx = currentIdx <= 0 ? entries.length - 1 : currentIdx - 1;
    onSelectEntry(entries[nextIdx]);
  };

  const handleNext = () => {
    if (entries.length === 0) return;
    const nextIdx = currentIdx >= entries.length - 1 ? 0 : currentIdx + 1;
    onSelectEntry(entries[nextIdx]);
  };

  const stageOrderClass = handedness === 'right' ? 'lg:order-2' : 'lg:order-1';
  const deckOrderClass = handedness === 'right' ? 'lg:order-1' : 'lg:order-2';

  const gridColsClass =
    wordChars.length === 1
      ? 'grid-cols-1 max-w-[360px] mx-auto'
      : wordChars.length === 2
        ? 'grid-cols-2'
        : wordChars.length === 3
          ? 'grid-cols-2 sm:grid-cols-3'
          : 'grid-cols-2 sm:grid-cols-2';

  const recognizedSummary = wordChars
    .map((_, idx) => charResults[idx]?.candidates[0]?.kanji ?? '□')
    .join('');

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold tracking-tight text-[var(--text-ink)] sm:text-4xl">
            学び場
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            漢字を、感じろ。語彙を一字ずつ升目に書き、教科書体と書き順で確かめます。
          </p>
        </div>

        <div className="flex items-center gap-3 text-sm text-[var(--text-muted)]">
          <span className="tabular-nums">
            第{selectedEntry.chapter}章 · {selectedEntry.chapterTitle}
          </span>
          <span aria-hidden="true">/</span>
          <span className="font-mono tabular-nums">
            {currentIdx + 1} / {entries.length}
          </span>
          <div className="ml-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="前の語彙へ"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="次の語彙へ"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Writing Stage (Word-first multi-grid) */}
        <div
          className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 lg:col-span-7 ${stageOrderClass}`}
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
              <button
                type="button"
                onClick={() => setStageMode('write')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  stageMode === 'write'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <PenTool className="h-4 w-4" />
                語彙を書く
              </button>
              <button
                type="button"
                onClick={() => setStageMode('strokeOrder')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  stageMode === 'strokeOrder'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
                }`}
              >
                <BookOpen className="h-4 w-4" />
                書き順を見る
              </button>
            </div>

            {stageMode === 'write' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowWatermark((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
                >
                  {showWatermark ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  透かし：{showWatermark ? 'あり' : 'なし'}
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
            <div className="space-y-5">
              <div className={`grid gap-4 ${gridColsClass}`}>
                {wordChars.map((ch, idx) => (
                  <KanjiCanvas
                    key={`${selectedEntry.id}-${idx}-${ch}`}
                    ref={(el) => {
                      canvasRefs.current[idx] = el;
                    }}
                    wordCell={wordChars.length > 1}
                    active={idx === safeActiveIdx}
                    cellLabel={
                      wordChars.length > 1
                        ? `${idx + 1}文字目${showWatermark || revealWord ? `（${ch}）` : ''}`
                        : `対象語彙${showWatermark || revealWord ? `（${ch}）` : ''}`
                    }
                    watermarkChar={ch}
                    watermarkOpacity={showWatermark ? watermarkOpacity : 0}
                    showDiagonals={showDiagonals}
                    darkMode={darkMode}
                    sizeLabel={`${selectedEntry.word} の ${idx + 1} 文字目を書く升目`}
                    onInteract={() => setActiveCharIndex(idx)}
                  />
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-2 sm:items-center">
                <label className="flex flex-col gap-1.5 text-xs text-[var(--text-muted)]">
                  <span className="flex items-center justify-between">
                    <span>透かしの濃さ</span>
                    <span className="font-mono tabular-nums text-[var(--text-ink)]">
                      {Math.round((showWatermark ? watermarkOpacity : 0) * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={5}
                    value={Math.round((showWatermark ? watermarkOpacity : 0) * 100)}
                    onChange={(e) => {
                      const val = Number(e.target.value) / 100;
                      setShowWatermark(val > 0);
                      setWatermarkOpacity(val > 0 ? val : 0.18);
                    }}
                    className="h-2 w-full cursor-pointer accent-[var(--accent-ai)]"
                  />
                </label>

                <label className="inline-flex cursor-pointer items-center justify-start gap-2 text-xs text-[var(--text-muted)] sm:justify-end">
                  <input
                    type="checkbox"
                    checked={showDiagonals}
                    onChange={(e) => setShowDiagonals(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-ai)]"
                  />
                  ななめの補助線を表示
                </label>
              </div>

              <button
                type="button"
                onClick={handleRecognizeWord}
                disabled={isRecognizing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-60 whitespace-nowrap"
              >
                <ScanText className="h-4 w-4" />
                {isRecognizing ? progressText || '読み取り中…' : '語彙を読む'}
              </button>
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

        {/* Concept Deck */}
        <div className={`space-y-6 lg:col-span-5 ${deckOrderClass}`}>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
              <div>
                <div className="text-xs text-[var(--text-muted)]">書く語彙（全 {wordChars.length} 字）</div>
                <div className="mt-1.5 font-kyokasho text-5xl font-semibold leading-tight text-[var(--text-ink)]">
                  {revealWord ? selectedEntry.word : selectedEntry.katakana}
                </div>
                <div className="mt-1 text-sm text-[var(--text-muted)]">
                  {selectedEntry.reading}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRevealWord((prev) => !prev)}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
              >
                {revealWord ? 'カタカナに戻す' : '語彙の漢字を見る'}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>
                代表字 <strong className="font-kyokasho font-semibold text-[var(--text-ink)]">{selectedEntry.kanji}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                部首 <strong className="font-kyokasho font-semibold text-[var(--text-ink)]">{selectedEntry.radical}</strong>（{selectedEntry.radicalName}）
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                総画 <strong className="font-medium text-[var(--text-ink)]">{selectedEntry.strokes}画</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                四角号碼 <strong className="font-medium text-[var(--text-ink)]">{selectedEntry.fourCorner}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {getUnicodeHex(selectedEntry.kanji)}
              </span>
            </div>

            <div className="mt-5 rounded-lg bg-[var(--bg-canvas)] p-4">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                例文（対象の語彙だけカタカナ表記）
              </div>
              <p className="mt-2 font-kyokasho text-lg leading-relaxed text-[var(--text-ink)]">
                {exampleSegments.map((seg, i) =>
                  seg.isTarget ? (
                    <span
                      key={i}
                      className="mx-0.5 border-b-2 border-[var(--accent-ai)] px-1 font-sans font-semibold text-[var(--accent-ai)]"
                    >
                      {revealWord ? selectedEntry.word : seg.text}
                    </span>
                  ) : (
                    <span key={i}>{seg.text}</span>
                  )
                )}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
                意味：{selectedEntry.meaning}
              </p>
              {selectedEntry.note && (
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
                  書き方の要点：{selectedEntry.note}
                </p>
              )}
            </div>
          </div>

          {/* Recognition & Self-Learning Panel (per character inside the word) */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-ink)]">
                手書き認識と自己学習
              </h2>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">
                「{activeChar}」{learnedCountForActive} 件 · 全体 {learnedSamples.length} 件
              </span>
            </div>

            {Object.keys(charResults).length > 0 && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)]">読み取り結果</span>
                  <span className="font-kyokasho text-lg font-semibold text-[var(--text-ink)] tracking-widest">
                    {recognizedSummary}
                  </span>
                </div>
                {wordChars.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {wordChars.map((ch, idx) => {
                      const res = charResults[idx];
                      const selected = idx === safeActiveIdx;
                      const matched = res?.candidates[0]?.kanji === ch;
                      return (
                        <button
                          key={`res-tab-${idx}`}
                          type="button"
                          onClick={() => setActiveCharIndex(idx)}
                          className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            selected
                              ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] font-semibold text-[var(--accent-ai)]'
                              : matched
                                ? 'border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] text-[var(--accent-tokiwa)]'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                          }`}
                        >
                          {idx + 1}文字目：{res ? res.candidates[0]?.kanji ?? '？' : '未読'}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {feedbackBanner && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-tokiwa)]"
              >
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{feedbackBanner}</span>
              </div>
            )}

            {activeResult ? (
              <div className="space-y-4">
                {activeResult.notice && (
                  <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-muted)]">
                    {activeResult.notice}
                  </p>
                )}

                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{safeActiveIdx + 1}文字目の候補（押すと記憶）</span>
                  <span>{activeResult.ocrUsed ? 'Tesseract.js＋学習' : '字形照合＋学習'}</span>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {activeResult.candidates.slice(0, 8).map((cand) => {
                    const isTarget = cand.kanji === activeChar;
                    const srcLabels = cand.sources
                      .map((s) => (s === 'learned' ? '学習' : s === 'ocr' ? '読取' : '字形'))
                      .join('·');
                    return (
                      <button
                        key={cand.kanji}
                        type="button"
                        onClick={() => handleConfirmLearn(cand.kanji, safeActiveIdx)}
                        className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 transition-colors ${
                          isTarget
                            ? 'border-[var(--accent-ai)] bg-[var(--accent-ai-soft)] text-[var(--accent-ai)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span className="font-kyokasho text-2xl leading-none">{cand.kanji}</span>
                        <span className="mt-1 text-[10px] text-[var(--text-muted)] whitespace-nowrap">
                          {srcLabels}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
                  <button
                    type="button"
                    onClick={() => handleConfirmLearn(activeChar, safeActiveIdx)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-tokiwa)] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:opacity-90 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    「{activeChar}」として記憶
                  </button>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={2}
                      value={customLearnChar}
                      onChange={(e) => setCustomLearnChar(e.target.value)}
                      placeholder="別の文字"
                      aria-label="別の文字として記憶する入力欄"
                      className="w-20 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm text-[var(--text-ink)]"
                    />
                    <button
                      type="button"
                      disabled={!customLearnChar.trim()}
                      onClick={() => handleConfirmLearn(customLearnChar, safeActiveIdx)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
                    >
                      訂正記憶
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
                各升目に語彙を書き、「語彙を読む」を押すと一文字ずつ判定・学習できます。
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="border-t border-[var(--border-hairline)] pt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            語彙の選択（全 {entries.length} 語）
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            押した語彙を上の升目で練習できます
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
          {entries.map((entry) => {
            const active = entry.id === selectedEntry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onSelectEntry(entry)}
                className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2.5 transition-colors ${
                  active
                    ? 'border-[var(--accent-ai)] bg-[var(--accent-ai)] text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="font-kyokasho text-lg font-semibold leading-none truncate max-w-full">
                  {entry.word}
                </span>
                <span
                  className={`mt-1 text-[10px] truncate max-w-full ${
                    active ? 'text-white/85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {entry.reading}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
