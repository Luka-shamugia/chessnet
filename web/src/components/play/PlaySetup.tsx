"use client";

import { useTranslations } from "next-intl";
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
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium opacity-80">{t("playAs")}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {COLOR_OPTIONS.map((option) => {
            const active = colorChoice === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeColor(option)}
                className={`rounded border px-2 py-1.5 text-xs font-medium ${
                  active
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : "hover:bg-neutral-100"
                }`}
              >
                {t(`colors.${option}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="bot-level-slider" className="font-medium opacity-80">
            {t("stockfishStrength")}
          </label>
          <span className="tabular-nums font-semibold">
            {t("levelSummary", {
              level: config.level,
              tier: t(`tiers.${config.tier}`),
            })}
          </span>
        </div>
        <input
          id="bot-level-slider"
          type="range"
          min={BOT_LEVEL_MIN}
          max={BOT_LEVEL_MAX}
          step={1}
          value={config.level}
          onChange={(e) => onChangeLevel(Number(e.target.value))}
          className="w-full"
        />
        <div className="flex justify-between text-[11px] tabular-nums opacity-60">
          <span>{t("sliderMin")}</span>
          <span>{t("sliderMid")}</span>
          <span>{t("sliderMax")}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onStart}
        className="w-full rounded border border-neutral-900 bg-neutral-900 px-3 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
      >
        {t("startGame")}
      </button>
    </div>
  );
}
