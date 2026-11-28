import type { Rarity } from '../engine';

/** AI strength for one stage of a run (design: Enemies → AI difficulty scaling). */
export interface AiDifficulty {
  /** Search depth range in plies; each move picks a depth in this range. */
  minDepth: number;
  maxDepth: number;
  /** Chance (0–1) that a move is picked at random from the top 3–5 instead of the best. */
  blunderChance: number;
  /** Highest rarity of ability enemy pieces may carry (null = none). Used by battle generation (Phase 5). */
  maxEnemyAbilityRarity: Rarity | null;
  /** Wall-clock budget per move. */
  timeLimitMs: number;
}

export type Act = 1 | 2 | 3;

export const AI_DIFFICULTY: Record<Act, AiDifficulty> = {
  1: { minDepth: 1, maxDepth: 2, blunderChance: 0.25, maxEnemyAbilityRarity: null, timeLimitMs: 1000 },
  2: { minDepth: 2, maxDepth: 3, blunderChance: 0.1, maxEnemyAbilityRarity: 'uncommon', timeLimitMs: 1000 },
  3: { minDepth: 3, maxDepth: 4, blunderChance: 0.05, maxEnemyAbilityRarity: 'rare', timeLimitMs: 1000 },
};

/** Bosses search one ply deeper than their act, never blunder, and may carry Epic abilities. */
export function bossDifficulty(act: Act): AiDifficulty {
  const base = AI_DIFFICULTY[act];
  return { ...base, minDepth: base.minDepth + 1, maxDepth: base.maxDepth + 1, blunderChance: 0, maxEnemyAbilityRarity: 'epic' };
}

export function difficultyFor(act: Act, boss = false): AiDifficulty {
  return boss ? bossDifficulty(act) : AI_DIFFICULTY[act];
}

/** A preset adjusted for a meta-progression difficulty tier (deeper search, fewer blunders). */
export function tieredDifficulty(base: AiDifficulty, tier: { depthBonus: number; blunderFactor: number }): AiDifficulty {
  return {
    ...base,
    minDepth: base.minDepth + tier.depthBonus,
    maxDepth: base.maxDepth + tier.depthBonus,
    blunderChance: base.blunderChance * tier.blunderFactor,
  };
}
