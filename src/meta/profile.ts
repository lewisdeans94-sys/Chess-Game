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
  type BossId,
  type ModifierId,
  type RelicId,
} from '../content';
import { piecesInBoardOrder, type AbilityId, type PieceType } from '../engine';
import { stageLabel, type NewRunOptions, type RunState } from '../run/run';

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
  /** When it ended (ms since 1970, from the UI's clock), or null if unknown. */
  endedAt: number | null;
  /** Where it ended, e.g. "Act 2 · Floor 4" (empty for records from older saves). */
  stage: string;
  bossesBeaten: number;
  enemiesCaptured: number;
  piecesLost: number;
  goldEarned: number;
  puzzlesSolved: number;
  relics: RelicId[];
  /** The army at the end (the survivors of the last battle when the run was lost). */
  army: { type: PieceType; abilities: AbilityId[] }[];
}

/** What the player has come across (the Almanac shows the rest as silhouettes). */
export interface AlmanacSeen {
  abilities: AbilityId[];
  relics: RelicId[];
  modifiers: ModifierId[];
  bosses: BossId[];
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
  seen: AlmanacSeen;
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
    seen: { abilities: [], relics: [], modifiers: [], bosses: [] },
  };
}

/** Add what this run shows the player (shop, rewards, army, enemies, battles) to the Almanac. Returns the same profile if nothing is new. */
export function noteSeen(profile: ProfileState, run: RunState): ProfileState {
  const abilities = new Set<AbilityId>();
  const relics = new Set<RelicId>(run.relics);
  for (const p of [...run.army, ...run.pending]) for (const a of p.abilities) abilities.add(a.id);
  for (const slot of run.shop.abilities) abilities.add(slot.abilityId);
  if (run.shop.relic) relics.add(run.shop.relic.id);
  for (const r of run.reward ?? []) {
    if (r.kind === 'ability') abilities.add(r.abilityId);
    if (r.kind === 'relic') relics.add(r.id);
  }
  const modifiers = new Set<ModifierId>();
  const bosses = new Set<BossId>();
  if (run.battle) {
    const state = run.battle.state;
    for (const side of ['white', 'black'] as const) for (const p of piecesInBoardOrder(state, side)) for (const a of p.abilities) if (ABILITY_BY_ID[a.id]) abilities.add(a.id);
    for (const m of run.battle.modifiers) modifiers.add(m);
    if (run.battle.bossId) bosses.add(run.battle.bossId);
  }
  const seen = profile.seen;
  const fresh = <T>(have: readonly T[], found: Set<T>) => [...found].filter((x) => !have.includes(x));
  const add = {
    abilities: fresh(seen.abilities, abilities),
    relics: fresh(seen.relics, relics),
    modifiers: fresh(seen.modifiers, modifiers),
    bosses: fresh(seen.bosses, bosses),
  };
  if (add.abilities.length + add.relics.length + add.modifiers.length + add.bosses.length === 0) return profile;
  return {
    ...profile,
    seen: {
      abilities: [...seen.abilities, ...add.abilities],
      relics: [...seen.relics, ...add.relics],
      modifiers: [...seen.modifiers, ...add.modifiers],
      bosses: [...seen.bosses, ...add.bosses],
    },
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

/**
 * Bank a finished run's Embers and progress, and add it to the history. Safe to call more than once
 * for the same run. `endedAt` is the UI's clock (the profile itself never reads one).
 */
export function awardRun(profile: ProfileState, run: RunState, endedAt: number | null = null): AwardResult {
  if (!run.embers || (run.phase !== 'won' && run.phase !== 'lost')) return { profile, earned: 0, tierUnlocked: null, alreadyAwarded: false };
  if (profile.awardedRuns.includes(run.id)) return { profile, earned: 0, tierUnlocked: null, alreadyAwarded: true };
  const won = run.phase === 'won';
  const earned = run.embers.total;
  // Winning on your highest tier opens the next one.
  const opens = won && run.tier >= profile.tierUnlocked && profile.tierUnlocked < DIFFICULTY_TIERS.length - 1 ? profile.tierUnlocked + 1 : null;
  const record: RunRecord = {
    id: run.id,
    seed: run.seed,
    won,
    act: run.act,
    battlesWon: run.stats.battlesWon,
    tier: run.tier,
    armyId: run.armyId,
    embers: earned,
    endedAt,
    stage: won ? 'Victory' : stageLabel(run),
    bossesBeaten: run.stats.bossesBeaten,
    enemiesCaptured: run.stats.enemiesCaptured,
    piecesLost: run.stats.piecesLost,
    goldEarned: run.stats.goldEarned,
    puzzlesSolved: run.stats.puzzlesSolved,
    relics: [...run.relics],
    army: run.army.map((p) => ({ type: p.type, abilities: p.abilities.map((a) => a.id) })),
  };
  const next: ProfileState = {
    ...noteSeen(profile, run),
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

const EMPTY_RECORD: Omit<RunRecord, 'id' | 'seed' | 'won' | 'act' | 'battlesWon' | 'tier' | 'armyId' | 'embers'> = {
  endedAt: null,
  stage: '',
  bossesBeaten: 0,
  enemiesCaptured: 0,
  piecesLost: 0,
  goldEarned: 0,
  puzzlesSolved: 0,
  relics: [],
  army: [],
};

/** Load a saved profile (or null if unreadable). */
export function migrateProfile(value: unknown): ProfileState | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<ProfileState>;
  if (v.version !== PROFILE_VERSION || typeof v.embers !== 'number' || !Array.isArray(v.abilityPool)) return null;
  // Fill fields added since the profile was saved (the Almanac, fuller run records), keeping what's there.
  const base = newProfile();
  const history = Array.isArray(v.history) ? v.history.map((r) => ({ ...EMPTY_RECORD, ...r })) : [];
  return { ...base, ...v, history, seen: { ...base.seen, ...(v.seen ?? {}) } } as ProfileState;
}
