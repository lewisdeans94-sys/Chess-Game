import { describe, expect, it } from 'vitest';
import { ELITE_FIRST_FLOOR, FLOORS_PER_ACT, MAP_LANES, MIN_BATTLES_PER_ROUTE, MODIFIERS_PER_BATTLE, type Act } from '../content';
import { Rng, seedRng } from '../engine';
import { BOSS_NODE_ID, generateActMap, isBattleNode, nodeById, reachableNodes, routes } from './map';

const maps = (act: Act, n: number, puzzles = true) => Array.from({ length: n }, (_, i) => generateActMap(act, new Rng(seedRng(`map:${act}:${i}`)), { puzzles }));

describe('act map', () => {
  it('is deterministic for a seed and plain data', () => {
    const a = generateActMap(2, new Rng(seedRng('same')));
    expect(generateActMap(2, new Rng(seedRng('same')))).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });

  it('has 6 floors in at most 4 lanes, a choice on floor 1, and the boss on top', () => {
    for (const m of maps(1, 50)) {
      const floors = new Set(m.nodes.filter((n) => n.kind !== 'boss').map((n) => n.floor));
      expect([...floors].sort()).toEqual(Array.from({ length: FLOORS_PER_ACT }, (_, i) => i + 1));
      for (const n of m.nodes) if (n.kind !== 'boss') expect(n.lane >= 0 && n.lane < MAP_LANES).toBe(true);
      expect(m.nodes.filter((n) => n.floor === 1).length).toBeGreaterThanOrEqual(2);
      expect(m.nodes.filter((n) => n.kind === 'boss').map((n) => n.id)).toEqual([BOSS_NODE_ID]);
      for (const n of m.nodes.filter((x) => x.floor === FLOORS_PER_ACT)) expect(n.next).toEqual([BOSS_NODE_ID]);
    }
  });

  it('steps move at most one lane and never cross', () => {
    for (const m of maps(3, 80)) {
      for (const floor of Array.from({ length: FLOORS_PER_ACT - 1 }, (_, i) => i + 1)) {
        const steps = m.nodes.filter((n) => n.floor === floor).flatMap((n) => n.next.map((id) => [n.lane, nodeById(m, id)!.lane] as const));
        for (const [a, b] of steps) expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
        for (const [a, b] of steps) for (const [c, d] of steps) expect((a < c && b > d) || (a > c && b < d)).toBe(false);
      }
    }
  });

  it('every node lies on a route, and every route reaches the boss', () => {
    for (const m of maps(2, 50)) {
      const onRoute = new Set(routes(m).flat());
      for (const n of m.nodes) expect(onRoute.has(n.id), n.id).toBe(true);
      for (const r of routes(m)) expect(r[r.length - 1]).toBe(BOSS_NODE_ID);
    }
  });

  it('follows the placement rules', () => {
    for (const act of [1, 2, 3] as Act[]) {
      for (const m of maps(act, 60)) {
        for (const n of m.nodes) {
          if (n.floor === 1) expect(n.kind).toBe('skirmish');
          if (n.floor === FLOORS_PER_ACT) expect(['camp', 'merchant']).toContain(n.kind);
          if (n.kind === 'elite') expect(n.floor).toBeGreaterThanOrEqual(ELITE_FIRST_FLOOR);
          if (n.kind === 'merchant') for (const c of n.next) expect(nodeById(m, c)!.kind).not.toBe('merchant');
        }
        for (const r of routes(m)) {
          const battles = r.filter((id) => isBattleNode(nodeById(m, id)!.kind) && id !== BOSS_NODE_ID).length;
          expect(battles).toBeGreaterThanOrEqual(MIN_BATTLES_PER_ROUTE);
        }
        expect(m.nodes.filter((n) => n.kind === 'treasure').length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('rolls modifiers for battle nodes: per act, one more for elites, none for the boss', () => {
    for (const act of [1, 2, 3] as Act[]) {
      for (const m of maps(act, 20)) {
        for (const n of m.nodes) {
          if (n.kind === 'skirmish') expect(n.modifiers).toHaveLength(MODIFIERS_PER_BATTLE[act]);
          if (n.kind === 'elite') expect(n.modifiers).toHaveLength(MODIFIERS_PER_BATTLE[act] + 1);
          if (!isBattleNode(n.kind) || n.kind === 'boss') expect(n.modifiers).toEqual([]);
        }
      }
    }
  });

  it('places puzzles only when asked, and uses every kind across many maps', () => {
    expect(maps(1, 30, false).flatMap((m) => m.nodes).some((n) => n.kind === 'puzzle')).toBe(false);
    const kinds = new Set(maps(2, 40).flatMap((m) => m.nodes.map((n) => n.kind)));
    expect([...kinds].sort()).toEqual(['boss', 'camp', 'elite', 'merchant', 'mystery', 'puzzle', 'skirmish', 'treasure']);
  });

  it('offers floor 1 at the start, then the current node’s children', () => {
    const m = maps(1, 1)[0]!;
    expect(reachableNodes(m).every((n) => n.floor === 1)).toBe(true);
    const first = reachableNodes(m)[0]!;
    const moved = { ...m, position: first.id };
    expect(reachableNodes(moved).map((n) => n.id)).toEqual(first.next);
  });
});
