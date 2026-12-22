"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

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

  const nextLocale = locale === "en" ? "ka" : "en";

  const toggleLocale = () => {
    router.replace(pathname, { locale: nextLocale, scroll: false });
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  return (
    <header className="flex h-12 w-full items-center justify-between gap-4 border-b px-4">
      <div className="flex min-w-0 items-center gap-6">
        <Link
          href="/"
          className="shrink-0 whitespace-nowrap font-semibold tracking-tight"
        >
          ChessNet
        </Link>
        <nav className="flex min-w-0 items-center gap-4 overflow-x-auto text-sm">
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
                className={
                  isActive
                    ? "shrink-0 whitespace-nowrap font-semibold underline underline-offset-4"
                    : "shrink-0 whitespace-nowrap opacity-75 hover:opacity-100"
                }
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2 text-xs">
        <button
          type="button"
          onClick={toggleLocale}
          aria-label={
            locale === "en" ? t("switchToGeorgian") : t("switchToEnglish")
          }
          className="shrink-0 whitespace-nowrap rounded border px-2 py-1"
        >
          {locale === "en" ? "ქარ" : "EN"}
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={
            dark ? t("switchToLightTheme") : t("switchToDarkTheme")
          }
          className="shrink-0 whitespace-nowrap rounded border px-2 py-1"
        >
          {dark ? t("themeLight") : t("themeDark")}
        </button>
      </div>
    </header>
  );
}
