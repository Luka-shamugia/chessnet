"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  BOT_LEVEL_MAX,
  BOT_LEVEL_MIN,
  getBotLevelConfig,
  type PlayerColorChoice,
} from "@/lib/chess/bot";

export interface PlaySetupProps {
  colorChoice: PlayerColorChoice;
  level: number;
  onChangeColor: (color: PlayerColorChoice) => void;
  onChangeLevel: (level: number) => void;
  onStart: () => void;
}

const COLOR_OPTIONS: PlayerColorChoice[] = ["white", "random", "black"];

export function PlaySetup({
  colorChoice,
  level,
  onChangeColor,
  onChangeLevel,
  onStart,
}: PlaySetupProps) {
  const t = useTranslations("Play");
  const config = getBotLevelConfig(level);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-foreground-muted">
          {t("playAs")}
        </span>
        <div className="flex flex-wrap gap-2">
          {COLOR_OPTIONS.map((option) => {
            const active = colorChoice === option;
            return (
              <Button
                key={option}
                variant={active ? "primary" : "secondary"}
                size="compact"
                aria-pressed={active}
                onClick={() => onChangeColor(option)}
                className="flex-1"
              >
                {t(`colors.${option}`)}
              </Button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label
            htmlFor="bot-level-slider"
            className="font-medium text-foreground-muted"
          >
            {t("stockfishStrength")}
          </label>
          <Badge variant="accent">
            {t("levelSummary", {
              level: config.level,
              tier: t(`tiers.${config.tier}`),
            })}
          </Badge>
        </div>
        <input
          id="bot-level-slider"
          type="range"
          min={BOT_LEVEL_MIN}
          max={BOT_LEVEL_MAX}
          step={1}
          value={config.level}
          onChange={(e) => onChangeLevel(Number(e.target.value))}
          className="h-2 w-full cursor-pointer accent-accent outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35"
        />
        <div className="flex justify-between font-mono text-[11px] tabular-nums text-foreground-muted">
          <span>{t("sliderMin")}</span>
          <span>{t("sliderMid")}</span>
          <span>{t("sliderMax")}</span>
        </div>
      </div>

      <Button variant="primary" onClick={onStart} className="w-full">
        {t("startGame")}
      </Button>
    </div>
  );
}
