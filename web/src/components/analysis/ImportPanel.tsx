"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { ImportErrorCode } from "@/lib/chess/pgn";

type CopyStatus = "idle" | "copied" | "failed";

interface FenDraft {
  baseFen: string;
  value: string;
}

export interface ImportPanelProps {
  currentFen: string;
  error: ImportErrorCode | null;
  onLoadFen: (fen: string) => boolean;
  onLoadPgn: (pgn: string) => boolean;
  onGetPgn: () => string;
  onClearError: () => void;
}

export function ImportPanel({
  currentFen,
  error,
  onLoadFen,
  onLoadPgn,
  onGetPgn,
  onClearError,
}: ImportPanelProps) {
  const t = useTranslations("Import");
  const [fenDraft, setFenDraft] = useState<FenDraft | null>(null);
  const [pgnInput, setPgnInput] = useState("");
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fenValue =
    fenDraft && fenDraft.baseFen === currentFen ? fenDraft.value : currentFen;

  const scheduleCopyReset = () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyStatus("idle"), 2000);
  };

  const handleFenSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (onLoadFen(fenValue)) {
      setFenDraft(null);
    }
  };

  const handlePgnSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onLoadPgn(pgnInput);
  };

  const handleCopyPgn = async () => {
    try {
      await navigator.clipboard.writeText(onGetPgn());
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    scheduleCopyReset();
  };

  const copyLabel =
    copyStatus === "copied"
      ? t("copied")
      : copyStatus === "failed"
        ? t("copyFailed")
        : t("copyPgn");

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={handleFenSubmit} className="flex gap-2">
        <input
          value={fenValue}
          onChange={(e) => {
            setFenDraft({ baseFen: currentFen, value: e.target.value });
            if (error) onClearError();
          }}
          aria-label={t("fenLabel")}
          className="min-w-0 flex-1 rounded border px-2 py-1 text-xs"
        />
        <button
          type="submit"
          className="shrink-0 rounded border px-3 py-1 text-xs"
        >
          {t("loadFen")}
        </button>
      </form>

      <form onSubmit={handlePgnSubmit} className="flex flex-col gap-1.5">
        <textarea
          value={pgnInput}
          onChange={(e) => {
            setPgnInput(e.target.value);
            if (error) onClearError();
          }}
          placeholder={t("pgnPlaceholder")}
          aria-label={t("pgnLabel")}
          rows={3}
          className="w-full rounded border px-2 py-1 text-xs"
        />
        <div className="flex gap-2">
          <button type="submit" className="rounded border px-3 py-1 text-xs">
            {t("loadPgn")}
          </button>
          <button
            type="button"
            onClick={handleCopyPgn}
            className="rounded border px-3 py-1 text-xs"
          >
            {copyLabel}
          </button>
        </div>
      </form>

      {error && (
        <p
          role="alert"
          className="rounded border border-red-400/60 bg-red-50 px-2 py-1 text-xs text-red-700"
        >
          {t(`errors.${error}`)}
        </p>
      )}
    </div>
  );
}
