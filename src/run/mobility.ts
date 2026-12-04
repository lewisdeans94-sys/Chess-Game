import { fileOf, MOVEMENT, piecesInBoardOrder, rankOf, toSquare, type GameState, type Piece, type Square } from '../engine';

/**
 * Terrain mobility: can every piece get past the blocked and hazard squares at all?
 *
 * Fairness checks only look at the first move, so a layout could wall a piece into its own half
 * for the whole battle (on the 5×5 board all terrain sits in the single middle rank: two blocked
 * squares of one colour lock that bishop in forever). This looks at the terrain alone, ignoring
 * every other piece and all abilities (which only ever add movement), and asks where each piece
 * could eventually travel using its basic moves:
 *  - sliders stop at blocked squares but may pass over hazards (they just can't stop on one)
 *  - knights jump, but land only on normal squares
 *  - kings, like everyone, never stop on a hazard (and couldn't survive one anyway)
 * A non-pawn piece is free if it can reach the enemy's half. A pawn is free if it can make its first
 * step (see pawnIsFree).
 */

/** Squares a piece of `type` can ever stop on, starting from `from`, on terrain alone. */
export function reachableSquares(state: GameState, type: Exclude<Piece['type'], 'pawn'>, from: Square): Set<Square> {
  const { width: w, height: h } = state;
  const canStop = (sq: Square) => state.terrain[sq] === 'normal';
  const seen = new Set<Square>([from]);
  const queue: Square[] = [from];
  const pattern = MOVEMENT[type];
  while (queue.length > 0) {
    const sq = queue.shift()!;
    const x0 = fileOf(state, sq);
    const y0 = rankOf(state, sq);
    const visit = (to: Square) => {
      if (!seen.has(to) && canStop(to)) {
        seen.add(to);
        queue.push(to);
      }
    };
    for (const [dx, dy] of pattern.leaps) {
      const x = x0 + dx;
      const y = y0 + dy;
      if (x >= 0 && y >= 0 && x < w && y < h) visit(toSquare(w, x, y));
    }
    for (const [dx, dy] of pattern.slides) {
      let x = x0 + dx;
      let y = y0 + dy;
      while (x >= 0 && y >= 0 && x < w && y < h) {
        const to = toSquare(w, x, y);
        if (state.terrain[to] === 'blocked') break;
        visit(to);
        x += dx;
        y += dy;
      }
    }
  }
  return seen;
}

/** Is `sq` in the half of the board the given side is marching towards? */
function inEnemyHalf(state: GameState, side: Piece['side'], sq: Square): boolean {
  const y = rankOf(state, sq);
  const mid = (state.height - 1) / 2;
  return side === 'white' ? y > mid : y < mid;
}

/**
 * A pawn is free if it can make its first step: the square ahead isn't blocked, and isn't a hazard
 * unless a first-move double step can hop it onto a normal square. Terrain further up the file is
 * fine: like a blocked pawn in ordinary chess, it can still capture its way onto another file.
 */
function pawnIsFree(state: GameState, pawn: Piece): boolean {
  const dir = pawn.side === 'white' ? 1 : -1;
  const x = fileOf(state, pawn.square);
  const y = rankOf(state, pawn.square);
  const ahead = y + dir;
  if (ahead < 0 || ahead >= state.height) return true;
  const t = state.terrain[toSquare(state.width, x, ahead)];
  if (t === 'normal') return true;
  if (t === 'blocked') return false;
  const startRank = pawn.side === 'white' ? 1 : state.height - 2;
  const beyond = ahead + dir;
  return !pawn.hasMoved && y === startRank && beyond >= 0 && beyond < state.height && state.terrain[toSquare(state.width, x, beyond)] === 'normal';
}

/** Ids of pieces (both sides) that the terrain traps, in board order. Empty means the layout is open. */
export function trappedPieces(state: GameState): string[] {
  const trapped: string[] = [];
  for (const side of ['white', 'black'] as const) {
    for (const piece of piecesInBoardOrder(state, side)) {
      if (piece.type === 'pawn') {
        if (!pawnIsFree(state, piece)) trapped.push(piece.id);
        continue;
      }
      const reach = reachableSquares(state, piece.type, piece.square);
      if (![...reach].some((sq) => inEnemyHalf(state, piece.side, sq))) trapped.push(piece.id);
    }
  }
  return trapped;
}

export function isOpenLayout(state: GameState): boolean {
  return trappedPieces(state).length === 0;
}
