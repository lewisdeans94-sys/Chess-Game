# Pawn Again

**Pawn Again** (working title: Roguelike Chess) is a single-player roguelike built on chess: short randomised skirmishes against AI armies, captures earn gold,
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
npm run puzzles     # find mate-puzzle candidates (ACT=1|2|3 MOVES=1|2 BUDGET=s ABILITIES=1), pick by hand
npm run dev         # dev server, exposed on the LAN (--host): open the printed Network URL on a phone
npm run preview     # serve the production build (with the service worker) to test install/offline
npm run icons       # regenerate public/favicon.svg and public/icons/*.png from the pawn sprite
```

Run `npm test` and `npm run typecheck` after every change and fix failures before moving on.

## Folder structure

```
src/
  engine/    pure TypeScript, no DOM: board, move generation, abilities, check/mate, gold, run state
  ai/        minimax + evaluation, runs in a Web Worker, uses engine/ + content/
  content/   data: abilities, side-wide abilities, relics, modifiers, bosses, rarities, economy, armies, difficulty
  run/       run flow (pure): battle generation, the run state machine (acts, shop, rewards, interest), quick skirmish
  meta/      meta-progression (pure): the profile (Embers, unlocks, difficulty tiers), run setup
  ui/        React: menu, battle screen, SVG board, animation queue
  theme/     pixel art data (pure): sprites, ability items, palettes, act themes
docs/
  DESIGN.md     the design doc (source of truth for rules and content)
  DECISIONS.md  interpretations of ambiguous or conflicting rules
```

### Engine modules (`src/engine`)

| File | Role |
| --- | --- |
| `types.ts` | All state/move/event types. Plain serialisable data only. |
| `abilities.ts` | Ability framework: `AbilityDef` + hook types, registry, `Effects` API for hooks, helpers for content (leaps, slides, neighbours…). |
| `resolve.ts` | Resolves a move into the next state + events via a draft implementing `Effects`; turn flow (Royal Decree, Time Warp snapshots, cooldown ticks, side-wide turn-start hooks via `beginTurn`), capture interception, hazards. |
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
| `abilities.ts` | All 36 abilities as `AbilityDef`s (data + hooks). These are the shop pool. |
| `sideAbilities.ts` | Side-wide abilities behind board relics, enemy modifiers and boss powers (never sold in the shop). |
| `relics.ts`, `modifiers.ts`, `bosses.ts` | The 12 relics, 7 enemy modifiers and 3 bosses as data, plus their tuning constants. |
| `map.ts` | Act map data: node kinds, weights, placement rules, elite/merchant/camp/treasure tuning, reward odds, mystery events. |
| `puzzles.ts` | The tutorial's three lessons and the map puzzles (FEN, goal, solution), puzzle tries and gold. |
| `meta.ts` | Meta-progression data: starting ability pool (24), unlock costs, starting armies, difficulty tiers, Ember formula. |
| `rarities.ts` | Rarity table: count, shop odds, price, glow colour. |
| `economy.ts` | Capture gold, battle-win gold, refund fraction. |
| `index.ts` | Registers abilities with the engine on import; `withContentRules(setup)` applies content defaults. |
| `difficulty.ts` | AI difficulty per act and for bosses (depth range, blunder chance, enemy ability rarity cap, time limit). |
| `testing.ts` | Test helpers (`pos`, `play`, `dests`, …). Only imported by tests. |

### Theme modules (`src/theme`, pure data, no DOM)

| File | Role |
| --- | --- |
| `sprites.ts` | 16×17 pixel sprites per piece (letters for edge, rim, highlight, body, shade, deep), shadow row, `bodySpan`. |
| `palettes.ts` | Piece palettes (cream/slate), item materials, the three act themes (sky, squares, rim light, accent), dithering helpers. |
| `items.ts` | `ITEM_ART`: every ability's item (hand, back, base) or engraving, with slot limits. A test checks all 36 have art. |
| `compose.ts` | `composePiece` / `composeItem`: sprite + items → layers of SVG path data in 18×18 square pixels; `placeItems`. |
| `sounds.ts` | Chiptune sound recipes (tones as data) and `soundForEvent` (engine event → sound). |
| `cards.ts` | Card frames (36×56 card pixels) per rarity, relic and recruit; art-window backdrop; gold icon. |
| `mapArt.ts` | Act map pixel art: sky, dotted paths, node badges with icons, the boss's piece; node positions. |
| `relics.ts` | `RELIC_ART`: a pixel icon for each of the 12 relics (a test checks they all exist), `relicPixels`. |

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
| `run/battle.ts` | `generateBattle(spec)`: act-sized board, player army (ids `p<uid>`), enemy army, mirrored blocked/hazard squares, tiered fairness incl. no mate in one. |
| `run/run.ts` | The run as pure functions on plain-JSON `RunState` (v5): `newRun`, `travel` (enter a map node), `finishBattle`, `chooseReward`/`skipReward`, shop (`buyAbility`, `buyRecruit`, `rerollShop`, `sellAbility`, `buyBlocker`), `campAction`, `chooseEvent`/`finishEvent`, `solvePuzzle`/`failPuzzle`, `leaveNode`, `updateBattle`. |
| `run/map.ts` | `generateActMap`: branching act map (6 floors, ≤4 lanes, no crossing paths, placement rules, modifiers per battle node), `reachableNodes`, `routes`. |
| `run/events.ts` | Mystery event effects (`applyEventChoice`, `eventChoiceProblem`). |
| `run/puzzle.ts` | Puzzles, pure: `puzzleState`, goal checks (`puzzleProgress`), `forcedMate`/`winningMoves`, the fixed defence (`defenderReply`), `checkSolution`. `puzzle.gen.test.ts` is the opt-in candidate generator. |
| `run/mobility.ts` | `trappedPieces`/`isOpenLayout`: terrain may never wall a piece in (used by battle generation). |
| `run/testing.ts` | Test helpers for runs (`toBattle`, `atNode`, `step`, `takeReward`, …). Only imported by tests. |
| `run/skirmish.ts` | Quick-play battle (`createSkirmish`) built on `generateBattle`. |
| `meta/profile.ts` | Profile as pure functions: `awardRun` (once per run id, adds the run to the history), unlocks, `noteSeen` (Almanac), `setupProblem`, `runOptions` for `newRun`. |
| `ui/save.ts` | Auto-save of the run and the profile: IndexedDB, localStorage fallback, silent if storage is unavailable. |
| `ui/meta/RunSetup.tsx`, `Unlocks.tsx`, `Almanac.tsx` | Run setup (army, starting relic, tier), the Ember unlock screen, and the Almanac (abilities, relics, enemies met, run history). |
| `ui/run/RunScreen.tsx`, `ShopPanel.tsx` | Run screens by phase (battle with shop, reward, end-of-run summary) and the shared shop. |
| `ui/run/MapScreen.tsx`, `NodeScreens.tsx`, `parts.tsx` | The act map (pixel art from `theme/mapArt.ts`, node card, Travel), merchant, camp and mystery screens, shared army list and relic chips. |
| `content/armies.ts` | Board size per act, enemy army sizes and piece odds, default starting army, army caps. |
| `ui/App.tsx` | Menu (continue/new run, quick skirmish, seed), settings persistence, quick-play wrapper. |
| `ui/PixelArt.tsx` | Memoised pixel pieces, items and relic icons as SVG (`PixelPiece`, `PixelItem`, `PixelRelic`, `PieceLayers`). |
| `ui/cards/Card.tsx` | `Card` and `AbilityCard`: pixel cards used by the shop, rewards and unlocks (sizes `sm`/`md`). |
| `ui/Backdrop.tsx` | Act scene behind battle, camp, reward and menu screens: dithered sky, sun/moon, hills, ambient particles, boss tint. |
| `ui/sound.ts` | WebAudio player for the recipes: unlocked on the first tap, muted by the Sound setting, never throws. |
| `ui/UpdatePrompt.tsx` | Installable-app status: "ready to play offline" once, "new version ready · Update / Later" after a deploy. |
| `ui/Modal.tsx` | Centred pop-up for decisions you must make before carrying on (promotion, rewards); no backdrop dismiss. |
| `ui/battle/useBattle.ts` | Battle controller: selection, choice narrowing, animation queue (skippable), AI turns via the worker (or a `reply` hook, and `onPlayerMove` to end early, for puzzles). |
| `ui/puzzle/PuzzleScreen.tsx`, `Tutorial.tsx` | A puzzle on the battle screen (tries, solved/failed overlays) and How to play (intro, three lessons, wrap-up). |
| `ui/tips.ts`, `ui/TipBanner.tsx` | First-time tips: texts, seen-set in localStorage, the dismissable banner. |
| `ui/battle/choices.ts` | Pure: narrow candidate moves by asking only ambiguous questions (ability, promotion, target, capture, rider). |
| `ui/battle/view.ts` | Pure: board view model updated event by event; event durations. |
| `ui/battle/describe.ts` | Pure: battle-log text for events and statuses. |
| `ui/battle/fog.ts` | Pure: Fog of War visibility (display only). |
| `run/previews.ts` | Pure: gold a capture would pay (`captureGold`, via the engine) and danger marks (`dangerSquares`). |
| `ui/battle/Board.tsx`, `BattleScreen.tsx` | SVG board (tap, long-press/right-click info, gold tags, danger marks) and the battle screen: side panel on wide landscape screens; on phones a status strip, the board, one context line and a thumb bar (Shop, Pieces, Log, Menu) opening bottom sheets. |
| `ui/styles.css` | Theme tokens (dark default, light variant), pixel buttons/chips/cards, layout, effects, reduced-motion rules. |

## Coding conventions

- **Engine purity.** `src/engine` never imports DOM, React, `ui/`, `run/` or browser APIs.
  `tsconfig.engine.json` compiles it with no DOM lib, so violations fail `npm run typecheck`.
  `src/ai` (except `worker.ts`/`client.ts`), `src/content`, `src/run` and `src/meta` follow the same rule and are in the same guard.
- **State is plain data.** No classes, Maps, Sets, Dates or functions in game state. `JSON.parse(JSON.stringify(state))`
  must give an equal, fully playable state (there is a test for this).
- **Immutability.** Engine functions never mutate their inputs; they return new state.
- **All randomness** comes from the RNG state stored in game state. Never call `Math.random()` in engine, AI, content or run code.
- **Actions return state + events.** Every engine action returns `{ state, events }`. Events are ordered and describe what
  happened (`moved`, `captured`, `promoted`, `check`, `gameOver`; later `abilityTriggered`, `goldEarned`,
  `pieceSpawned`, `pieceDestroyed`, …). The UI animates from events, never by diffing states.
- **Validate at the boundary.** `applyMove` matches requests against the legal move list and returns
  `{ ok: false, reason }` rather than throwing. Internals (`makeMove`, `applyMoveRaw`) trust their input.
- **Side-wide abilities** (`GameState.sideAbilities`) apply to every piece of a side whose type they fit; always read
  abilities through `effectiveAbilities(state, piece)`, never `piece.abilities`, when evaluating hooks. Turn-start hooks
  run after legality is judged, so they can't make the mover's own move illegal.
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
5. **Run loop** (done): acts, battle generation (layouts, blocked/hazard squares), gold, interest, shop, recruitment, rewards, auto-save.
6. **Content** (done): relics, enemy modifiers, the three bosses.
7. **Meta-progression** (done): Embers, unlocks, starting armies, difficulty tiers.
8. **Art and feel** (done): pixel pieces with ability items, act scenes and boss tints, pixel cards, effects, sound.
9. **Packaging:** installable web app (done: icons, manifest, offline service worker, update prompt, GitHub Pages
   workflow), then Tauri and Capacitor builds.
10. **Later:** online multiplayer using the engine as server authority.

## Art and feel (Phase 8, done)

- Pieces are pixel art (`src/theme`): 16 px sprites, each ability shown as an item or engraving on its piece. The board
  snaps its size so one sprite pixel is a whole number of device pixels; keep any new pixel art on the same grid.
- Each act has its scene (`Backdrop`), boss battles wash it with `BOSSES[].tint`. When an ability fires, its item pops
  up over the piece (`item` effect); captures shatter into pixel shards. Panels over a scene use dark plates (`.scene`).
  Every screen is a scene. Buttons, chips, headings and board coordinates use the pixel style and font.
  The design wants per-act themes (autumn dusk, twilight, night), boss tints (already in `BOSSES[].tint`), lighting,
  glowing rarity badges, ambient motion and a full per-ability animation set. Put theme data in `src/theme/` so the
  look can change without touching game logic.
- The animation queue (`ui/battle/useBattle.ts` + `view.ts`) already plays one engine event at a time with durations
  per event type. Per-ability animations can key off `abilityTriggered.abilityId` and the `ability` field on `moved`.
- Respect the settings: speed (1×/2×/Instant), reduced motion (fades only, no ambient particles), tap to skip, Sound.
- Sound: synthesised chiptune effects per engine event (`theme/sounds.ts` + `ui/sound.ts`), plus a tick on selecting a
  piece and a coin on purchases and rewards. New sounds are added as recipes, not audio files.

## Web app (Phase 9, first part)

- `vite-plugin-pwa` builds the manifest and a Workbox service worker that precaches every built file (including the
  AI worker and fonts), so the game installs to a home screen and plays offline. `base: './'` keeps all paths
  relative, so the same `dist/` works at a domain root or in a sub-folder.
- Updates use `registerType: 'prompt'`: a new deploy shows "A new version is ready" (`UpdatePrompt`); it never
  reloads mid-battle on its own. Saves survive updates (storage keys and save versions are unchanged by deploys).
- Icons come from `scripts/make-icons.ts` (pure Node, no dependencies), drawn from the pawn sprite and Act 1 palette.
  Commit the generated files after running `npm run icons`.
- `.github/workflows/deploy-pages.yml` tests, builds and publishes `dist/` to GitHub Pages on every push to `main`.

## Notes and future ideas

Ideas the owner wants kept for later patches (not started). Check here before planning new work.

- **Classes** (later patch): the player picks a class at run setup. Each class has its own unique ability and its own
  starting pieces. Likely builds on the starting armies (`content/meta.ts`, `ARMY_BY_ID`) and side-wide abilities
  (`content/sideAbilities.ts`); needs design (which classes, their abilities, unlock costs, balance) before code.
- **Deploys:** the repo's default branch is still `claude/optimistic-cannon-er6rmr`, so Pages only accepts deploys
  from that branch. After merging into `main`, run the deploy workflow on that branch (workflow_dispatch) until the
  owner makes `main` the default branch.
