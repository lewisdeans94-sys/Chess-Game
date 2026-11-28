import type { PieceType } from '../engine';
import type { Act } from './difficulty';

/** Board size per act (design: Acts and boards). */
export const ACT_BOARD_SIZE: Record<Act, number> = { 1: 5, 2: 6, 3: 8 };

/** Enemy army size range per act, king included. */
export const ENEMY_ARMY_SIZE: Record<Act, [number, number]> = { 1: [4, 6], 2: [6, 9], 3: [9, 14] };

/** Player army cap per act (design: Recruitment). */
export const ARMY_CAP: Record<Act, number> = { 1: 8, 2: 11, 3: 16 };

/** The default starting army: king, 1 rook, 1 bishop, 1 knight, 3 pawns. */
export const DEFAULT_ARMY: readonly PieceType[] = ['king', 'rook', 'bishop', 'knight', 'pawn', 'pawn', 'pawn'];

/** Relative odds of each non-king piece when rolling an enemy army. Queens appear from Act 2. */
export const ENEMY_PIECE_WEIGHTS: Record<Act, Partial<Record<PieceType, number>>> = {
  1: { pawn: 6, knight: 2, bishop: 2, rook: 1 },
  2: { pawn: 6, knight: 2, bishop: 2, rook: 2, queen: 0.5 },
  3: { pawn: 6, knight: 2, bishop: 2, rook: 2, queen: 1 },
};

/** How many random abilities enemy pieces get per battle (within the act's rarity cap). */
export const ENEMY_ABILITY_COUNT: Record<Act, number> = { 1: 0, 2: 1, 3: 2 };

/** Regular battles per act before the boss. */
export const BATTLES_PER_ACT = 3;

/**
 * Terrain per act, as [min, max] counts of mirrored pairs placed between the two armies. Pairs are
 * point-symmetric (a square and its mirror through the board centre), so neither side is favoured.
 */
export const TERRAIN_PAIRS: Record<Act, { blocked: [number, number]; hazard: [number, number] }> = {
  1: { blocked: [0, 1], hazard: [0, 1] },
  2: { blocked: [0, 2], hazard: [1, 2] },
  3: { blocked: [1, 2], hazard: [1, 3] },
};

/** Boss battles field this many more enemy pieces than the act's maximum (until Phase 6 bosses). */
export const BOSS_EXTRA_PIECES = 1;
