"use client";

import type { Color } from "@lichess-org/chessground/types";
import {
  CLASSIFICATION_META,
  type MoveClassification,
} from "@/lib/review/types";

export interface ClassificationGlyphProps {
  classification: MoveClassification;
  size?: number;
  className?: string;
}

/**
 * Shared crisp circular SVG classification badge used both on the board
 * overlay and inline in MoveHistory / GameReviewPanel / EvalGraph legends.
 */
export function ClassificationGlyph({
  classification,
  size = 24,
  className,
}: ClassificationGlyphProps) {
  const meta = CLASSIFICATION_META[classification];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={className}
    >
      <circle
        cx="14"
        cy="14"
        r="12.5"
        fill={meta.color}
        stroke="#121513"
        strokeWidth="1.5"
        strokeOpacity="0.55"
      />
      {classification === "book" ? (
        <g
          fill="none"
          stroke={meta.textColor}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M8.5 10.2C10.2 9.4 12.1 9.5 14 10.6C15.9 9.5 17.8 9.4 19.5 10.2V18.3C17.8 17.6 15.9 17.6 14 18.7C12.1 17.6 10.2 17.6 8.5 18.3V10.2Z" />
          <path d="M14 10.6V18.7" />
        </g>
      ) : classification === "best" ? (
        <path
          d="M14 7.2L15.9 11.1L20.2 11.7L17.1 14.7L17.8 19L14 16.9L10.2 19L10.9 14.7L7.8 11.7L12.1 11.1L14 7.2Z"
          fill={meta.textColor}
        />
      ) : classification === "excellent" ? (
        <path
          d="M8.8 14.3L12.3 17.8L19.4 10.5"
          fill="none"
          stroke={meta.textColor}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : classification === "miss" ? (
        <path
          d="M10 10L18 18M18 10L10 18"
          fill="none"
          stroke={meta.textColor}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      ) : classification === "good" ? (
        <circle cx="14" cy="14" r="3.6" fill={meta.textColor} />
      ) : (
        <text
          x="14"
          y="14.5"
          textAnchor="middle"
          dominantBaseline="central"
          fill={meta.textColor}
          fontFamily="var(--font-sans), ui-sans-serif, system-ui, sans-serif"
          fontWeight="800"
          fontSize={meta.glyph.length === 1 ? "16" : "12.5"}
          letterSpacing={meta.glyph.length > 1 ? "-0.04em" : "0"}
        >
          {meta.glyph}
        </text>
      )}
    </svg>
  );
}

export interface MoveBadgeOverlayProps {
  /** Destination square key in algebraic coordinates, e.g. "e4", "h8". */
  square: string;
  classification: MoveClassification;
  orientation: Color;
  /** Accessible label for the classification (not blocking pointer events). */
  label: string;
  /** Optional key to re-trigger subtle pop-in animation when changing ply. */
  badgeKey?: string | number;
}

/**
 * Anchors a circular Chess.com-style classification badge directly to the
 * top-right corner of the destination square inside the exact 8x8 board box.
 */
export function MoveBadgeOverlay({
  square,
  classification,
  orientation,
  label,
  badgeKey,
}: MoveBadgeOverlayProps) {
  if (!/^[a-h][1-8]$/.test(square)) return null;

  const file = square.charCodeAt(0) - 97; // 0..7
  const rank = Number.parseInt(square[1], 10) - 1; // 0..7

  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 7 - rank : rank;

  // Percentage coordinates of the square's top-right corner.
  const rightEdgePct = (col + 1) * 12.5;
  const topEdgePct = row * 12.5;

  // Edge clamping: keep badges on rank 8 (White) / rank 1 (Black) and file h (White) / file a (Black) fully inside board bounds.
  const translateX = col === 7 ? "-88%" : "-64%";
  const translateY = row === 0 ? "12%" : "-36%";

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20"
      aria-hidden="true"
    >
      <div
        key={badgeKey ?? `${square}-${classification}`}
        title={label}
        style={{
          left: `${rightEdgePct}%`,
          top: `${topEdgePct}%`,
          width: "clamp(18px, 4.25%, 30px)",
          height: "clamp(18px, 4.25%, 30px)",
          transform: `translate(${translateX}, ${translateY})`,
        }}
        className="badge-pop-in absolute drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
      >
        <ClassificationGlyph
          classification={classification}
          size={28}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}
