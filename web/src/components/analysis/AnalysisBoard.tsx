"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Chess } from "chess.js";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Key } from "@lichess-org/chessground/types";
import {
  ArrowLeftRight,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Undo2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { EngineCard } from "@/components/analysis/EngineCard";
import {
  GameReviewPanel,
  type ReviewView,
} from "@/components/analysis/GameReviewPanel";
import { ImportPanel } from "@/components/analysis/ImportPanel";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { OpeningExplorer } from "@/components/analysis/OpeningExplorer";
import {
  RetryMistakesMode,
  type RetryDrillState,
  type RetrySideFilter,
} from "@/components/analysis/RetryMistakesMode";
import { TablebasePanel } from "@/components/analysis/TablebasePanel";
import { ChessBoard } from "@/components/board/ChessBoard";
import { EvalBar } from "@/components/board/EvalBar";
import { MoveBadgeOverlay } from "@/components/board/MoveBadgeOverlay";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useBoardSize } from "@/hooks/useBoardSize";
import { useChessGame } from "@/hooks/useChessGame";
import { useGameReview } from "@/hooks/useGameReview";
import { useStockfish } from "@/hooks/useStockfish";
import { useTablebase } from "@/hooks/useTablebase";
import { getLegalDests } from "@/lib/chess/board";
import { STARTING_FEN, parseFen, parsePgn } from "@/lib/chess/pgn";
import { countPieces } from "@/lib/chess/tablebase";
import type {
  GameReviewResult,
  LinePreviewState,
  MoveClassification,
  PreviewStep,
  ReviewedMove,
} from "@/lib/review/types";
import { cn } from "@/lib/utils";

type WorkspaceTab = "analysis" | "review";

interface ExploringLineState {
  baseFen: string;
  steps: PreviewStep[];
}

const ANALYSIS_STORAGE_KEY = "chessnet:analysis:v1";
const ENGINE_ENABLED_STORAGE_KEY = "chessnet:engineEnabled:v1";
const MULTI_PV_STORAGE_KEY = "chessnet:analysisMultiPv:v1";
const BEST_ARROW_STORAGE_KEY = "chessnet:reviewBestArrow:v1";

const ERROR_CLASSES = new Set<MoveClassification>([
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
]);

interface SavedAnalysisState {
  pgn: string;
  startFen: string;
  currentPly: number;
  orientation: Color;
}

function readAnalysisState(): SavedAnalysisState | null {
  try {
    const raw = window.sessionStorage.getItem(ANALYSIS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as Record<string, unknown>;
    const pgn = typeof data.pgn === "string" ? data.pgn : "";
    const startFen =
      typeof data.startFen === "string" ? data.startFen : STARTING_FEN;
    const currentPly =
      typeof data.currentPly === "number" && Number.isFinite(data.currentPly)
        ? Math.floor(data.currentPly)
        : 0;
    const orientation: Color =
      data.orientation === "black" ? "black" : "white";
    return { pgn, startFen, currentPly, orientation };
  } catch {
    return null;
  }
}

function writeAnalysisState(state: SavedAnalysisState): void {
  try {
    window.sessionStorage.setItem(ANALYSIS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or access errors.
  }
}

function clearAnalysisState(): void {
  try {
    window.sessionStorage.removeItem(ANALYSIS_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

function readBoolStorage(key: string): boolean | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

function writeBoolStorage(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage errors.
  }
}

function readStoredMultiPv(): 1 | 3 | null {
  try {
    const raw = window.localStorage.getItem(MULTI_PV_STORAGE_KEY);
    if (raw === "1") return 1;
    if (raw === "3") return 3;
    return null;
  } catch {
    return null;
  }
}

function writeStoredMultiPv(count: 1 | 3): void {
  try {
    window.localStorage.setItem(MULTI_PV_STORAGE_KEY, String(count));
  } catch {
    // Ignore storage errors.
  }
}

function buildLinePreview(
  kind: "best" | "refutation",
  move: ReviewedMove,
): LinePreviewState | null {
  const baseFen = kind === "best" ? move.fenBefore : move.fenAfter;
  const uciList = kind === "best" ? move.bestLineUci : move.refutationLineUci;
  if (uciList.length === 0) return null;

  let chess: Chess;
  try {
    chess = new Chess(baseFen);
  } catch {
    return null;
  }

  const steps: PreviewStep[] = [];
  for (const uci of uciList) {
    if (uci.length < 4) break;
    try {
      const moved = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!moved) break;
      steps.push({
        san: moved.san,
        uci: `${moved.from}${moved.to}${moved.promotion ?? ""}`,
        from: moved.from,
        to: moved.to,
        fen: chess.fen(),
      });
    } catch {
      break;
    }
  }

  if (steps.length === 0) return null;
  return {
    kind,
    sourcePly: move.ply,
    baseFen,
    steps,
    stepIndex: 1,
  };
}

function buildRetryQueue(
  review: GameReviewResult,
  filter: RetrySideFilter,
): ReviewedMove[] {
  return review.moves.filter((m) => {
    if (!ERROR_CLASSES.has(m.classification)) return false;
    if (filter !== "both" && m.mover !== filter) return false;
    return true;
  });
}

function deriveBoardView(fen: string): {
  turn: "w" | "b";
  turnColor: Color;
  checkColor: Color | false;
  dests: Map<Key, Key[]>;
} {
  try {
    const chess = new Chess(fen);
    const turn = chess.turn();
    const turnColor: Color = turn === "b" ? "black" : "white";
    return {
      turn,
      turnColor,
      checkColor: chess.isCheck() ? turnColor : false,
      dests: getLegalDests(chess),
    };
  } catch {
    return {
      turn: "w",
      turnColor: "white",
      checkColor: false,
      dests: new Map(),
    };
  }
}

export function AnalysisBoard() {
  const t = useTranslations("Analysis");
  const tMoves = useTranslations("MoveHistory");
  const tReview = useTranslations("Review");

  const [tab, setTab] = useState<WorkspaceTab>("analysis");
  const [reviewView, setReviewView] = useState<ReviewView>("overview");
  const [orientation, setOrientation] = useState<Color>("white");
  const [resetCount, setResetCount] = useState(0);
  const [isRestored, setIsRestored] = useState(false);
  const [engineEnabled, setEngineEnabled] = useState(true);
  const [multiPv, setMultiPv] = useState<1 | 3>(1);
  const [showBestArrow, setShowBestArrow] = useState(true);
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);
  const [exploringLine, setExploringLine] = useState<ExploringLineState | null>(
    null,
  );
  const [retryDrill, setRetryDrill] = useState<RetryDrillState | null>(null);

  const hasRestoredRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const retryTokenRef = useRef(0);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startSize: number;
    rafId: number | null;
  } | null>(null);

  const { boardSize, isSizeRestored, setBoardSize, resetSize } = useBoardSize();

  const {
    initialFen,
    moves,
    currentPly,
    currentFen,
    turn,
    turnColor,
    checkColor,
    dests,
    lastMove,
    importError,
    makeMove,
    playUci,
    goToPly,
    loadFen,
    loadPgn,
    reset,
    getPgn,
    clearError,
    restoreState,
  } = useChessGame();

  const review = useGameReview({
    initialFen,
    moves,
    isRestored,
  });

  const { cancelRetryEval } = review;

  const exitTransientModes = useCallback(() => {
    retryTokenRef.current += 1;
    cancelRetryEval();
    setLinePreview(null);
    setExploringLine(null);
    setRetryDrill(null);
  }, [cancelRetryEval]);

  useEffect(() => {
    if (!hasRestoredRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    const isPristine =
      initialFen === STARTING_FEN &&
      moves.length === 0 &&
      currentPly === 0 &&
      orientation === "white";

    if (isPristine) {
      clearAnalysisState();
      return;
    }

    writeAnalysisState({
      pgn: getPgn(),
      startFen: initialFen,
      currentPly,
      orientation,
    });
  }, [initialFen, moves, currentPly, orientation, getPgn]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const saved = readAnalysisState();
      if (saved) {
        const parsedPgn = saved.pgn.trim() ? parsePgn(saved.pgn) : null;
        if (parsedPgn && parsedPgn.ok && parsedPgn.data.moves.length > 0) {
          restoreState({
            initialFen: parsedPgn.data.initialFen,
            moves: parsedPgn.data.moves,
            ply: saved.currentPly,
          });
          setOrientation(saved.orientation);
        } else {
          const parsedFen = parseFen(saved.startFen);
          if (parsedFen.ok) {
            restoreState({
              initialFen: parsedFen.data.initialFen,
              moves: [],
              ply: 0,
            });
            setOrientation(saved.orientation);
          }
        }
      }

      const storedEnabled = readBoolStorage(ENGINE_ENABLED_STORAGE_KEY);
      if (storedEnabled !== null) setEngineEnabled(storedEnabled);

      const storedMultiPv = readStoredMultiPv();
      if (storedMultiPv !== null) setMultiPv(storedMultiPv);

      const storedBestArrow = readBoolStorage(BEST_ARROW_STORAGE_KEY);
      if (storedBestArrow !== null) setShowBestArrow(storedBestArrow);

      hasRestoredRef.current = true;
      setIsRestored(true);
    });

    return () => {
      cancelled = true;
      hasRestoredRef.current = false;
    };
  }, [restoreState]);

  const handleToggleEngine = useCallback(() => {
    setEngineEnabled((prev) => {
      const next = !prev;
      writeBoolStorage(ENGINE_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleChangeMultiPv = useCallback((count: 1 | 3) => {
    setMultiPv(count);
    writeStoredMultiPv(count);
  }, []);

  const handleToggleBestArrow = useCallback(() => {
    setShowBestArrow((prev) => {
      const next = !prev;
      writeBoolStorage(BEST_ARROW_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const isRetryActive = retryDrill !== null;

  // Keyboard shortcuts:
  // - Z toggles Stockfish engine
  // - ArrowLeft / ArrowRight in Review Overview auto-transitions into Move Review
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key.toLowerCase() === "z" && !e.repeat && !isRetryActive) {
        e.preventDefault();
        handleToggleEngine();
        return;
      }

      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        tab === "review" &&
        reviewView === "overview" &&
        review.result !== null &&
        !review.isEngineBusy &&
        !isRetryActive
      ) {
        setReviewView("moves");
      }

      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") &&
        (exploringLine !== null || linePreview !== null)
      ) {
        setExploringLine(null);
        setLinePreview(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleToggleEngine,
    isRetryActive,
    tab,
    reviewView,
    review.result,
    review.isEngineBusy,
    exploringLine,
    linePreview,
  ]);

  // FEN used by live Stockfish (explored FEN while exploring a side line).
  const activeExploredFen =
    exploringLine && exploringLine.steps.length > 0
      ? exploringLine.steps[exploringLine.steps.length - 1].fen
      : null;
  const liveEngineFen = isRestored ? (activeExploredFen ?? currentFen) : null;

  // Live Stockfish runs when enabled and not blocked by review worker, retry drill, or PV preview.
  // When exploring an ad-hoc line after review, live Stockfish evaluates the explored position!
  const shouldRunLiveEngine =
    isRestored &&
    engineEnabled &&
    !review.isEngineBusy &&
    !isRetryActive &&
    linePreview === null &&
    (tab === "analysis" || activeExploredFen !== null);

  const analysis = useStockfish(liveEngineFen, {
    enabled: shouldRunLiveEngine,
    multiPv,
  });

  const tablebaseFen = activeExploredFen ?? currentFen;
  const tablebaseState = useTablebase(tablebaseFen);
  const pieceCount = useMemo(() => countPieces(tablebaseFen), [tablebaseFen]);

  // Reviewed move lookup for current game.
  const classificationsMap = useMemo(() => {
    if (!review.result) return undefined;
    const map = new Map<number, MoveClassification>();
    for (const m of review.result.moves) {
      map.set(m.ply, m.classification);
    }
    return map;
  }, [review.result]);

  const reviewedCurrentMove = useMemo(() => {
    if (!review.result || currentPly <= 0) return null;
    return review.result.moves[currentPly - 1] ?? null;
  }, [review.result, currentPly]);

  const handleSelectTab = (next: WorkspaceTab) => {
    if (next === tab) return;
    exitTransientModes();
    setTab(next);
  };

  const handleGoToPly = useCallback(
    (ply: number) => {
      if (linePreview !== null) setLinePreview(null);
      if (exploringLine !== null) setExploringLine(null);
      if (retryDrill !== null) exitTransientModes();
      goToPly(ply);
    },
    [linePreview, exploringLine, retryDrill, exitTransientModes, goToPly],
  );

  const handleSelectPlyInMoveView = useCallback(
    (ply: number) => {
      if (linePreview !== null) setLinePreview(null);
      if (exploringLine !== null) setExploringLine(null);
      if (retryDrill !== null) exitTransientModes();
      goToPly(ply);
      setReviewView("moves");
    },
    [linePreview, exploringLine, retryDrill, exitTransientModes, goToPly],
  );

  const handleStartStepping = useCallback(() => {
    if (!review.result) return;
    setLinePreview(null);
    setExploringLine(null);
    const firstNonBook = review.result.moves.find((m) => !m.isBook);
    const targetPly = firstNonBook
      ? firstNonBook.ply
      : Math.min(1, review.result.moves.length);
    goToPly(targetPly);
    setReviewView("moves");
  }, [review.result, goToPly]);

  const handleNextKeyMoment = useCallback(() => {
    if (!review.result || review.result.keyMomentPlies.length === 0) return;
    setLinePreview(null);
    setExploringLine(null);
    const sorted = [...review.result.keyMomentPlies].sort((a, b) => a - b);
    const next = sorted.find((ply) => ply > currentPly) ?? sorted[0];
    goToPly(next);
    setReviewView("moves");
  }, [review.result, currentPly, goToPly]);

  const handleLoadFen = useCallback(
    (fen: string) => {
      const ok = loadFen(fen);
      if (ok) {
        exitTransientModes();
        setReviewView("overview");
      }
      return ok;
    },
    [loadFen, exitTransientModes],
  );

  const handleLoadPgn = useCallback(
    (pgn: string) => {
      const ok = loadPgn(pgn);
      if (ok) {
        exitTransientModes();
        setReviewView("overview");
      }
      return ok;
    },
    [loadPgn, exitTransientModes],
  );

  const handleRunReview = useCallback(
    (forceRerun = false) => {
      exitTransientModes();
      setReviewView("overview");
      void review.startReview(forceRerun);
    },
    [exitTransientModes, review],
  );

  const handlePlayUciFromPanel = useCallback(
    (uci: string) => {
      if (review.result && !isRetryActive) {
        // Non-destructive exploration when review exists.
        setLinePreview(null);
        const sourceFen = activeExploredFen ?? currentFen;
        try {
          const chess = new Chess(sourceFen);
          const moved = chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci.length > 4 ? uci[4] : undefined,
          });
          if (!moved) return;
          const step: PreviewStep = {
            san: moved.san,
            uci: `${moved.from}${moved.to}${moved.promotion ?? ""}`,
            from: moved.from,
            to: moved.to,
            fen: chess.fen(),
          };
          setExploringLine((prev) => ({
            baseFen: prev ? prev.baseFen : currentFen,
            steps: prev ? [...prev.steps, step] : [step],
          }));
        } catch {
          // Ignore invalid move.
        }
        return;
      }
      exitTransientModes();
      playUci(uci);
    },
    [review.result, isRetryActive, activeExploredFen, currentFen, exitTransientModes, playUci],
  );

  const handleShowBestLine = useCallback((move: ReviewedMove) => {
    const preview = buildLinePreview("best", move);
    if (!preview) return;
    setRetryDrill(null);
    setExploringLine(null);
    setLinePreview(preview);
  }, []);

  const handleShowRefutation = useCallback((move: ReviewedMove) => {
    const preview = buildLinePreview("refutation", move);
    if (!preview) return;
    setRetryDrill(null);
    setExploringLine(null);
    setLinePreview(preview);
  }, []);

  const handleStartRetry = useCallback(() => {
    if (!review.result) return;
    retryTokenRef.current += 1;
    cancelRetryEval();
    setLinePreview(null);
    setExploringLine(null);
    const filter: RetrySideFilter = "both";
    const queue = buildRetryQueue(review.result, filter);
    setRetryDrill({
      filter,
      queue,
      index: 0,
      solvedPlies: [],
      phase: queue.length === 0 ? "complete" : "awaiting",
      hintShown: false,
      lastAttempt: null,
    });
  }, [review.result, cancelRetryEval]);

  const handleRetryFilterChange = useCallback(
    (filter: RetrySideFilter) => {
      if (!review.result) return;
      retryTokenRef.current += 1;
      cancelRetryEval();
      const queue = buildRetryQueue(review.result, filter);
      setRetryDrill({
        filter,
        queue,
        index: 0,
        solvedPlies: [],
        phase: queue.length === 0 ? "complete" : "awaiting",
        hintShown: false,
        lastAttempt: null,
      });
    },
    [review.result, cancelRetryEval],
  );

  const handleRetryTryAgain = useCallback(() => {
    retryTokenRef.current += 1;
    cancelRetryEval();
    setRetryDrill((prev) =>
      prev
        ? {
            ...prev,
            phase: "awaiting",
            lastAttempt: null,
          }
        : null,
    );
  }, [cancelRetryEval]);

  const handleRetryShowHint = useCallback(() => {
    setRetryDrill((prev) => (prev ? { ...prev, hintShown: true } : null));
  }, []);

  const handleRetryShowBest = useCallback(() => {
    retryTokenRef.current += 1;
    cancelRetryEval();
    setRetryDrill((prev) =>
      prev
        ? {
            ...prev,
            phase: "revealed",
            lastAttempt: null,
          }
        : null,
    );
  }, [cancelRetryEval]);

  const handleRetryShowRefutation = useCallback(() => {
    if (!retryDrill) return;
    const target = retryDrill.queue[retryDrill.index];
    if (!target) return;
    retryTokenRef.current += 1;
    cancelRetryEval();
    goToPly(target.ply);
    setRetryDrill(null);
    setReviewView("moves");
    const preview = buildLinePreview("refutation", target);
    if (preview) setLinePreview(preview);
  }, [retryDrill, cancelRetryEval, goToPly]);

  const handleRetryNext = useCallback(() => {
    retryTokenRef.current += 1;
    cancelRetryEval();
    setRetryDrill((prev) => {
      if (!prev) return null;
      const nextIndex = prev.index + 1;
      if (nextIndex >= prev.queue.length) {
        return {
          ...prev,
          phase: "complete",
          lastAttempt: null,
          hintShown: false,
        };
      }
      return {
        ...prev,
        index: nextIndex,
        phase: "awaiting",
        lastAttempt: null,
        hintShown: false,
      };
    });
  }, [cancelRetryEval]);

  const handleRetryRestart = useCallback(() => {
    retryTokenRef.current += 1;
    cancelRetryEval();
    setRetryDrill((prev) =>
      prev
        ? {
            ...prev,
            index: 0,
            solvedPlies: [],
            phase: prev.queue.length === 0 ? "complete" : "awaiting",
            hintShown: false,
            lastAttempt: null,
          }
        : null,
    );
  }, [cancelRetryEval]);

  const handleUndoExplore = useCallback(() => {
    setExploringLine((prev) => {
      if (!prev) return null;
      const nextSteps = prev.steps.slice(0, -1);
      return nextSteps.length === 0 ? null : { ...prev, steps: nextSteps };
    });
  }, []);

  // Derived board display state for normal view, PV preview, exploring line, and Retry Mistakes.
  const activeRetryMove =
    retryDrill && retryDrill.phase !== "complete"
      ? (retryDrill.queue[retryDrill.index] ?? null)
      : null;

  const boardDisplay = useMemo(() => {
    if (linePreview) {
      const step =
        linePreview.stepIndex > 0
          ? linePreview.steps[linePreview.stepIndex - 1]
          : null;
      const fen = step ? step.fen : linePreview.baseFen;
      const view = deriveBoardView(fen);
      const shapes: DrawShape[] = step
        ? [
            {
              orig: step.from as Key,
              dest: step.to as Key,
              brush: linePreview.kind === "best" ? "green" : "yellow",
            },
          ]
        : [];
      return {
        fen,
        turn: view.turn,
        turnColor: view.turnColor,
        checkColor: view.checkColor,
        dests: new Map<Key, Key[]>(),
        lastMove: step
          ? ([step.from as Key, step.to as Key] as [Key, Key])
          : undefined,
        movableColor: "both" as const,
        viewOnly: true,
        autoShapes: shapes,
        customSquares: new Map<Key, string>(),
      };
    }

    if (exploringLine && exploringLine.steps.length > 0) {
      const lastStep = exploringLine.steps[exploringLine.steps.length - 1];
      const view = deriveBoardView(lastStep.fen);
      const shapes: DrawShape[] =
        engineEnabled &&
        !review.isEngineBusy &&
        analysis.bestMove &&
        analysis.bestMove.length >= 4
          ? [
              {
                orig: analysis.bestMove.slice(0, 2) as Key,
                dest: analysis.bestMove.slice(2, 4) as Key,
                brush: "green",
              },
            ]
          : [];
      return {
        fen: lastStep.fen,
        turn: view.turn,
        turnColor: view.turnColor,
        checkColor: view.checkColor,
        dests: view.dests,
        lastMove: [lastStep.from as Key, lastStep.to as Key] as [Key, Key],
        movableColor: "both" as const,
        viewOnly: false,
        autoShapes: shapes,
        customSquares: new Map<Key, string>(),
      };
    }

    if (activeRetryMove && retryDrill) {
      let displayFen = activeRetryMove.fenBefore;
      let retryLastMove: [Key, Key] | undefined;
      const shapes: DrawShape[] = [];
      const customSquares = new Map<Key, string>();

      if (
        (retryDrill.phase === "solved" || retryDrill.phase === "wrong") &&
        retryDrill.lastAttempt
      ) {
        try {
          const chess = new Chess(activeRetryMove.fenBefore);
          const uci = retryDrill.lastAttempt.uci;
          const moved = chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci.length > 4 ? uci[4] : undefined,
          });
          if (moved) {
            displayFen = chess.fen();
            retryLastMove = [moved.from as Key, moved.to as Key];
            customSquares.set(
              moved.to as Key,
              retryDrill.phase === "solved"
                ? "cg-square-correct"
                : "cg-square-wrong",
            );
            if (retryDrill.phase === "solved") {
              shapes.push({
                orig: moved.from as Key,
                dest: moved.to as Key,
                brush: "green",
              });
            }
          }
        } catch {
          // Keep fenBefore on invalid state.
        }
      }

      if (
        (retryDrill.phase === "awaiting" || retryDrill.phase === "wrong") &&
        retryDrill.hintShown &&
        activeRetryMove.bestMoveUci &&
        activeRetryMove.bestMoveUci.length >= 2
      ) {
        customSquares.set(
          activeRetryMove.bestMoveUci.slice(0, 2) as Key,
          "cg-square-hint",
        );
      }

      if (
        retryDrill.phase === "revealed" &&
        activeRetryMove.bestMoveUci &&
        activeRetryMove.bestMoveUci.length >= 4
      ) {
        shapes.push({
          orig: activeRetryMove.bestMoveUci.slice(0, 2) as Key,
          dest: activeRetryMove.bestMoveUci.slice(2, 4) as Key,
          brush: "green",
        });
      }

      const view = deriveBoardView(displayFen);
      const canMove = retryDrill.phase === "awaiting";
      return {
        fen: displayFen,
        turn: view.turn,
        turnColor: view.turnColor,
        checkColor: view.checkColor,
        dests: canMove ? view.dests : new Map<Key, Key[]>(),
        lastMove: retryLastMove,
        movableColor: (activeRetryMove.mover === "w" ? "white" : "black") as
          | "white"
          | "black",
        viewOnly: !canMove,
        autoShapes: shapes,
        customSquares,
      };
    }

    // Normal game board view
    const shapes: DrawShape[] = [];
    if (
      tab === "review" &&
      review.result &&
      reviewedCurrentMove &&
      showBestArrow &&
      ERROR_CLASSES.has(reviewedCurrentMove.classification) &&
      reviewedCurrentMove.bestMoveUci &&
      reviewedCurrentMove.bestMoveUci.length >= 4
    ) {
      shapes.push({
        orig: reviewedCurrentMove.bestMoveUci.slice(0, 2) as Key,
        dest: reviewedCurrentMove.bestMoveUci.slice(2, 4) as Key,
        brush: "green",
      });
    } else if (
      tab === "analysis" &&
      engineEnabled &&
      !review.isEngineBusy &&
      analysis.bestMove &&
      analysis.bestMove.length >= 4
    ) {
      shapes.push({
        orig: analysis.bestMove.slice(0, 2) as Key,
        dest: analysis.bestMove.slice(2, 4) as Key,
        brush: "green",
      });
    }

    return {
      fen: currentFen,
      turn,
      turnColor,
      checkColor,
      dests,
      lastMove,
      movableColor: "both" as const,
      viewOnly: false,
      autoShapes: shapes,
      customSquares: new Map<Key, string>(),
    };
  }, [
    linePreview,
    exploringLine,
    activeRetryMove,
    retryDrill,
    tab,
    review.result,
    review.isEngineBusy,
    reviewedCurrentMove,
    showBestArrow,
    engineEnabled,
    analysis.bestMove,
    currentFen,
    turn,
    turnColor,
    checkColor,
    dests,
    lastMove,
  ]);

  const handleBoardMove = useCallback(
    (from: Key, to: Key) => {
      if (linePreview) return false;

      if (activeRetryMove && retryDrill) {
        if (retryDrill.phase !== "awaiting") return false;
        let legalMove;
        try {
          const chess = new Chess(activeRetryMove.fenBefore);
          legalMove = chess.move({ from, to, promotion: "q" });
        } catch {
          return false;
        }
        if (!legalMove) return false;

        const uci = `${legalMove.from}${legalMove.to}${legalMove.promotion ?? ""}`;
        const token = (retryTokenRef.current += 1);

        setRetryDrill((prev) =>
          prev ? { ...prev, phase: "evaluating", lastAttempt: null } : null,
        );

        void review
          .evaluateRetryCandidate(activeRetryMove, uci)
          .then((evalRes) => {
            if (retryTokenRef.current !== token) return;
            if (!evalRes) {
              setRetryDrill((prev) =>
                prev ? { ...prev, phase: "awaiting" } : null,
              );
              return;
            }
            setRetryDrill((prev) => {
              if (!prev) return null;
              const solvedPlies =
                evalRes.accepted &&
                !prev.solvedPlies.includes(activeRetryMove.ply)
                  ? [...prev.solvedPlies, activeRetryMove.ply]
                  : prev.solvedPlies;
              return {
                ...prev,
                phase: evalRes.accepted ? "solved" : "wrong",
                solvedPlies,
                lastAttempt: evalRes,
              };
            });
          });

        return true;
      }

      // When a Game Review is loaded, NEVER wipe it or mutate the mainline on ad-hoc moves:
      // enter non-destructive Exploring Line mode instead!
      if (review.result !== null) {
        const sourceFen = activeExploredFen ?? currentFen;
        let moved;
        let afterFen: string;
        try {
          const chess = new Chess(sourceFen);
          moved = chess.move({ from, to, promotion: "q" });
          afterFen = chess.fen();
        } catch {
          return false;
        }
        if (!moved) return false;

        const step: PreviewStep = {
          san: moved.san,
          uci: `${moved.from}${moved.to}${moved.promotion ?? ""}`,
          from: moved.from,
          to: moved.to,
          fen: afterFen,
        };
        setExploringLine((prev) => ({
          baseFen: prev ? prev.baseFen : currentFen,
          steps: prev ? [...prev.steps, step] : [step],
        }));
        return true;
      }

      return Boolean(makeMove(from, to));
    },
    [
      linePreview,
      activeRetryMove,
      retryDrill,
      review,
      activeExploredFen,
      currentFen,
      makeMove,
    ],
  );

  const handleFlip = () => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  };

  const handleReset = () => {
    exitTransientModes();
    setReviewView("overview");
    skipNextSaveRef.current = true;
    clearAnalysisState();
    reset();
    setResetCount((count) => count + 1);
  };

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startSize: boardSize,
      rafId: null,
    };
  };

  const handleResizePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = Math.round(
      (e.clientX - drag.startX + (e.clientY - drag.startY)) / 2,
    );
    const nextSize = drag.startSize + delta;
    if (drag.rafId !== null) cancelAnimationFrame(drag.rafId);
    drag.rafId = requestAnimationFrame(() => {
      if (dragRef.current) {
        dragRef.current.rafId = null;
      }
      setBoardSize(nextSize);
    });
  };

  const handleResizePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.rafId !== null) {
      cancelAnimationFrame(drag.rafId);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const ready = isRestored && isSizeRestored;
  const atStart = currentPly === 0;
  const atEnd = currentPly >= moves.length;

  // Sync EvalBar accurately to reviewed ply evaluation whenever live Stockfish is paused/off
  // and we are NOT mid-attempt in Retry Mistakes, exploring a side line, or previewing a PV.
  const reviewedPos = review.result?.positions[currentPly] ?? null;
  const useReviewedEvalBar =
    !isRetryActive &&
    exploringLine === null &&
    linePreview === null &&
    reviewedPos !== null &&
    (tab === "review" || !engineEnabled || review.isEngineBusy);

  const evalBarInfo = useReviewedEvalBar
    ? {
        depth: reviewedPos.depth,
        cp: reviewedPos.eval.whiteCp,
        mate: reviewedPos.eval.whiteMate,
      }
    : analysis;

  const evalBarTurn: "w" | "b" = useReviewedEvalBar
    ? (reviewedPos.eval.matedSide ??
      (reviewedPos.fen.trim().split(/\s+/)[1] === "b" ? "b" : "w"))
    : boardDisplay.turn;

  const evalBarEnabled =
    !isRetryActive &&
    (useReviewedEvalBar || (shouldRunLiveEngine && engineEnabled));

  // Strict on-board badge visibility rules (hidden during preview, exploring line, or retry).
  const showBoardBadge =
    ready &&
    currentPly > 0 &&
    reviewedCurrentMove !== null &&
    linePreview === null &&
    exploringLine === null &&
    retryDrill === null;

  const inMoveReviewView =
    tab === "review" &&
    review.result !== null &&
    !review.isEngineBusy &&
    reviewView === "moves" &&
    !isRetryActive &&
    moves.length >= 2;

  return (
    <section
      style={{ "--board-size": `${boardSize}px` } as CSSProperties}
      className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-4 sm:px-6 lg:flex-row lg:items-start lg:justify-center"
    >
      {/* Left column: EvalBar + Resizable Board + MoveBadgeOverlay + Collapsed Importer */}
      <div className="flex w-full shrink-0 flex-col gap-3 lg:w-[calc(var(--board-size)+2.375rem)]">
        <div className="mx-auto grid w-full max-w-[min(100%,calc(100dvh-11rem))] grid-cols-[1.75rem_minmax(0,1fr)] items-stretch gap-2.5 self-start lg:mx-0 lg:h-[var(--board-size)] lg:w-full lg:max-w-none lg:grid-cols-[1.75rem_var(--board-size)]">
          {/* Keep exact w-7 slot mounted during Retry Mistakes to prevent layout shift */}
          <div className="relative min-h-0">
            <div className="absolute inset-0">
              {isRetryActive ? (
                <div
                  className="h-full w-full rounded-md border border-border bg-surface-elevated/40"
                  aria-hidden="true"
                />
              ) : (
                <EvalBar
                  evalInfo={evalBarInfo}
                  orientation={orientation}
                  turn={evalBarTurn}
                  enabled={evalBarEnabled}
                />
              )}
            </div>
          </div>

          <div className="relative aspect-square w-full self-start lg:h-[var(--board-size)] lg:w-[var(--board-size)]">
            {ready ? (
              <>
                <ChessBoard
                  key={resetCount}
                  fen={boardDisplay.fen}
                  orientation={orientation}
                  turnColor={boardDisplay.turnColor}
                  lastMove={boardDisplay.lastMove}
                  dests={boardDisplay.dests}
                  check={boardDisplay.checkColor}
                  movableColor={boardDisplay.movableColor}
                  viewOnly={boardDisplay.viewOnly}
                  autoShapes={boardDisplay.autoShapes}
                  customSquares={boardDisplay.customSquares}
                  onMove={handleBoardMove}
                />
                {showBoardBadge && reviewedCurrentMove && (
                  <MoveBadgeOverlay
                    badgeKey={`${reviewedCurrentMove.ply}-${reviewedCurrentMove.classification}`}
                    square={reviewedCurrentMove.to}
                    classification={reviewedCurrentMove.classification}
                    orientation={orientation}
                    label={tReview(
                      `classes.${reviewedCurrentMove.classification}`,
                    )}
                  />
                )}
              </>
            ) : (
              <div
                className="relative aspect-square w-full rounded-md border border-border bg-surface-elevated"
                aria-hidden="true"
              />
            )}

            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t("resizeBoard")}
              title={t("resizeBoard")}
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerEnd}
              onPointerCancel={handleResizePointerEnd}
              onDoubleClick={resetSize}
              className="group absolute -right-2 -bottom-2 z-30 hidden h-5 w-5 cursor-nwse-resize items-end justify-end p-0.5 select-none touch-none lg:flex"
            >
              <svg
                viewBox="0 0 12 12"
                aria-hidden="true"
                className="h-3 w-3 text-foreground-muted/65 transition-colors group-hover:text-foreground"
              >
                <path
                  d="M11 3L3 11M11 7L7 11M11 10.5L10.5 11"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
        </div>

        <ImportPanel
          key={resetCount}
          currentFen={currentFen}
          error={importError}
          onLoadFen={handleLoadFen}
          onLoadPgn={handleLoadPgn}
          onGetPgn={getPgn}
          onClearError={clearError}
        />
      </div>

      {/* Right column (up to 440px on desktop, min 320px) */}
      <aside className="flex w-full min-w-0 flex-col gap-3 lg:h-[calc(100dvh-5.5rem)] lg:w-auto lg:max-w-[440px] lg:min-w-[320px] lg:flex-1">
        {/* Segmented mode switcher */}
        <div
          role="tablist"
          aria-label={tReview("tabs.label")}
          className="grid shrink-0 grid-cols-2 gap-1 rounded-lg border border-border bg-surface-elevated p-1"
        >
          {(["analysis", "review"] as const).map((item) => {
            const active = tab === item;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectTab(item)}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-xs leading-normal font-semibold whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                  active
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-foreground-muted hover:text-foreground",
                )}
              >
                {tReview(`tabs.${item}`)}
              </button>
            );
          })}
        </div>

        {/* Non-destructive Exploring Line Banner (ad-hoc moves while review stays intact) */}
        {exploringLine && exploringLine.steps.length > 0 && (
          <Card className="shrink-0 border-warning/45 bg-warning-subtle p-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0 font-semibold text-foreground">
                {tReview("exploring.label")}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={handleUndoExplore}
                  aria-label={tReview("exploring.undo")}
                  title={tReview("exploring.undo")}
                  className="h-7 w-7"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setExploringLine(null)}
                  aria-label={tReview("exploring.exit")}
                  title={tReview("exploring.exit")}
                  className="h-7 w-7"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap gap-1 font-mono text-[11px] text-foreground">
              {exploringLine.steps.map((step, idx) => (
                <span
                  key={`${step.uci}-${idx}`}
                  className="rounded-sm bg-surface/80 px-1.5 py-0.5 font-medium"
                >
                  {step.san}
                </span>
              ))}
            </div>
          </Card>
        )}

        {/* Non-destructive PV Line Preview Banner */}
        {linePreview && (
          <Card className="shrink-0 border-accent/45 bg-accent/10 p-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0 font-semibold text-foreground">
                {linePreview.kind === "best"
                  ? tReview("preview.bestLabel")
                  : tReview("preview.refutationLabel")}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="secondary"
                  size="icon"
                  disabled={linePreview.stepIndex <= 0}
                  onClick={() =>
                    setLinePreview((prev) =>
                      prev
                        ? { ...prev, stepIndex: Math.max(0, prev.stepIndex - 1) }
                        : null,
                    )
                  }
                  aria-label={tReview("preview.prev")}
                  title={tReview("preview.prev")}
                  className="h-7 w-7"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <span className="px-1 font-mono text-[11px] tabular-nums text-foreground-muted">
                  {linePreview.stepIndex}/{linePreview.steps.length}
                </span>
                <Button
                  variant="secondary"
                  size="icon"
                  disabled={linePreview.stepIndex >= linePreview.steps.length}
                  onClick={() =>
                    setLinePreview((prev) =>
                      prev
                        ? {
                            ...prev,
                            stepIndex: Math.min(
                              prev.steps.length,
                              prev.stepIndex + 1,
                            ),
                          }
                        : null,
                    )
                  }
                  aria-label={tReview("preview.next")}
                  title={tReview("preview.next")}
                  className="h-7 w-7"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setLinePreview(null)}
                  aria-label={tReview("preview.exit")}
                  title={tReview("preview.exit")}
                  className="h-7 w-7"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[11px]">
              {linePreview.steps.map((step, idx) => {
                const active = linePreview.stepIndex === idx + 1;
                return (
                  <button
                    key={`${step.uci}-${idx}`}
                    type="button"
                    onClick={() =>
                      setLinePreview((prev) =>
                        prev ? { ...prev, stepIndex: idx + 1 } : null,
                      )
                    }
                    className={cn(
                      "cursor-pointer rounded-sm px-1.5 py-0.5 transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                      active
                        ? "bg-accent font-semibold text-accent-foreground"
                        : "bg-surface/80 text-foreground hover:bg-surface",
                    )}
                  >
                    {step.san}
                  </button>
                );
              })}
            </div>
          </Card>
        )}

        {/* Active Panel Body */}
        {retryDrill ? (
          <RetryMistakesMode
            drill={retryDrill}
            onChangeFilter={handleRetryFilterChange}
            onTryAgain={handleRetryTryAgain}
            onShowHint={handleRetryShowHint}
            onShowBest={handleRetryShowBest}
            onShowRefutation={handleRetryShowRefutation}
            onNext={handleRetryNext}
            onRestart={handleRetryRestart}
            onExit={exitTransientModes}
          />
        ) : tab === "review" ? (
          <GameReviewPanel
            initialFen={initialFen}
            moves={moves}
            totalMoves={moves.length}
            currentPly={currentPly}
            reviewView={reviewView}
            preset={review.preset}
            status={review.status}
            progress={review.progress}
            review={review.result}
            loadedFromCache={review.loadedFromCache}
            errorMessage={review.errorMessage}
            positionResult={review.positionResult}
            positionStatus={review.positionStatus}
            showBestArrow={showBestArrow}
            classifications={classificationsMap}
            onChangeView={setReviewView}
            onChangePreset={review.setPreset}
            onRunReview={handleRunReview}
            onCancelReview={review.cancelReview}
            onRunPositionCheck={review.runPositionCheck}
            onSelectPly={handleGoToPly}
            onSelectPlyInMoveView={handleSelectPlyInMoveView}
            onStartStepping={handleStartStepping}
            onNextKeyMoment={handleNextKeyMoment}
            onToggleBestArrow={handleToggleBestArrow}
            onShowBestLine={handleShowBestLine}
            onShowRefutation={handleShowRefutation}
            onStartRetry={handleStartRetry}
            onPlayDeepMove={handlePlayUciFromPanel}
          />
        ) : (
          <>
            <EngineCard
              enabled={engineEnabled}
              multiPv={multiPv}
              analysis={analysis}
              onToggleEnabled={handleToggleEngine}
              onChangeMultiPv={handleChangeMultiPv}
              onSelectMove={handlePlayUciFromPanel}
            />

            <TablebasePanel
              state={tablebaseState}
              onSelectMove={handlePlayUciFromPanel}
            />

            <OpeningExplorer
              fen={activeExploredFen ?? currentFen}
              pieceCount={pieceCount}
              onSelectMove={handlePlayUciFromPanel}
            />

            <MoveHistory
              initialFen={initialFen}
              moves={moves}
              currentPly={currentPly}
              onSelectPly={handleGoToPly}
              showControls={false}
              classifications={classificationsMap}
              className="min-h-[160px] flex-1"
            />
          </>
        )}

        {/* Pinned playback & board toolbar (hidden in Review View B where the specialized strip renders) */}
        {!inMoveReviewView && (
          <Card className="shrink-0 p-1.5">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => handleGoToPly(0)}
                  disabled={atStart || isRetryActive}
                  aria-label={tMoves("start")}
                  title={tMoves("start")}
                >
                  <ChevronFirst className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => handleGoToPly(currentPly - 1)}
                  disabled={atStart || isRetryActive}
                  aria-label={tMoves("previousMove")}
                  title={tMoves("previousMove")}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => handleGoToPly(currentPly + 1)}
                  disabled={atEnd || isRetryActive}
                  aria-label={tMoves("nextMove")}
                  title={tMoves("nextMove")}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => handleGoToPly(moves.length)}
                  disabled={atEnd || isRetryActive}
                  aria-label={tMoves("latestMove")}
                  title={tMoves("latestMove")}
                >
                  <ChevronLast className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={handleFlip}
                  aria-label={t("flip")}
                  title={t("flip")}
                >
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={handleReset}
                  aria-label={t("reset")}
                  title={t("reset")}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </Card>
        )}
      </aside>
    </section>
  );
}
