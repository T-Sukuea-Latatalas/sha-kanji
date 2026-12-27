import React, { useEffect, useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { loadStrokeAnimationData, StrokeAnimationData } from '../utils/kanjiVgLoader';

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

const EMPTY_DATA: StrokeAnimationData = {
  viewBox: 1024,
  outlines: [],
  medians: [],
  source: 'none',
};

export const StrokeOrderViewer: React.FC<StrokeOrderViewerProps> = ({
  kanji,
  darkMode = false,
}) => {
  const reactId = useId();
  const idPrefix = useMemo(
    () => `sha-acjk-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [reactId]
  );

  const [animData, setAnimData] = useState<StrokeAnimationData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaySpeed>('normal');
  const [showNumbers, setShowNumbers] = useState(true);
  const [showGuideLines, setShowGuideLines] = useState(false);
  const [animProgress, setAnimProgress] = useState(1);

  const { viewBox, outlines, medians, source } = animData;
  const strokeCount = medians.length;
  const hasOutlines = outlines.length > 0 && outlines.length === medians.length;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setIsPlaying(false);
    setCurrentStep(0);
    setAnimProgress(1);

    loadStrokeAnimationData(kanji).then((res) => {
      if (!active) return;
      setAnimData(res);
      setCurrentStep(res.medians.length);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [kanji]);

  useEffect(() => {
    if (!isPlaying || strokeCount === 0) return;

    if (currentStep >= strokeCount) {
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
          if (next >= strokeCount) {
            setIsPlaying(false);
          }
          return next;
        });
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, currentStep, strokeCount, speed]);

  const handleTogglePlay = () => {
    if (strokeCount === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (currentStep >= strokeCount) {
      setCurrentStep(0);
    }
    setIsPlaying(true);
  };

  const handleRestart = () => {
    if (strokeCount === 0) return;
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
    setCurrentStep((prev) => Math.min(strokeCount, prev + 1));
  };

  const badgePositions = useMemo(() => {
    const scale = viewBox / 109;
    const minCoord = 6 * scale;
    const maxCoord = viewBox - 6 * scale;
    const minDist = 7.8 * scale;

    const raw = medians.map((d) => {
      const match = d.match(/M\s*(-?[0-9.]+)[,\s]+(-?[0-9.]+)/i);
      if (!match) return { x: minCoord, y: minCoord };
      return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
    });

    const placed: Array<{ x: number; y: number }> = [];
    for (const pt of raw) {
      let cx = Math.max(minCoord, Math.min(maxCoord, pt.x - 1.2 * scale));
      let cy = Math.max(minCoord, Math.min(maxCoord, pt.y - 2.0 * scale));

      for (let iter = 0; iter < 6; iter++) {
        for (const other of placed) {
          const dx = cx - other.x;
          const dy = cy - other.y;
          const dist = Math.hypot(dx, dy);
          if (dist < minDist) {
            const angle = dist > 0.01 ? Math.atan2(dy, dx) : Math.PI * 0.25;
            const push = minDist - dist + 0.6 * scale;
            cx = Math.max(minCoord, Math.min(maxCoord, cx + Math.cos(angle) * push));
            cy = Math.max(minCoord, Math.min(maxCoord, cy + Math.sin(angle) * push));
          }
        }
      }

      placed.push({ x: cx, y: cy });
    }
    return placed;
  }, [medians, viewBox]);

  const strokeDoneColor = darkMode ? '#EEF1F4' : '#181B1F';
  const ghostGlyphColor = darkMode ? 'rgba(238, 241, 244, 0.14)' : 'rgba(24, 27, 31, 0.11)';
  const guideStrokeColor = darkMode ? 'rgba(90, 163, 224, 0.55)' : 'rgba(15, 76, 129, 0.42)';
  const activeStrokeColor = darkMode ? '#E87268' : '#B43228';
  const badgeColor = darkMode ? '#5AA3E0' : '#0F4C81';

  const mid = viewBox / 2;
  const gridStrokeWidth = viewBox === 1024 ? 4.5 : 0.55;
  const gridDash = viewBox === 1024 ? '22 18' : '2.5 2';
  const brushClipWidth = viewBox === 1024 ? 168 : 6.2;
  const guideWidth = viewBox === 1024 ? 10 : 1.2;
  const guideDash = viewBox === 1024 ? '18 16' : '2 1.8';
  const badgeRadius = viewBox === 1024 ? 30 : 3.6;
  const badgeFontSize = viewBox === 1024 ? 34 : 4.1;

  const hasActiveStroke = isPlaying && currentStep < strokeCount;
  const activeDashOffset = 1000 * (1 - animProgress);

  const sourceLabel =
    source === 'subanimj'
      ? 'subAnimJ · animCJK'
      : source === 'animcjk'
        ? 'animCJK'
        : source === 'kanjivg'
          ? 'KanjiVG'
          : source === 'bundled'
            ? 'animCJK'
            : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="relative mx-auto w-full max-w-[380px] aspect-square overflow-hidden rounded-lg border-2 border-[var(--grid-border)] bg-[var(--grid-paper)] shadow-xs">
        <svg
          viewBox={`0 0 ${viewBox} ${viewBox}`}
          className="h-full w-full"
          role="img"
          aria-label={`「${kanji}」の教科書体書き順表示`}
        >
          {hasOutlines && (
            <defs>
              {outlines.map((d, idx) => (
                <path key={`def-out-${idx}`} id={`${idPrefix}-out-${idx}`} d={d} />
              ))}
              {hasActiveStroke && (
                <clipPath id={`${idPrefix}-clip-${currentStep}`}>
                  <use href={`#${idPrefix}-out-${currentStep}`} />
                </clipPath>
              )}
            </defs>
          )}

          {/* Cross-leader grid (十字リーダー入り升目) */}
          <line
            x1={mid}
            y1={0}
            x2={mid}
            y2={viewBox}
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth={gridStrokeWidth}
            strokeDasharray={gridDash}
          />
          <line
            x1={0}
            y1={mid}
            x2={viewBox}
            y2={mid}
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth={gridStrokeWidth}
            strokeDasharray={gridDash}
          />

          {hasOutlines ? (
            <>
              {/* Exact ghost silhouette of every brush stroke */}
              <g aria-hidden="true">
                {outlines.map((d, idx) => (
                  <path key={`ghost-${idx}`} d={d} fill={ghostGlyphColor} />
                ))}
              </g>

              {/* Completed strokes rendered as razor-sharp textbook/calligraphic fills */}
              <g>
                {outlines.map((d, idx) =>
                  idx < currentStep ? (
                    <path
                      key={`done-${idx}`}
                      d={d}
                      fill={
                        !isPlaying && idx === currentStep - 1 && currentStep < strokeCount
                          ? activeStrokeColor
                          : strokeDoneColor
                      }
                    />
                  ) : null
                )}
              </g>

              {/* Active stroke smoothly clipped to its exact single-stroke outline */}
              {hasActiveStroke && (
                <path
                  d={medians[currentStep]}
                  fill="none"
                  stroke={activeStrokeColor}
                  strokeWidth={brushClipWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1000}
                  strokeDasharray="1000 1200"
                  strokeDashoffset={activeDashOffset}
                  clipPath={`url(#${idPrefix}-clip-${currentStep})`}
                />
              )}
            </>
          ) : (
            <>
              {/* Fallback vector stroke playback for rare characters without outlines */}
              <g aria-hidden="true">
                {medians.map((d, idx) => (
                  <path
                    key={`fb-ghost-${idx}`}
                    d={d}
                    fill="none"
                    stroke={ghostGlyphColor}
                    strokeWidth={brushClipWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </g>
              <g>
                {medians.map((d, idx) =>
                  idx < currentStep ? (
                    <path
                      key={`fb-done-${idx}`}
                      d={d}
                      fill="none"
                      stroke={
                        !isPlaying && idx === currentStep - 1 && currentStep < strokeCount
                          ? activeStrokeColor
                          : strokeDoneColor
                      }
                      strokeWidth={brushClipWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null
                )}
              </g>
              {hasActiveStroke && (
                <path
                  d={medians[currentStep]}
                  fill="none"
                  stroke={activeStrokeColor}
                  strokeWidth={brushClipWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1000}
                  strokeDasharray="1000 1200"
                  strokeDashoffset={activeDashOffset}
                />
              )}
            </>
          )}

          {/* Optional centerline stroke guide overlay */}
          {showGuideLines &&
            medians.map((d, idx) => (
              <path
                key={`guide-${idx}`}
                d={d}
                fill="none"
                stroke={idx === currentStep && isPlaying ? activeStrokeColor : guideStrokeColor}
                strokeWidth={guideWidth}
                strokeDasharray={guideDash}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

          {/* Stroke order badges with collision avoidance */}
          {showNumbers &&
            medians.map((_, idx) => {
              const pt = badgePositions[idx] ?? { x: badgeRadius * 2, y: badgeRadius * 2 };
              const isHighlighted =
                (isPlaying && idx === currentStep) ||
                (!isPlaying && idx === currentStep - 1 && currentStep < strokeCount);
              if (idx > currentStep && currentStep < strokeCount) return null;
              return (
                <g key={`num-${idx}`} transform={`translate(${pt.x}, ${pt.y})`}>
                  <circle
                    r={badgeRadius}
                    fill={isHighlighted ? activeStrokeColor : badgeColor}
                    fillOpacity={isHighlighted ? 0.96 : 0.92}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={darkMode && !isHighlighted ? '#0B1220' : '#FFFFFF'}
                    fontSize={badgeFontSize}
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
            disabled={strokeCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-ai)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-ai-hover)] disabled:opacity-40 whitespace-nowrap"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {isPlaying ? '一時停止' : '再生'}
          </button>
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentStep <= 0 || strokeCount === 0}
            aria-label="一手戻る"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            disabled={currentStep >= strokeCount || strokeCount === 0}
            aria-label="一手進む"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRestart}
            disabled={strokeCount === 0}
            aria-label="最初から再生"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {Math.min(currentStep, strokeCount)} / {strokeCount} 画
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

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--text-muted)]">
            <input
              type="checkbox"
              checked={showNumbers}
              onChange={(e) => setShowNumbers(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-ai)]"
            />
            画番号
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--text-muted)]">
            <input
              type="checkbox"
              checked={showGuideLines}
              onChange={(e) => setShowGuideLines(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-ai)]"
            />
            筆路の目安
          </label>
        </div>
      </div>

      {sourceLabel && (
        <p className="text-[10px] text-[var(--text-muted)] text-right">
          {sourceLabel}
        </p>
      )}
    </div>
  );
};
