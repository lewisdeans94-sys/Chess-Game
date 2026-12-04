import { describe, expect, it } from 'vitest';
import { ABILITY_BY_ID, AI_DIFFICULTY, EMBERS, ENEMY_ARMY_SIZE, LOCKED_ABILITIES, STARTING_ABILITIES, tieredDifficulty } from '../content';
import type { GameStatus } from '../engine';
import { embersFor, finishBattle, newRun, skipReward, type RunResult, type RunState } from '../run/run';
import { step, toBattle } from '../run/testing';
import {
  awardRun,
  migrateProfile,
  newProfile,
  noteSeen,
  rememberSetup,
  runOptions,
  setupProblem,
  unlockAbility,
  unlockArmy,
  unlockStartingRelic,
  type ProfileResult,
  type ProfileState,
} from './profile';

function ok(res: RunResult): RunState {
  if (!res.ok) throw new Error(res.reason);
  return res.run;
}
function okP(res: ProfileResult): ProfileState {
  if (!res.ok) throw new Error(res.reason);
  return res.profile;
}
function end(run: RunState, status: GameStatus, captured = 0): RunState {
  if (run.phase !== 'battle') run = toBattle(run);
  const s = run.battle!.state;
  const black = Array.from({ length: captured }, (_, i) => ({ id: `bx${i}`, type: 'pawn' as const, side: 'black' as const }));
  return ok(finishBattle({ ...run, battle: { ...run.battle!, state: { ...s, status, graveyard: { ...s.graveyard, black } } } }));
}
const WIN: GameStatus = { kind: 'win', winner: 'white', reason: 'checkmate' };
const LOSS: GameStatus = { kind: 'win', winner: 'black', reason: 'checkmate' };

/** Play a run to victory by declaring every battle won. */
function winRun(run: RunState): RunState {
  let r = run;
  for (let guard = 0; r.phase !== 'won' && guard < 200; guard++) {
    if (r.phase === 'battle') r = end(r, WIN, 3);
    else r = step(r);
  }
  return r;
}

describe('content', () => {
  it('a new profile starts with 24 of the 36 abilities; the other 12 can be unlocked', () => {
    expect(STARTING_ABILITIES).toHaveLength(24);
    expect(LOCKED_ABILITIES).toHaveLength(12);
    for (const id of STARTING_ABILITIES) expect(ABILITY_BY_ID[id]).toBeDefined();
    expect(STARTING_ABILITIES.filter((id) => ABILITY_BY_ID[id]!.rarity === 'common')).toHaveLength(12);
  });

  it('tiers deepen the search and cut blunders', () => {
    const t = tieredDifficulty(AI_DIFFICULTY[2], { depthBonus: 1, blunderFactor: 0.25 });
    expect(t).toMatchObject({ minDepth: 3, maxDepth: 4, blunderChance: 0.025 });
  });
});

describe('Embers', () => {
  it('a lost run earns Embers for battles won and captures', () => {
    let run = end(newRun({ seed: 'e1' }), WIN, 4);
    run = toBattle(ok(skipReward(run)));
    run = end(run, LOSS, 2);
    expect(run.phase).toBe('lost');
    expect(run.embers).toEqual({ battles: 2, bosses: 0, captures: 2, victory: 0, multiplier: 1, total: 4 });
  });

  it('every finished run earns at least 1', () => {
    expect(end(newRun({ seed: 'e0' }), LOSS).embers!.total).toBe(1);
  });

  it('a won run adds the victory bonus, and higher tiers multiply', () => {
    const won = winRun(newRun({ seed: 'e-win' }));
    const n = won.stats.battlesWon;
    const battles = n * EMBERS.perBattleWon;
    const captures = Math.floor((3 * n) / EMBERS.capturesPerEmber);
    const total = battles + 3 * EMBERS.perBossBeaten + captures + EMBERS.forWinningTheRun;
    expect(won.embers).toMatchObject({ battles, bosses: 3 * EMBERS.perBossBeaten, captures, victory: EMBERS.forWinningTheRun, total });
    expect(embersFor({ stats: won.stats, tier: 3 }, true).total).toBe(total * 2);
  });
});

describe('profile', () => {
  it('banks a finished run once, and records it', () => {
    const run = end(newRun({ seed: 'bank', id: 'run-1' }), LOSS, 3);
    const first = awardRun(newProfile(), run);
    expect(first.earned).toBe(1);
    expect(first.profile).toMatchObject({ embers: 1, embersEarned: 1, runsPlayed: 1, runsWon: 0 });
    expect(first.profile.history.at(-1)).toMatchObject({ id: 'run-1', won: false });
    const again = awardRun(first.profile, run);
    expect(again).toMatchObject({ earned: 0, alreadyAwarded: true });
    expect(again.profile).toBe(first.profile);
    expect(awardRun(newProfile(), newRun({ seed: 'unfinished' })).earned).toBe(0);
  });

  it('winning on the highest tier unlocks the next', () => {
    const won = winRun(newRun({ seed: 'tier', id: 'w1' }));
    const after = awardRun(newProfile(), won);
    expect(after.tierUnlocked).toBe(1);
    expect(after.profile.tierUnlocked).toBe(1);
    // Winning again on tier 0 doesn't skip ahead.
    const again = awardRun(after.profile, { ...won, id: 'w2' });
    expect(again.tierUnlocked).toBeNull();
    // A loss never unlocks a tier.
    expect(awardRun(newProfile(), end(newRun({ seed: 'x' }), LOSS)).tierUnlocked).toBeNull();
  });

  it('unlocks abilities, starting relics and armies for Embers', () => {
    const rich = { ...newProfile(), embers: 200 };
    const ability = okP(unlockAbility(rich, 'chainLightning'));
    expect(ability.abilityPool).toContain('chainLightning');
    expect(ability.embers).toBe(160);
    expect(unlockAbility(ability, 'chainLightning').ok).toBe(false);
    expect(unlockAbility(rich, 'sprinter')).toEqual({ ok: false, reason: 'That ability is always available' });
    expect(unlockAbility(newProfile(), 'royalDecree')).toEqual({ ok: false, reason: 'You need 60 Embers' });
    expect(okP(unlockStartingRelic(rich, 'warChest')).startingRelics).toEqual(['warChest']);
    expect(okP(unlockArmy(rich, 'cavalry')).armies).toEqual(['standard', 'cavalry']);
    expect(unlockArmy(rich, 'standard').ok).toBe(false);
  });

  it('validates a run setup against what is unlocked', () => {
    const p = newProfile();
    expect(setupProblem(p, { armyId: 'standard', startingRelic: null, tier: 0 })).toBeNull();
    expect(setupProblem(p, { armyId: 'cavalry', startingRelic: null, tier: 0 })).toBe('That army is locked');
    expect(setupProblem(p, { armyId: 'standard', startingRelic: 'warChest', tier: 0 })).toBe('That starting relic is locked');
    expect(setupProblem(p, { armyId: 'standard', startingRelic: null, tier: 1 })).toBe('That difficulty is locked');
    expect(rememberSetup(p, { armyId: 'standard', startingRelic: null, tier: 0 }).lastSetup.tier).toBe(0);
  });

  it('round-trips through JSON and rejects junk', () => {
    const p = newProfile();
    expect(migrateProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(migrateProfile({ version: 9 })).toBeNull();
    expect(migrateProfile(null)).toBeNull();
  });
});

describe('Almanac and history', () => {
  it('notes the shop, your army and the enemy pieces in a battle, and stays the same object when nothing is new', () => {
    const run = toBattle(newRun({ seed: 'seen' }));
    const p = noteSeen(newProfile(), run);
    for (const slot of run.shop.abilities) expect(p.seen.abilities).toContain(slot.abilityId);
    const enemy = Object.values(run.battle!.state.pieces).flatMap((x) => (x.side === 'black' ? x.abilities.map((a) => a.id) : []));
    for (const id of enemy) expect(p.seen.abilities).toContain(id);
    expect(new Set(p.seen.abilities).size).toBe(p.seen.abilities.length);
    expect(noteSeen(p, run)).toBe(p);
  });

  it('notes modifiers and bosses fought, and relics offered', () => {
    const run = toBattle(newRun({ seed: 'seen-boss' }));
    const staged: RunState = { ...run, battle: { ...run.battle!, modifiers: ['armoured'], bossId: 'twinQueens' }, shop: { ...run.shop, relic: { id: 'warChest', sold: false } } };
    const p = noteSeen(newProfile(), staged);
    expect(p.seen.modifiers).toEqual(['armoured']);
    expect(p.seen.bosses).toEqual(['twinQueens']);
    expect(p.seen.relics).toContain('warChest');
  });

  it('records a finished run in full, newest last, capped at 20', () => {
    const run = end(newRun({ seed: 'record', id: 'rec-1' }), LOSS, 2);
    const { profile } = awardRun(newProfile(), run, 1_700_000_000_000);
    const rec = profile.history.at(-1)!;
    expect(rec).toMatchObject({ id: 'rec-1', won: false, endedAt: 1_700_000_000_000, enemiesCaptured: 2, puzzlesSolved: 0 });
    expect(rec.stage).toMatch(/^Act 1 · /);
    expect(rec.army.length).toBeGreaterThan(0);
    let p = profile;
    for (let i = 0; i < 25; i++) p = awardRun(p, { ...run, id: `r${i}` }).profile;
    expect(p.history).toHaveLength(20);
    expect(p.history.at(-1)!.id).toBe('r24');
  });

  it('fills in the Almanac and fuller records for profiles saved before them', () => {
    const { seen: _seen, ...old } = newProfile();
    const oldRecord = { id: 'o', seed: 's', won: true, act: 3, battlesWon: 12, tier: 0, armyId: 'standard', embers: 30 };
    const p = migrateProfile(JSON.parse(JSON.stringify({ ...old, history: [oldRecord] })))!;
    expect(p.seen).toEqual({ abilities: [], relics: [], modifiers: [], bosses: [] });
    expect(p.history[0]).toMatchObject({ ...oldRecord, endedAt: null, stage: '', relics: [], army: [] });
  });
});

describe('runs started from a profile', () => {
  const unlocked: ProfileState = { ...newProfile(), armies: ['standard', 'cavalry', 'phalanx'], startingRelics: ['warChest', 'crownJewel'], tierUnlocked: 3 };

  it('use the chosen army', () => {
    const run = newRun(runOptions(unlocked, { armyId: 'cavalry', startingRelic: null, tier: 0 }, 'cav', 'r'));
    expect(run.army.map((p) => p.type)).toEqual(['king', 'rook', 'knight', 'knight', 'pawn', 'pawn', 'pawn']);
    const phalanx = newRun(runOptions(unlocked, { armyId: 'phalanx', startingRelic: null, tier: 0 }, 'pha', 'r'));
    expect(phalanx.army.filter((p) => p.type === 'pawn')).toHaveLength(6);
    expect(phalanx.army.some((p) => p.type === 'rook')).toBe(false);
  });

  it('start with the chosen relic (War Chest raises the cap at once)', () => {
    const run = newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: 'warChest', tier: 0 }, 'rel', 'r'));
    expect(run.relics).toEqual(['warChest']);
    expect(run.interestCap).toBe(8);
    const jewel = newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: 'crownJewel', tier: 0 }, 'jew', 'r'));
    expect(toBattle(jewel).battle!.state.sideAbilities.white).toEqual(['relic.crownJewel']);
  });

  it("only offer the profile's unlocked abilities in the shop", () => {
    const pool = newProfile().abilityPool;
    let run = toBattle(newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: null, tier: 0 }, 'pool', 'r')));
    for (let i = 0; i < 6; i++) {
      for (const o of run.shop.abilities) expect(pool).toContain(o.abilityId);
      const won = end(run, WIN);
      for (const r of won.reward ?? []) if (r.kind === 'ability') expect(pool).toContain(r.abilityId);
      run = toBattle(ok(skipReward(won)));
    }
  });

  it('higher tiers add modifiers (even in Act 1) and enemy pieces', () => {
    const t0 = toBattle(newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: null, tier: 0 }, 'tier', 'r')));
    const t1 = toBattle(newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: null, tier: 1 }, 'tier', 'r')));
    const t3 = toBattle(newRun(runOptions(unlocked, { armyId: 'standard', startingRelic: null, tier: 3 }, 'tier', 'r')));
    expect(t0.battle!.modifiers).toHaveLength(0);
    expect(t1.battle!.modifiers).toHaveLength(1);
    expect(t3.battle!.modifiers).toHaveLength(2);
    const enemies = (r: RunState) => Object.values(r.battle!.state.pieces).filter((p) => p.side === 'black').length;
    expect(enemies(t3)).toBeGreaterThanOrEqual(ENEMY_ARMY_SIZE[1][0] + 1);
    expect(t3.tier).toBe(3);
  });
});
