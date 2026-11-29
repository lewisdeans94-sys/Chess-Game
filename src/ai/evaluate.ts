import {
  distance,
  fileOf,
  generatePieceMoves,
  getAbility,
  isReady,
  otherSide,
  pieceAt,
  piecesInBoardOrder,
  rankOf,
  type GameState,
  type Move,
  type PieceType,
  type Side,
} from '../engine';

/**
 * Static evaluation, in centipawns, from the point of view of the side to move.
 *
 *   material + ability value + pawn advancement + centrality
 *   + gold-weighted threats + king safety + mobility
 *
 * Everything is derived from the same pseudo-legal move generator the rules use, so abilities
 * (extra moves, capture vetoes) are reflected in threats, mobility and king safety for free.
 */

export const PIECE_SCORE: Record<PieceType, number> = {
  pawn: 100,
  knight: 300,
  bishop: 320,
  rook: 500,
  queen: 900,
  king: 0,
};

export const WEIGHTS = {
  /** Per gold of ability price, for an ability that is ready / spent for this battle. */
  abilityReady: 12,
  abilitySpent: 4,
  /** Bonus for a pawn at the far end of its journey (scaled by progress). */
  pawnAdvance: 60,
  /** Per step closer to the centre (non-pawn, non-king pieces). */
  centrality: 4,
  /** Per gold of capture value of each distinct enemy piece this side attacks. */
  threat: 6,
  /** Per enemy move landing next to this side's king. */
  kingPressure: 10,
  /** Per friendly piece next to this side's king. */
  kingShelter: 5,
  /** Per pseudo-legal move. */
  mobility: 3,
  /** Being the side to move is worth a little. */
  tempo: 10,
};

interface SideTerms {
  static: number;
  mobility: number;
  threatened: Set<string>;
  kingPressure: number;
}

function centreBonus(state: GameState, sq: number): number {
  const cx = (state.width - 1) / 2;
  const cy = (state.height - 1) / 2;
  const d = Math.max(Math.abs(fileOf(state, sq) - cx), Math.abs(rankOf(state, sq) - cy));
  return Math.max(0, Math.ceil(Math.max(cx, cy)) - Math.ceil(d));
}

/** Score for `perspective` (defaults to the side to move). Positive is good for that side. */
export function evaluate(state: GameState, perspective: Side = state.turn): number {
  const terms: Record<Side, SideTerms> = {
    white: { static: 0, mobility: 0, threatened: new Set(), kingPressure: 0 },
    black: { static: 0, mobility: 0, threatened: new Set(), kingPressure: 0 },
  };
  const scratch: Move[] = [];
  const kingSquares: Record<Side, number[]> = { white: [], black: [] };

  for (const piece of piecesInBoardOrder(state)) {
    const t = terms[piece.side];
    t.static += PIECE_SCORE[piece.type];
    for (const inst of piece.abilities) {
      const def = getAbility(inst.id);
      t.static += def.price * (isReady(inst, def) ? WEIGHTS.abilityReady : WEIGHTS.abilitySpent);
    }
    if (piece.type === 'pawn') {
      const progress = piece.side === 'white' ? rankOf(state, piece.square) : state.height - 1 - rankOf(state, piece.square);
      t.static += Math.round((WEIGHTS.pawnAdvance * progress * progress) / ((state.height - 1) * (state.height - 1)));
    } else if (piece.type === 'king') {
      kingSquares[piece.side].push(piece.square);
    } else {
      t.static += WEIGHTS.centrality * centreBonus(state, piece.square);
    }
  }

  for (const piece of piecesInBoardOrder(state)) {
    const t = terms[piece.side];
    const enemyKings = kingSquares[otherSide(piece.side)];
    scratch.length = 0;
    generatePieceMoves(state, piece, scratch, true);
    t.mobility += scratch.length;
    for (const m of scratch) {
      if (m.capture !== null) {
        const victim = pieceAt(state, m.capture);
        if (victim && victim.type !== 'king') t.threatened.add(victim.id);
      }
      for (const k of enemyKings) if (distance(state, m.to, k) <= 1) t.kingPressure++;
    }
  }

  const total = (side: Side): number => {
    const t = terms[side];
    let threats = 0;
    for (const id of t.threatened) {
      const victim = state.pieces[id];
      if (victim) threats += state.rules.captureGold[victim.type] * WEIGHTS.threat;
    }
    let shelter = 0;
    for (const k of kingSquares[side]) {
      for (const p of piecesInBoardOrder(state, side)) if (p.square !== k && distance(state, p.square, k) <= 1) shelter++;
    }
    return (
      t.static +
      threats +
      t.mobility * WEIGHTS.mobility +
      shelter * WEIGHTS.kingShelter -
      terms[otherSide(side)].kingPressure * WEIGHTS.kingPressure
    );
  };

  let score = total(perspective) - total(otherSide(perspective));
  score += perspective === state.turn ? WEIGHTS.tempo : -WEIGHTS.tempo;
  return score;
}
