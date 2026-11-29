import type { AbilityId, PieceType } from '../engine';
import type { Act } from './difficulty';

/** The three act bosses (design: Enemies → Bosses). */
export type BossId = 'twinQueens' | 'necromancer' | 'usurper';

export interface BossDef {
  id: BossId;
  act: Act;
  name: string;
  twist: string;
  /** A fixed army, or null for a standard boss-sized army for the act. */
  army: PieceType[] | null;
  /** Side-wide ability given to the boss's side. */
  sideAbility?: AbilityId;
  /** Copies the player's strongest ability onto its army at the start of the battle. */
  usurps?: boolean;
  /** Theme tint for this boss's battles (art direction: one strong tint per boss). */
  tint: string;
}

export const BOSSES: readonly BossDef[] = [
  { id: 'twinQueens', act: 1, name: 'The Twin Queens', twist: 'Two queens and few pawns.', army: ['king', 'queen', 'queen', 'pawn', 'pawn'], tint: '#e86a9a' },
  { id: 'necromancer', act: 2, name: 'The Necromancer', twist: 'Revives one captured piece every 4 turns.', army: null, sideAbility: 'boss.necromancer', tint: '#5fd38a' },
  { id: 'usurper', act: 3, name: 'The Usurper', twist: 'Copies your strongest ability onto its own army.', army: null, usurps: true, tint: '#e0453a' },
];

export const BOSS_BY_ACT: Record<Act, BossDef> = { 1: BOSSES[0]!, 2: BOSSES[1]!, 3: BOSSES[2]! };
export const BOSS_BY_ID: Readonly<Record<BossId, BossDef>> = Object.fromEntries(BOSSES.map((b) => [b.id, b])) as Record<BossId, BossDef>;

/** The Usurper copies the ability onto at most this many of its pieces (most valuable first). */
export const USURPER_COPIES = 3;
