import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { loadKanjiStrokePaths } from '../utils/kanjiVgLoader';

interface StrokeOrderViewerProps {
  kanji: string;
  darkMode?: boolean;
}

type PlaySpeed = 'slow' | 'normal' | 'fast';

const SPEED_MS: Record<PlaySpeed, number> = {
  slow: 980,
  normal: 620,
  fast: 360,
};

export const StrokeOrderViewer: React.FC<StrokeOrderViewerProps> = ({
  kanji,
  darkMode = false,
}) => {
  const [paths, setPaths] = useState<string[]>([]);
  const [source, setSource] = useState<'bundled' | 'kanjivg' | 'none'>('none');
  const [loading, setLoading] = useState(true);
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaySpeed>('normal');
  const [showNumbers, setShowNumbers] = useState(true);
  const pathRefs = useRef<Array<SVGPathElement | null>>([]);
  const [lengths, setLengths] = useState<number[]>([]);
  const [animProgress, setAnimProgress] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setIsPlaying(false);
    setCurrentStep(0);
    setAnimProgress(1);

    loadKanjiStrokePaths(kanji).then((res) => {
      if (!active) return;
      setPaths(res.paths);
      setSource(res.source);
      setCurrentStep(res.paths.length);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [kanji]);

  useEffect(() => {
    const measured = paths.map((_, idx) => {
      const el = pathRefs.current[idx];
      if (!el) return 120;
      try {
        return Math.max(1, el.getTotalLength());
      } catch {
        return 120;
      }
    });
    setLengths(measured);
  }, [paths]);

  useEffect(() => {
    if (!isPlaying || paths.length === 0) return;

    const strokeIndex = currentStep;
    if (strokeIndex >= paths.length) {
      setIsPlaying(false);
      return;
    }

    const duration = SPEED_MS[speed];
    const start = performance.now();
    let frameId = 0;
    setAnimProgress(0);

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - start) / duration);
      setAnimProgress(ratio);
      if (ratio < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setCurrentStep((prev) => {
          const next = prev + 1;
          if (next >= paths.length) {
            setIsPlaying(false);
          }
          return next;
        });
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, currentStep, paths.length, speed]);

  const handleTogglePlay = () => {
    if (paths.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (currentStep >= paths.length) {
      setCurrentStep(0);
    }
    setIsPlaying(true);
  };

  const handleRestart = () => {
    setIsPlaying(false);
    setCurrentStep(0);
    setAnimProgress(0);
    setIsPlaying(true);
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setAnimProgress(1);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const handleNext = () => {
    setIsPlaying(false);
    setAnimProgress(1);
    setCurrentStep((prev) => Math.min(paths.length, prev + 1));
  };

  const badgePositions = useMemo(() => {
    const raw = paths.map((d) => {
      const match = d.match(/M\s*([0-9.]+)[,\s]+([0-9.]+)/i);
      if (!match) return { x: 10, y: 10 };
      return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
    });

    const placed: Array<{ x: number; y: number }> = [];
    const minDist = 8.4;

    for (const pt of raw) {
      let cx = Math.max(6, Math.min(103, pt.x - 1.5));
      let cy = Math.max(6, Math.min(103, pt.y - 2.5));

      for (let iter = 0; iter < 6; iter++) {
        for (const other of placed) {
          const dx = cx - other.x;
          const dy = cy - other.y;
          const dist = Math.hypot(dx, dy);
          if (dist < minDist) {
            const angle = dist > 0.01 ? Math.atan2(dy, dx) : Math.PI * 0.25;
            const push = minDist - dist + 0.8;
            cx = Math.max(6, Math.min(103, cx + Math.cos(angle) * push));
            cy = Math.max(6, Math.min(103, cy + Math.sin(angle) * push));
          }
        }
      }

      placed.push({ x: cx, y: cy });
    }
    return placed;
  }, [paths]);

  const strokeDoneColor = darkMode ? '#EEF1F4' : '#181B1F';
  const strokeBgColor = darkMode ? '#334155' : '#E2E8F0';
  const activeStrokeColor = darkMode ? '#E87268' : '#B43228';
  const badgeColor = darkMode ? '#5AA3E0' : '#0F4C81';

  return (
    <div className="flex flex-col gap-4">
      <div className="relative mx-auto w-full max-w-[400px] aspect-square overflow-hidden rounded-lg border-2 border-[var(--grid-border)] bg-[var(--grid-paper)] shadow-xs">
        <svg
          viewBox="0 0 109 109"
          className="h-full w-full"
          role="img"
          aria-label={`「${kanji}」の書き順表示`}
        >
          <line
            x1="54.5"
            y1="0"
            x2="54.5"
            y2="109"
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth="0.55"
            strokeDasharray="2.5 2"
          />
          <line
            x1="0"
            y1="54.5"
            x2="109"
            y2="54.5"
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth="0.55"
            strokeDasharray="2.5 2"
          />

          {paths.map((d, idx) => (
            <path
              key={`bg-${idx}`}
              d={d}
              fill="none"
              stroke={strokeBgColor}
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {paths.map((d, idx) => {
            const len = lengths[idx] ?? 120;
            const isDone = idx < currentStep;
            const isCurrent = isPlaying && idx === currentStep;
            const dashOffset = isDone ? 0 : isCurrent ? len * (1 - animProgress) : len;
            const color = isCurrent ? activeStrokeColor : strokeDoneColor;

            return (
              <path
                key={`fg-${idx}`}
                ref={(el) => {
                  pathRefs.current[idx] = el;
                }}
                d={d}
                fill="none"
                stroke={color}
                strokeWidth="4.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={len}
                strokeDashoffset={dashOffset}
                style={{ opacity: isDone || isCurrent ? 1 : 0 }}
              />
            );
          })}

          {showNumbers &&
            paths.map((_, idx) => {
              const pt = badgePositions[idx] ?? { x: 10, y: 10 };
              const isHighlighted =
                (isPlaying && idx === currentStep) || (!isPlaying && idx === currentStep - 1);
              if (idx > currentStep && currentStep < paths.length) return null;
              return (
                <g key={`num-${idx}`} transform={`translate(${pt.x}, ${pt.y})`}>
                  <circle
                    r="3.6"
                    fill={isHighlighted ? activeStrokeColor : badgeColor}
                    fillOpacity={isHighlighted ? 0.96 : 0.92}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={darkMode && !isHighlighted ? '#0B1220' : '#FFFFFF'}
                    fontSize="4.1"
                    fontWeight="600"
                    className="font-mono"
                  >
                    {idx + 1}
                  </text>
                </g>
              );
            })}
        </svg>

        {!loading && source === 'none' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--grid-paper)]/95 p-6 text-center">
            <span className="font-kyokasho text-8xl text-[var(--text-ink)] leading-none">
              {kanji}
            </span>
            <p className="mt-4 text-xs leading-relaxed text-[var(--text-muted)]">
              この文字の書き順の軌跡は手元の資料に未収録です。
            </p>
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[var(--grid-paper)]/80 text-xs text-[var(--text-muted)]">
            書き順を読み込み中…
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={paths.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-ai)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {isPlaying ? '一時停止' : '再生'}
          </button>
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentStep <= 0 || paths.length === 0}
            aria-label="一手戻る"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            disabled={currentStep >= paths.length || paths.length === 0}
            aria-label="一手進む"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRestart}
            disabled={paths.length === 0}
            aria-label="最初から再生"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {Math.min(currentStep, paths.length)} / {paths.length} 画
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3 text-xs">
        <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
          {([
            ['slow', 'ゆっくり'],
            ['normal', '標準'],
            ['fast', '速い'],
          ] as Array<[PlaySpeed, string]>).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setSpeed(val)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                speed === val
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-muted)]">
          <input
            type="checkbox"
            checked={showNumbers}
            onChange={(e) => setShowNumbers(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-ai)]"
          />
          画番号を表示
        </label>
      </div>
    </div>
  );
};
