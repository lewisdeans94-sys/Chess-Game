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
A move emits, in order: `moved` (with `special: 'doubleStep' | 'enPassant'` where relevant), `captured`,
`promoted`, `check` (when the side now to move is in check), and `gameOver` (when the game ended).
`captured.square` is where the victim stood, which differs from the destination for en passant.
