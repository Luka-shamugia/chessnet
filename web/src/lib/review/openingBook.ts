import fallbackBookJson from "@/lib/review/openingBookData.json";

export interface OpeningInfo {
  eco: string;
  name: string;
}

type CompactBookEntry = [eco: string, name: string];
type CompactBookMap = Record<string, CompactBookEntry>;

const FALLBACK_BOOK = fallbackBookJson as Record<string, OpeningInfo>;

let loadedBook: CompactBookMap | null = null;
let loadPromise: Promise<void> | null = null;

/**
 * Strips half-move clock, full-move number, and en-passant square so
 * transpositions match reliably in O(1) with zero network calls during review.
 */
export function normalizeOpeningFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 3) return fen.trim();
  return `${parts[0]} ${parts[1]} ${parts[2]}`;
}

/**
 * Lazily fetches and caches /data/opening-book.json once in memory.
 * Falls back gracefully to the bundled compact dataset if fetch fails.
 */
export function loadOpeningBook(): Promise<void> {
  if (loadedBook !== null) return Promise.resolve();
  if (loadPromise !== null) return loadPromise;
  if (typeof window === "undefined") return Promise.resolve();

  loadPromise = (async () => {
    try {
      const res = await fetch("/data/opening-book.json", {
        cache: "force-cache",
      });
      if (!res.ok) return;
      const data = (await res.json()) as CompactBookMap;
      if (data && typeof data === "object") {
        loadedBook = data;
      }
    } catch {
      // Gracefully keep fallback dataset on network/parse error.
    } finally {
      if (loadedBook === null) {
        loadPromise = null;
      }
    }
  })();

  return loadPromise;
}

export function lookupOpening(fen: string): OpeningInfo | null {
  const key = normalizeOpeningFen(fen);
  if (loadedBook !== null) {
    const entry = loadedBook[key];
    if (entry && Array.isArray(entry) && entry.length >= 2) {
      return { eco: entry[0], name: entry[1] };
    }
  }
  return FALLBACK_BOOK[key] ?? null;
}
