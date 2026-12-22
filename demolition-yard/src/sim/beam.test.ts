import { describe, expect, it } from 'vitest';
import { Builder, toSimData } from './blueprint';
import { Lattice } from './lattice';
import { JOINTS, Mat } from './materials';

/** A concrete cantilever: checks the solver's stress against the textbook bending formula. */
describe('stress solver', () => {
  it('matches M·y/I for a cantilever under its own weight', () => {
    // A 3 m post standing on the ground, loaded sideways by gravity turned on its side.
    const b = new Builder('post', 1), L = 3, h = 0.2, n = 10;
    b.solid(Mat.Concrete, [0, L / 2, 0], [h, L / 2, h], [1, n, 1], { jitter: 0 });
    const bp = b.finish(), d = toSimData(bp), l = new Lattice(d), cells = bp.cells.map((c) => c.id), bonds = bp.bonds.map((_, i) => i);
    for (const c of cells) l.f[c * 6] = 9.81 * d.mass[c]!;
    l.precondition(cells, 0);
    l.solve(cells, bonds, 0, 2000, 1e-9);
    l.check(cells, bonds, 0, false);
    const w = 2400 * (2 * h) ** 2 * 9.81, M = (w * L * L) / 2, I = (2 * h) ** 4 / 12, stress = (M * h) / I;
    const base = cells.find((c) => bp.cells[c]!.lo[1] < 0.01)!;
    const got = l.ratio[base]! * JOINTS.rc.ft;
    console.log('bending stress MPa: formula', (stress / 1e6).toFixed(3), 'solver', (got / 1e6).toFixed(3));
    expect(got / stress).toBeCloseTo(1, 2);
  });
});
