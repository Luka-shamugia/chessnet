"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { MoveEntry } from "@/lib/chess/pgn";
import {
  buildReviewGameSignature,
  deleteCachedReview,
  getCachedReview,
  setCachedReview,
} from "@/lib/review/reviewCache";
import {
  evaluateSingleMove,
  runDeepPositionCheck,
  runGameReview,
} from "@/lib/review/reviewEngine";
import {
  computeMoveAccuracy,
  evalToMoverWinPct,
} from "@/lib/review/scoring";
import type {
  DeepPositionResult,
  GameReviewResult,
  RetryEvalResult,
  ReviewPreset,
  ReviewProgress,
  ReviewedMove,
} from "@/lib/review/types";

export type ReviewStatus = "idle" | "running" | "ready" | "error";

const PRESET_STORAGE_KEY = "chessnet:reviewPreset:v1";

function readStoredPreset(): ReviewPreset | null {
  try {
    const val = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (val === "fast" || val === "deep" || val === "ultra") return val;
    return null;
  } catch {
    return null;
  }
}

function writeStoredPreset(preset: ReviewPreset): void {
  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, preset);
  } catch {
    // Ignore storage errors.
  }
}

function deriveUciMoves(initialFen: string, moves: MoveEntry[]): string[] {
  const chess = new Chess(initialFen);
  const out: string[] = [];
  for (const m of moves) {
    try {
      const moved = chess.move(m.san);
      if (!moved) break;
      out.push(`${moved.from}${moved.to}${moved.promotion ?? ""}`);
    } catch {
      break;
    }
  }
  return out;
}

export interface UseGameReviewOptions {
  initialFen: string;
  moves: MoveEntry[];
  isRestored: boolean;
}

export function useGameReview({
  initialFen,
  moves,
  isRestored,
}: UseGameReviewOptions) {
  const [preset, setPresetState] = useState<ReviewPreset>("deep");
  const [status, setStatus] = useState<ReviewStatus>("idle");
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [result, setResult] = useState<GameReviewResult | null>(null);
  const [loadedFromCache, setLoadedFromCache] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [positionResult, setPositionResult] =
    useState<DeepPositionResult | null>(null);
  const [positionStatus, setPositionStatus] = useState<ReviewStatus>("idle");
  const [retryBusy, setRetryBusy] = useState(false);

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const retryAbortRef = useRef<AbortController | null>(null);

  // Restore saved preset once on client.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const stored = readStoredPreset();
      if (stored) setPresetState(stored);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setPreset = useCallback((next: ReviewPreset) => {
    setPresetState(next);
    writeStoredPreset(next);
  }, []);

  const uciMoves = useMemo(
    () => deriveUciMoves(initialFen, moves),
    [initialFen, moves],
  );

  const gameSignature = useMemo(
    () => buildReviewGameSignature(initialFen, uciMoves),
    [initialFen, uciMoves],
  );

  // Does the current result cover the exact current game?
  const activeReview = useMemo(() => {
    if (!result) return null;
    if (result.initialFen.trim().replace(/\s+/g, " ") !== initialFen.trim().replace(/\s+/g, " ")) {
      return null;
    }
    // Check whether current game is a prefix/exact/extension of reviewed moves.
    // We allow matching up to the reviewed game signature so exploring a side branch
    // cleanly hides badges only on diverged plies rather than throwing away the whole review.
    const reviewedUcis = result.moves.map((m) => m.uci);
    if (reviewedUcis.length === uciMoves.length) {
      for (let i = 0; i < reviewedUcis.length; i += 1) {
        if (reviewedUcis[i] !== uciMoves[i]) return null;
      }
      return result;
    }
    return null;
  }, [result, initialFen, uciMoves]);

  const activePositionResult = useMemo(() => {
    if (!positionResult) return null;
    return positionResult.fen === initialFen ? positionResult : null;
  }, [positionResult, initialFen]);

  const cancelReview = useCallback(() => {
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStatus((prev) => (prev === "running" ? "idle" : prev));
    setPositionStatus((prev) => (prev === "running" ? "idle" : prev));
    setProgress(null);
  }, []);

  const cancelRetryEval = useCallback(() => {
    if (retryAbortRef.current) {
      retryAbortRef.current.abort();
      retryAbortRef.current = null;
    }
    setRetryBusy(false);
  }, []);

  // Auto-hydrate cached review when (initialFen, uciMoves, preset) changes.
  useEffect(() => {
    if (!isRestored) return;
    if (uciMoves.length < 2) return;

    let cancelled = false;
    const targetSignature = gameSignature;
    const targetPreset = preset;

    getCachedReview(initialFen, uciMoves, targetPreset).then((cached) => {
      if (cancelled) return;
      if (cached && cached.gameSignature === targetSignature) {
        setResult((prev) => {
          if (
            prev?.gameSignature === targetSignature &&
            prev.preset === targetPreset
          ) {
            return prev;
          }
          return cached;
        });
        setLoadedFromCache(true);
        setStatus((prev) => (prev === "running" ? prev : "ready"));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isRestored, initialFen, uciMoves, preset, gameSignature]);

  // Cancel any in-flight review when game signature changes to a different game.
  const prevSigRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevSigRef.current === null) {
      prevSigRef.current = gameSignature;
      return;
    }
    if (prevSigRef.current !== gameSignature) {
      prevSigRef.current = gameSignature;
      runIdRef.current += 1;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      if (retryAbortRef.current) {
        retryAbortRef.current.abort();
        retryAbortRef.current = null;
      }
      queueMicrotask(() => {
        setStatus((prev) => (prev === "running" ? "idle" : prev));
        setPositionStatus((prev) => (prev === "running" ? "idle" : prev));
        setProgress(null);
        setErrorMessage(null);
        setRetryBusy(false);
        setLoadedFromCache(false);
      });
    }
  }, [gameSignature]);

  // Clean up workers on unmount.
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      retryAbortRef.current?.abort();
      retryAbortRef.current = null;
    };
  }, []);

  const startReview = useCallback(
    async (forceRerun = false) => {
      if (uciMoves.length < 2) return;

      cancelRetryEval();
      runIdRef.current += 1;
      const runId = runIdRef.current;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setErrorMessage(null);
      setLoadedFromCache(false);

      if (forceRerun) {
        await deleteCachedReview(initialFen, uciMoves, preset);
        if (runIdRef.current !== runId || controller.signal.aborted) return;
      } else {
        const cached = await getCachedReview(initialFen, uciMoves, preset);
        if (runIdRef.current !== runId || controller.signal.aborted) return;
        if (cached && cached.gameSignature === gameSignature) {
          setResult(cached);
          setLoadedFromCache(true);
          setStatus("ready");
          setProgress(null);
          return;
        }
      }

      setStatus("running");
      setProgress({ phase: "pass1", current: 0, total: uciMoves.length + 1, percent: 0 });

      try {
        const review = await runGameReview({
          initialFen,
          uciMoves,
          preset,
          signal: controller.signal,
          onProgress: (p) => {
            if (runIdRef.current !== runId) return;
            setProgress(p);
          },
        });

        if (runIdRef.current !== runId || controller.signal.aborted) return;
        setResult(review);
        setLoadedFromCache(false);
        setStatus("ready");
        setProgress(null);
        void setCachedReview(initialFen, uciMoves, preset, review);
      } catch (err) {
        if (
          runIdRef.current !== runId ||
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setErrorMessage(err instanceof Error ? err.message : "Review failed");
        setStatus("error");
        setProgress(null);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [initialFen, uciMoves, preset, gameSignature, cancelRetryEval],
  );

  const runPositionCheck = useCallback(async () => {
    cancelRetryEval();
    runIdRef.current += 1;
    const runId = runIdRef.current;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMessage(null);
    setPositionStatus("running");

    try {
      const checked = await runDeepPositionCheck(
        initialFen,
        preset,
        controller.signal,
      );
      if (runIdRef.current !== runId || controller.signal.aborted) return;
      setPositionResult(checked);
      setPositionStatus("ready");
    } catch (err) {
      if (
        runIdRef.current !== runId ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : "Position check failed",
      );
      setPositionStatus("error");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }, [initialFen, preset, cancelRetryEval]);

  const evaluateRetryCandidate = useCallback(
    async (
      targetMove: ReviewedMove,
      candidateUci: string,
    ): Promise<RetryEvalResult | null> => {
      const normalizedUci = candidateUci.trim().toLowerCase();

      // 1. Check Pass-2 MultiPV 3 lines first (instant, zero worker needed).
      const matchingLine = targetMove.multiPvLines?.find(
        (line) => line.bestMoveUci?.toLowerCase() === normalizedUci,
      );

      if (matchingLine) {
        const winBefore = evalToMoverWinPct(
          targetMove.evalBefore,
          targetMove.mover,
        );
        const winAfter = evalToMoverWinPct(matchingLine, targetMove.mover);
        const deltaWinPct = Math.max(0, winBefore - winAfter);
        return {
          accepted:
            matchingLine.multipv === 1 || deltaWinPct <= 3,
          uci: normalizedUci,
          san: matchingLine.pvSan[0] ?? normalizedUci,
          deltaWinPct,
          evalAfter: {
            whiteCp: matchingLine.whiteCp,
            whiteMate: matchingLine.whiteMate,
            matedSide: matchingLine.matedSide,
          },
          moveAccuracy: computeMoveAccuracy(deltaWinPct),
          bestMoveSan: targetMove.bestMoveSan,
        };
      }

      // 2. Also accept exact match with #1 best move immediately.
      if (
        targetMove.bestMoveUci &&
        targetMove.bestMoveUci.toLowerCase() === normalizedUci
      ) {
        return {
          accepted: true,
          uci: normalizedUci,
          san: targetMove.bestMoveSan ?? normalizedUci,
          deltaWinPct: 0,
          evalAfter: targetMove.evalBefore,
          moveAccuracy: 100,
          bestMoveSan: targetMove.bestMoveSan,
        };
      }

      // 3. Fallback: fast 100k-node isolated Stockfish check.
      retryAbortRef.current?.abort();
      const controller = new AbortController();
      retryAbortRef.current = controller;
      setRetryBusy(true);

      try {
        const evaluated = await evaluateSingleMove(
          targetMove.fenBefore,
          normalizedUci,
          targetMove.evalBefore,
          targetMove.bestMoveSan,
          100_000,
          controller.signal,
        );
        if (controller.signal.aborted) return null;
        return evaluated;
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return null;
        }
        return null;
      } finally {
        if (retryAbortRef.current === controller) {
          retryAbortRef.current = null;
          setRetryBusy(false);
        }
      }
    },
    [],
  );

  const isEngineBusy =
    status === "running" || positionStatus === "running" || retryBusy;

  return {
    preset,
    setPreset,
    status,
    progress,
    result: activeReview,
    loadedFromCache: Boolean(activeReview && loadedFromCache),
    errorMessage,
    positionResult: activePositionResult,
    positionStatus,
    retryBusy,
    isEngineBusy,
    startReview,
    cancelReview,
    runPositionCheck,
    evaluateRetryCandidate,
    cancelRetryEval,
  };
}
