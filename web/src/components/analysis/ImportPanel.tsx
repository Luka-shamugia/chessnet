"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ImportErrorCode } from "@/lib/chess/pgn";
import { cn } from "@/lib/utils";

type CopyTarget = "fen" | "pgn";
type CopyStatus = { target: CopyTarget; ok: boolean } | null;
type OpenTab = "fen" | "pgn" | null;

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
  const [openTab, setOpenTab] = useState<OpenTab>(null);
  const [fenDraft, setFenDraft] = useState<FenDraft | null>(null);
  const [pgnInput, setPgnInput] = useState("");
  const [copyStatus, setCopyStatus] = useState<CopyStatus>(null);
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
    copyTimerRef.current = setTimeout(() => setCopyStatus(null), 2000);
  };

  const toggleTab = (tab: "fen" | "pgn") => {
    setOpenTab((prev) => (prev === tab ? null : tab));
    if (error) onClearError();
  };

  const handleFenSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (onLoadFen(fenValue)) {
      setFenDraft(null);
      setOpenTab(null);
    }
  };

  const handlePgnSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (onLoadPgn(pgnInput)) {
      setOpenTab(null);
    }
  };

  const handleCopy = async (target: CopyTarget) => {
    try {
      const text = target === "fen" ? currentFen : onGetPgn();
      await navigator.clipboard.writeText(text);
      setCopyStatus({ target, ok: true });
    } catch {
      setCopyStatus({ target, ok: false });
    }
    scheduleCopyReset();
  };

  const getCopyLabel = (target: CopyTarget) => {
    if (copyStatus?.target === target) {
      return copyStatus.ok ? t("copied") : t("copyFailed");
    }
    return target === "fen" ? t("copyFen") : t("copyPgn");
  };

  return (
    <Card className="w-full overflow-hidden">
      <div
        role="group"
        aria-label={t("toggleGroup")}
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5",
          openTab !== null && "border-b border-border",
        )}
      >
        <div className="flex items-center gap-1">
          {(["fen", "pgn"] as const).map((tab) => {
            const active = openTab === tab;
            return (
              <button
                key={tab}
                type="button"
                aria-expanded={active}
                onClick={() => toggleTab(tab)}
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2.5 font-mono text-xs leading-none font-semibold transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                  active
                    ? "border-accent/40 bg-accent/12 text-accent"
                    : "border-border bg-surface-elevated text-foreground hover:border-border-strong hover:bg-surface-hover",
                )}
              >
                {tab.toUpperCase()}
                <ChevronDown
                  className={cn(
                    "h-3 w-3 transition-transform",
                    active && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="compact"
            onClick={() => handleCopy("fen")}
            className="h-7 px-2 text-[11px]"
          >
            {copyStatus?.target === "fen" && copyStatus.ok ? (
              <Check className="h-3 w-3 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {getCopyLabel("fen")}
          </Button>
          <Button
            variant="ghost"
            size="compact"
            onClick={() => handleCopy("pgn")}
            className="h-7 px-2 text-[11px]"
          >
            {copyStatus?.target === "pgn" && copyStatus.ok ? (
              <Check className="h-3 w-3 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {getCopyLabel("pgn")}
          </Button>
        </div>
      </div>

      {openTab === "fen" && (
        <form onSubmit={handleFenSubmit} className="flex flex-col gap-2 p-2.5">
          <div className="flex flex-wrap gap-2">
            <Input
              mono
              value={fenValue}
              onChange={(e) => {
                setFenDraft({ baseFen: currentFen, value: e.target.value });
                if (error) onClearError();
              }}
              aria-label={t("fenLabel")}
              className="flex-1"
            />
            <Button type="submit" variant="primary" size="compact">
              {t("loadFen")}
            </Button>
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-md border border-danger/30 bg-danger-subtle px-2.5 py-1.5 text-xs leading-normal text-danger"
            >
              {t(`errors.${error}`)}
            </p>
          )}
        </form>
      )}

      {openTab === "pgn" && (
        <form onSubmit={handlePgnSubmit} className="flex flex-col gap-2 p-2.5">
          <Textarea
            mono
            value={pgnInput}
            onChange={(e) => {
              setPgnInput(e.target.value);
              if (error) onClearError();
            }}
            placeholder={t("pgnPlaceholder")}
            aria-label={t("pgnLabel")}
            rows={3}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {error ? (
              <p
                role="alert"
                className="min-w-0 flex-1 rounded-md border border-danger/30 bg-danger-subtle px-2.5 py-1 text-xs leading-normal text-danger"
              >
                {t(`errors.${error}`)}
              </p>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" size="compact">
              {t("loadPgn")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
