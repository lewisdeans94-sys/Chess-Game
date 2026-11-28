import type { AbilityId } from '../engine';

/**
 * Relics: run-wide passives (design: Relics). Board relics work through a side-wide ability the
 * engine applies to your pieces each battle; run relics change shop, interest or setup rules in
 * the run layer; Fog Lantern is a once-per-battle action in the battle UI.
 */
export type RelicId =
  | 'warChest'
  | 'bishopsMitre'
  | 'ironPawns'
  | 'merchantsSeal'
  | 'rerollToken'
  | 'cavalryCharter'
  | 'fogLantern'
  | 'secondRank'
  | 'bloodPrice'
  | 'crownJewel'
  | 'fastLearner'
  | 'lastStand';

export interface RelicDef {
  id: RelicId;
  name: string;
  description: string;
  /** For board relics: the side-wide ability added to your side in every battle. */
  sideAbility?: AbilityId;
}

export const RELICS: readonly RelicDef[] = [
  { id: 'warChest', name: 'War Chest', description: 'Interest cap rises from +5g to +8g.' },
  { id: 'bishopsMitre', name: "Bishop's Mitre", description: 'Your bishops can pass through one friendly piece per move.', sideAbility: 'relic.bishopsMitre' },
  { id: 'ironPawns', name: 'Iron Pawns', description: 'Your pawns survive their first capture each battle, knocked back 1 square instead.', sideAbility: 'relic.ironPawns' },
  { id: 'merchantsSeal', name: "Merchant's Seal", description: 'The shop always offers at least one Rare or better ability.' },
  { id: 'rerollToken', name: 'Reroll Token', description: 'Rerolls cost 1g instead of 2g.' },
  { id: 'cavalryCharter', name: 'Cavalry Charter', description: 'Knights earn +1g per capture.', sideAbility: 'relic.cavalryCharter' },
  { id: 'fogLantern', name: 'Fog Lantern', description: "Once per battle, see the enemy's next planned move." },
  { id: 'secondRank', name: 'Second Rank', description: 'Start each battle with 1 extra pawn.' },
  { id: 'bloodPrice', name: 'Blood Price', description: 'Captures earn +1g, but losing a piece costs 2g.', sideAbility: 'relic.bloodPrice' },
  { id: 'crownJewel', name: 'Crown Jewel', description: 'Your king can also capture like a knight.', sideAbility: 'relic.crownJewel' },
  { id: 'fastLearner', name: 'Fast Learner', description: 'Every 3rd ability you buy is free.' },
  { id: 'lastStand', name: 'Last Stand', description: 'When your king is your only piece left, it moves like a queen.', sideAbility: 'relic.lastStand' },
];

export const RELIC_BY_ID: Readonly<Record<RelicId, RelicDef>> = Object.fromEntries(RELICS.map((r) => [r.id, r])) as Record<RelicId, RelicDef>;

/** Shop relic: chance per battle to be stocked, and its price. */
export const SHOP_RELIC_CHANCE = 0.1;
export const SHOP_RELIC_PRICE = 15;
/** Relic choices after a boss win. */
export const BOSS_RELIC_CHOICES = 3;
/** Chance that a regular battle's reward screen also offers a relic. */
export const REWARD_RELIC_CHANCE = 0.3;
/** War Chest's interest cap. */
export const WAR_CHEST_INTEREST_CAP = 8;
/** Reroll Token's reroll price. */
export const REROLL_TOKEN_COST = 1;
/** Fast Learner: every Nth ability purchase is free. */
export const FAST_LEARNER_EVERY = 3;
