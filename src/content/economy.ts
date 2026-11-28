import type { PieceType } from '../engine';

/** Gold for capturing each piece type (design: Economy → Capture gold). */
export const CAPTURE_GOLD: Record<PieceType, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
};

export const BATTLE_WIN_GOLD = 5;
export const BOSS_WIN_GOLD = 8;

/** Selling an ability (or losing it to promotion) refunds this fraction of its price, rounded down. */
export const SELL_REFUND_FRACTION = 0.5;
