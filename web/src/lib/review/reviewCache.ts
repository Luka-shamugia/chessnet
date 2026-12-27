import type { GameReviewResult, ReviewPreset } from "@/lib/review/types";

export const REVIEW_SCHEMA_VERSION = 2;

const DB_NAME = "chessnet-review-cache";
const DB_VERSION = 1;
const STORE_NAME = "reviews";

interface StoredReviewRecord {
  key: string;
  schemaVersion: number;
  savedAt: number;
  result: GameReviewResult;
}

export function buildReviewGameSignature(
  initialFen: string,
  uciMoves: string[],
): string {
  const normalizedFen = initialFen.trim().replace(/\s+/g, " ");
  const normalizedMoves = uciMoves.map((m) => m.trim().toLowerCase()).join(" ");
  return `${normalizedFen}|${normalizedMoves}`;
}

export function buildReviewCacheKey(
  initialFen: string,
  uciMoves: string[],
  preset: ReviewPreset,
): string {
  return `v${REVIEW_SCHEMA_VERSION}|${preset}|${buildReviewGameSignature(initialFen, uciMoves)}`;
}

function isIndexedDbAvailable(): boolean {
  try {
    return typeof window !== "undefined" && "indexedDB" in window && Boolean(window.indexedDB);
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedReview(
  initialFen: string,
  uciMoves: string[],
  preset: ReviewPreset,
): Promise<GameReviewResult | null> {
  const db = await openDatabase();
  if (!db) return null;

  const key = buildReviewCacheKey(initialFen, uciMoves, preset);

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => {
        const record = request.result as StoredReviewRecord | undefined;
        if (
          record &&
          record.schemaVersion === REVIEW_SCHEMA_VERSION &&
          record.result
        ) {
          resolve(record.result);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function setCachedReview(
  initialFen: string,
  uciMoves: string[],
  preset: ReviewPreset,
  result: GameReviewResult,
): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  const key = buildReviewCacheKey(initialFen, uciMoves, preset);
  const record: StoredReviewRecord = {
    key,
    schemaVersion: REVIEW_SCHEMA_VERSION,
    savedAt: Date.now(),
    result,
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function deleteCachedReview(
  initialFen: string,
  uciMoves: string[],
  preset: ReviewPreset,
): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  const key = buildReviewCacheKey(initialFen, uciMoves, preset);

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
