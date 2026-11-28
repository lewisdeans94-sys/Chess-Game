import { describe, expect, it } from 'vitest';
import { DEFAULT_ARMY, ENEMY_ARMY_SIZE } from '../content';
import { newAbilityInstance, rankOf } from '../engine';
import { fairnessTier, generateBattle, hasMateInOne, strongestAbility, type PlayerPieceSpec } from './battle';

const player = (): PlayerPieceSpec[] => DEFAULT_ARMY.map((type, i) => ({ type, id: `p${i + 1}` }));

describe('battle generation', () => {
  it('mirrors terrain through the centre and keeps it out of both home zones', () => {
    for (const act of [1, 2, 3] as const) {
      for (let i = 0; i < 8; i++) {
        const { state } = generateBattle({ act, boss: false, seed: `t${act}${i}`, player: player() });
        const n = state.terrain.length;
        state.terrain.forEach((t, sq) => {
          expect(state.terrain[n - 1 - sq]).toBe(t);
          if (t !== 'normal') {
            const y = rankOf(state, sq);
            expect(y >= 2 && y <= state.height - 3).toBe(true);
          }
        });
      }
    }
  });

  it('places terrain in Act 2 and 3 battles', () => {
    let hazards = 0;
    for (let i = 0; i < 6; i++) hazards += generateBattle({ act: 3, boss: false, seed: `h${i}`, player: player() }).state.terrain.filter((t) => t === 'hazard').length;
    expect(hazards).toBeGreaterThan(0);
    const flat = generateBattle({ act: 3, boss: false, seed: 'flat', player: player(), terrain: false }).state;
    expect(flat.terrain.every((t) => t === 'normal')).toBe(true);
  });

  it('keeps the player pieces’ ids and abilities, and the starting gold', () => {
    const spec = player();
    spec[1] = { ...spec[1]!, abilities: [newAbilityInstance('archer')] };
    const { state } = generateBattle({ act: 1, boss: false, seed: 'ids', player: spec, gold: 12 });
    expect(state.pieces.p2!.abilities.map((a) => a.id)).toEqual(['archer']);
    expect(state.pieces.p1!.type).toBe('king');
    expect(state.gold.white).toBe(12);
    // Spawned pieces get fresh ids that can't collide with the run's p-ids.
    expect(state.nextPieceId).toBeGreaterThan(spec.length);
  });

  it('bosses: the Twin Queens bring two queens and few pawns; later bosses field a bigger army', () => {
    const twin = generateBattle({ act: 1, boss: true, seed: 'boss', player: player() }).state;
    expect(Object.values(twin.pieces).filter((p) => p.side === 'black').map((p) => p.type).sort()).toEqual(['king', 'pawn', 'pawn', 'queen', 'queen']);
    for (const act of [2, 3] as const) {
      const { state } = generateBattle({ act, boss: true, seed: 'boss', player: player() });
      expect(Object.values(state.pieces).filter((p) => p.side === 'black')).toHaveLength(ENEMY_ARMY_SIZE[act][1] + 1);
    }
    expect(generateBattle({ act: 2, boss: true, seed: 'nec', player: player() }).state.sideAbilities.black).toEqual(['boss.necromancer']);
  });

  it('the Usurper copies your strongest ability onto up to 3 of its pieces', () => {
    const spec = player();
    spec[1] = { ...spec[1]!, abilities: [newAbilityInstance('steadyRook'), newAbilityInstance('martyr')] }; // rook: common + rare
    spec[3] = { ...spec[3]!, abilities: [newAbilityInstance('swap')] }; // knight: uncommon
    expect(strongestAbility(spec)).toBe('martyr');
    const { state } = generateBattle({ act: 3, boss: true, seed: 'usurp', player: spec });
    const holders = Object.values(state.pieces).filter((p) => p.side === 'black' && p.abilities.some((a) => a.id === 'martyr'));
    expect(holders.length).toBeGreaterThan(0);
    expect(holders.length).toBeLessThanOrEqual(3);
  });

  it('applies relics and modifiers', () => {
    const relics = generateBattle({ act: 2, boss: false, seed: 'rel', player: player(), relics: ['crownJewel', 'secondRank', 'warChest'] }).state;
    expect(relics.sideAbilities.white).toEqual(['relic.crownJewel']);
    expect(relics.pieces.x1).toMatchObject({ type: 'pawn', side: 'white' });
    const mods = generateBattle({ act: 3, boss: false, seed: 'mod', player: player(), modifiers: ['taxman', 'armoured', 'eliteGuard'] }).state;
    expect(mods.sideAbilities.white).toEqual(['mod.taxman']);
    expect(mods.sideAbilities.black).toEqual(['mod.armoured']);
    const king = Object.values(mods.pieces).find((p) => p.side === 'black' && p.type === 'king')!;
    expect(king.abilities.map((a) => a.id)).toContain('secondWind');
    const zerk = generateBattle({ act: 2, boss: false, seed: 'zerk', player: player(), modifiers: ['berserkers'] }).state;
    for (const p of Object.values(zerk.pieces)) if (p.side === 'black') expect(p.abilities.length).toBeGreaterThan(0);
    // Bosses never get modifiers.
    expect(generateBattle({ act: 3, boss: true, seed: 'bm', player: player(), modifiers: ['taxman'] }).state.sideAbilities.white).toEqual([]);
  });

  it('never starts with a mate in one for either side', () => {
    for (let i = 0; i < 15; i++) {
      const { state } = generateBattle({ act: ((i % 3) + 1) as 1 | 2 | 3, boss: false, seed: `m${i}`, player: player() });
      expect(hasMateInOne(state)).toBe(false);
      expect(hasMateInOne({ ...state, turn: 'black' })).toBe(false);
      expect(fairnessTier(state)).not.toBeNull();
    }
  });

  it('is deterministic per seed', () => {
    expect(generateBattle({ act: 2, boss: false, seed: 'same', player: player() })).toEqual(generateBattle({ act: 2, boss: false, seed: 'same', player: player() }));
  });
});
