import type { Rarity } from '../engine';

export interface RarityInfo {
  /** How many abilities of this rarity exist. */
  count: number;
  /** Chance (percent) that a shop slot rolls this rarity. */
  shopOdds: number;
  /** Price in gold. */
  price: number;
  /** Badge glow colour (art direction: rarity reads from the glow). */
  glow: string;
}

export const RARITIES: Record<Rarity, RarityInfo> = {
  common: { count: 12, shopOdds: 50, price: 3, glow: '#f4efe6' },
  uncommon: { count: 10, shopOdds: 25, price: 5, glow: '#7fd18b' },
  rare: { count: 7, shopOdds: 15, price: 8, glow: '#6fa8ff' },
  epic: { count: 4, shopOdds: 7, price: 12, glow: '#b47cff' },
  legendary: { count: 3, shopOdds: 3, price: 18, glow: '#ffc85a' },
};

export const RARITY_ORDER: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
