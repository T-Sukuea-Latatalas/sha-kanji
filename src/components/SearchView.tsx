import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, PenTool, ScanSearch, Search, X } from 'lucide-react';
import { Handedness, KanjiEntry, LearnedSample, RecognitionCandidate } from '../types/kanji';
import { filterKanjiEntries, getUnicodeHex, splitWordChars } from '../utils/kanjiLogic';
import {
  computeFourCornerFromCanvasStrokes,
  detectFourCornerForKanji,
  FourCornerDetectionResult,
} from '../utils/fourCornerDetector';
import { KanjiCanvas, KanjiCanvasHandle } from './KanjiCanvas';
import { recognizeHandwriting } from '../utils/handwritingEngine';

interface SearchViewProps {
  entries: KanjiEntry[];
  learnedSamples: LearnedSample[];
  onPickEntry: (entry: KanjiEntry) => void;
  handedness: Handedness;
  darkMode: boolean;
  initialOpenDraw?: boolean;
}

export const SearchView: React.FC<SearchViewProps> = ({
  entries,
  learnedSamples,
  onPickEntry,
  handedness,
  darkMode,
  initialOpenDraw = false,
}) => {
  const [query, setQuery] = useState('');
  const [radical, setRadical] = useState('');
  const [strokesInput, setStrokesInput] = useState('');
  const [fourCorner, setFourCorner] = useState('');
  const [showDrawPanel, setShowDrawPanel] = useState(initialOpenDraw);
  const [showFcGuide, setShowFcGuide] = useState(false);

  const canvasRef = useRef<KanjiCanvasHandle | null>(null);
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

  const uniqueRadicals = useMemo(
    () =>
      Array.from(new Map(entries.map((e) => [e.radical, e.radicalName])).entries()).sort(
        (a, b) => a[0].localeCompare(b[0], 'ja')
      ),
    [entries]
  );

  const knownKanjiList = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      splitWordChars(e.word).forEach((ch) => set.add(ch));
    });
    return Array.from(set);
  }, [entries]);

  const parsedStrokes = strokesInput.trim() ? parseInt(strokesInput.trim(), 10) : null;

  const results = useMemo(
    () =>
      filterKanjiEntries(entries, {
        query,
        radical,
        strokes: Number.isFinite(parsedStrokes) ? parsedStrokes : null,
        fourCornerPrefix: fourCorner,
      }),
    [entries, query, radical, parsedStrokes, fourCorner]
  );

  const hasFilters = Boolean(query || radical || strokesInput || fourCorner);

  const handleResetFilters = () => {
    setQuery('');
    setRadical('');
    setStrokesInput('');
    setFourCorner('');
  };

  const handleDrawSearch = async () => {
    const canvas = canvasRef.current?.getCanvas();
    const strokes = canvasRef.current?.getStrokeCount() ?? 0;
    if (!canvas) return;

    setIsRecognizing(true);
    setDrawNotice(null);
    try {
      const res = await recognizeHandwriting({
        canvas,
        strokeCount: strokes,
        knownKanjiList,
        learnedSamples,
        useTesseract: true,
      });
      setDrawCandidates(res.candidates);
      if (res.notice) setDrawNotice(res.notice);
    } finally {
      setIsRecognizing(false);
    }
  };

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
    const matched = entries.find((e) => e.word === ch || e.word.includes(ch));
    if (matched) {
      onPickEntry(matched);
    }
  };

  const drawOrderClass = handedness === 'right' ? 'md:order-2' : 'md:order-1';
  const candOrderClass = handedness === 'right' ? 'md:order-1' : 'md:order-2';

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--border-hairline)] pb-5 md:flex-row md:items-end">
        <div>
          <h1 className="font-kyokasho text-3xl font-semibold text-[var(--text-ink)]">検索</h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            読み・部首・総画・四角号碼、そして「書いて検索」から漢字を探せます。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowDrawPanel((prev) => !prev)}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            showDrawPanel
              ? 'bg-[var(--accent-ai)] text-white'
              : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <PenTool className="h-4 w-4" />
          書いて検索
        </button>
      </section>

      {showDrawPanel && (
        <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:items-start">
            <div className={`md:col-span-5 ${drawOrderClass}`}>
              <KanjiCanvas
                ref={canvasRef}
                compact
                darkMode={darkMode}
                sizeLabel="検索したい漢字を書く升目"
              />
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleDrawSearch}
                  disabled={isRecognizing}
                  className="w-full rounded-lg bg-[var(--accent-ai)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-60"
                >
                  {isRecognizing ? '文字を探しています…' : 'この文字を検索する'}
                </button>
                <button
                  type="button"
                  onClick={handleDetectDrawFourCorner}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <ScanSearch className="h-4 w-4 text-[var(--accent-ai)]" />
                  四角号碼を検出
                </button>
              </div>
            </div>

            <div className={`space-y-4 md:col-span-7 ${candOrderClass}`}>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">手書き候補</h2>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                十字リーダーを頼りに文字を書いてください。学び場で記録した書き癖データも検索に活かされます。
              </p>

              {drawNotice && (
                <p className="rounded-lg bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  {drawNotice}
                </p>
              )}

              {drawCandidates.length > 0 ? (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {drawCandidates.map((cand) => {
                    const inCatalog = entries.some((e) => e.word.includes(cand.kanji));
                    return (
                      <button
                        key={cand.kanji}
                        type="button"
                        onClick={() => applyCandidate(cand.kanji)}
                        className={`flex flex-col items-center justify-center rounded-lg border px-2 py-3 transition-colors ${
                          inCatalog
                            ? 'border-[var(--accent-ai)]/40 bg-[var(--accent-ai-soft)] text-[var(--text-ink)] hover:border-[var(--accent-ai)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span className="font-kyokasho text-3xl leading-none">{cand.kanji}</span>
                        <span className="mt-1.5 text-[10px] text-[var(--text-muted)]">
                          {inCatalog ? '学び場へ' : '語句に反映'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  升目に文字を書いて「この文字を検索する」または「四角号碼を検出」を押してください。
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
                        この号碼で検索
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

      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            読み・漢字・熟語・意味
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
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  収録済みの語彙は登録値を、未収録の漢字は筆画から自動算出した目安を表示します。
                </p>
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

        <div className="mt-4 flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span className="tabular-nums">一致した語彙：{results.length} 件</span>
          {hasFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[var(--accent-ai)] hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              条件をすべて消す
            </button>
          )}
        </div>
      </section>

      {results.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => onPickEntry(entry)}
              className="flex flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent-ai)]/50"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-kyokasho text-2xl font-semibold leading-snug text-[var(--text-ink)] tracking-wide">
                  {entry.word}
                </span>
                <span className="text-xs text-[var(--text-muted)] shrink-0">
                  {entry.reading}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] line-clamp-2">
                {entry.meaning}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-x-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--text-muted)]">
                <span>第{entry.chapter}章</span>
                <span aria-hidden="true">·</span>
                <span>部首 {entry.radical}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{entry.strokes}画</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{entry.fourCorner}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{getUnicodeHex(entry.word)}</span>
              </div>
            </button>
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
