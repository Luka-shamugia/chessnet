"use client";

import { useCallback, useEffect, useState } from "react";

export const MIN_BOARD_SIZE = 360;
export const ABSOLUTE_MAX_BOARD_SIZE = 820;
export const MIN_PANEL_WIDTH = 320;
export const EVAL_BAR_WIDTH = 28; // w-7 (1.75rem)
export const EVAL_BAR_GAP = 10; // gap-2.5 (0.625rem)
export const EVAL_COLUMN_TOTAL = EVAL_BAR_WIDTH + EVAL_BAR_GAP;

const BOARD_SIZE_STORAGE_KEY = "chessnet:boardSize:v1";
const MAX_CONTAINER_WIDTH = 1440;
const HORIZONTAL_PADDING = 48; // sm:px-6 * 2
const LAYOUT_GAP = 24; // gap-6
const HEADER_HEIGHT = 48; // h-12
const VERTICAL_PADDING = 32; // py-4 * 2
const IMPORTER_GAP = 12; // gap-3
const IMPORTER_COLLAPSED_HEIGHT = 44;
const COORD_AND_GRIP_BUFFER = 14;
const DEFAULT_PANEL_TARGET = 400;

const HORIZONTAL_OVERHEAD = HORIZONTAL_PADDING + EVAL_COLUMN_TOTAL + LAYOUT_GAP;
const VERTICAL_OVERHEAD =
  HEADER_HEIGHT +
  VERTICAL_PADDING +
  IMPORTER_GAP +
  IMPORTER_COLLAPSED_HEIGHT +
  COORD_AND_GRIP_BUFFER;

function computeMaxBoardSize(
  viewportWidth: number,
  viewportHeight: number,
): number {
  const containerWidth = Math.min(MAX_CONTAINER_WIDTH, viewportWidth);
  const maxByHeight = Math.floor(viewportHeight - VERTICAL_OVERHEAD);
  const maxByWidth = Math.floor(
    containerWidth - HORIZONTAL_OVERHEAD - MIN_PANEL_WIDTH,
  );
  return Math.max(
    MIN_BOARD_SIZE,
    Math.min(ABSOLUTE_MAX_BOARD_SIZE, maxByHeight, maxByWidth),
  );
}

function computeDefaultBoardSize(
  viewportWidth: number,
  viewportHeight: number,
): number {
  const maxSize = computeMaxBoardSize(viewportWidth, viewportHeight);
  const containerWidth = Math.min(MAX_CONTAINER_WIDTH, viewportWidth);
  const idealByWidth = Math.floor(
    containerWidth - HORIZONTAL_OVERHEAD - DEFAULT_PANEL_TARGET,
  );
  return Math.max(MIN_BOARD_SIZE, Math.min(maxSize, idealByWidth));
}

function clampSize(size: number, maxSize: number): number {
  return Math.max(MIN_BOARD_SIZE, Math.min(maxSize, Math.round(size)));
}

function readStoredBoardSize(): number | null {
  try {
    const raw = window.localStorage.getItem(BOARD_SIZE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return null;
    return Math.round(parsed);
  } catch {
    return null;
  }
}

function writeStoredBoardSize(size: number): void {
  try {
    window.localStorage.setItem(BOARD_SIZE_STORAGE_KEY, String(size));
  } catch {
    // Ignore storage quota or access errors.
  }
}

function clearStoredBoardSize(): void {
  try {
    window.localStorage.removeItem(BOARD_SIZE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

export interface UseBoardSizeResult {
  boardSize: number;
  maxSize: number;
  minSize: number;
  isSizeRestored: boolean;
  setBoardSize: (size: number) => void;
  resetSize: () => void;
}

const FALLBACK_DEFAULT_SIZE = 580;

export function useBoardSize(): UseBoardSizeResult {
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: 1366,
    h: 768,
  });
  const [preferredSize, setPreferredSize] = useState<number | null>(null);
  const [isSizeRestored, setIsSizeRestored] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };

    queueMicrotask(() => {
      if (cancelled) return;
      const stored = readStoredBoardSize();
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      if (stored !== null) {
        setPreferredSize(stored);
      }
      setIsSizeRestored(true);
    });

    window.addEventListener("resize", handleResize);
    return () => {
      cancelled = true;
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const maxSize = isSizeRestored
    ? computeMaxBoardSize(viewport.w, viewport.h)
    : ABSOLUTE_MAX_BOARD_SIZE;

  const defaultSize = isSizeRestored
    ? computeDefaultBoardSize(viewport.w, viewport.h)
    : FALLBACK_DEFAULT_SIZE;

  const boardSize =
    preferredSize !== null
      ? clampSize(preferredSize, maxSize)
      : clampSize(defaultSize, maxSize);

  const setBoardSize = useCallback(
    (size: number) => {
      const clamped = clampSize(
        size,
        computeMaxBoardSize(window.innerWidth, window.innerHeight),
      );
      setPreferredSize(clamped);
      writeStoredBoardSize(clamped);
    },
    [],
  );

  const resetSize = useCallback(() => {
    clearStoredBoardSize();
    setPreferredSize(null);
  }, []);

  return {
    boardSize,
    maxSize,
    minSize: MIN_BOARD_SIZE,
    isSizeRestored,
    setBoardSize,
    resetSize,
  };
}
