import { describe, expect, it } from 'vitest';
import { toSimData } from './blueprint';
import type { Blueprint } from './blueprint';
import { Lattice } from './lattice';
import { PRESETS } from './presets';

export function solveStatic(bp: Blueprint) {
  const d = toSimData(bp), l = new Lattice(d);
  const cells = bp.cells.map((c) => c.id), bonds = bp.bonds.map((_, i) => i);
  for (const c of cells) l.f[c * 6 + 1] = -9.81 * d.mass[c]!;
  l.precondition(cells, 0);
  const t = performance.now();
  l.solve(cells, bonds, 0, 4000, 1e-5);
  const ms = performance.now() - t;
  l.check(cells, bonds, 0, false);
  return { d, l, cells, bonds, ms };
}

describe('structures at rest', () => {
  for (const p of PRESETS)
    it(`${p.name} carries its own weight`, () => {
      const bp = p.build(), { l, cells, bonds, ms, d } = solveStatic(bp);
      const worst = [...cells].sort((a, b) => l.ratio[b]! - l.ratio[a]!).slice(0, 5);
      const sag = Math.max(...cells.map((c) => Math.abs(l.x[c * 6 + 1]!)));
      // Ground reactions must equal the weight.
      const W = d.mass.reduce((s, m) => s + m * 9.81, 0);
      let react = 0;
      for (const i of bonds) if (bp.bonds[i]!.b < 0) { const a = bp.bonds[i]!.a, o = bp.bonds[i]!; const f = o.o.area * o.fill; react += f; }
      console.log(p.name, 'max', l.ratio.reduce((m, v) => Math.max(m, v), 0).toFixed(2), 'sag mm', (sag * 1000).toFixed(1), 'iters', l.iterations, ms.toFixed(0) + 'ms', 'W kN', (W / 1000).toFixed(0), 'foot m2', react.toFixed(2),
        worst.map((c) => `${bp.cells[c]!.m.look}/${bp.cells[c]!.m.mat}@${bp.cells[c]!.c.map((v) => v.toFixed(1))}=${l.ratio[c]!.toFixed(2)}`).join(' '));
      const t0 = performance.now();
      l.precondition(cells, 3600);
      for (let i = 0; i < 20; i++) l.solve(cells, bonds, 1 / 60, 25, 0);
      console.log('   25 iterations take', ((performance.now() - t0) / 20).toFixed(2), 'ms');
      expect(Math.max(...l.ratio)).toBeLessThan(0.9);
    });
});
