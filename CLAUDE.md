# Roguelike Chess

Single-player roguelike built on chess: short randomised skirmishes against AI armies, captures earn gold,
gold buys abilities that bend the rules for individual pieces. The full design is in `docs/DESIGN.md`
(read it first). Judgment calls on ambiguous rules are logged in `docs/DECISIONS.md`. Add to that file
whenever you make one.

## Stack

- **TypeScript** (strict, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`)
- **Vite** for dev server and build, **Vitest** for tests
- **React** for menus, shop and HUD (chosen over Svelte for its ecosystem and tooling, and because it
  works smoothly with the later Tauri/Capacitor wrappers). The board itself will be SVG.
- PWA first; Tauri (desktop/Steam) and Capacitor (iOS/Android) wrappers later.

## Commands

```bash
npm install
npm test            # vitest run (all suites, includes perft)
npm run test:watch
npm run typecheck   # app tsconfig + engine no-DOM tsconfig
npm run build       # typecheck + production build
npm run dev         # dev server, exposed on the LAN (--host)
```

Run `npm test` and `npm run typecheck` after every change and fix failures before moving on.

## Folder structure

```
src/
  engine/    pure TypeScript, no DOM: board, move generation, abilities, check/mate, gold, run state
  ai/        minimax + evaluation, runs in a Web Worker, uses engine/ only         (Phase 3)
  content/   data: abilities, relics, modifiers, bosses, armies, rarity odds, prices (Phase 2+)
  run/       run flow: acts, battle generation, shop, rewards, interest, save/load  (Phase 5)
  ui/        rendering, input, animations, shop and menus                         (Phase 4)
  theme/     palettes, backgrounds, piece SVGs per act                             (Phase 8)
docs/
  DESIGN.md     the design doc (source of truth for rules and content)
  DECISIONS.md  interpretations of ambiguous or conflicting rules
```

### Engine modules (`src/engine`)

| File | Role |
| --- | --- |
| `types.ts` | All state/move/event types. Plain serialisable data only. |
| `rng.ts` | Seeded sfc32 RNG. `seedRng(seed)` gives an `RngState`; `new Rng(state)` draws; read `.state` back. |
| `board.ts` | Square maths, names (`a1`), lookups, position keys, ASCII dump. |
| `pieces.ts` | Base movement patterns (leaps/slides) as data; material values. |
| `movegen.ts` | Pseudo-legal moves and check detection (a king is attacked if any enemy pseudo-legal move captures it). |
| `rules.ts` | `createGame`, `legalMoves`, `applyMove` (validating), `makeMove` (trusted), `applyMoveRaw` (no bookkeeping, for search), `computeStatus`, `perft`. |
| `fen.ts` | FEN-style notation for any board size (`x` = blocked square). Mostly for tests and debugging. |
| `index.ts` | Public API barrel. Import from `src/engine`, not from individual files, outside the engine. |

## Coding conventions

- **Engine purity.** `src/engine` never imports DOM, React, `ui/`, `run/` or browser APIs.
  `tsconfig.engine.json` compiles it with no DOM lib, so violations fail `npm run typecheck`.
  `src/ai` and `src/content` follow the same rule.
- **State is plain data.** No classes, Maps, Sets, Dates or functions in game state. `JSON.parse(JSON.stringify(state))`
  must give an equal, fully playable state (there is a test for this).
- **Immutability.** Engine functions never mutate their inputs; they return new state.
- **All randomness** comes from the RNG state stored in game state. Never call `Math.random()` in engine, AI, content or run code.
- **Actions return state + events.** Every engine action returns `{ state, events }`. Events are ordered and describe what
  happened (`moved`, `captured`, `promoted`, `check`, `gameOver`; later `abilityTriggered`, `goldEarned`,
  `pieceSpawned`, `pieceDestroyed`, …). The UI animates from events, never by diffing states.
- **Validate at the boundary.** `applyMove` matches requests against the legal move list and returns
  `{ ok: false, reason }` rather than throwing. Internals (`makeMove`, `applyMoveRaw`) trust their input.
- **Abilities are data + hooks** (Phase 2): no ability logic special-cased in core move generation. Check detection
  is built on move generation, so ability-granted moves automatically count for check and mate.
- **Deterministic ordering.** Iterate pieces in board order (`piecesInBoardOrder`), not object-key order.
- **Coordinates.** `Square = y * width + x`; x = file from the left, y = rank from white's back rank.
  White (the player in a run) moves toward higher ranks.
- **Tests live beside code** as `*.test.ts`. Every feature gets tests; every ability gets tests including its effect on
  check and checkmate. Positions in tests are written in the FEN-style notation (`fromFen`).
- Small commits after each working milestone, with clear messages.

## Build phases

Each phase ends with something playable and tested before the next begins.

1. **Rules engine** (done): any board size, standard moves, check/mate, promotion, seeded RNG, events.
2. **Ability system:** hook-based ability framework, then all 36 abilities as data, each with tests including check/mate interactions.
3. **AI:** minimax with alpha-beta in a Web Worker, evaluation, difficulty dials (depth, blunder chance), ≤ 1 s/move on mobile.
4. **Playable battle (placeholder art):** tap-to-move UI on desktop and mobile, one random skirmish vs the AI, simple animation queue.
5. **Run loop:** acts, battle generation (layouts, blocked/hazard squares), gold, interest, shop, recruitment, rewards, auto-save.
6. **Content:** relics, enemy modifiers, the three bosses.
7. **Meta-progression:** Embers, unlocks, starting armies, difficulty tiers.
8. **Art and feel:** themes per act, lighting, glow badges, ambient motion, full animation set, sound.
9. **Packaging:** PWA polish, then Tauri and Capacitor builds.
10. **Later:** online multiplayer using the engine as server authority.

## Notes for Phase 2 (ability system)

- Pieces will need an `abilities` list of plain-data instances (ability id + per-battle counters such as
  cooldowns and once-per-battle flags). Promotion keeps the piece id, so abilities can follow it.
- Planned hook points: extra move generation per piece, capture filters (e.g. "can't be captured by pawns"),
  on-capture / on-captured effects, gold modifiers, turn-start/turn-end ticks.
- Because check detection uses pseudo-legal move generation, ability moves feed check and mate for free. Keep it that way.
- Moves may need a richer shape (multiple captures, swaps, pushes, "capture without moving"). `Move.capture` is
  already separate from `Move.to` for this reason.
- Perft tests must still pass with no abilities in play.
