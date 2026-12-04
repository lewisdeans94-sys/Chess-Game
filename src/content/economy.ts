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

/** Recruit prices in the shop (design: Recruitment). Kings are never sold. */
export const RECRUIT_PRICES: Record<Exclude<PieceType, 'king'>, number> = {
  pawn: 2,
  knight: 6,
  bishop: 6,
  rook: 9,
  queen: 16,
};

/** Relative odds of each piece type appearing as a recruit (shop slot or reward). */
export const RECRUIT_WEIGHTS: Record<Exclude<PieceType, 'king'>, number> = {
  pawn: 5,
  knight: 2,
  bishop: 2,
  rook: 1.5,
  queen: 0.5,
};

/** Interest: +1g per this much gold held at the end of a battle… */
export const INTEREST_STEP = 5;
/** …capped at this much (relics can raise the cap). */
export const INTEREST_CAP = 5;

export const SHOP_ABILITY_SLOTS = 4;
export const REROLL_COST = 2;

/** Gold offered as a post-battle reward, by act (doubled after a boss). */
export const REWARD_GOLD = { 1: 6, 2: 9, 3: 12 } as const;
