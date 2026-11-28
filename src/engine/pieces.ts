import type { PieceType } from './types';

/**
 * Base movement for each piece type, as data.
 *  - leaps:  single jumps to an offset (may pass over pieces and blocked squares)
 *  - slides: repeated steps in a direction until something is in the way
 * Pawns are handled separately because their moves and captures differ.
 */
export interface MovementPattern {
  leaps: readonly (readonly [number, number])[];
  slides: readonly (readonly [number, number])[];
}

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const KNIGHT = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;

export const MOVEMENT: Record<Exclude<PieceType, 'pawn'>, MovementPattern> = {
  king: { leaps: [...ORTHOGONAL, ...DIAGONAL], slides: [] },
  queen: { leaps: [], slides: [...ORTHOGONAL, ...DIAGONAL] },
  rook: { leaps: [], slides: ORTHOGONAL },
  bishop: { leaps: [], slides: DIAGONAL },
  knight: { leaps: KNIGHT, slides: [] },
};

/** Standard material value in pawns (used by evaluation; capture gold lives in content data). */
export const PIECE_VALUE: Record<PieceType, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
};
