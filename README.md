# ChessNet

**Status:** In progress (early development)

A bilingual (**English / Georgian**) chess analysis web app built with an AI coding agent, where I also practice manual and exploratory QA testing.

## What's Inside (`web/`)
- **Tech stack:** Next.js, TypeScript, Tailwind CSS, `chess.js`, Chessground, Stockfish WASM
- **Current modules:** Analysis board, live Stockfish engine, Play vs. Computer, bilingual UI (`messages/`)
- **In progress / planned:** Game Review (move classification accuracy, opening book coverage, and performance tuning), puzzles, and training tools

## Testing & Verification
- Features are tested manually to catch UI, logic, state-sync, and performance bugs.
- Before pushing changes, I run static checks from `web/`:
  - `npx tsc --noEmit`
  - `npm run lint`
  - `npm run build`

## Run Locally
```bash
cd web
npm install
npm run dev
```
