import { abilityIndex, getAbility, isReady } from './abilities';
import { fileOf, forward, inBounds, kingsOf, otherSide, pieceAt, piecesInBoardOrder, promotionRank, rankOf, terrainAt, toSquare } from './board';
import { MOVEMENT } from './pieces';
import type { GameState, Move, Piece, Side, Square } from './types';

/**
 * Pseudo-legal move generation: every move a piece could make by its movement
 * rules and abilities, ignoring whether it leaves its own king in check.
 * Legality filtering lives in rules.ts.
 *
 * Check detection is built on top of this generator (a king is attacked if any
 * enemy pseudo-legal move captures it), so ability moves and capture vetoes
 * automatically affect check and mate.
 */

function isPassable(state: GameState, sq: Square): boolean {
  return terrainAt(state, sq) !== 'blocked';
}

interface PawnTraits {
  alwaysDoubleStep: boolean;
  promotionRankOffset: number;
}

function pawnTraits(piece: Piece): PawnTraits {
  const traits: PawnTraits = { alwaysDoubleStep: false, promotionRankOffset: 0 };
  for (const inst of piece.abilities) {
    const p = getAbility(inst.id).hooks.pawn;
    if (!p) continue;
    if (p.alwaysDoubleStep) traits.alwaysDoubleStep = true;
    if (p.promotionRankOffset) traits.promotionRankOffset = Math.max(traits.promotionRankOffset, p.promotionRankOffset);
  }
  return traits;
}

/** True if a pawn of this side (with these abilities) promotes on reaching `sq`. */
export function inPromotionZone(state: GameState, piece: Piece, sq: Square): boolean {
  const offset = pawnTraits(piece).promotionRankOffset;
  const y = rankOf(state, sq);
  const far = promotionRank(state, piece.side);
  return piece.side === 'white' ? y >= far - offset : y <= far + offset;
}

function generatePawnMoves(state: GameState, piece: Piece, out: Move[]): void {
  const dir = forward(piece.side);
  const x = fileOf(state, piece.square);
  const y = rankOf(state, piece.square);
  const traits = pawnTraits(piece);

  const y1 = y + dir;
  if (inBounds(state, x, y1)) {
    const one = toSquare(state.width, x, y1);
    if (isPassable(state, one) && state.squares[one] == null) {
      out.push({ pieceId: piece.id, from: piece.square, to: one, capture: null });
      const y2 = y + 2 * dir;
      if ((!piece.hasMoved || traits.alwaysDoubleStep) && inBounds(state, x, y2)) {
        const two = toSquare(state.width, x, y2);
        if (isPassable(state, two) && state.squares[two] == null) {
          out.push({ pieceId: piece.id, from: piece.square, to: two, capture: null, special: 'doubleStep' });
        }
      }
    }
  }

  for (const dx of [-1, 1]) {
    const tx = x + dx;
    if (!inBounds(state, tx, y1)) continue;
    const target = toSquare(state.width, tx, y1);
    const occupant = pieceAt(state, target);
    if (occupant) {
      if (occupant.side !== piece.side) out.push({ pieceId: piece.id, from: piece.square, to: target, capture: target });
    } else if (state.enPassant && state.enPassant.square === target) {
      const victim = pieceAt(state, state.enPassant.pawnSquare);
      if (victim && victim.type === 'pawn' && victim.side !== piece.side) {
        out.push({ pieceId: piece.id, from: piece.square, to: target, capture: state.enPassant.pawnSquare, special: 'enPassant' });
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

/**
 * Identity used to drop duplicate moves (an ability move that a base move already covers).
 * Actions where the piece stays put are told apart by their ability.
 */
function moveKey(m: Move): string {
  const stay = m.to === m.from ? `|${m.ability ?? ''}` : '';
  return `${m.to}|${m.capture}|${m.target ?? ''}|${m.promotion ?? ''}${stay}`;
}

/** True if some ability on the board forbids this capture. */
export function isCaptureVetoed(state: GameState, attacker: Piece, victim: Piece, move: Move): boolean {
  for (const h of abilityIndex(state).vetoes) {
    if (h.def.hooks.vetoCapture?.({ state, holder: h.holder, attacker, victim, move })) return true;
  }
  return false;
}

function expandPromotions(state: GameState, piece: Piece, moves: Move[]): Move[] {
  if (piece.type !== 'pawn') return moves;
  const out: Move[] = [];
  for (const m of moves) {
    if (m.to !== m.from && m.target === undefined && m.promotion === undefined && inPromotionZone(state, piece, m.to)) {
      for (const promotion of state.rules.promotionTypes) out.push({ ...m, promotion });
    } else {
      out.push(m);
    }
  }
  return out;
}

function expandRiders(state: GameState, piece: Piece, moves: Move[]): Move[] {
  const riders = piece.abilities.map((i) => getAbility(i.id)).filter((d) => d.hooks.riderOptions);
  if (riders.length === 0) return moves;
  const out: Move[] = [];
  for (const m of moves) {
    if (m.capture === null) {
      out.push(m);
      continue;
    }
    let variants: Move[] = [m];
    for (const def of riders) {
      const options: (Square | null)[] = def.hooks.riderOptions!({ state, piece, move: m });
      if (def.hooks.riderOptional || options.length === 0) options.unshift(null);
      const next: Move[] = [];
      for (const v of variants) {
        for (const choice of options) next.push({ ...v, riders: { ...v.riders, [def.id]: choice } });
      }
      variants = next;
    }
    out.push(...variants);
  }
  return out;
}

/**
 * Append every pseudo-legal move for one piece to `out`.
 * With `forAttack`, capture riders are not expanded (they never change what is attacked).
 */
export function generatePieceMoves(state: GameState, piece: Piece, out: Move[], forAttack = false): void {
  let moves: Move[] = [];
  if (piece.type === 'pawn') generatePawnMoves(state, piece, moves);
  else generatePatternMoves(state, piece, moves);

  if (piece.abilities.length > 0) {
    const seen = new Set(moves.map(moveKey));
    for (const instance of piece.abilities) {
      const def = getAbility(instance.id);
      if (!def.hooks.extraMoves || !isReady(instance, def)) continue;
      for (const pm of def.hooks.extraMoves({ state, piece, instance, forAttack })) {
        const m: Move = { ...pm, pieceId: piece.id, from: piece.square, ability: def.id };
        const key = moveKey(m);
        if (seen.has(key)) continue;
        seen.add(key);
        moves.push(m);
      }
    }
  }

  if (abilityIndex(state).vetoes.length > 0) {
    moves = moves.filter((m) => {
      if (m.capture === null) return true;
      const victim = pieceAt(state, m.capture);
      return !victim || !isCaptureVetoed(state, piece, victim, m);
    });
  }

  moves = expandPromotions(state, piece, moves);
  if (!forAttack) moves = expandRiders(state, piece, moves);
  for (const m of moves) out.push(m);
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
    generatePieceMoves(state, piece, scratch, true);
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

/**
 * Would this piece's side be safe from check if the piece stood on `sq` instead?
 * (A plain relocation — no captures, no effects.) Used for "can't pass through check" and
 * for finding safe squares.
 */
export function isSafeSquare(state: GameState, pieceId: string, sq: Square): boolean {
  const piece = state.pieces[pieceId];
  if (!piece) return false;
  if (state.squares[sq] != null && sq !== piece.square) return false;
  const squares = state.squares.slice();
  squares[piece.square] = null;
  squares[sq] = piece.id;
  const moved: GameState = { ...state, squares, pieces: { ...state.pieces, [piece.id]: { ...piece, square: sq } } };
  return !isInCheck(moved, piece.side);
}
