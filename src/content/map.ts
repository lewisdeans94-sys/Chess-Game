import type { Rarity } from '../engine';
import type { Act } from './difficulty';

/**
 * The act map (design: Run structure → Map). Each act is a branching map of floors leading to the
 * boss; the player picks a route node by node, Slay-the-Spire style, and sees the boss from the start.
 */

export type NodeKind = 'skirmish' | 'elite' | 'merchant' | 'camp' | 'mystery' | 'treasure' | 'puzzle' | 'boss';

export const FLOORS_PER_ACT = 6;
export const MAP_LANES = 4;
/** Walks from floor 1 to the top; their union is the map. */
export const MAP_PATHS = 4;

/** Relative odds for the middle floors (2..FLOORS-1). Elites only from floor 3. */
export const NODE_WEIGHTS: Record<Exclude<NodeKind, 'boss'>, number> = {
  skirmish: 44,
  elite: 13,
  merchant: 11,
  camp: 0,
  mystery: 16,
  treasure: 6,
  puzzle: 10,
};
export const ELITE_FIRST_FLOOR = 3;
/** Every route must hold at least this many battles (skirmish or elite) before the boss. */
export const MIN_BATTLES_PER_ROUTE = 2;
/** At most this many treasure nodes per act. */
export const MAX_TREASURES = 2;

export const NODE_LABEL: Record<NodeKind, string> = {
  skirmish: 'Skirmish',
  elite: 'Elite',
  merchant: 'Merchant',
  camp: 'Camp',
  mystery: 'Mystery',
  treasure: 'Treasure',
  puzzle: 'Puzzle',
  boss: 'Boss',
};

export const NODE_BLURB: Record<NodeKind, string> = {
  skirmish: 'A normal battle. Win to choose a reward: often a free ability.',
  elite: 'A tougher army: two more pieces and an extra modifier. Win to choose a relic, plus bonus gold.',
  merchant: 'The full shop: six abilities, a recruit and a good chance of a relic. Buying here costs no turns.',
  camp: 'Rest and train: recruit a free pawn, drill a piece in a new ability, or train a pawn into a knight or bishop.',
  mystery: 'Something waits on the road. A short event with a choice.',
  treasure: 'A chest: take a relic or a pile of gold.',
  puzzle: 'A chess puzzle with a reward if you solve it.',
  boss: "The act's boss. Beat it to move on.",
};

// ---------------------------------------------------------------- elites, merchants, camps, treasure
export const ELITE_EXTRA_PIECES = 2;
export const ELITE_EXTRA_MODIFIERS = 1;
export const ELITE_RELIC_CHOICES = 3;
export const ELITE_BONUS_GOLD: Record<Act, number> = { 1: 4, 2: 6, 3: 8 };

export const MERCHANT_ABILITY_SLOTS = 6;
export const MERCHANT_RELIC_CHANCE = 0.4;

/** Camp "drill": the piece learns a random ability of this rarity it can hold. */
export const CAMP_DRILL_RARITY: Rarity = 'common';
export const CAMP_TRAIN_TYPES = ['knight', 'bishop'] as const;

export const TREASURE_GOLD: Record<Act, number> = { 1: 8, 2: 12, 3: 16 };

// ---------------------------------------------------------------- post-battle rewards
/** Skirmish rewards offer this many choices. */
export const SKIRMISH_REWARD_CHOICES = 3;
/** Rarity odds for a free ability offered as a reward (better than the shop's). */
export const REWARD_ABILITY_ODDS: Record<Rarity, number> = { common: 40, uncommon: 32, rare: 18, epic: 7, legendary: 3 };

// ---------------------------------------------------------------- mystery events
/** What an event choice does (applied by run/events.ts). Amounts may be negative. */
export type EventEffect =
  | { kind: 'gold'; amount: number }
  | { kind: 'ability'; rarity: Rarity }
  | { kind: 'relic' }
  | { kind: 'recruit'; type: 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' }
  | { kind: 'losePawn' }
  | { kind: 'loseAbility' }
  | { kind: 'gamble'; stake: number; win: number }
  | { kind: 'nothing' };

export interface EventChoice {
  label: string;
  /** Shown under the label: the price and the prize, in plain words. */
  detail: string;
  effects: readonly EventEffect[];
  /** Why the choice is unavailable, checked by the run (e.g. needs gold or a pawn). */
  needs?: 'gold' | 'pawn' | 'ability';
  cost?: number;
}

export interface EventDef {
  id: string;
  title: string;
  text: string;
  choices: readonly EventChoice[];
}

export const EVENTS: readonly EventDef[] = [
  {
    id: 'shrine',
    title: 'The Pawn Shrine',
    text: 'A mossy shrine shaped like a pawn. Its plaque reads: "Give one, gain wisdom."',
    choices: [
      { label: 'Offer a pawn', detail: 'Lose a pawn. A random piece learns a Rare ability.', effects: [{ kind: 'losePawn' }, { kind: 'ability', rarity: 'rare' }], needs: 'pawn' },
      { label: 'Walk on', detail: 'Nothing happens.', effects: [{ kind: 'nothing' }] },
    ],
  },
  {
    id: 'gambler',
    title: 'The Dice Knight',
    text: 'A knight in dented armour rattles a pair of dice. "Double or nothing, traveller?"',
    choices: [
      { label: 'Bet 6g', detail: 'Half the time you win 12g. Otherwise the 6g is gone.', effects: [{ kind: 'gamble', stake: 6, win: 12 }], needs: 'gold', cost: 6 },
      { label: 'Decline', detail: 'Keep your gold.', effects: [{ kind: 'nothing' }] },
    ],
  },
  {
    id: 'deserter',
    title: 'A Lost Soldier',
    text: 'A knight from a broken army asks to march under your banner.',
    choices: [
      { label: 'Take him in', detail: 'A knight joins your army.', effects: [{ kind: 'recruit', type: 'knight' }] },
      { label: 'Pay him to leave', detail: 'He sells you his map: gain 5g.', effects: [{ kind: 'gold', amount: 5 }] },
    ],
  },
  {
    id: 'library',
    title: 'The Ruined Library',
    text: 'Among the scorched shelves, one book still glows.',
    choices: [
      { label: 'Read it', detail: 'A random piece learns an Uncommon ability.', effects: [{ kind: 'ability', rarity: 'uncommon' }] },
      { label: 'Sell the book', detail: 'Gain 7g.', effects: [{ kind: 'gold', amount: 7 }] },
    ],
  },
  {
    id: 'smith',
    title: 'The Travelling Smith',
    text: 'A smith offers to melt down an old technique into something useful.',
    choices: [
      { label: 'Melt an ability', detail: 'Your oldest ability is removed. Gain 10g.', effects: [{ kind: 'loseAbility' }, { kind: 'gold', amount: 10 }], needs: 'ability' },
      { label: 'Commission a relic', detail: 'Pay 14g for a random relic.', effects: [{ kind: 'gold', amount: -14 }, { kind: 'relic' }], needs: 'gold', cost: 14 },
      { label: 'Leave', detail: 'Nothing happens.', effects: [{ kind: 'nothing' }] },
    ],
  },
  {
    id: 'orphans',
    title: 'Village Children',
    text: 'Children are playing chess with pebbles. Two of them want to follow you.',
    choices: [
      { label: 'Let them come', detail: 'Two pawns join your army.', effects: [{ kind: 'recruit', type: 'pawn' }, { kind: 'recruit', type: 'pawn' }] },
      { label: 'Give them gold', detail: 'Lose 4g. A random piece learns a Common ability (they teach you a trick).', effects: [{ kind: 'gold', amount: -4 }, { kind: 'ability', rarity: 'common' }], needs: 'gold', cost: 4 },
    ],
  },
  {
    id: 'tollbridge',
    title: 'The Toll Bridge',
    text: 'A rook-shaped tower guards the bridge. The keeper wants payment, or a fight.',
    choices: [
      { label: 'Pay the toll', detail: 'Lose 5g.', effects: [{ kind: 'gold', amount: -5 }], needs: 'gold', cost: 5 },
      { label: 'Wade the river', detail: 'Lose a pawn to the current.', effects: [{ kind: 'losePawn' }], needs: 'pawn' },
      { label: 'Sneak past', detail: 'Half the time it works and you find 8g. Otherwise the keeper takes 8g.', effects: [{ kind: 'gamble', stake: 0, win: 8 }] },
    ],
  },
  {
    id: 'oracle',
    title: 'The Blind Oracle',
    text: '"I see a crown," she says, "for a price."',
    choices: [
      { label: 'Pay 10g', detail: 'A random piece learns an Epic ability.', effects: [{ kind: 'gold', amount: -10 }, { kind: 'ability', rarity: 'epic' }], needs: 'gold', cost: 10 },
      { label: 'Ask for nothing', detail: 'She gives you 3g for your honesty.', effects: [{ kind: 'gold', amount: 3 }] },
    ],
  },
];

export const EVENT_BY_ID: Readonly<Record<string, EventDef>> = Object.fromEntries(EVENTS.map((e) => [e.id, e]));
