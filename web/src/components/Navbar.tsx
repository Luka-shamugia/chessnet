"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Locale = "en" | "ka";

type NavKey = "analysis" | "play" | "puzzles" | "trainers" | "coaches";

const LABELS: Record<Locale, Record<NavKey, string>> = {
  en: {
    analysis: "Analysis",
    play: "Play",
    puzzles: "Puzzles",
    trainers: "Trainers",
    coaches: "Coaches",
  },
  ka: {
    analysis: "ანალიზი",
    play: "თამაში",
    puzzles: "ამოცანები",
    trainers: "ვარჯიში",
    coaches: "მწვრთნელები",
  },
};

const NAV_ITEMS: { key: NavKey; href: string }[] = [
  { key: "analysis", href: "/" },
  { key: "play", href: "/play" },
  { key: "puzzles", href: "/puzzles" },
  { key: "trainers", href: "/trainers" },
  { key: "coaches", href: "/coaches" },
];

export function Navbar() {
  const pathname = usePathname();
  const [locale, setLocale] = useState<Locale>("en");
  const [dark, setDark] = useState(true);

  const t = LABELS[locale];

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  return (
    <header className="flex items-center justify-between border-b px-4 py-2.5">
      <div className="flex items-center gap-6">
        <Link href="/" className="font-semibold tracking-tight">
          ChessNet
        </Link>
        <nav className="flex items-center gap-4 text-sm">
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
                    ? "font-semibold underline underline-offset-4"
                    : "opacity-75 hover:opacity-100"
                }
              >
                {t[item.key]}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => setLocale(locale === "en" ? "ka" : "en")}
          className="rounded border px-2 py-1"
        >
          {locale === "en" ? "ქარ" : "EN"}
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="rounded border px-2 py-1"
        >
          {dark ? "Light" : "Dark"}
        </button>
      </div>
    </header>
  );
}
