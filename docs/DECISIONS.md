# Design decisions

Interpretations made where `DESIGN.md` is ambiguous or silent. Each records the simplest reasonable reading;
revisit any of them by editing the design doc and this file together.

## Phase 1: rules engine

### Sides are `white` and `black`; the player is white
The engine uses standard side names so standard chess positions and tests work unchanged. White moves toward
higher ranks. The run layer will map player → white, enemy → black. Online play later can use both freely.

### No castling
Battles randomise starting positions across each side's back two ranks on 5×5 to 8×8 boards, so kings and rooks
rarely sit on classical castling squares and the rule has no natural meaning. Dropped. FEN castling fields are
accepted and ignored.

### En passant is included
It's part of standard chess, costs little, and the perft suite verifies it.

### Pawn double step: any pawn that hasn't moved yet this battle
Pawns may start on either of their side's back two ranks, so "on its starting rank" becomes "hasn't moved".
A pawn starting on the very back rank can therefore double-step from rank 1 to rank 3. (The Sprinter ability
will extend this to every move.) In FEN input, a pawn counts as unmoved only if it stands on its side's two home ranks.

### Promotion
On the far rank, to queen, rook, bishop or knight (configurable per game via `rules.promotionTypes`).
The promoted piece keeps its id, so its abilities can follow it in Phase 2.

### Blocked squares are supported now, hazards later
`blocked`: no piece may stand there and sliders stop before it, but knights (leapers) can jump over it, the same as
they jump over pieces. Pawns can't push into one. `hazard` exists as a terrain type but has no effect until
Phase 5 defines what each hazard does.

### Game end rules
- **Checkmate** ends the battle with a win for the mating side.
- **A side with no king has lost** (`kingCaptured`). This can't happen under standard rules; it covers abilities
  that make mate impossible (the design says to capture the king then) and odd setups.
- **Draws:** stalemate, insufficient material, the 50-move rule (100 half-moves without a capture or pawn move),
  and threefold repetition. Limits are configurable (`rules.fiftyMoveLimit`, `rules.repetitionLimit`; `null` disables).
  What a draw *means* in a run (replay, loss, partial reward) is left for Phase 5; the engine just reports
  `{ kind: 'draw', reason }`.
- **Insufficient material** is deliberately narrow: only kings plus at most one knight or bishop on the whole
  board. Phase 2 should revisit this, since abilities (e.g. Crown Jewel, Amazon) can make "insufficient" material mate.
- Checkmate and stalemate take priority over the 50-move and repetition draws.

### Repetition
Positions are compared by piece placement, side to move and en passant square. History resets on every
irreversible move (capture or pawn move), which also bounds its size.

### Event order
A move emits, in order: `abilityTriggered` (if an ability granted the move), `moved` (with
`special: 'doubleStep' | 'enPassant'` where relevant), `captured`, `goldEarned` (Phase 2), `promoted`, then any
ability effects, `check` (when the side now to move is in check), and `gameOver` (when the game ended).
`captured.square` is where the victim stood, which differs from the destination for en passant.

## Phase 2: ability system

### Architecture
- Abilities are definitions (data + hooks) in `src/content/abilities.ts`, registered with the engine on import.
  Pieces carry plain-data instances (`{ id, cooldown, usedThisBattle, usedThisRun }`).
- The engine offers general actions (move, swap, push, capture, destroy, spawn, gold, graveyard, extra moves,
  rewind) that ability hooks combine. No ability id appears in engine code.
- Check detection is still "can any enemy pseudo-legal move capture the king", with capture vetoes applied, so
  every ability that adds moves or forbids captures affects check and mate automatically.
- A move is legal if, after it fully resolves (including on-capture effects), the mover still has its king and is
  not in check. So a king can't capture a Martyr, and capturing a Hydra is illegal if the new pawns would give check.

### General rules
- **Gold during a battle** is tracked per side in the engine (`state.gold`). Captures pay the capture-gold table;
  ability modifiers apply as `floor(base × multipliers) + bonuses`. Destroyed pieces (Martyr, Chain Lightning) pay nothing.
  Gold can't go below 0.
- **Ordering** follows the design: the moving side's effects resolve first (capture riders such as Double Strike and
  Chain Lightning), then the victim's on-captured effects (Martyr, Hydra, Vengeance, Golden Touch), in slot order.
- **Destroyed vs captured.** "Destroy" effects ignore capture immunities (Shield Pawn, Guardian, Fortify) and don't
  trigger "when captured" abilities.
- **Promotion** happens only when a pawn moves itself into its promotion zone. Swaps and pushes never promote, and
  are not allowed to put a pawn on its far rank, where it could never move again. Hydra pawns never spawn there either.
- **Promotion keeps abilities** whose piece list includes the new type; others are removed and refunded at half price.
- **No duplicate abilities** on one piece; at most two per piece.
- **Insufficient material** only applies when no piece has an ability.
- **Cooldowns** tick down when their owner's turn begins.
- **Moves that are identical to a base move** (e.g. a Teleport to a square the piece could reach anyway) are dropped,
  so they don't spend a once-per-battle use.

### Per-ability interpretations
- **Promotion Fast-track:** promotes on reaching the second-to-last rank (or beyond).
- **Retreat / Sidestep:** pawn moves, so they reset the 50-move clock; they can promote a Fast-track pawn.
- **Short Hop / Steady Rook:** the extra step can capture.
- **Scavenger:** "adjacent" means next to the square the capturing piece lands on. Its own captures don't count.
- **Bounty Hunter:** the victim must be (or tie for) the highest capture value among the enemy's non-king pieces.
- **Pack Tactics:** checks for a friendly pawn next to the landing square.
- **Thrifty:** occupies a slot until the piece's next purchase, then is consumed (freeing its slot). At listed prices
  it costs 3g to save 2g, which is a net loss. **Balance question for the design.**
- **Phase Knight / Swap:** may swap with the king. Legality still applies, so the king can't be swapped into check.
- **Ricochet:** one bounce off a side edge; corners don't bounce. Only the post-bounce squares are new moves.
- **Battering Ram:** pushes any of the 8 adjacent enemies straight away from the rook. The rook doesn't move.
  It can push a king. Pushing isn't a capture and doesn't give check by itself.
- **Loot Magnet:** within 2 squares (king-move distance) of the capture square, including its own captures.
  Several magnets don't stack; they do multiply with Mercenary and Golden Touch.
- **Royal Step:** can't capture, needs an empty middle square that isn't attacked, and may be used while in check.
- **Double Strike:** the step is optional, goes to any adjacent empty square, and must still leave the king safe.
- **Archer:** shoots the first piece along its rook or bishop lines without moving. It can shoot while pinned. It is
  ready again on the owner's third turn after shooting.
- **Necromancer:** revives the most recently lost pawn (captured or destroyed) as a fresh pawn with no abilities,
  on any empty square of the owner's back rank. It can double-step.
- **Fortify:** immune unless it was the piece that acted on its side's most recent move. Before its side has moved
  at all, it is immune.
- **Knightrider:** each landing square on the way must be empty; it may capture at the end.
- **Teleport:** "your half" is the ranks nearest your back rank; on an odd board the middle rank counts for both sides.
- **Chain Lightning:** the pawn must be next to the landing square. If any qualifies, destroying one is required.
- **Time Warp:** usable at the start of your turn, after the opponent has moved. It restores the exact state from
  before their last turn (pieces, gold, ability uses), marks Time Warp used, and then it's your move again. In effect,
  the opponent loses their move.
- **Second Wind:** triggers on checkmate, sending the king to a random empty square where it isn't in check, chosen
  by the seeded RNG. Under these legality rules a king can never actually be captured, so "survives a capture" never
  comes up. The once-per-run flag survives `resetForBattle`.
- **Hydra:** pawns spawn on the first two free neighbouring squares in board order (a1 first), so it's deterministic.
- **Royal Decree:** activating it is a free action. The side then makes two moves. If the first move mates, the game
  ends. The second move may not capture a king or deliver checkmate. If no legal second move exists, the turn passes.

## Phase 3: AI

- **Search** is negamax with alpha-beta, iterative deepening and a transposition table. Children come from the real
  rules (`legalChild`/`advance`), so Royal Decree, Time Warp and Second Wind behave exactly as in play. Sides aren't
  assumed to alternate: a child with the same side to move keeps the score's sign.
- **Depth per move** is drawn from the act's range ("1–2 ply" etc.) with a deterministic RNG seeded from the position,
  so replays from a seed are identical. The game's own RNG is never advanced by the AI.
- **Time limit:** depth 1 always completes; deeper iterations stop when the budget runs out and the last completed
  iteration's move is played. The budget is 1 s for every tier.
- **Blunders:** with the tier's chance, the AI ranks all moves honestly at depth ≤ 2 and picks uniformly among the top
  3–5. That pick can still be the best move. A blunder can miss a mate; that is intended at low tiers.
- **Draws in search:** any repetition inside the search tree, or reaching the fifty-move limit, scores 0.
- **Quiescence** searches captures and queen promotions up to 3 plies past the horizon (all evasions when in check),
  with delta pruning. Below the first capture ply it skips trades where a bigger piece takes a smaller one.
- **Evaluation weights** live in `src/ai/evaluate.ts` (`WEIGHTS`). An ability is valued at its price × 12 when ready
  and × 4 when spent. Threats are weighted by the victim's capture gold, matching the design's "gold-weighted threats".
- **Enemy ability rarity caps** per tier are recorded in `src/content/difficulty.ts` for battle generation (Phase 5)
  to use; the AI itself plays whatever abilities its pieces have.

## Phase 4: playable battle

- **Skirmish setup:** the act's board size, the design's default starting army, and an enemy army rolled from
  `ENEMY_PIECE_WEIGHTS` within the act's size range (queens only from Act 2). Both sides are placed at random in their
  back two ranks. Enemies get random abilities from Act 2 (1 in Act 2, 2 in Act 3) within the act's rarity cap.
- **"Every piece with at least one legal move"** can't usually be met with armies packed into two ranks (even
  standard chess fails it). It's treated as the best tier of a tiered check: try for it, then accept "nobody can
  capture on move one", then the basic "no king in check, both sides can move".
- **Starting abilities for testing:** the menu can hand the player 0–5 random abilities until the shop exists.
- **Placeholder pieces** are Unicode chess glyphs with a text-presentation selector, so iOS doesn't render them as
  emoji. Ability badges are dots in the rarity's glow colour (dimmed once spent).
- **Choosing moves:** tap a piece, then a highlighted square. Abilities that act without moving (Archer, Battering
  Ram, Necromancer, Time Warp, Royal Decree) appear as buttons for the selected piece. Follow-up questions appear only
  when there is a real choice (which ability, promotion piece, target, Double Strike step with Skip, Chain Lightning
  target). Squares reachable only through an ability get a hollow blue ring.
- **Animation:** events play one at a time. A tap anywhere skips the rest of the current move's animation (rather than
  one event per tap). The 1×, 2× and Instant settings and reduced motion are saved locally. Reduced motion follows the
  OS setting by default and swaps glides for fades.
- **AI pacing:** the AI's move is shown after at least 350 ms of "thinking" (unless the speed is Instant), so replies
  don't feel instantaneous. The AI's move is matched against the position's legal moves before it's played.

## Phase 5: run loop

- **Structure:** a run starts straight in Act 1, Battle 1 (there's nothing to buy with 0g). Each act is 3 battles and a
  boss. After a win: battle-win gold (5, or 8 for a boss), then interest, then a reward, then camp, then the next battle.
- **Interest** is computed after the battle-win gold is added: +1g per 5g held, capped at +5g (`run.interestCap`, for relics).
- **Draws** (stalemate, repetition, etc.) end with no win gold but with interest; you visit camp and refight the same
  battle on a new layout. Pieces lost in the draw stay lost. That way you can't skip a boss by drawing.
- **Rewards** (until relics exist in Phase 6): gold (4/6/8 by act, doubled after a boss) or a free recruit (only offered
  if the army has room).
- **Carrying pieces:** survivors keep their type (promotions stick) and their abilities. Per-battle uses and cooldowns
  reset at the next battle; once-per-run uses (Second Wind) persist. Pieces that appeared during the battle (Hydra
  pawns, revived pawns) join the army if they survive. Order of priority when over the cap: original survivors,
  recruits bought mid-battle, then spawned pieces; anything beyond the act's army cap is dropped.
- **Shop:** 4 ability slots, each rolled by rarity odds from abilities that fit a piece type you own (no duplicates in
  one stock), plus 1 recruit slot. New stock at every battle; purchased stock stays sold until a reroll or the next
  battle. The first reroll each battle is free, then 2g. The same stock carries into camp.
- **Buying mid-battle** (abilities or recruits) ends your turn, via the engine's `endTurn`. It's refused off-turn, while
  in check (passing would leave the king en prise), and mid-Royal-Decree. Browsing, rerolling and selling never cost the
  turn. Recruits bought mid-battle join at the next battle; ones bought in camp join immediately.
- **Army cap** is checked against the current act's cap (8/11/16). In camp after a boss, that's already the next act's cap.
- **Hazard squares:** a pawn that moves onto one (by its own move, a swap or a push) is destroyed, with no gold to
  anyone. Other pieces are safe, spawned pawns aren't affected, and a pawn that promotes on a hazard is no longer a pawn.
- **Terrain layout:** blocked and hazard squares come in point-symmetric pairs (a square and its mirror through the
  centre), only in the ranks between the two home zones, so neither side is favoured. Act 1: 0–1 pairs of each; Act 2:
  0–2 blocked, 1–2 hazard; Act 3: 1–2 blocked, 1–3 hazard.
- **Placement:** pawns go to the front home rank 80% of the time; other pieces fill the remaining home squares at random.
- **No immediate forced loss** is checked as "neither side has a mate in one from the start", on top of the earlier
  fairness tiers. Starts where either side can capture on move one are now rare (under 1%).
- **Bosses** (until Phase 6) field one more piece than the act's maximum and use boss AI difficulty.
- **Saving:** the whole run (including the battle in progress) is saved after every change to IndexedDB, falling back
  to localStorage. A finished run's save is deleted when its summary is shown. Embers (meta currency) are Phase 7; the
  summary shows run stats.

## Phase 6: relics, modifiers and bosses

### Engine
- **Side-wide abilities** carry board relics, enemy modifiers and boss powers. They are ordinary ability definitions
  listed per side in the game state; each applies to every piece of that side whose type it fits (Bishop's Mitre fits
  bishops, Crown Jewel the king). That covers pieces promoted or created mid-battle, and they count for check and mate
  like any ability. Per-piece one-time uses (Iron Pawns, Armoured) are remembered on the piece.
- **Turn-start effects** (Reinforcements, Shrinking Board, the Necromancer) run after the move is judged legal. Being put
  in check by something that happens at the start of the opponent's turn doesn't make your move illegal. The opponent
  can then capture the exposed king (the design's "capture the king when mate is impossible").

### Relics
- **Rewards:** a boss win offers 3 unowned relics (gold fills in if fewer remain). A regular win offers gold, a recruit (if
  there's room) and, 30% of the time, one relic. You never see a relic you already own.
- **Shop relic:** rolled once per battle (10%), 15g, kept on reroll. Buying it mid-battle ends the turn like any purchase,
  and a board relic takes effect immediately. Second Rank starts with the next battle.
- **Iron Pawns:** the first capture of each pawn each battle knocks it back one square toward its own side instead
  (no gold to the capturer); the attacker still moves in. If the square behind is off the board, blocked or occupied,
  the capture happens normally.
- **Bishop's Mitre:** a bishop may pass through exactly one friendly piece per move and land beyond it (or capture beyond it).
- **Blood Price:** +1g on each of your captures; −2g whenever one of your pieces is captured (not when destroyed).
- **Crown Jewel:** the king's knight move is capture-only. It also gives check at knight's distance.
- **Last Stand:** while the king is your only piece, it also moves (and captures) like a queen.
- **Merchant's Seal:** if a fresh stock has no Rare+ ability, the last slot is replaced with one that fits your army.
- **Fast Learner:** every 3rd ability purchase in the run costs 0 (after Thrifty would have applied).
- **Second Rank:** an extra pawn each battle, placed with the army; it never joins the army afterwards.
- **Fog Lantern:** on your turn, once per battle: the AI computes, at full strength with no blunders, what it would play
  if it were its turn now. That move is marked until the next move. It's information, not a promise: your own move can
  change the enemy's plan.

### Enemy modifiers
- Rolled per battle from the 7 (no repeats): 1 in Act 2, 2 in Act 3, none in Act 1 or on bosses.
- **Armoured** uses the same knock-back as Iron Pawns, for enemy pawns.
- **Taxman** halves your capture gold, rounded down (stacked with other multipliers; applied once).
- **Reinforcements:** on turns 5, 10, 15… a pawn spawns on a random free square of the enemy's back rank.
- **Shrinking Board:** at the start of turn 11, the outer ring becomes blocked. Pieces on it are pushed one square inward,
  or to the nearest free inner square, or destroyed if there's none. A pawn pushed onto a hazard is destroyed as usual.
- **Fog of War** is display only: enemy pieces more than 2 squares (king-move distance) from all of yours are hidden,
  including from capture highlights, long-press info and the battle log. The AI isn't affected.
- **Berserkers:** each enemy piece gets one random Common that fits it (if it has room). **Elite Guard:** the enemy king
  gets Second Wind (if it has room).

### Bosses
- **The Twin Queens (Act 1):** king, 2 queens, 2 pawns.
- **The Necromancer (Act 2):** a standard boss army. On turns 4, 8, 12… the most recently lost non-king piece returns on a
  free square of the enemy's back rank (or second rank).
- **The Usurper (Act 3):** at the start of the battle, your strongest ability (highest rarity, then price) is copied onto
  up to 3 enemy pieces it fits, most valuable first. If you have no abilities, nothing is copied.
- Bosses never have modifiers. A boss win pays 8g and offers the relic choice.

### Saves
- Run saves are now version 2. Version 1 saves (Phase 5) are migrated on load: no relics, no modifiers in the battle in
  progress, and no side-wide abilities.

## Phase 7: meta-progression

- **Embers** are earned at the end of every run, win or lose: 2 per battle won, 5 per boss beaten, 1 per 3 enemies
  captured, 10 for winning the run, times the tier's multiplier (rounded down), and at least 1. A full win on the base
  tier is worth about 60. Each run has a unique id, so its Embers are banked exactly once even if the summary is
  reopened or the app reloads.
- **Ability pool:** a new profile can find 24 of the 36 abilities in the shop: all 12 Commons, 7 Uncommons (all but
  Phase Knight, Ricochet and Battering Ram), 3 Rares (Martyr, Double Strike, Fortify) and 2 Epics (Amazon, Golden Touch).
  No Legendaries at first. The other 12 unlock for 15 (Uncommon), 25 (Rare), 40 (Epic) or 60 (Legendary) Embers. A run
  keeps the pool it started with; enemies aren't limited by your pool.
- **Starting relics:** any relic can be unlocked as a starting option for 30 Embers; choose at most one per run.
- **Starting armies:** Standard (free), Cavalry (2 knights, no bishop) and Phalanx (6 pawns, no rook) for 40 Embers each.
  The Phalanx has 9 pieces, which fits Act 1's 2×5 home squares but leaves only 1 slot under Act 1's army cap of 8. It's
  one over the cap, and the cap only limits new pieces, so the trade-off is fewer recruits early.
- **Difficulty tiers** unlock by winning a run on your highest unlocked tier (no Ember cost):
  - Squire: the base game.
  - Knight: half the blunders, +1 modifier per battle, ×1.25 Embers.
  - Champion: +1 search depth, a quarter of the blunders, +1 modifier, +1 enemy piece, ×1.5 Embers.
  - Grandmaster: +1 depth, no blunders, +2 modifiers, +1 enemy piece, ×2 Embers.
  - Extra modifiers apply to Act 1 battles too, but never to bosses. The 1 s time limit still caps the search on slow devices.
- **No raw power:** unlocks only add options (abilities in the pool, a starting relic choice, army shapes).
- **Saves:** the profile is saved separately from the run. Run saves are now version 3 (with run id, tier, army,
  starting relic and pool), migrating versions 1 and 2: those runs get the full 36-ability pool and tier 0.

## Playtest feedback (after Phase 7)

- **Hazards now destroy any piece** that ends its move on one (changed at the player's request; the design doc's
  example only mentioned pawns). Long-pressing (or right-clicking) any hazard or blocked square explains its rule.
  Consequences: a king can never step onto a hazard, since losing your own king is illegal. Battering Ram can't shove an
  enemy king onto one (that would be an instant win). Second Wind never rescues a king onto one. Shrinking Board pushes
  pieces to non-hazard squares when it can. Pieces sliding or jumping over a hazard are safe, and spawned pieces are
  spared because they didn't move there. Hydra pawns no longer split onto hazard squares,
  where they used to sit unharmed (they hadn't moved there, so they didn't fall), which looked like a bug.
- **Shop filtering:** with a piece selected, the shop lists only the abilities that can go on that piece's type
  (slot numbers unchanged). With nothing selected it lists everything, so you can still browse. Recruit and relic
  cards always show.
- **Promotion pop-up:** choosing a promotion piece is a centred pop-up over the board, with a picture and name for each
  piece. Each option also lists the abilities the piece would lose by becoming that type, since abilities that don't
  fit the new type fall off. "Choose a different move" backs out of the move entirely.
- **Reward pop-up:** after a won battle, the reward is a centred pop-up over the battle summary. Tapping the backdrop
  doesn't close it; the run only moves on once you take a reward or skip. Skipping (`skipReward`) gives nothing and
  goes to camp. It needs a second tap to confirm, so a stray tap can't throw the reward away. A free recruit can't be
  chosen while the army is full, which the pop-up now shows on the button itself instead of after the tap.

## Phase 8 (art and feel)

- **Pixel art on a fixed grid.** Pieces are 16×17 sprites in an 18×18 square. The board's size is snapped so a sprite
  pixel is a whole number of device pixels, which can leave a small margin round the board rather than blur it.
- **Abilities as items.** Each ability is drawn on its piece as an item (hand, back or base) or, for abilities that
  aren't objects (movement tweaks), a small engraving on the body. Items use the piece's outline colour and lighting.
  Rarity shows through the material plus one gem pixel; common items and engravings have no gem, and an uncommon or
  better engraving is filled with the rarity colour. Spent or recharging abilities are drawn faded, replacing the old
  dimmed badge. The item for each ability is chosen to suggest it (Archer's quiver, Martyr's bomb, Fortify's stone
  wall, Royal Step's red carpet…); the card and the info panel always name it.
- **Two items on one piece:** hand and base items share the front sides (first left, second right), back items default
  to the right, two engravings sit side by side.
- **Cards everywhere.** Abilities, relics, recruits and rewards are pixel cards: the frame material and bottom gem
  carry the rarity (iron, bronze, steel, amethyst, gold; teal for relics, wood for recruits and gold). An ability card
  shows its item on the piece you're buying for when it fits, otherwise on a pawn (or the first piece it fits).
  Buying is a button under the card ("Buy · 5g"), never a tap on the card itself, because a mid-battle purchase ends
  your turn. Cards in the battle panel are a size smaller; on phones the camp shop uses the small size too, two per row.
- **Pixel font:** Pixelify Sans (OFL), bundled with the app through `@fontsource`, used on cards and pixel buttons.
- **Scenes:** battle, camp, reward and menu screens sit over the act's scene (Act 1 dusk with falling leaves, Act 2
  twilight with fireflies, Act 3 night with stars). Boss battles tint the scene with the boss colour. These screens
  always use the dark palette, whatever the system theme, and text sits on translucent dark plates. Reduced motion
  hides the leaves and fireflies and stops the stars twinkling.
- **Ability feedback:** whenever an ability fires or grants the move just made, its item pops up over the piece,
  so you can see which ability did what without reading the log.
- **Sound** is synthesised (WebAudio square, triangle, sawtooth and noise tones), not recorded, to match the pixel style
  and keep the app small. Every engine event has a short sound; gold sounds play only for the player's own gold;
  rarer abilities get a brighter jingle. A repeat of the same sound within 40 ms is skipped so Instant speed doesn't
  turn into noise. The Sound setting (on by default) is saved with the other settings; audio starts on the first tap,
  as browsers require.
- **Relic icons:** each relic has its own pixel icon (War Chest a chest, Bishop's Mitre a mitre, Iron Pawns an iron
  pawn, Merchant's Seal a wax seal, Reroll Token a die, Cavalry Charter a horseshoe, Fog Lantern a lantern, Second Rank
  two pawns, Blood Price a drop of blood, Crown Jewel a jewelled crown, Fast Learner an open book, Last Stand a sword),
  shown on relic cards, the relic chips in battle, run setup and the unlock screen (now cards).
- **Pixel UI everywhere:** all buttons share the pixel look (square corners, ink outline, light top and dark bottom
  edge, pixel font), as do chips and headings; body text stays in the system font for readability. Board coordinates
  use the pixel font in the opposite square colour, like a printed board. Run setup, unlocks and the run summary now
  sit over an act scene like every other screen.

## Name

- **Pawn Again**: "born again" for a game where every lost run starts you fresh. A web search (November 2026) found
  no game, store listing or trademark with that name; a formal trademark search is still to do before store release.
  The browser tab, menu title, web-app manifest and package name use it. Storage keys (IndexedDB database and
  localStorage keys) keep the `roguelike-chess` prefix on purpose, so existing runs, profiles and settings still load.

## Packaging: web app

- **Icon:** the game's own cream pawn on the Act 1 dusk sky inside a gold ring that turns anticlockwise (rewinding,
  "again"), with a small arrowhead at the upper right. Drawn from the sprite data by `scripts/make-icons.ts`, so it
  stays pixel-identical to the game. The Android (maskable) and iPhone versions add sky round it so the ring
  survives cropping and rounded corners.
- **Offline and updates:** everything is precached, so the game works offline after the first visit. New versions
  download in the background and wait; the player chooses when to update (or it applies next time the app is fully
  closed), so an update never interrupts a battle.
- **Hosting:** GitHub Pages via a workflow on `main`; any static host works (Netlify, Cloudflare Pages, itch.io as an
  HTML game) because all paths are relative.

## Playtest feedback (after Phase 9 web release)

- **No trapped pieces.** Battle generation now rejects any layout where terrain walls a piece in (`run/mobility.ts`).
  Looking at terrain alone (no pieces, no abilities), every non-pawn piece on either side must be able to reach the
  enemy half with its basic moves: sliders stop at blocked squares but may pass over hazards, knights jump but land
  only on normal squares, nobody stops on a hazard. Pawns only need to be able to make their first step (a blocked
  square, or a hazard they can't double-step over, directly ahead counts as trapped); terrain further up a file is
  allowed, as pawns can still capture onto another file. If no open layout turns up within the usual attempts, the
  battle is generated without terrain. Measured over 60 seeds per act: Acts 2–3 always keep terrain; Act 1 has terrain
  on about 62% of boards instead of 78%, because there one blocked pair in the single middle rank often traps a bishop.

## The act map (UX review)

- **Branching map per act** (chosen by the player over a fixed Balatro-style sequence): six floors, up to four lanes,
  built from four random upward walks that never cross, then the boss, shown from the start. Floor 1 is always
  skirmishes, floor 6 a camp or merchant (a rest stop before the boss), no elites before floor 3, never two merchants
  in a row, at most two treasures, and every route has at least two battles before the boss. A run is now 9–21 battles
  depending on route (about 3–5 per act plus bosses), close to the old 12.
- **Battle modifiers are rolled with the map**, so a node's card shows them before you commit. Elites get one more
  modifier than the act's battles and two more enemy pieces, and pay a choice of 3 relics plus bonus gold (4/6/8).
- **The shop moved to Merchant nodes** (6 ability slots, 40% relic chance, free first reroll, no turn cost). The
  in-battle shop stays as before. To keep the space between battles rewarding, skirmish rewards grew: three options,
  usually a free ability (rolled with better odds than the shop, and only one some piece can learn; you choose the
  piece), a recruit (or a second ability if the army is full), and gold (raised to 6/9/12) or sometimes a relic.
- **Camp:** one choice: a free pawn, drill (a piece learns a random Common ability it can hold) or train (a pawn
  becomes a knight or bishop; pawn-only abilities are refunded at half price, as with promotion). Can be skipped.
- **Mystery events** are data (`content/map.ts`): eight short scenes with trade-offs (gold, abilities, relics, recruits,
  losing a pawn or an ability, a 50/50 gamble). Choices you can't afford are shown greyed out with the reason. A
  gamble pays its stake and, half the time, collects the win; one with no stake costs the win amount on a loss.
- **Draws:** a drawn battle now counts as passed (no win gold, no reward); a drawn boss steps you back one node so you
  must face it again on a fresh layout.
- **Saves:** run saves are version 4. A version 3 run continues on a fresh map of its current act from floor 1; a
  battle in progress finishes first.
- **Puzzle nodes** are on (see Puzzles and the tutorial below).
- **Gold tags and danger marks.** With a piece selected, each capture square shows what it would pay ("+3g"), worked
  out by playing the capture in the engine, so abilities, relics and modifiers are always included. On your turn,
  your pieces that the enemy could capture next move get a small red corner (kings excluded; check has its own
  highlight). It uses the enemy's legal captures, so vetoes like Shield Pawn and Fortify count, and under Fog of War
  only visible enemies count. "Danger marks" is a setting, on by default. The AI's actual plan stays hidden (that is
  the Fog Lantern's job).
- **Phone battle layout.** Below a wide landscape screen, a battle is a status strip (stage, turn, gold), the board,
  one context line (the current question, the selected piece with its ability buttons and a Details button, or a
  short hint) and a thumb bar fixed at the bottom: Shop, Pieces, Log, Menu, each opening a sheet from the bottom.
  Holding a piece or square opens the Pieces sheet on it. The board is sized so a turn never needs scrolling (checked
  on iPhone 13 and iPhone SE sizes). Wide landscape screens keep the side panel.

## Puzzles and the tutorial

- **Puzzle goals:** capture (any capture), safe (after your move the enemy has no capture of a non-king piece; uses
  the same check as danger marks) and mate in N. A mate puzzle fails as soon as your move lets the enemy escape a
  forced mate in the moves left, rather than only when the moves run out, so a wrong idea is caught at once.
- **The defence is fixed:** the enemy plays the reply that holds out longest (ties go to the first in move order),
  computed by an exhaustive forced-mate search rather than the AI, so every puzzle plays the same way each time and
  the run can check a reported solution by replaying it (`solvePuzzle` refuses a line that doesn't solve it).
- **Map puzzles were found by the engine:** random positions near a king on an edge, keeping only forced mates with
  exactly one winning first move and no shorter mate, then picked by hand for quiet first moves and variety. Act 1
  has mate-in-1s and 2s on 5×5, Acts 2 and 3 have mate-in-2s on 6×6 and 8×8; five need a movement ability (Amazon,
  Long Knight, Ricochet, Steady Rook). The test suite proves every one. `npm run puzzles` finds more candidates.
- **Puzzle nodes:** a puzzle of the act you haven't met this run (if any remain), 3 tries, then lost with nothing
  (the winning first move is shown). Solving pays 6/9/12 gold plus the skirmish reward choice. Giving up is allowed.
  Puzzles have the run's capture-gold rules for the gold tags but no relics, modifiers or your own abilities.
- **Saves:** run saves are version 5 (puzzle in progress, puzzles met, puzzles solved). Version 4 runs carry on; their
  current map has no puzzles, the next act's does.
- **Tutorial ("How to play"):** three one-move lessons on 5×5 (capture for gold, step out of danger, mate in one),
  using the same puzzle screen, unlimited tries. The menu offers it with a "New here?" callout until it is done or a
  run exists. It is never forced.
- **First-time tips:** one short banner the first time each situation appears (map, first battle, special squares,
  elite, boss, merchant, camp, mystery, treasure, puzzle, free ability), dismissed with "Got it" and remembered in
  local storage. "Show tips again" on the menu resets them. On board screens the banner sits at the bottom so it
  never hides the top rank.

## Almanac and run history

- **What counts as seen:** an ability once it is in a shop, offered as a reward, on one of your pieces or on any piece
  in a battle you fight (so enemy and Berserker abilities count); a relic once owned, stocked or offered; a modifier
  or boss once fought. It is noted as the run changes, so an abandoned run still counts. Unseen entries are dark
  silhouettes that keep the card's rarity frame and the item's shape, as a hint. Abilities you have seen but not
  unlocked for your shop say so.
- **Run history** keeps the last 20 finished runs: result, where it ended, date, army, tier, Embers, stats, relics and
  the final army. The date comes from the UI's clock (the profile functions stay pure and take it as an argument).
  Runs replaced before they ended aren't recorded.
- **Saves:** the profile stays version 1; loading fills in the Almanac and the new record fields for older profiles.
