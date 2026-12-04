import { advance, legalMoves, type GameState, type Move, type Square } from '../../engine';

/**
 * Board previews (pure): what a capture would pay, and which of the player's pieces are in danger.
 * Both come from the engine itself, so every ability, relic and modifier is already accounted for.
 */

/** Gold the player (white) would gain by playing the best of these moves, or null if none captures. */
export function captureGold(state: GameState, moves: readonly Move[]): number | null {
  let best: number | null = null;
  for (const m of moves) {
    if (m.capture === null) continue;
    const after = advance(state, m).state;
    const gain = after.gold.white - state.gold.white;
    if (best === null || gain > best) best = gain;
  }
  return best;
}

/** Gold tags for every capture destination, keyed by square. */
export function captureGoldBySquare(state: GameState, destinations: ReadonlyMap<Square, readonly Move[]>): Map<Square, number> {
  const out = new Map<Square, number>();
  for (const [sq, moves] of destinations) {
    const gold = captureGold(state, moves);
    if (gold !== null) out.set(sq, gold);
  }
  return out;
}

/**
 * Squares of the player's pieces that the enemy could capture if it were the enemy's move now
 * (kings excluded: check has its own highlight). `canSee` limits attackers to visible ones, so
 * Fog of War doesn't leak hidden enemies.
 */
export function dangerSquares(state: GameState, canSee: (sq: Square) => boolean = () => true): Set<Square> {
  const out = new Set<Square>();
  if (state.status.kind !== 'ongoing') return out;
  const asBlack: GameState = { ...state, turn: 'black', decree: null };
  for (const m of legalMoves(asBlack)) {
    if (m.capture === null || !canSee(m.from)) continue;
    const id = state.squares[m.capture];
    const victim = id ? state.pieces[id] : undefined;
    if (victim && victim.side === 'white' && victim.type !== 'king') out.add(m.capture);
  }
  return out;
}
