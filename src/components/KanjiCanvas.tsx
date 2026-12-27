import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StrokePath } from '../types/kanji';
import { Eraser, Undo2 } from 'lucide-react';

export interface KanjiCanvasHandle {
  getCanvas: () => HTMLCanvasElement | null;
  getStrokeCount: () => number;
  getStrokes: () => StrokePath[];
  clear: () => void;
  hasInk: () => boolean;
}

export type KanjiSquareSize = 'sm' | 'md' | 'lg' | 'xl';

interface KanjiCanvasProps {
  watermarkChar?: string;
  watermarkOpacity?: number; // 0 to 0.5
  showDiagonals?: boolean;
  brushWidth?: number;
  sizeLabel?: string;
  compact?: boolean;
  wordCell?: boolean;
  verticalRow?: boolean;
  squareSize?: KanjiSquareSize;
  sideContent?: React.ReactNode;
  active?: boolean;
  cellLabel?: string;
  darkMode?: boolean;
  onStrokeChange?: (strokeCount: number) => void;
  onInteract?: () => void;
  ref?: React.Ref<KanjiCanvasHandle>;
}

const INTERNAL_RES = 512;

const VERTICAL_SQUARE_CLASSES: Record<KanjiSquareSize, { box: string; watermark: string }> = {
  sm: {
    box: 'h-[128px] w-[128px] sm:h-[136px] sm:w-[136px]',
    watermark: 'text-[98px] sm:text-[106px]',
  },
  md: {
    box: 'h-[144px] w-[144px] sm:h-[168px] sm:w-[168px]',
    watermark: 'text-[112px] sm:text-[132px]',
  },
  lg: {
    box: 'h-[156px] w-[156px] sm:h-[204px] sm:w-[204px] xl:h-[224px] xl:w-[224px]',
    watermark: 'text-[122px] sm:text-[160px] xl:text-[176px]',
  },
  xl: {
    box: 'h-[200px] w-[200px] sm:h-[268px] sm:w-[268px] xl:h-[304px] xl:w-[304px]',
    watermark: 'text-[156px] sm:text-[212px] xl:text-[240px]',
  },
};

export const KanjiCanvas: React.FC<KanjiCanvasProps> = ({
  watermarkChar = '',
  watermarkOpacity = 0.18,
  showDiagonals = false,
  brushWidth = 14,
  sizeLabel = '手書き練習の升目',
  compact = false,
  wordCell = false,
  verticalRow = false,
  squareSize = 'sm',
  sideContent,
  active = false,
  cellLabel,
  darkMode = false,
  onStrokeChange,
  onInteract,
  ref,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<StrokePath[]>([]);
  const activeStrokeRef = useRef<StrokePath | null>(null);
  const isDrawingRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const inkColor = darkMode ? '#EEF1F4' : '#181B1F';

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, INTERNAL_RES, INTERNAL_RES);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = inkColor;

    const drawStroke = (path: StrokePath) => {
      if (path.length === 0) return;
      if (path.length === 1) {
        ctx.beginPath();
        ctx.fillStyle = inkColor;
        ctx.arc(path[0].x, path[0].y, brushWidth * 0.48, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      for (let i = 1; i < path.length; i++) {
        const prev = path[i - 1];
        const curr = path[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy);
        const dt = Math.max(1, curr.t - prev.t);
        const velocity = dist / dt;
        const pressure = Math.max(0.7, Math.min(1.18, 1.12 - velocity * 0.28));

        ctx.beginPath();
        ctx.lineWidth = brushWidth * pressure;
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
      }
    };

    for (const s of strokesRef.current) {
      drawStroke(s);
    }
    if (activeStrokeRef.current) {
      drawStroke(activeStrokeRef.current);
    }
  }, [brushWidth, inkColor]);

  useEffect(() => {
    redrawAll();
  }, [redrawAll]);

  const handleClear = useCallback(() => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setStrokeCount(0);
    onStrokeChange?.(0);
    redrawAll();
  }, [onStrokeChange, redrawAll]);

  const handleUndo = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    const next = strokesRef.current.length;
    setStrokeCount(next);
    onStrokeChange?.(next);
    redrawAll();
  }, [onStrokeChange, redrawAll]);

  useImperativeHandle(
    ref,
    () => ({
      getCanvas: () => canvasRef.current,
      getStrokeCount: () => strokesRef.current.length,
      getStrokes: () => strokesRef.current.map((s) => [...s]),
      clear: handleClear,
      hasInk: () => strokesRef.current.length > 0,
    }),
    [handleClear]
  );

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, t: Date.now() };
    const rect = canvas.getBoundingClientRect();
    const scaleX = INTERNAL_RES / Math.max(1, rect.width);
    const scaleY = INTERNAL_RES / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      t: Date.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    onInteract?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current = [pt];
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current.push(pt);
    redrawAll();
  };

  const finalizeStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    let nextCount: number | null = null;
    if (activeStrokeRef.current && activeStrokeRef.current.length > 0) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      nextCount = strokesRef.current.length;
      setStrokeCount(nextCount);
    }
    activeStrokeRef.current = null;
    redrawAll();
    if (nextCount !== null) {
      onStrokeChange?.(nextCount);
    }
  };

  if (verticalRow) {
    return (
      <div
        onClick={() => onInteract?.()}
        data-active={active ? 'true' : 'false'}
        className={`flex cursor-pointer items-stretch gap-3 rounded-lg border p-2 transition-colors ${
          active
            ? 'border-[var(--accent-ai)]/60 bg-[var(--accent-ai-soft)]/40'
            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 hover:border-[var(--border-strong)]'
        }`}
      >
        {/* Fixed-size writing square (scales larger when fewer characters leave room) */}
        <div
          className={`relative shrink-0 select-none overflow-hidden rounded-lg border-2 bg-[var(--grid-paper)] shadow-xs transition-colors ${
            VERTICAL_SQUARE_CLASSES[squareSize].box
          } ${
            active
              ? 'border-[var(--accent-ai)] ring-2 ring-[var(--accent-ai)]/20'
              : 'border-[var(--grid-border)]'
          }`}
        >
          <svg
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <line
              x1="50"
              y1="0"
              x2="50"
              y2="100"
              stroke={darkMode ? '#4B5563' : '#94A3B8'}
              strokeWidth="0.55"
              strokeDasharray="2.5 2"
            />
            <line
              x1="0"
              y1="50"
              x2="100"
              y2="50"
              stroke={darkMode ? '#4B5563' : '#94A3B8'}
              strokeWidth="0.55"
              strokeDasharray="2.5 2"
            />
            {showDiagonals && (
              <>
                <line
                  x1="0"
                  y1="0"
                  x2="100"
                  y2="100"
                  stroke={darkMode ? '#374151' : '#CBD5E1'}
                  strokeWidth="0.4"
                  strokeDasharray="2 2.5"
                />
                <line
                  x1="100"
                  y1="0"
                  x2="0"
                  y2="100"
                  stroke={darkMode ? '#374151' : '#CBD5E1'}
                  strokeWidth="0.4"
                  strokeDasharray="2 2.5"
                />
              </>
            )}
          </svg>

          {watermarkChar && watermarkOpacity > 0 && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 flex items-center justify-center font-kyokasho leading-none text-[var(--accent-ai)] ${VERTICAL_SQUARE_CLASSES[squareSize].watermark}`}
              style={{ opacity: watermarkOpacity }}
            >
              {watermarkChar}
            </div>
          )}

          <canvas
            ref={canvasRef}
            width={INTERNAL_RES}
            height={INTERNAL_RES}
            data-testid="practice-word-canvas"
            aria-label={sizeLabel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finalizeStroke}
            onPointerCancel={finalizeStroke}
            onPointerLeave={finalizeStroke}
            className="relative z-10 h-full w-full cursor-crosshair touch-none"
          />
        </div>

        {/* Side status + compact controls */}
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div className="space-y-1.5">
            {cellLabel && (
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span className={active ? 'font-semibold text-[var(--accent-ai)]' : 'font-medium'}>
                  {cellLabel}
                </span>
                <span className="font-mono text-[11px] tabular-nums">{strokeCount} 画</span>
              </div>
            )}
            {sideContent}
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokeCount === 0}
              aria-label="一手戻す"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
            >
              <Undo2 className="h-3 w-3" />
              戻す
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={strokeCount === 0}
              aria-label="すべて消す"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap"
            >
              <Eraser className="h-3 w-3" />
              消す
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {cellLabel && (
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span className={active ? 'font-semibold text-[var(--accent-ai)]' : ''}>
            {cellLabel}
          </span>
          <span className="tabular-nums">{strokeCount} 画</span>
        </div>
      )}
      <div
        onClick={() => onInteract?.()}
        className={`relative mx-auto w-full aspect-square select-none overflow-hidden rounded-lg border-2 bg-[var(--grid-paper)] shadow-xs transition-colors ${
          active
            ? 'border-[var(--accent-ai)] ring-2 ring-[var(--accent-ai)]/20'
            : 'border-[var(--grid-border)]'
        } ${
          wordCell ? 'max-w-[300px]' : compact ? 'max-w-[380px]' : 'max-w-[440px]'
        }`}
      >
        {/* Cross-leader grid (十字リーダー入り升目) */}
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <line
            x1="50"
            y1="0"
            x2="50"
            y2="100"
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth="0.45"
            strokeDasharray="2.5 2"
          />
          <line
            x1="0"
            y1="50"
            x2="100"
            y2="50"
            stroke={darkMode ? '#4B5563' : '#94A3B8'}
            strokeWidth="0.45"
            strokeDasharray="2.5 2"
          />
          {showDiagonals && (
            <>
              <line
                x1="0"
                y1="0"
                x2="100"
                y2="100"
                stroke={darkMode ? '#374151' : '#CBD5E1'}
                strokeWidth="0.35"
                strokeDasharray="2 2.5"
              />
              <line
                x1="100"
                y1="0"
                x2="0"
                y2="100"
                stroke={darkMode ? '#374151' : '#CBD5E1'}
                strokeWidth="0.35"
                strokeDasharray="2 2.5"
              />
            </>
          )}
        </svg>

        {/* Watermark guide character in genuine Kyokashotai textbook font */}
        {watermarkChar && watermarkOpacity > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center font-kyokasho text-[var(--accent-ai)]"
            style={{
              opacity: watermarkOpacity,
              fontSize: wordCell
                ? 'clamp(112px, 16vw, 210px)'
                : compact
                  ? 'clamp(180px, 28vw, 290px)'
                  : '310px',
              lineHeight: 1,
            }}
          >
            {watermarkChar}
          </div>
        )}

        {/* Drawing surface */}
        <canvas
          ref={canvasRef}
          width={INTERNAL_RES}
          height={INTERNAL_RES}
          data-testid={compact ? 'search-kanji-canvas' : wordCell ? 'practice-word-canvas' : 'practice-kanji-canvas'}
          aria-label={sizeLabel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizeStroke}
          onPointerCancel={finalizeStroke}
          onPointerLeave={finalizeStroke}
          className="relative z-10 h-full w-full cursor-crosshair touch-none"
        />
      </div>

      {/* Compact inline toolbar */}
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        {!cellLabel ? (
          <span className="tabular-nums">書いた画数 {strokeCount} 画</span>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={strokeCount === 0}
            aria-label="一手戻す"
            className={`inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap ${
              wordCell ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            <Undo2 className="h-3.5 w-3.5" />
            {wordCell ? '戻す' : '一手戻す'}
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={strokeCount === 0}
            aria-label="すべて消す"
            className={`inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap ${
              wordCell ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
            {wordCell ? '消す' : 'すべて消す'}
          </button>
        </div>
      </div>
    </div>
  );
};
