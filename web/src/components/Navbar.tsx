"use client";

import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

type NavKey = "analysis" | "play" | "puzzles" | "trainers" | "coaches";

const NAV_ITEMS: { key: NavKey; href: string }[] = [
  { key: "analysis", href: "/" },
  { key: "play", href: "/play" },
  { key: "puzzles", href: "/puzzles" },
  { key: "trainers", href: "/trainers" },
  { key: "coaches", href: "/coaches" },
];

export function Navbar() {
  const t = useTranslations("Navbar");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);

  const switchLocale = (target: "en" | "ka") => {
    if (locale === target) return;
    router.replace(pathname, { locale: target, scroll: false });
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  return (
    <header className="sticky top-0 z-30 h-12 w-full border-b border-border bg-surface">
      <div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex h-full min-w-0 flex-1 items-center gap-5 sm:gap-6">
        <Link
          href="/"
          className="shrink-0 rounded-sm text-sm font-semibold tracking-tight whitespace-nowrap text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35"
        >
          ChessNet
        </Link>
        <nav className="flex h-full min-w-0 items-center gap-4 overflow-x-auto text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/" || pathname === "/analysis"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-full shrink-0 items-center px-0.5 leading-normal whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/30",
                  isActive
                    ? "font-medium text-foreground"
                    : "text-foreground-muted hover:text-foreground",
                )}
              >
                {t(item.key)}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-accent"
                  />
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div
          role="group"
          aria-label={t("languageSwitcher")}
          className="inline-flex h-8 shrink-0 items-center rounded-md border border-border bg-surface-elevated p-0.5"
        >
          <button
            type="button"
            onClick={() => switchLocale("ka")}
            aria-pressed={locale === "ka"}
            aria-label={t("switchToGeorgian")}
            title={t("switchToGeorgian")}
            className={cn(
              "inline-flex h-full shrink-0 cursor-pointer items-center justify-center rounded-[5px] px-2 text-xs leading-none font-medium whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
              locale === "ka"
                ? "bg-surface text-foreground shadow-xs"
                : "text-foreground-muted hover:text-foreground",
            )}
          >
            KA
          </button>
          <button
            type="button"
            onClick={() => switchLocale("en")}
            aria-pressed={locale === "en"}
            aria-label={t("switchToEnglish")}
            title={t("switchToEnglish")}
            className={cn(
              "inline-flex h-full shrink-0 cursor-pointer items-center justify-center rounded-[5px] px-2 text-xs leading-none font-medium whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
              locale === "en"
                ? "bg-surface text-foreground shadow-xs"
                : "text-foreground-muted hover:text-foreground",
            )}
          >
            EN
          </button>
        </div>

        <Button
          variant="secondary"
          size="icon"
          onClick={toggleTheme}
          aria-label={dark ? t("switchToLightTheme") : t("switchToDarkTheme")}
          title={dark ? t("switchToLightTheme") : t("switchToDarkTheme")}
          className="h-8 w-8"
        >
          {dark ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
      </div>
      </div>
    </header>
  );
}
