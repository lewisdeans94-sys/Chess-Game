import type { AbilityId, Side } from '../engine';
import type { Act } from './difficulty';

/** Enemy modifiers (design: Enemies → Modifiers): one per battle in Act 2, two in Act 3, never on bosses. */
export type ModifierId = 'armoured' | 'reinforcements' | 'taxman' | 'fogOfWar' | 'berserkers' | 'shrinkingBoard' | 'eliteGuard';

export interface ModifierDef {
  id: ModifierId;
  name: string;
  description: string;
  /** Side-wide ability the modifier adds to a side's list for the battle. */
  sideAbility?: { side: Side; id: AbilityId };
  /** Changes made while setting the battle up. */
  setup?: 'berserkers' | 'eliteGuard';
  /** Handled by the battle UI only. */
  ui?: 'fog';
}

export const MODIFIERS: readonly ModifierDef[] = [
  { id: 'armoured', name: 'Armoured', description: 'Enemy pawns take two captures to remove (the first knocks them back 1 square).', sideAbility: { side: 'black', id: 'mod.armoured' } },
  { id: 'reinforcements', name: 'Reinforcements', description: 'A new enemy pawn spawns on their back rank every 5 turns.', sideAbility: { side: 'black', id: 'mod.reinforcements' } },
  { id: 'taxman', name: 'Taxman', description: 'You earn 50% less capture gold this battle.', sideAbility: { side: 'white', id: 'mod.taxman' } },
  { id: 'fogOfWar', name: 'Fog of War', description: 'You only see enemy pieces within 2 squares of your own.', ui: 'fog' },
  { id: 'berserkers', name: 'Berserkers', description: 'Each enemy piece gets a random Common ability.', setup: 'berserkers' },
  { id: 'shrinkingBoard', name: 'Shrinking Board', description: 'The outer ring becomes impassable after turn 10; pieces on it are pushed inward.', sideAbility: { side: 'white', id: 'mod.shrinkingBoard' } },
  { id: 'eliteGuard', name: 'Elite Guard', description: 'The enemy king has Second Wind for this battle.', setup: 'eliteGuard' },
];

export const MODIFIER_BY_ID: Readonly<Record<ModifierId, ModifierDef>> = Object.fromEntries(MODIFIERS.map((m) => [m.id, m])) as Record<ModifierId, ModifierDef>;

/** Modifiers per regular battle, by act (bosses never have any). */
export const MODIFIERS_PER_BATTLE: Record<Act, number> = { 1: 0, 2: 1, 3: 2 };

/** Fog of War: enemy pieces are visible within this many squares (king-move distance) of one of yours. */
export const FOG_RADIUS = 2;
