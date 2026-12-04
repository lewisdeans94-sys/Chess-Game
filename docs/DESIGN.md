# Pawn Again — Design Doc

_Working title: Roguelike Chess._

Nov 28, 2026 · @Lewis Deans

## Overview

A single-player roguelike built on chess. You fight a run of short, randomised skirmishes against AI armies; every capture earns gold, and gold buys abilities that bend the rules for individual pieces. Lose your king and the run ends.

**Pillars**

- **Aggression pays:** captures are your income, so passive play starves you.
- **Break the rules, not the clarity:** abilities change how pieces move, but the board must always stay readable.
- **Short sessions:** a battle takes 3–6 minutes; a full run about 45–60.
- **Cross-platform from day one:** desktop and mobile, single-player now, online play later.

**Platform:** TypeScript web game (desktop + mobile browsers, installable as a PWA), later wrapped for Steam and the app stores.

## Core loop and run structure

A run is three acts. Each act is a branching map (six floors of nodes, the boss on top, shown from the start); you choose your route node by node. Surviving pieces, their abilities, gold and relics carry through the run.

1. Start a run with a starting army (king, 1 rook, 1 bishop, 1 knight, 3 pawns by default; unlockable alternatives).
2. Pick the next node on the map: skirmish, elite (tougher army, relic reward), merchant (the free shop), camp (recruit, drill or train a piece), mystery event, treasure, or a chess puzzle (a mate in 1 or 2 against a perfect defence, 3 tries, gold and a reward if solved); then the boss.
3. In a battle, capture pieces for gold; the in-battle shop is open throughout. Win by checkmating the enemy king or capturing it if abilities make mate impossible. Lose if your king is captured or checkmated.
4. After each win: interest is paid and a reward is chosen (after a skirmish: usually a free ability, a recruit, and gold or a relic; after an elite or boss: a relic).
5. Beat the Act 3 boss to win the run. Win or lose, earn meta currency.

**Acts and boards**

| Act | Board | Map | Enemy army | Modifiers |
| --- | --- | --- | --- | --- |
| 1 | 5×5 | 6 floors + boss | 4–6 pieces | None (elites: 1) |
| 2 | 6×6 | 6 floors + boss | 6–9 pieces | 1 per battle (elites: 2) |
| 3 | 8×8 | 6 floors + boss | 9–14 pieces | 2 per battle (elites: 3) |

**Randomised skirmishes:** the board size is fixed per act; the layout is not. Each battle randomises starting positions within each side's back two ranks, and may place blocked squares (impassable) and hazard tiles (e.g. a square that destroys a pawn ending its move there). Generation must guarantee a fair, legal start: neither king in check, no immediate forced loss, and every piece with at least one legal move.

**Promotion:** pawns promote on the far rank (choice of queen, rook, bishop, knight). A promoted piece keeps its abilities where they still make sense; pawn-only abilities are removed and refunded at half price.

## Economy

Gold is the run's single spendable currency and carries over in full between battles.

**Capture gold**

| Captured piece | Gold |
| --- | --- |
| Pawn | 1 |
| Knight | 3 |
| Bishop | 3 |
| Rook | 5 |
| Queen | 9 |
| Winning the battle | 5 (8 for a boss) |

**Interest:** at the end of each battle, earn +1g per 5g held, capped at +5g (relics can raise the cap).

**Shop**

- Offers 4 ability slots and 1 recruit slot, rolled by rarity odds (see Abilities).
- Reroll costs 2g; the first reroll each battle is free.
- Between battles, the shop is found at Merchant nodes on the map (free to use, 6 ability slots).
- Mid-battle, opening the shop and buying anything uses your turn. Browsing without buying is free.
- Purchased stock is replaced only on reroll or at the next battle.
- Abilities are bought for a specific piece; each piece holds at most 2. Selling an ability refunds half its price.

**Meta currency (Embers)**: earned at the end of every run, win or lose, based on battles won, bosses beaten and pieces captured. Spent between runs on permanent unlocks (see Meta-progression). Never usable inside a run.

Open question: confirm that mid-battle shopping should cost a turn (the alternative is rising prices within a battle).

## Abilities

36 abilities across five rarities. Each piece holds at most 2; the shop only offers abilities that fit a piece you own. "Once per battle" effects reset at the start of each battle.

| Rarity | Count | Shop odds | Price | Glow colour |
| --- | --- | --- | --- | --- |
| Common | 12 | 50% | 3g | Soft white |
| Uncommon | 10 | 25% | 5g | Green |
| Rare | 7 | 15% | 8g | Blue |
| Epic | 4 | 7% | 12g | Purple |
| Legendary | 3 | 3% | 18g | Warm gold |

| Rarity | Ability | Piece | Effect |
| --- | --- | --- | --- |
| Common | Bloodthirsty | Pawn | Can also capture sideways (1 square left or right). |
| Common | Promotion Fast-track | Pawn | Promotes one rank earlier. |
| Common | Shield Pawn | Pawn | Can't be captured by pawns. |
| Common | Sprinter | Pawn | May always move 2 squares forward, not just on its first move. |
| Common | Retreat | Pawn | May move 1 square backward (no capture). |
| Common | Sidestep | Pawn | May move 1 square sideways (no capture). |
| Common | Short Hop | Bishop | Can also move 1 square orthogonally. |
| Common | Steady Rook | Rook | Can also move 1 square diagonally. |
| Common | Scavenger | Any | +1g whenever an adjacent friendly piece captures. |
| Common | Bounty Hunter | Any | +2g when capturing the enemy's highest-value piece on the board. |
| Common | Pack Tactics | Pawn | +1g per capture while adjacent to a friendly pawn. |
| Common | Thrifty | Any | This piece's next ability costs 2g less. Consumed on use. |
| Uncommon | Mercenary | Any | Earns double gold from its captures. |
| Uncommon | Phase Knight | Knight | Can leap onto a friendly piece's square and swap places with it. |
| Uncommon | Long Knight | Knight | Can also leap in a 3-1 pattern. |
| Uncommon | Ricochet | Bishop | Can bounce off a board edge once per move. |
| Uncommon | Battering Ram | Rook | Instead of moving, push an adjacent enemy 1 square away (only into an empty square). |
| Uncommon | Guardian | Any | Adjacent friendly pieces can't be captured by pawns. |
| Uncommon | Loot Magnet | Any | Friendly captures within 2 squares of this piece earn +50% gold (rounded down). |
| Uncommon | Swap | Any non-king | Once per battle, trade places with any friendly piece. |
| Uncommon | Vengeance | Any | When this piece is captured, gain gold equal to its value. |
| Uncommon | Royal Step | King | Once per battle, move 2 squares in any direction (can't pass through check). |
| Rare | Martyr | Any non-king | When captured, the capturing piece is also destroyed. |
| Rare | Double Strike | Any | After a capture, may move 1 more square (no capture). |
| Rare | Archer | Rook or bishop | Capture along its line without moving. 3-turn cooldown. |
| Rare | Necromancer | Any | Once per battle, revive your last captured pawn on an empty back-rank square. |
| Rare | Fortify | Any non-king | Can't be captured if it didn't move on your previous turn. |
| Rare | Knightrider | Knight | Can repeat its leap in the same direction while squares are empty. |
| Rare | Teleport | Any non-king | Once per battle, move to any empty square on your half of the board. |
| Epic | Amazon | Queen | Also moves like a knight. |
| Epic | Chain Lightning | Any | When it captures, also destroys 1 adjacent enemy pawn (your choice). |
| Epic | Time Warp | Any | Once per battle, undo the opponent's last move. |
| Epic | Golden Touch | Any | Earns double gold; lose 10g if this piece is captured. |
| Legendary | Second Wind | King | Survives one checkmate or capture per run; the king moves to a random safe square. |
| Legendary | Hydra | Any non-king | When captured, splits into 2 pawns on adjacent empty squares. |
| Legendary | Royal Decree | Any | Once per battle, take two moves in one turn (the second can't give checkmate). |

**Rules for the engine**

- Abilities are data: each one is a definition with hooks (extra move generation, on-capture, on-captured, gold modifiers, cooldowns, once-per-battle flags). No ability logic hard-coded in move generation.
- Check and checkmate must account for every active ability on both sides.
- When two effects trigger at once, resolve the moving side first, then in board order.

## Relics, recruitment and meta-progression

**Relics** are run-wide passives. Every boss win offers a choice of 3; the shop has a 10% chance per battle to stock one at 15g.

| Relic | Effect |
| --- | --- |
| War Chest | Interest cap rises from +5g to +8g. |
| Bishop's Mitre | Your bishops can pass through one friendly piece per move. |
| Iron Pawns | Your pawns survive their first capture each battle, knocked back 1 square instead. |
| Merchant's Seal | The shop always offers at least one Rare or better ability. |
| Reroll Token | Rerolls cost 1g instead of 2g. |
| Cavalry Charter | Knights earn +1g per capture. |
| Fog Lantern | Once per battle, see the enemy's next planned move. |
| Second Rank | Start each battle with 1 extra pawn. |
| Blood Price | Captures earn +1g, but losing a piece costs 2g. |
| Crown Jewel | Your king can also capture like a knight. |
| Fast Learner | Every 3rd ability you buy is free. |
| Last Stand | When your king is your only piece left, it moves like a queen. |

**Recruitment:** the shop's recruit slot sells new pieces, which join your army at the next battle: pawn 2g, knight 6g, bishop 6g, rook 9g, queen 16g. Army size is capped by board: 8 pieces in Act 1, 11 in Act 2, 16 in Act 3. Post-battle rewards can also offer a free recruit.

**Meta-progression (spending Embers)**

- Unlock new abilities into the shop pool. A new profile starts with about 24 of the 36; the rest unlock over time.
- Unlock starting relics (choose 1 at run start once unlocked).
- Unlock alternative starting armies, e.g. "Cavalry" (2 knights, no bishop) or "Phalanx" (6 pawns, no rook).
- Unlock higher difficulty tiers after a first win (stronger AI, extra modifiers, more Embers).
- No direct stat boosts: unlocks add options, not raw power.

## Enemies

**Modifiers** (one per battle in Act 2, two in Act 3; never on boss battles)

| Modifier | Effect |
| --- | --- |
| Armoured | Enemy pawns take two captures to remove (first capture knocks them back 1 square). |
| Reinforcements | A new enemy pawn spawns on their back rank every 5 turns. |
| Taxman | You earn 50% less capture gold this battle. |
| Fog of War | You only see enemy pieces within 2 squares of your own. |
| Berserkers | Each enemy piece gets a random Common ability. |
| Shrinking Board | The outer ring becomes impassable after turn 10; pieces on it are pushed inward. |
| Elite Guard | The enemy king has Second Wind for this battle. |

**Bosses**

| Act | Boss | Twist |
| --- | --- | --- |
| 1 | The Twin Queens | Two queens and few pawns. |
| 2 | The Necromancer | Revives one captured piece every 4 turns. |
| 3 | The Usurper | Copies your strongest ability onto its own army. |

**AI difficulty scaling**

| Stage | Search depth | Blunder chance | Enemy abilities |
| --- | --- | --- | --- |
| Act 1 | 1–2 ply | 25% | None |
| Act 2 | 2–3 ply | 10% | Common–Uncommon |
| Act 3 | 3–4 ply | 5% | Up to Rare |
| Bosses | +1 ply over act | 0% | Up to Epic |

**The AI** is a custom minimax search with alpha-beta pruning that runs on the same rules engine as the player, so it understands every ability. Evaluation = material + gold-weighted threats + king safety + mobility. A "blunder" picks randomly from the top 3–5 moves instead of the best. Search runs in a Web Worker with a time cap (≤ 1 second on mobile) so the UI never freezes.

## Art direction

Clean, flat vector art with vibrant, mood-setting colour and soft lighting, inspired by the feel of Night in the Woods. All characters, places and assets are original; nothing is copied from that game.

**Pieces:** classic chess silhouettes (king, queen, rook, bishop, knight, pawn), drawn as flat SVG shapes with softly rounded corners. Each must read from its outline alone at phone size.

**Visual rules**

- Flat shapes, no texture, no hard black outlines.
- 4–6 colours per scene plus one warm accent.
- Soft lighting: gradient skies, a gentle glow under the board, rim light on piece edges. Shadows are soft tinted shapes, never black.
- Ambient motion: drifting leaves or dust, flickering lamps, slight parallax in the backdrop, a subtle idle bob on pieces.
- The board is the brightest, clearest thing on screen; the scene around it stays dimmer.

**Sides:** player pieces in a warm cream family, enemies in a cool slate family, so they never blur together under moody lighting.

**Abilities on pieces:** a small glowing badge in the piece's corner; glow colour shows rarity (see Abilities). Two abilities = two badges.

**Mood by act**

| Act | Setting | Palette |
| --- | --- | --- |
| 1 | Autumn dusk, a rooftop or park | Burnt orange, pink, golden light |
| 2 | Twilight, a town street | Dusky purple, teal, streetlamps turning on |
| 3 | Night, an alley or square | Deep blue with warm pools of lamplight |
| Bosses | Same setting, shifted | One strong tint per boss (e.g. red for the Usurper) |

Palettes, backgrounds and piece styles live in theme data files so the look can be changed without touching game logic.

## Animation

Every ability has its own animation, played whenever it triggers, for the player and the AI alike. Animations sell the rules: the player should be able to see what an ability just did without reading text.

**How it works:** the engine returns an ordered list of events with every action (e.g. `moved`, `captured`, `abilityTriggered`, `goldEarned`, `pieceSpawned`, `pieceDestroyed`). The UI plays them in sequence through an animation queue. The engine never waits on animations, and the AI's move only plays once the player's animations finish.

**Timing and settings**

- Standard moves 200–300 ms; ability effects 400–900 ms; Legendary effects up to 1.5 s.
- Tap or click anywhere to skip the current animation.
- Settings: animation speed (1×, 2×, instant) and a reduced-motion mode that swaps movement for quick fades. Respect the OS reduced-motion setting by default.
- Easing is soft and springy, matching the art style; no harsh linear moves.

**Core animations**

| Action | Animation |
| --- | --- |
| Move | Piece lifts slightly, glides, settles with a small squash. |
| Capture | Attacker strikes; captured piece cracks and dissolves into motes of light. |
| Gold earned | Coins arc from the captured square to the gold counter, which ticks up. |
| Check | Soft red pulse around the king; the board vignette darkens briefly. |
| Checkmate / king lost | Slow motion, the light fades around the defeated king. |
| Promotion | Pawn rises in a column of light and reshapes into its new piece. |
| Ability bought | Badge flies from the shop card onto the piece and flares in its rarity colour. |
| Interest paid | Coins drip into the counter on the post-battle screen. |
| Shop reroll | Cards flip over in sequence. |

**Ability animations**

| Ability | Animation |
| --- | --- |
| Bloodthirsty | Quick sideways lunge with a red slash trail. |
| Promotion Fast-track | The promotion rank glows early as the pawn approaches. |
| Shield Pawn | Translucent shield flickers up when a pawn targets it. |
| Sprinter | Dust puffs and speed lines behind the pawn. |
| Retreat | Short backward hop. |
| Sidestep | Quick shuffle to the side. |
| Short Hop | Small bounce on the orthogonal step. |
| Steady Rook | Rook tilts and slides diagonally. |
| Scavenger | A coin peels off a neighbour's capture and flies to this piece. |
| Bounty Hunter | Gold crosshair marks the target; bonus coins burst on capture. |
| Pack Tactics | Faint link of light between adjacent pawns when the bonus applies. |
| Thrifty | Price tag strikes through in the shop. |
| Mercenary | Double coin shower on capture. |
| Phase Knight | Both pieces turn ghostly and pass through each other. |
| Long Knight | Higher, longer arc than a normal knight leap. |
| Ricochet | Bishop hits the edge with a spark and angles off. |
| Battering Ram | Rook winds back and shoves; the enemy skids one square. |
| Guardian | Soft dome glows over neighbours when a pawn threatens them. |
| Loot Magnet | Coins from nearby captures curve toward this piece first, then on to the counter. |
| Swap | Two pieces spin and trade places in a swirl. |
| Vengeance | On capture, the piece shatters into coins that fly to the counter. |
| Royal Step | King takes one long, regal stride with a trailing cape of light. |
| Martyr | On capture, a ring of light expands and topples the attacker too. |
| Double Strike | After the capture, a quick second dash with an afterimage. |
| Archer | An arrow of light flies down the line; the piece stays put. Cooldown ring fills over 3 turns. |
| Necromancer | Green wisps rise from the side of the board and form a pawn on the back rank. |
| Fortify | Stone texture creeps up the piece while it stays still. |
| Knightrider | Chain of leaps, each landing leaving a fading footprint. |
| Teleport | Piece blinks out in a burst and reappears in another. |
| Amazon | Queen's crown flashes and she leaps in a knight's arc. |
| Chain Lightning | Bolt arcs from the capture into an adjacent pawn, which shatters. |
| Time Warp | Screen ripples, colours invert briefly, and the enemy piece rewinds along its path. |
| Golden Touch | Piece gleams gold; captures rain coins. If it falls, 10 coins drain out of the counter. |
| Second Wind | Time freezes on the mate, the king flares gold, then reappears on a safe square. |
| Hydra | Piece splits with a burst into two pawns that slide to adjacent squares. |
| Royal Decree | Banner unfurls across the board; the turn indicator shows a second move. |

Relics, enemy modifiers and boss powers each get a short trigger animation in the same style (e.g. a relic icon pulses in the HUD when it fires).

## Platform, architecture and cross-device UX

**Stack:** TypeScript, Vite, a lightweight UI layer (React or Svelte) for menus and the shop, and an HTML canvas or SVG for the board. Vitest for tests. Ships as a PWA first; Tauri (desktop/Steam) and Capacitor (iOS/Android) wrappers later.

**Architecture: the rules engine knows nothing about the screen.**

```
src/
  engine/    pure TypeScript, no DOM: board, move generation, abilities, check/mate, gold, run state
  ai/        minimax + evaluation, runs in a Web Worker, uses engine/ only
  content/   data files: abilities, relics, modifiers, bosses, armies, rarity odds, prices
  run/       run flow: acts, battle generation, shop, rewards, interest, save/load
  ui/        rendering, input, animations, shop and menus
  theme/     palettes, backgrounds, piece SVGs per act
```

- The engine is deterministic: a seeded RNG drives battle generation, shop rolls and AI blunders, so any run can be replayed from its seed.
- Game state is plain serialisable data. The UI sends actions (move, buy, sell, reroll) and renders the state it gets back.
- This is what makes online play possible later: the same engine/ can run on a Node server as the authority for multiplayer matches.

**Events for animation:** every engine action returns its new state plus an ordered event list describing what happened (see Animation). The UI animates from events, never by diffing states.

**Saving:** auto-save the full run after every move and purchase (IndexedDB), so a closed tab or interrupted phone session resumes exactly where it was.

**Cross-device UX**

- Tap a piece to select it and show its legal moves; tap a highlighted square to move. Dragging is supported but never required.
- No hover-only information. Long-press (or right-click on desktop) a piece to see its abilities.
- Portrait-first on mobile: board on top, gold and army bar below, shop as a slide-up panel. On desktop the shop and run info sit in a side panel.
- Touch targets at least 44 px; the board scales to the shortest screen edge.
- Ability badges are icons, not text, and stay legible on an 8×8 board on a phone.

## Build phases

Each phase ends with something playable and tested before the next begins.

1. **Rules engine:** board of any size, standard chess moves, check/mate, promotion, seeded RNG. Thorough unit tests.
2. **Ability system:** the hook-based ability framework, then all 36 abilities as data, each with tests including check/mate interactions.
3. **AI:** minimax with alpha-beta in a Web Worker, evaluation function, difficulty dials (depth, blunder chance).
4. **Playable battle (placeholder art):** tap-to-move UI on desktop and mobile, a single random skirmish against the AI.
5. **Run loop:** acts, battle generation (layouts, blocked and hazard squares), gold, interest, shop (mid-battle turn cost), recruitment, rewards, auto-save.
6. **Content:** relics, enemy modifiers, the three bosses.
7. **Meta-progression:** Embers, unlocks, starting armies, difficulty tiers.
8. **Art and feel:** themes per act, lighting, glow badges, ambient motion, the full core and per-ability animation set, sound.
9. **Packaging:** PWA polish, then Tauri and Capacitor builds.
10. **Later:** online multiplayer using the engine as a server authority.

## Claude Code kickoff prompt

Export this doc as Markdown, save it in a new empty project folder as `docs/DESIGN.md`, then paste the prompt below into Claude Code.

```
We're building a roguelike chess game. The full design is in docs/DESIGN.md — read all of it before doing anything.

Goal for this session: Build Phases 1–4 (rules engine, ability system, AI, and one playable battle with placeholder art).

How I want you to work:
1. First, create a CLAUDE.md summarising the stack, folder structure, coding conventions and the build phases, so future sessions stay consistent. Then show me your plan for Phases 1–4 and wait for my OK.
2. Stack: TypeScript (strict), Vite, Vitest, and React or Svelte for UI (recommend one and say why). PWA-ready.
3. Keep src/engine pure TypeScript with no DOM or UI imports. Game state must be plain serialisable data, and all randomness must come from a seeded RNG. Every engine action must also return an ordered list of events (moved, captured, abilityTriggered, goldEarned, etc.) so the UI can animate each ability later. In Phase 4, play these events through a simple animation queue with placeholder effects.
4. Abilities, relics, modifiers and prices are data in src/content, implemented through a hook system in the engine — no ability special-cased inside core move generation.
5. Write unit tests alongside each feature. Every ability needs tests, including how it affects check and checkmate. Run the tests after each step and fix failures before moving on.
6. The AI uses the same engine as the player, runs in a Web Worker, and must respect a time limit (max 1 second per move on mobile).
7. The UI must work with both touch and mouse: tap to select, tap to move, no hover-only information, portrait layout on phones.
8. Work in small steps and commit after each working milestone with a clear message.
9. When something in the design is ambiguous or two rules conflict, pick the simplest reasonable interpretation, note it in docs/DECISIONS.md, and carry on.

At the end, tell me how to run the game locally (on desktop and on my phone over the local network) and what's left for the next phase.
```

For later sessions, start with: "Read CLAUDE.md and docs/DESIGN.md, then build Phase N."
