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
npm run bench       # AI search speed (nodes, ms, nodes/s) on a few positions
npm run dev         # dev server, exposed on the LAN (--host): open the printed Network URL on a phone
```

Run `npm test` and `npm run typecheck` after every change and fix failures before moving on.

## Folder structure

```
src/
  engine/    pure TypeScript, no DOM: board, move generation, abilities, check/mate, gold, run state
  ai/        minimax + evaluation, runs in a Web Worker, uses engine/ + content/
  content/   data: abilities, rarities, capture gold (Phase 2); relics, modifiers, bosses, armies later
  run/       run flow: skirmish generation (Phase 4); acts, shop, rewards, interest, save/load (Phase 5)
  ui/        React: menu, battle screen, SVG board, animation queue
  theme/     palettes, backgrounds, piece SVGs per act                             (Phase 8)
docs/
  DESIGN.md     the design doc (source of truth for rules and content)
  DECISIONS.md  interpretations of ambiguous or conflicting rules
```

### Engine modules (`src/engine`)

| File | Role |
| --- | --- |
| `types.ts` | All state/move/event types. Plain serialisable data only. |
| `abilities.ts` | Ability framework: `AbilityDef` + hook types, registry, `Effects` API for hooks, helpers for content (leaps, slides, neighbours…). |
| `resolve.ts` | Resolves a move into the next state + events via a draft implementing `Effects`; turn flow (Royal Decree, Time Warp snapshots, cooldown ticks). |
| `loadout.ts` | Attach / price / remove abilities (Thrifty discount, half-price refunds). |
| `rng.ts` | Seeded sfc32 RNG. `seedRng(seed)` gives an `RngState`; `new Rng(state)` draws; read `.state` back. |
| `board.ts` | Square maths, names (`a1`), lookups, position keys, ASCII dump. |
| `pieces.ts` | Base movement patterns (leaps/slides) as data; material values. |
| `movegen.ts` | Pseudo-legal moves (base patterns + ability hooks + capture vetoes + promotion/rider expansion) and check detection (a king is attacked if any enemy pseudo-legal move captures it). |
| `rules.ts` | `createGame`, `legalMoves`, `applyMove` (validating), `makeMove` (trusted; adds Second Wind, status, check events), `applyMoveRaw` (no status bookkeeping, for search), `computeStatus`, `perft`. |
| `fen.ts` | FEN-style notation for any board size (`x` = blocked square). Mostly for tests and debugging. |
| `index.ts` | Public API barrel. Import from `src/engine`, not from individual files, outside the engine. |

### Content modules (`src/content`)

| File | Role |
| --- | --- |
| `abilities.ts` | All 36 abilities as `AbilityDef`s (data + hooks). |
| `rarities.ts` | Rarity table: count, shop odds, price, glow colour. |
| `economy.ts` | Capture gold, battle-win gold, refund fraction. |
| `index.ts` | Registers abilities with the engine on import; `withContentRules(setup)` applies content defaults. |
| `difficulty.ts` | AI difficulty per act and for bosses (depth range, blunder chance, enemy ability rarity cap, time limit). |
| `testing.ts` | Test helpers (`pos`, `play`, `dests`, …). Only imported by tests. |

### AI modules (`src/ai`)

| File | Role |
| --- | --- |
| `search.ts` | `chooseMove(state, options)`: iterative-deepening negamax, alpha-beta, transposition table, killer moves, quiescence, time/node limits, seeded blunders. |
| `evaluate.ts` | Static evaluation (material, abilities, pawn advance, centrality, gold-weighted threats, king safety, mobility). Weights in `WEIGHTS`. |
| `difficulty.ts` | `searchOptionsFor(state, difficulty)`: picks this move's depth from the preset, deterministically. |
| `handler.ts`, `protocol.ts` | Pure request handler and message types shared by the worker and the fallback. |
| `worker.ts`, `client.ts` | Web Worker entry and `createAiClient()` (promise API, same-thread fallback). These two use worker/DOM types. |
| `index.ts` | Public AI API. |

### Run and UI modules

| File | Role |
| --- | --- |
| `run/skirmish.ts` | `createSkirmish({ act, seed, playerAbilities, boss })`: one seeded random battle with tiered fairness checks. |
| `content/armies.ts` | Board size per act, enemy army sizes and piece odds, default starting army, army caps. |
| `ui/App.tsx` | Menu (act, starting abilities, seed) and settings persistence. |
| `ui/battle/useBattle.ts` | Battle controller: selection, choice narrowing, animation queue (skippable), AI turns via the worker. |
| `ui/battle/choices.ts` | Pure: narrow candidate moves by asking only ambiguous questions (ability, promotion, target, capture, rider). |
| `ui/battle/view.ts` | Pure: board view model updated event by event; event durations. |
| `ui/battle/describe.ts` | Pure: battle-log text for events and statuses. |
| `ui/battle/Board.tsx`, `BattleScreen.tsx` | SVG board (tap, long-press/right-click info) and the panel (HUD, prompts, ability actions, log, settings). |
| `ui/styles.css` | Placeholder theme tokens (dark default, light variant), layout, effects, reduced-motion rules. |

## Coding conventions

- **Engine purity.** `src/engine` never imports DOM, React, `ui/`, `run/` or browser APIs.
  `tsconfig.engine.json` compiles it with no DOM lib, so violations fail `npm run typecheck`.
  `src/ai` (except `worker.ts`/`client.ts`) and `src/content` follow the same rule and are in the same guard.
- **State is plain data.** No classes, Maps, Sets, Dates or functions in game state. `JSON.parse(JSON.stringify(state))`
  must give an equal, fully playable state (there is a test for this).
- **Immutability.** Engine functions never mutate their inputs; they return new state.
- **All randomness** comes from the RNG state stored in game state. Never call `Math.random()` in engine, AI, content or run code.
- **Actions return state + events.** Every engine action returns `{ state, events }`. Events are ordered and describe what
  happened (`moved`, `captured`, `promoted`, `check`, `gameOver`; later `abilityTriggered`, `goldEarned`,
  `pieceSpawned`, `pieceDestroyed`, …). The UI animates from events, never by diffing states.
- **Validate at the boundary.** `applyMove` matches requests against the legal move list and returns
  `{ ok: false, reason }` rather than throwing. Internals (`makeMove`, `applyMoveRaw`) trust their input.
- **Abilities are data + hooks:** no ability id or ability-specific logic in `src/engine`. New behaviour goes through
  a hook or a new general `Effects` action. Check detection is built on move generation, so ability-granted moves and
  capture vetoes automatically count for check and mate.
- **Import content before using abilities.** `import '../content'` (or anything from it) registers the abilities;
  engine code throws "Unknown ability" otherwise. The app, the AI worker and tests all import content.
- **Deterministic ordering.** Iterate pieces in board order (`piecesInBoardOrder`), not object-key order.
- **Coordinates.** `Square = y * width + x`; x = file from the left, y = rank from white's back rank.
  White (the player in a run) moves toward higher ranks.
- **Tests live beside code** as `*.test.ts`. Every feature gets tests; every ability gets tests including its effect on
  check and checkmate. Positions in tests are written in the FEN-style notation (`fromFen`).
- Small commits after each working milestone, with clear messages.

## Build phases

Each phase ends with something playable and tested before the next begins.

1. **Rules engine** (done): any board size, standard moves, check/mate, promotion, seeded RNG, events.
2. **Ability system** (done): hook-based ability framework, all 36 abilities as data, each with tests including check/mate interactions.
3. **AI** (done): minimax with alpha-beta in a Web Worker, evaluation, difficulty dials (depth, blunder chance), ≤ 1 s/move.
4. **Playable battle (placeholder art)** (done): tap-to-move UI on desktop and mobile, one random skirmish vs the AI, simple animation queue.
5. **Run loop:** acts, battle generation (layouts, blocked/hazard squares), gold, interest, shop, recruitment, rewards, auto-save.
6. **Content:** relics, enemy modifiers, the three bosses.
7. **Meta-progression:** Embers, unlocks, starting armies, difficulty tiers.
8. **Art and feel:** themes per act, lighting, glow badges, ambient motion, full animation set, sound.
9. **Packaging:** PWA polish, then Tauri and Capacitor builds.
10. **Later:** online multiplayer using the engine as server authority.

## Notes for Phase 5 (run loop)

- `createSkirmish` is the seed of battle generation. Extend it with blocked and hazard squares, the act's battle count and
  boss battles, and the run's real army (with abilities carried over and `resetForBattle` applied).
  Hazards need defining in the engine (terrain is already in state).
- Layout fairness is tiered (`fairnessTier`): 'full' is rare in two packed ranks, 'noCapture' is typical, and 'basic'
  happens about 10% of the time. Phase 5 should improve on this (e.g. placing pawns in front and retrying) and add the
  design's "no immediate forced loss" check.
- Gold during a battle is in `state.gold.white`; battle-win gold, interest and the shop live in the run layer. Buying
  mid-battle costs the turn: model it as an action that passes the turn (the engine has `passTurn` internally).
- Auto-save after every move and purchase: game state is plain JSON (IndexedDB).
- Browser checks were done with ad-hoc Playwright scripts (not committed): desktop 1280×800, iPhone 13 and Pixel 7,
  covering full games at Instant speed, Royal Decree through the UI, long-press info and no horizontal overflow.
