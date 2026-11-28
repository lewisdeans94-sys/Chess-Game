import type { AbilityId, PieceType, Rarity } from '../engine';
import { ABILITIES } from './abilities';
import { RELICS, type RelicId } from './relics';

/**
 * Meta-progression data (design: Meta-progression). Embers are earned at the end of every run and
 * spent between runs on unlocks that add options, never raw power.
 */

// ---------------------------------------------------------------------------
// Ability pool
// ---------------------------------------------------------------------------

/** Abilities a new profile can find in the shop: 24 of the 36 (every Common plus a spread of the rest). */
export const STARTING_ABILITIES: readonly AbilityId[] = [
  // Common (all 12)
  'bloodthirsty', 'promotionFastTrack', 'shieldPawn', 'sprinter', 'retreat', 'sidestep',
  'shortHop', 'steadyRook', 'scavenger', 'bountyHunter', 'packTactics', 'thrifty',
  // Uncommon (7 of 10)
  'mercenary', 'longKnight', 'guardian', 'lootMagnet', 'swap', 'vengeance', 'royalStep',
  // Rare (3 of 7)
  'martyr', 'doubleStrike', 'fortify',
  // Epic (2 of 4)
  'amazon', 'goldenTouch',
];

/** Embers to add a locked ability to the shop pool, by rarity. */
export const ABILITY_UNLOCK_COST: Record<Rarity, number> = { common: 10, uncommon: 15, rare: 25, epic: 40, legendary: 60 };

export const LOCKED_ABILITIES: readonly AbilityId[] = ABILITIES.map((a) => a.id).filter((id) => !STARTING_ABILITIES.includes(id));

// ---------------------------------------------------------------------------
// Starting relics
// ---------------------------------------------------------------------------

/** Embers to make a relic available as a starting relic (choose one at the start of a run). */
export const STARTING_RELIC_UNLOCK_COST = 30;
export const STARTING_RELIC_OPTIONS: readonly RelicId[] = RELICS.map((r) => r.id);

// ---------------------------------------------------------------------------
// Starting armies
// ---------------------------------------------------------------------------

export type ArmyId = 'standard' | 'cavalry' | 'phalanx';

export interface StartingArmy {
  id: ArmyId;
  name: string;
  description: string;
  pieces: readonly PieceType[];
  /** Embers to unlock (0 = available from the start). */
  cost: number;
}

export const STARTING_ARMIES: readonly StartingArmy[] = [
  { id: 'standard', name: 'Standard', description: 'King, rook, bishop, knight and three pawns.', pieces: ['king', 'rook', 'bishop', 'knight', 'pawn', 'pawn', 'pawn'], cost: 0 },
  { id: 'cavalry', name: 'Cavalry', description: 'Two knights instead of a bishop: king, rook, two knights, three pawns.', pieces: ['king', 'rook', 'knight', 'knight', 'pawn', 'pawn', 'pawn'], cost: 40 },
  { id: 'phalanx', name: 'Phalanx', description: 'A wall of six pawns instead of a rook: king, bishop, knight, six pawns.', pieces: ['king', 'bishop', 'knight', 'pawn', 'pawn', 'pawn', 'pawn', 'pawn', 'pawn'], cost: 40 },
];

export const ARMY_BY_ID: Readonly<Record<ArmyId, StartingArmy>> = Object.fromEntries(STARTING_ARMIES.map((a) => [a.id, a])) as Record<ArmyId, StartingArmy>;

// ---------------------------------------------------------------------------
// Difficulty tiers
// ---------------------------------------------------------------------------

export interface DifficultyTier {
  tier: number;
  name: string;
  description: string;
  /** Added to every search depth (min and max). */
  depthBonus: number;
  /** Multiplies the AI's blunder chance. */
  blunderFactor: number;
  /** Extra enemy modifiers in every non-boss battle (Act 1 included). */
  extraModifiers: number;
  /** Extra enemy pieces in every battle. */
  extraEnemyPieces: number;
  /** Multiplies the Embers a run earns. */
  emberMultiplier: number;
}

/** Tier 0 is available from the start; each next tier unlocks by winning a run on the one before. */
export const DIFFICULTY_TIERS: readonly DifficultyTier[] = [
  { tier: 0, name: 'Squire', description: 'The standard run.', depthBonus: 0, blunderFactor: 1, extraModifiers: 0, extraEnemyPieces: 0, emberMultiplier: 1 },
  { tier: 1, name: 'Knight', description: 'The enemy blunders half as often and every battle has one extra modifier.', depthBonus: 0, blunderFactor: 0.5, extraModifiers: 1, extraEnemyPieces: 0, emberMultiplier: 1.25 },
  { tier: 2, name: 'Champion', description: 'The enemy thinks one move deeper, rarely blunders, and fields an extra piece.', depthBonus: 1, blunderFactor: 0.25, extraModifiers: 1, extraEnemyPieces: 1, emberMultiplier: 1.5 },
  { tier: 3, name: 'Grandmaster', description: 'No blunders, two extra modifiers per battle and an extra enemy piece.', depthBonus: 1, blunderFactor: 0, extraModifiers: 2, extraEnemyPieces: 1, emberMultiplier: 2 },
];

// ---------------------------------------------------------------------------
// Embers
// ---------------------------------------------------------------------------

/** Embers per achievement, before the tier multiplier (rounded down at the end). */
export const EMBERS = {
  perBattleWon: 2,
  perBossBeaten: 5,
  /** One Ember per this many enemies captured. */
  capturesPerEmber: 3,
  forWinningTheRun: 10,
  /** Every finished run earns at least this much. */
  minimum: 1,
};
