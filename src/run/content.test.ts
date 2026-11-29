import { describe, expect, it } from 'vitest';
import { ABILITY_BY_ID, RARITY_ORDER } from '../content';
import { Rng, seedRng, type GameStatus } from '../engine';
import {
  acquireRelic,
  buyAbility,
  buyRelic,
  chooseReward,
  continueRun,
  finishBattle,
  migrateRun,
  newRun,
  nextAbilityFree,
  rerollCost,
  rerollShop,
  rollShop,
  runGold,
  lightLantern,
  type RunResult,
  type RunState,
} from './run';

function ok(res: RunResult): RunState {
  if (!res.ok) throw new Error(res.reason);
  return res.run;
}
const WIN: GameStatus = { kind: 'win', winner: 'white', reason: 'checkmate' };
function win(run: RunState, gold?: number): RunState {
  const state = { ...run.battle!.state, status: WIN, gold: { ...run.battle!.state.gold, white: gold ?? run.battle!.state.gold.white } };
  return ok(finishBattle({ ...run, battle: { ...run.battle!, state } }));
}
/** Advance a fresh run to camp after battle 1 (reward: gold). */
function toCamp(seed: string, gold = 0): RunState {
  return ok(chooseReward(win(newRun({ seed }), gold), 0));
}

describe('enemy modifiers in a run', () => {
  it('none in Act 1, one per battle in Act 2, two in Act 3, never on bosses', () => {
    let run = newRun({ seed: 'mods' });
    const seen: string[] = [];
    let guard = 0;
    while (run.phase !== 'won' && guard++ < 40) {
      if (run.phase === 'battle') {
        seen.push(`${run.act}${run.battle!.boss ? 'B' : ''}:${run.battle!.modifiers.length}`);
        run = win(run);
      } else if (run.phase === 'reward') run = ok(chooseReward(run, 0));
      else run = ok(continueRun(run));
    }
    expect(seen).toEqual(['1:0', '1:0', '1:0', '1B:0', '2:1', '2:1', '2:1', '2B:0', '3:2', '3:2', '3:2', '3B:0']);
  });
});

describe('relics in the run', () => {
  it('War Chest raises the interest cap to 8', () => {
    const run = acquireRelic(newRun({ seed: 'chest' }), 'warChest');
    expect(run.interestCap).toBe(8);
    expect(win(run, 60).lastBattle!.interest).toBe(8);
  });

  it('Reroll Token: paid rerolls cost 1g', () => {
    const camp = toCamp('token', 20);
    const once = ok(rerollShop(acquireRelic(camp, 'rerollToken')));
    expect(rerollCost(once)).toBe(1);
    expect(ok(rerollShop(once)).gold).toBe(once.gold - 1);
  });

  it("Merchant's Seal: every shop has a Rare or better ability", () => {
    const types = new Set(['king', 'rook', 'bishop', 'knight', 'pawn'] as const);
    for (let i = 0; i < 40; i++) {
      const shop = rollShop(types, new Rng(seedRng(`seal-${i}`)), ['merchantsSeal']);
      expect(shop.abilities.some((o) => RARITY_ORDER.indexOf(ABILITY_BY_ID[o.abilityId]!.rarity) >= 2)).toBe(true);
    }
  });

  it('the shop stocks a relic about 10% of the time, never one you own', () => {
    const types = new Set(['king', 'pawn'] as const);
    let stocked = 0;
    for (let i = 0; i < 400; i++) if (rollShop(types, new Rng(seedRng(`relic-${i}`))).relic) stocked++;
    expect(stocked).toBeGreaterThan(20);
    expect(stocked).toBeLessThan(70);
    const owned = rollShop(types, new Rng(seedRng('x')), ['warChest']);
    expect(owned.relic?.id).not.toBe('warChest');
  });

  it('Fast Learner: every 3rd ability bought is free', () => {
    let run = acquireRelic(toCamp('learner', 60), 'fastLearner');
    const buyFirstFitting = (r: RunState): RunState => {
      for (let slot = 0; slot < r.shop.abilities.length; slot++) {
        const offer = r.shop.abilities[slot]!;
        if (offer.sold) continue;
        const piece = r.army.find((p) => ABILITY_BY_ID[offer.abilityId]!.pieces.includes(p.type) && p.abilities.length === 0);
        if (piece) return ok(buyAbility(r, slot, piece.uid));
      }
      return ok(rerollShop(r));
    };
    let purchases = 0;
    let guard = 0;
    while (purchases < 3 && guard++ < 20) {
      const before = run.abilitiesBought;
      const freeNext = nextAbilityFree(run);
      const gold = run.gold;
      run = buyFirstFitting(run);
      if (run.abilitiesBought > before) {
        purchases++;
        if (freeNext) expect(run.gold).toBe(gold);
        else expect(run.gold).toBeLessThan(gold);
      }
    }
    expect(purchases).toBe(3);
  });

  it('Second Rank adds a pawn for each battle that never joins the army', () => {
    const camp = acquireRelic(toCamp('rank'), 'secondRank');
    const battle = ok(continueRun(camp));
    expect(battle.battle!.state.pieces.x1).toMatchObject({ type: 'pawn' });
    const after = win(battle);
    expect(after.army).toHaveLength(camp.army.length);
  });

  it('a board relic bought mid-battle takes effect at once (and the purchase ends the turn)', () => {
    let run = newRun({ seed: 'buy-relic' });
    run = { ...run, shop: { ...run.shop, relic: { id: 'crownJewel', sold: false } } };
    run = { ...run, battle: { ...run.battle!, state: { ...run.battle!.state, gold: { white: 20, black: 0 } } } };
    const after = ok(buyRelic(run));
    expect(after.relics).toEqual(['crownJewel']);
    expect(after.battle!.state.sideAbilities.white).toEqual(['relic.crownJewel']);
    expect(after.battle!.state.turn).toBe('black');
    expect(runGold(after)).toBe(5);
    expect(buyRelic(after).ok).toBe(false);
  });

  it('regular rewards sometimes include a relic', () => {
    let relicOffers = 0;
    for (let i = 0; i < 30; i++) if (win(newRun({ seed: `rew-${i}` })).reward!.some((r) => r.kind === 'relic')) relicOffers++;
    expect(relicOffers).toBeGreaterThan(2);
    expect(relicOffers).toBeLessThan(20);
  });

  it('Fog Lantern: once per battle, on your turn', () => {
    const run = acquireRelic(newRun({ seed: 'lantern' }), 'fogLantern');
    const used = ok(lightLantern(run));
    expect(used.battle!.lanternUsed).toBe(true);
    expect(lightLantern(used).ok).toBe(false);
    expect(lightLantern(newRun({ seed: 'no-lantern' })).ok).toBe(false);
  });
});

describe('saves from the previous version', () => {
  it('migrate a version 1 run', () => {
    const current = newRun({ seed: 'old' });
    const { relics: _r, abilitiesBought: _a, ...rest } = current;
    const v1 = JSON.parse(
      JSON.stringify({
        ...rest,
        version: 1,
        shop: { abilities: current.shop.abilities, recruit: current.shop.recruit, freeReroll: true },
        battle: { ...current.battle, modifiers: undefined, bossId: undefined, lanternUsed: undefined, state: { ...current.battle!.state, sideAbilities: undefined } },
      }),
    );
    const migrated = migrateRun(v1);
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(3);
    expect(migrated!.relics).toEqual([]);
    expect(migrated!.tier).toBe(0);
    expect(migrated!.armyId).toBe('standard');
    expect(migrated!.abilityPool).toHaveLength(36);
    expect(migrated!.embers).toBeNull();
    expect(migrated!.battle!.state.sideAbilities).toEqual({ white: [], black: [] });
    expect(migrated!.shop.relic).toBeNull();
    expect(migrateRun({ version: 99 })).toBeNull();
    // Version 2 (Phase 6) saves gain the meta-progression fields.
    const { id: _i, tier: _t, armyId: _ar, abilityPool: _p, startingRelic: _s, embers: _e, ...v2rest } = current;
    const v2 = migrateRun(JSON.parse(JSON.stringify({ ...v2rest, version: 2 })));
    expect(v2).toMatchObject({ version: 3, tier: 0, armyId: 'standard', startingRelic: null, embers: null });
    expect(v2!.relics).toEqual(current.relics);
  });
});
