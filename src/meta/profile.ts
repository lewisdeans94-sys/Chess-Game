import {
  ABILITY_BY_ID,
  ABILITY_UNLOCK_COST,
  ARMY_BY_ID,
  DIFFICULTY_TIERS,
  LOCKED_ABILITIES,
  STARTING_ABILITIES,
  STARTING_RELIC_OPTIONS,
  STARTING_RELIC_UNLOCK_COST,
  type Act,
  type ArmyId,
  type RelicId,
} from '../content';
import type { AbilityId } from '../engine';
import type { NewRunOptions, RunState } from '../run/run';

/**
 * The player's profile across runs (design: Meta-progression): Embers, unlocks and difficulty
 * tiers. Pure functions on plain JSON, saved separately from the run.
 */

export const PROFILE_VERSION = 1;
const HISTORY_LENGTH = 20;
const AWARDED_MEMORY = 50;

export interface RunRecord {
  id: string;
  seed: string;
  won: boolean;
  act: Act;
  battlesWon: number;
  tier: number;
  armyId: ArmyId;
  embers: number;
}

export interface RunSetup {
  armyId: ArmyId;
  startingRelic: RelicId | null;
  tier: number;
}

export interface ProfileState {
  version: typeof PROFILE_VERSION;
  /** Embers available to spend. */
  embers: number;
  /** Embers earned over all time. */
  embersEarned: number;
  runsPlayed: number;
  runsWon: number;
  /** Abilities that can appear in the shop. */
  abilityPool: AbilityId[];
  /** Relics that can be chosen as a starting relic. */
  startingRelics: RelicId[];
  armies: ArmyId[];
  /** Highest difficulty tier that can be chosen. */
  tierUnlocked: number;
  /** Ids of runs whose Embers were already awarded (newest last). */
  awardedRuns: string[];
  history: RunRecord[];
  /** The last setup used, preselected next time. */
  lastSetup: RunSetup;
}

export type ProfileResult = { ok: true; profile: ProfileState } | { ok: false; reason: string };

export function newProfile(): ProfileState {
  return {
    version: PROFILE_VERSION,
    embers: 0,
    embersEarned: 0,
    runsPlayed: 0,
    runsWon: 0,
    abilityPool: [...STARTING_ABILITIES],
    startingRelics: [],
    armies: ['standard'],
    tierUnlocked: 0,
    awardedRuns: [],
    history: [],
    lastSetup: { armyId: 'standard', startingRelic: null, tier: 0 },
  };
}

export interface AwardResult {
  profile: ProfileState;
  /** Embers added now (0 if this run was already counted). */
  earned: number;
  /** A new difficulty tier became available. */
  tierUnlocked: number | null;
  alreadyAwarded: boolean;
}

/** Bank a finished run's Embers and progress. Safe to call more than once for the same run. */
export function awardRun(profile: ProfileState, run: RunState): AwardResult {
  if (!run.embers || (run.phase !== 'won' && run.phase !== 'lost')) return { profile, earned: 0, tierUnlocked: null, alreadyAwarded: false };
  if (profile.awardedRuns.includes(run.id)) return { profile, earned: 0, tierUnlocked: null, alreadyAwarded: true };
  const won = run.phase === 'won';
  const earned = run.embers.total;
  // Winning on your highest tier opens the next one.
  const opens = won && run.tier >= profile.tierUnlocked && profile.tierUnlocked < DIFFICULTY_TIERS.length - 1 ? profile.tierUnlocked + 1 : null;
  const record: RunRecord = { id: run.id, seed: run.seed, won, act: run.act, battlesWon: run.stats.battlesWon, tier: run.tier, armyId: run.armyId, embers: earned };
  const next: ProfileState = {
    ...profile,
    embers: profile.embers + earned,
    embersEarned: profile.embersEarned + earned,
    runsPlayed: profile.runsPlayed + 1,
    runsWon: profile.runsWon + (won ? 1 : 0),
    tierUnlocked: opens ?? profile.tierUnlocked,
    awardedRuns: [...profile.awardedRuns, run.id].slice(-AWARDED_MEMORY),
    history: [...profile.history, record].slice(-HISTORY_LENGTH),
  };
  return { profile: next, earned, tierUnlocked: opens, alreadyAwarded: false };
}

// ---------------------------------------------------------------------------
// Unlocks
// ---------------------------------------------------------------------------

export function abilityUnlockCost(id: AbilityId): number {
  const def = ABILITY_BY_ID[id];
  return def ? ABILITY_UNLOCK_COST[def.rarity] : Infinity;
}

function spend(profile: ProfileState, cost: number): ProfileResult {
  if (profile.embers < cost) return { ok: false, reason: `You need ${cost} Embers` };
  return { ok: true, profile: { ...profile, embers: profile.embers - cost } };
}

export function unlockAbility(profile: ProfileState, id: AbilityId): ProfileResult {
  if (!LOCKED_ABILITIES.includes(id)) return { ok: false, reason: 'That ability is always available' };
  if (profile.abilityPool.includes(id)) return { ok: false, reason: 'Already unlocked' };
  const res = spend(profile, abilityUnlockCost(id));
  return res.ok ? { ok: true, profile: { ...res.profile, abilityPool: [...res.profile.abilityPool, id] } } : res;
}

export function unlockStartingRelic(profile: ProfileState, id: RelicId): ProfileResult {
  if (!STARTING_RELIC_OPTIONS.includes(id)) return { ok: false, reason: 'Unknown relic' };
  if (profile.startingRelics.includes(id)) return { ok: false, reason: 'Already unlocked' };
  const res = spend(profile, STARTING_RELIC_UNLOCK_COST);
  return res.ok ? { ok: true, profile: { ...res.profile, startingRelics: [...res.profile.startingRelics, id] } } : res;
}

export function unlockArmy(profile: ProfileState, id: ArmyId): ProfileResult {
  const army = ARMY_BY_ID[id];
  if (!army) return { ok: false, reason: 'Unknown army' };
  if (profile.armies.includes(id)) return { ok: false, reason: 'Already unlocked' };
  const res = spend(profile, army.cost);
  return res.ok ? { ok: true, profile: { ...res.profile, armies: [...res.profile.armies, id] } } : res;
}

// ---------------------------------------------------------------------------
// Starting a run
// ---------------------------------------------------------------------------

/** Why this setup can't be used with this profile, or null. */
export function setupProblem(profile: ProfileState, setup: RunSetup): string | null {
  if (!profile.armies.includes(setup.armyId)) return 'That army is locked';
  if (setup.startingRelic && !profile.startingRelics.includes(setup.startingRelic)) return 'That starting relic is locked';
  if (!Number.isInteger(setup.tier) || setup.tier < 0 || setup.tier > profile.tierUnlocked) return 'That difficulty is locked';
  return null;
}

/** Options for `newRun` from a profile and a (valid) setup. */
export function runOptions(profile: ProfileState, setup: RunSetup, seed: string, id: string): NewRunOptions {
  return { seed, id, armyId: setup.armyId, startingRelic: setup.startingRelic, tier: setup.tier, abilityPool: profile.abilityPool };
}

export function rememberSetup(profile: ProfileState, setup: RunSetup): ProfileState {
  return { ...profile, lastSetup: setup };
}

/** Load a saved profile (or null if unreadable). */
export function migrateProfile(value: unknown): ProfileState | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<ProfileState>;
  if (v.version !== PROFILE_VERSION || typeof v.embers !== 'number' || !Array.isArray(v.abilityPool)) return null;
  // Fill any fields a future version might have dropped, keeping what's there.
  return { ...newProfile(), ...v } as ProfileState;
}
