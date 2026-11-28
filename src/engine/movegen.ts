import { fileOf, forward, inBounds, kingsOf, otherSide, pieceAt, piecesInBoardOrder, promotionRank, rankOf, terrainAt, toSquare } from './board';
import { MOVEMENT } from './pieces';
import type { GameState, Move, Piece, Side, Square } from './types';

/**
 * Pseudo-legal move generation: every move a piece could make by its movement
 * rules, ignoring whether it leaves its own king in check. Legality filtering
 * lives in rules.ts.
 *
 * Check detection is built on top of this generator (a king is attacked if any
 * enemy pseudo-legal move captures it), so anything that later extends move
 * generation — abilities in Phase 2 — automatically affects check and mate.
 */

function isPassable(state: GameState, sq: Square): boolean {
  return terrainAt(state, sq) !== 'blocked';
}

function pushPawnMove(state: GameState, piece: Piece, to: Square, capture: Square | null, out: Move[], special?: Move['special']): void {
  const base: Move = { pieceId: piece.id, from: piece.square, to, capture };
  if (special) base.special = special;
  if (rankOf(state, to) === promotionRank(state, piece.side)) {
    for (const promotion of state.rules.promotionTypes) out.push({ ...base, promotion });
  } else {
    out.push(base);
  }
}

function generatePawnMoves(state: GameState, piece: Piece, out: Move[]): void {
  const dir = forward(piece.side);
  const x = fileOf(state, piece.square);
  const y = rankOf(state, piece.square);

  // Pushes.
  const y1 = y + dir;
  if (inBounds(state, x, y1)) {
    const one = toSquare(state.width, x, y1);
    if (isPassable(state, one) && state.squares[one] == null) {
      pushPawnMove(state, piece, one, null, out);
      const y2 = y + 2 * dir;
      if (!piece.hasMoved && inBounds(state, x, y2)) {
        const two = toSquare(state.width, x, y2);
        if (isPassable(state, two) && state.squares[two] == null) {
          pushPawnMove(state, piece, two, null, out, 'doubleStep');
        }
      }
    }
  }

  // Diagonal captures, including en passant.
  for (const dx of [-1, 1]) {
    const tx = x + dx;
    if (!inBounds(state, tx, y1)) continue;
    const target = toSquare(state.width, tx, y1);
    const occupant = pieceAt(state, target);
    if (occupant) {
      if (occupant.side !== piece.side) pushPawnMove(state, piece, target, target, out);
    } else if (state.enPassant && state.enPassant.square === target) {
      const victim = pieceAt(state, state.enPassant.pawnSquare);
      if (victim && victim.type === 'pawn' && victim.side !== piece.side) {
        pushPawnMove(state, piece, target, state.enPassant.pawnSquare, out, 'enPassant');
      }
    }
  }
}

function generatePatternMoves(state: GameState, piece: Piece, out: Move[]): void {
  if (piece.type === 'pawn') return;
  const pattern = MOVEMENT[piece.type];
  const x = fileOf(state, piece.square);
  const y = rankOf(state, piece.square);

  for (const [dx, dy] of pattern.leaps) {
    const tx = x + dx;
    const ty = y + dy;
    if (!inBounds(state, tx, ty)) continue;
    const to = toSquare(state.width, tx, ty);
    if (!isPassable(state, to)) continue;
    const occupant = pieceAt(state, to);
    if (!occupant) out.push({ pieceId: piece.id, from: piece.square, to, capture: null });
    else if (occupant.side !== piece.side) out.push({ pieceId: piece.id, from: piece.square, to, capture: to });
  }

  for (const [dx, dy] of pattern.slides) {
    let tx = x + dx;
    let ty = y + dy;
    while (inBounds(state, tx, ty)) {
      const to = toSquare(state.width, tx, ty);
      if (!isPassable(state, to)) break;
      const occupant = pieceAt(state, to);
      if (occupant) {
        if (occupant.side !== piece.side) out.push({ pieceId: piece.id, from: piece.square, to, capture: to });
        break;
      }
      out.push({ pieceId: piece.id, from: piece.square, to, capture: null });
      tx += dx;
      ty += dy;
    }
  }
}

/** Append every pseudo-legal move for one piece to `out`. */
export function generatePieceMoves(state: GameState, piece: Piece, out: Move[]): void {
  if (piece.type === 'pawn') generatePawnMoves(state, piece, out);
  else generatePatternMoves(state, piece, out);
}

/** All pseudo-legal moves for a side, in board order. */
export function pseudoLegalMoves(state: GameState, side: Side): Move[] {
  const out: Move[] = [];
  for (const piece of piecesInBoardOrder(state, side)) generatePieceMoves(state, piece, out);
  return out;
}

/** True if any piece of `bySide` has a pseudo-legal capture on one of `targets`. */
export function anyAttacked(state: GameState, targets: ReadonlySet<Square>, bySide: Side): boolean {
  if (targets.size === 0) return false;
  const scratch: Move[] = [];
  for (const piece of piecesInBoardOrder(state, bySide)) {
    scratch.length = 0;
    generatePieceMoves(state, piece, scratch);
    for (const m of scratch) {
      if (m.capture !== null && targets.has(m.capture)) return true;
    }
  }
  return false;
}

/** True if `side` has a king that the opponent could capture right now. */
export function isInCheck(state: GameState, side: Side): boolean {
  const kings = kingsOf(state, side);
  if (kings.length === 0) return false;
  return anyAttacked(state, new Set(kings.map((k) => k.square)), otherSide(side));
}
