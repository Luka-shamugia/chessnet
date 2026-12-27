import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const webDir = path.resolve(import.meta.dirname, "..");
const { Chess } = require(path.join(webDir, "node_modules", "chess.js"));

const BASE_URL =
  "https://raw.githubusercontent.com/lichess-org/chess-openings/master";
const FILES = ["a.tsv", "b.tsv", "c.tsv", "d.tsv", "e.tsv"];
const MAX_PLY = 24; // 12 full moves

function normalizeFen(fen) {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0]} ${parts[1]} ${parts[2]}`;
}

function parsePgnMoves(pgn) {
  // Strip move numbers ("1.", "12..."), comments, and result tokens.
  return pgn
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\d+\.+/g, " ")
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

async function fetchTsv(fileName) {
  const url = `${BASE_URL}/${fileName}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  return res.text();
}

async function main() {
  const book = new Map(); // key -> { eco, name, depth, exact }
  let totalOpenings = 0;
  let skippedMoves = 0;

  for (const fileName of FILES) {
    console.log(`Downloading ${fileName}...`);
    const tsv = await fetchTsv(fileName);
    const lines = tsv.split(/\r?\n/);

    for (let li = 1; li < lines.length; li += 1) {
      const line = lines[li].trim();
      if (!line) continue;
      const cols = line.split("\t");
      if (cols.length < 3) continue;

      const eco = cols[0].trim();
      const name = cols[1].trim();
      const pgn = cols[2].trim();
      const tokens = parsePgnMoves(pgn);
      if (tokens.length === 0) continue;

      totalOpenings += 1;
      const chess = new Chess();

      const limit = Math.min(MAX_PLY, tokens.length);
      for (let i = 0; i < limit; i += 1) {
        let move;
        try {
          move = chess.move(tokens[i]);
        } catch {
          skippedMoves += 1;
          break;
        }
        if (!move) {
          skippedMoves += 1;
          break;
        }

        const key = normalizeFen(chess.fen());
        const ply = i + 1;
        const isExact = ply === tokens.length;
        const existing = book.get(key);

        // Prefer exact opening definitions; otherwise keep the shortest/broadest parent name.
        if (!existing) {
          book.set(key, { eco, name, depth: tokens.length, exact: isExact });
        } else if (isExact && !existing.exact) {
          book.set(key, { eco, name, depth: tokens.length, exact: true });
        } else if (isExact && existing.exact && name.length < existing.name.length) {
          book.set(key, { eco, name, depth: tokens.length, exact: true });
        } else if (!isExact && !existing.exact && tokens.length < existing.depth) {
          book.set(key, { eco, name, depth: tokens.length, exact: false });
        }
      }
    }
  }

  // Serialize compactly as key -> [eco, name] array to shrink file size dramatically.
  const compact = {};
  for (const [key, val] of book.entries()) {
    compact[key] = [val.eco, val.name];
  }

  const outPath = path.join(webDir, "public", "data", "opening-book.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const json = JSON.stringify(compact);
  fs.writeFileSync(outPath, json, "utf8");

  const sizeKb = (Buffer.byteLength(json, "utf8") / 1024).toFixed(1);
  console.log(
    `Built ${outPath}: ${book.size} unique positions from ${totalOpenings} openings (${sizeKb} KB, skipped ${skippedMoves}).`,
  );

  // Quick sanity assertions
  const checks = [
    ["1. e4 d6 (Pirc)", ["e4", "d6"]],
    ["1. e4 c5 (Sicilian)", ["e4", "c5"]],
    ["1. e4 e5 2. Nf3 Nc6 3. Bb5 (Ruy Lopez)", ["e4", "e5", "Nf3", "Nc6", "Bb5"]],
    ["1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 (KID)", ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6"]],
    ["1. e4 e6 2. d4 d5 (French)", ["e4", "e6", "d4", "d5"]],
    ["1. e4 c6 2. d4 d5 (Caro-Kann)", ["e4", "c6", "d4", "d5"]],
    ["1. d4 d5 2. c4 e6 (QGD)", ["d4", "d5", "c4", "e6"]],
  ];
  for (const [label, seq] of checks) {
    const c = new Chess();
    for (const s of seq) c.move(s);
    const hit = compact[normalizeFen(c.fen())];
    console.log(`  Check ${label}:`, hit ?? "MISSING!");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
