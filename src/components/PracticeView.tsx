import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Check, ScanText, BookOpen, PenTool } from 'lucide-react';
import { Handedness, KanjiEntry, LearnedSample, RecognitionCandidate } from '../types/kanji';
import { KanjiCanvas, KanjiCanvasHandle } from './KanjiCanvas';
import { StrokeOrderViewer } from './StrokeOrderViewer';
import { getUnicodeHex, replaceWordWithKatakana } from '../utils/kanjiLogic';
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
  const canvasRef = useRef<KanjiCanvasHandle | null>(null);
  const [stageMode, setStageMode] = useState<StageMode>('write');
  const [showWatermark, setShowWatermark] = useState(true);
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.18);
  const [showDiagonals, setShowDiagonals] = useState(false);
  const [revealWord, setRevealWord] = useState(false);

  const [isRecognizing, setIsRecognizing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [candidates, setCandidates] = useState<RecognitionCandidate[]>([]);
  const [recognitionNotice, setRecognitionNotice] = useState<string | null>(null);
  const [ocrUsed, setOcrUsed] = useState<boolean | null>(null);
  const [lastFeatures, setLastFeatures] = useState<CanvasFeatures | null>(null);
  const [lastStrokeCount, setLastStrokeCount] = useState(0);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [customLearnChar, setCustomLearnChar] = useState('');

  const currentIdx = useMemo(
    () => entries.findIndex((e) => e.id === selectedEntry.id),
    [entries, selectedEntry.id]
  );

  const knownKanjiList = useMemo(
    () => Array.from(new Set(entries.map((e) => e.kanji))),
    [entries]
  );

  const learnedCountForCurrent = useMemo(
    () => learnedSamples.filter((s) => s.kanji === selectedEntry.kanji).length,
    [learnedSamples, selectedEntry.kanji]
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
    canvasRef.current?.clear();
    setCandidates([]);
    setRecognitionNotice(null);
    setOcrUsed(null);
    setLastFeatures(null);
    setFeedbackBanner(null);
    setRevealWord(false);
    setCustomLearnChar('');
  }, [selectedEntry.id]);

  const handleRecognize = async () => {
    const canvas = canvasRef.current?.getCanvas();
    const strokes = canvasRef.current?.getStrokeCount() ?? 0;
    if (!canvas) return;

    setIsRecognizing(true);
    setRecognitionNotice(null);
    setFeedbackBanner(null);
    setProgressText('文字を読み取り中…');

    try {
      const result = await recognizeHandwriting({
        canvas,
        strokeCount: strokes,
        knownKanjiList,
        learnedSamples,
        useTesseract: true,
        onProgress: (status) => setProgressText(status),
      });
      setCandidates(result.candidates);
      setOcrUsed(result.ocrUsed);
      setRecognitionNotice(result.notice ?? null);
      setLastFeatures(result.features);
      setLastStrokeCount(strokes);
      if (result.features.inkPixels > 0) {
        onRecordStudyEvent('practice');
      }
    } finally {
      setIsRecognizing(false);
      setProgressText('');
    }
  };

  const handleConfirmLearn = (kanjiChar: string) => {
    if (!lastFeatures || !kanjiChar.trim()) return;
    const ch = kanjiChar.trim()[0];
    const updated = recordLearnedSample({
      kanji: ch,
      features: lastFeatures,
      strokeCount: lastStrokeCount,
      currentSamples: learnedSamples,
    });
    onLearnedSamplesChange(updated);
    onRecordStudyEvent('learned');
    const totalForChar = updated.filter((s) => s.kanji === ch).length;
    setFeedbackBanner(
      `「${ch}」の手書きの特徴を記憶しました（この字の記録 ${totalForChar} 件）。次回から判定精度に反映されます。`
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

  // Handedness swaps writing stage and info deck ergonomically:
  // right-handed: info left, canvas right (hand does not cover example sentence)
  // left-handed: canvas left, info right
  const stageOrderClass = handedness === 'right' ? 'lg:order-2' : 'lg:order-1';
  const deckOrderClass = handedness === 'right' ? 'lg:order-1' : 'lg:order-2';

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold tracking-tight text-[var(--text-ink)] sm:text-4xl">
            学び場
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            漢字を、感じろ。十字リーダーと教科書体で一画ずつ向き合います。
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
        {/* Writing Stage */}
        <div
          className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 lg:col-span-6 ${stageOrderClass}`}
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
                書いて練習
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
              <button
                type="button"
                onClick={() => setShowWatermark((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
              >
                {showWatermark ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                透かし：{showWatermark ? 'あり' : 'なし'}
              </button>
            )}
          </div>

          {stageMode === 'write' ? (
            <div className="space-y-5">
              <KanjiCanvas
                ref={canvasRef}
                watermarkChar={selectedEntry.kanji}
                watermarkOpacity={showWatermark ? watermarkOpacity : 0}
                showDiagonals={showDiagonals}
                darkMode={darkMode}
                sizeLabel={`「${selectedEntry.kanji}」を書くための升目`}
              />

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
                onClick={handleRecognize}
                disabled={isRecognizing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-ai)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-60 whitespace-nowrap"
              >
                <ScanText className="h-4 w-4" />
                {isRecognizing ? progressText || '読み取り中…' : '文字を読む'}
              </button>
            </div>
          ) : (
            <StrokeOrderViewer kanji={selectedEntry.kanji} darkMode={darkMode} />
          )}
        </div>

        {/* Concept Deck */}
        <div className={`space-y-6 lg:col-span-6 ${deckOrderClass}`}>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
              <div className="flex items-baseline gap-5">
                <span className="font-kyokasho text-7xl font-semibold leading-none text-[var(--text-ink)]">
                  {selectedEntry.kanji}
                </span>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">対象の熟語</div>
                  <div className="mt-1 font-kyokasho text-2xl font-semibold text-[var(--text-ink)]">
                    {revealWord ? selectedEntry.word : selectedEntry.katakana}
                  </div>
                  <div className="mt-0.5 text-sm text-[var(--text-muted)]">
                    {selectedEntry.reading}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRevealWord((prev) => !prev)}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] whitespace-nowrap"
              >
                {revealWord ? 'カタカナに戻す' : '熟語の漢字を見る'}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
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

            <div className="mt-6 rounded-lg bg-[var(--bg-canvas)] p-5">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                例文（対象の熟語だけカタカナ表記）
              </div>
              <p className="mt-2 font-kyokasho text-xl leading-relaxed text-[var(--text-ink)]">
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

            {(selectedEntry.onYomi.length > 0 || selectedEntry.kunYomi.length > 0) && (
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {selectedEntry.onYomi.length > 0 && (
                  <div>
                    <span className="mr-2 text-xs text-[var(--text-muted)]">音読み</span>
                    <span className="text-[var(--text-ink)]">{selectedEntry.onYomi.join('・')}</span>
                  </div>
                )}
                {selectedEntry.kunYomi.length > 0 && (
                  <div>
                    <span className="mr-2 text-xs text-[var(--text-muted)]">訓読み</span>
                    <span className="text-[var(--text-ink)]">{selectedEntry.kunYomi.join('・')}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Recognition & Self-Learning Panel */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-ink)]">
                手書き認識と自己学習
              </h2>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">
                「{selectedEntry.kanji}」{learnedCountForCurrent} 件 · 全体 {learnedSamples.length} 件
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
              Tesseract.js による文字読み取りと、あなたが正解として記録した書き癖の特徴を組み合わせて判定します。確認・修正を重ねるほど精度が高まります。
            </p>

            {recognitionNotice && (
              <p className="mt-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {recognitionNotice}
              </p>
            )}

            {feedbackBanner && (
              <div
                role="status"
                className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--accent-tokiwa)]/40 bg-[var(--accent-tokiwa-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-tokiwa)]"
              >
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{feedbackBanner}</span>
              </div>
            )}

            {candidates.length > 0 ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>認識候補（押すとその字として学習）</span>
                  <span>{ocrUsed ? 'Tesseract.js＋手元学習' : '手元字形照合＋学習'}</span>
                </div>

                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {candidates.map((cand) => {
                    const isTarget = cand.kanji === selectedEntry.kanji;
                    const srcLabels = cand.sources
                      .map((s) => (s === 'learned' ? '学習' : s === 'ocr' ? '読取' : '字形'))
                      .join('·');
                    return (
                      <button
                        key={cand.kanji}
                        type="button"
                        onClick={() => handleConfirmLearn(cand.kanji)}
                        className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2.5 transition-colors ${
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
                    onClick={() => handleConfirmLearn(selectedEntry.kanji)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-tokiwa)] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:opacity-90 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    「{selectedEntry.kanji}」として記憶
                  </button>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={2}
                      value={customLearnChar}
                      onChange={(e) => setCustomLearnChar(e.target.value)}
                      placeholder="別の漢字"
                      aria-label="別の漢字として記憶する入力欄"
                      className="w-24 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm text-[var(--text-ink)]"
                    />
                    <button
                      type="button"
                      disabled={!customLearnChar.trim()}
                      onClick={() => handleConfirmLearn(customLearnChar)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
                    >
                      訂正して記憶
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
                升目に「{selectedEntry.kanji}」を書き、「文字を読む」を押すと候補が表示されます。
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
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-12">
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
                <span className="font-kyokasho text-2xl leading-none">{entry.kanji}</span>
                <span
                  className={`mt-1 text-[11px] truncate max-w-full ${
                    active ? 'text-white/85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {entry.word}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
