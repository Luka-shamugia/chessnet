"use client";

import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTranslations } from "next-intl";
import { formatNormalizedEval } from "@/lib/review/scoring";
import {
  CLASSIFICATION_META,
  type GameReviewResult,
  type MoveClassification,
} from "@/lib/review/types";

const GRAPH_WIDTH = 360;
const GRAPH_HEIGHT = 96;
const PAD_X = 4;
const PAD_Y = 6;
const PLOT_W = GRAPH_WIDTH - PAD_X * 2;
const PLOT_H = GRAPH_HEIGHT - PAD_Y * 2;

const MARKER_CLASSES = new Set<MoveClassification>([
  "blunder",
  "mistake",
  "miss",
  "brilliant",
]);

export interface EvalGraphProps {
  review: GameReviewResult;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  compact?: boolean;
}

export function EvalGraph({
  review,
  currentPly,
  onSelectPly,
  compact = false,
}: EvalGraphProps) {
  const t = useTranslations("Review");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const [hoverPly, setHoverPly] = useState<number | null>(null);

  const totalPlies = review.moves.length;
  const pointCount = review.positions.length; // totalPlies + 1

  const xForPly = useCallback(
    (ply: number) => {
      if (pointCount <= 1) return PAD_X;
      return PAD_X + (ply / (pointCount - 1)) * PLOT_W;
    },
    [pointCount],
  );

  // Win% 100 -> top (PAD_Y), 0 -> bottom (PAD_Y + PLOT_H), 50 -> mid.
  const yForWinPct = (winPctWhite: number) => {
    const clamped = Math.max(0, Math.min(100, winPctWhite));
    return PAD_Y + ((100 - clamped) / 100) * PLOT_H;
  };

  const midY = yForWinPct(50);

  const linePoints = review.positions.map((pos, ply) => ({
    x: xForPly(ply),
    y: yForWinPct(pos.winPctWhite),
  }));

  const polylinePath = linePoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    linePoints.length > 0
      ? `${polylinePath} L${linePoints[linePoints.length - 1].x.toFixed(1)},${midY.toFixed(1)} L${linePoints[0].x.toFixed(1)},${midY.toFixed(1)} Z`
      : "";

  const plyFromClientX = useCallback(
    (clientX: number): number => {
      const el = svgRef.current;
      if (!el || pointCount <= 1) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.round(ratio * (pointCount - 1));
    },
    [pointCount],
  );

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ply = plyFromClientX(e.clientX);
    setHoverPly(ply);
    onSelectPly(ply);
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const ply = plyFromClientX(e.clientX);
    setHoverPly(ply);
    if (draggingRef.current) {
      onSelectPly(ply);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const activeX = xForPly(Math.max(0, Math.min(totalPlies, currentPly)));
  const hoveredMove =
    hoverPly !== null && hoverPly > 0 ? review.moves[hoverPly - 1] : null;
  const tooltipLeftPct =
    hoverPly !== null ? (hoverPly / Math.max(1, pointCount - 1)) * 100 : 50;

  return (
    <div
      className={
        compact
          ? "relative rounded-md border border-border bg-[#202422] p-1 select-none"
          : "relative rounded-md border border-border bg-[#202422] p-1.5 select-none"
      }
    >
      <div className={compact ? "relative h-12 w-full" : "relative h-20 w-full"}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
          preserveAspectRatio="none"
          role="slider"
          aria-label={t("evalGraphLabel")}
          aria-valuemin={0}
          aria-valuemax={totalPlies}
          aria-valuenow={currentPly}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            draggingRef.current = false;
            setHoverPly(null);
          }}
          className="block h-full w-full cursor-crosshair touch-none"
        >
          <defs>
            <clipPath id="chessnet-eval-above">
              <rect x="0" y="0" width={GRAPH_WIDTH} height={midY} />
            </clipPath>
            <clipPath id="chessnet-eval-below">
              <rect
                x="0"
                y={midY}
                width={GRAPH_WIDTH}
                height={GRAPH_HEIGHT - midY}
              />
            </clipPath>
          </defs>

          {/* Zero line */}
          <line
            x1={PAD_X}
            x2={GRAPH_WIDTH - PAD_X}
            y1={midY}
            y2={midY}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1"
          />

          {/* White advantage fill (above 50%) */}
          {areaPath && (
            <path
              d={areaPath}
              fill="#f0eee9"
              fillOpacity="0.9"
              clipPath="url(#chessnet-eval-above)"
            />
          )}

          {/* Black advantage fill (below 50%) */}
          {areaPath && (
            <path
              d={areaPath}
              fill="#0d100f"
              fillOpacity="0.92"
              clipPath="url(#chessnet-eval-below)"
            />
          )}

          {/* Main curve stroke */}
          {polylinePath && (
            <path
              d={polylinePath}
              fill="none"
              stroke="rgba(220,226,222,0.55)"
              strokeWidth="1.15"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {/* Current ply cursor */}
          <line
            x1={activeX}
            x2={activeX}
            y1={PAD_Y - 2}
            y2={GRAPH_HEIGHT - PAD_Y + 2}
            stroke="var(--accent)"
            strokeWidth="1.8"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Circular classification markers (HTML overlay avoids SVG stretch) */}
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden="true"
        >
          {review.moves.map((m) => {
            if (!MARKER_CLASSES.has(m.classification)) return null;
            const meta = CLASSIFICATION_META[m.classification];
            const leftPct = (xForPly(m.ply) / GRAPH_WIDTH) * 100;
            const topPct = (yForWinPct(m.winPctWhiteAfter) / GRAPH_HEIGHT) * 100;
            const isActive = m.ply === currentPly;
            return (
              <span
                key={m.ply}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  backgroundColor: meta.color,
                }}
                className={
                  isActive
                    ? "absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#101211] shadow-xs"
                    : "absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#101211]"
                }
              />
            );
          })}
        </div>
      </div>

      {hoveredMove && (
        <div
          style={{
            left: `clamp(4px, ${tooltipLeftPct.toFixed(1)}%, calc(100% - 148px))`,
          }}
          className="pointer-events-none absolute -top-7 z-20 flex max-w-[144px] items-center gap-1 rounded border border-border-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-tight whitespace-nowrap text-foreground shadow-sm"
        >
          <span className="truncate font-semibold">
            {hoveredMove.moveNumber}
            {hoveredMove.mover === "w" ? "." : "..."} {hoveredMove.san}
          </span>
          <span className="text-foreground-muted">|</span>
          <span className="tabular-nums">
            {formatNormalizedEval(hoveredMove.evalAfter, 1)}
          </span>
          <span className="text-foreground-muted">|</span>
          <span
            style={{
              color: CLASSIFICATION_META[hoveredMove.classification].color,
            }}
            className="truncate font-sans font-semibold"
          >
            {t(`classes.${hoveredMove.classification}`)}
          </span>
        </div>
      )}
    </div>
  );
}
