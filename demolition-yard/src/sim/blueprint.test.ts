import { describe, expect, it } from 'vitest';
import { box, massProps, rng, voronoi } from './geom';
import type { V3 } from './geom';
import { PRESETS } from './presets';

describe('geometry', () => {
  it('Voronoi cells fill the solid exactly', () => {
    const r = rng(4), seeds = Array.from({ length: 30 }, () => [r() * 4 - 2, r() * 0.4 - 0.2, r() * 2 - 1] as V3);
    const cells = voronoi(box([0, 0, 0], [2, 0.2, 1]), seeds);
    expect(cells.reduce((s, c) => s + massProps(c).volume, 0)).toBeCloseTo(4 * 0.4 * 2, 5);
  });
});

describe('presets', () => {
  for (const p of PRESETS)
    it(`${p.name}: every piece is connected to the ground`, () => {
      const t0 = performance.now(), bp = p.build();
      const adj = bp.cells.map(() => [] as number[]), root = new Set<number>();
      for (const b of bp.bonds) if (b.b < 0) root.add(b.a); else { adj[b.a]!.push(b.b); adj[b.b]!.push(b.a); }
      const q = [...root];
      while (q.length) for (const k of adj[q.pop()!]!) if (!root.has(k)) { root.add(k); q.push(k); }
      const loose = bp.cells.filter((c) => !root.has(c.id)).map((c) => `${c.m.look}@${c.c.map((v) => v.toFixed(1))}`);
      console.log(p.name, bp.cells.length, 'pieces', bp.bonds.length, 'bonds', (bp.cells.reduce((s, c) => s + c.mass, 0) / 1000).toFixed(0) + ' t', (performance.now() - t0).toFixed(0) + ' ms', 'minVol', Math.min(...bp.cells.map((c) => c.vol)).toFixed(5));
      expect(loose).toEqual([]);
      expect(bp.cells.every((c) => c.vol > 0 && c.mass > 0)).toBe(true);
    });
});
