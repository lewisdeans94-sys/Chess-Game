import { beforeAll, describe, expect, it } from 'vitest';
import { RAPIER, make, run } from './testing';

beforeAll(async () => { await RAPIER.init(); });

describe('collapse', () => {
  it('blowing out the ground floor brings the office down', () => {
    const w = make('office');
    for (const x of [-5.4, -1.8, 1.8]) for (const z of [-3.6, 0, 3.6]) w.command({ t: 'charge', o: [x - 0.0001, 1.2, z + 0.9], d: [0, 0, -1] });
    expect(w.charges.length).toBe(9);
    w.command({ t: 'detonate' });
    run(w, 2, 'office blast 2s'); run(w, 3, 'office blast 5s'); run(w, 5, 'office blast 10s');
    let max = 0;
    for (let c = 0; c < w.d.n; c++) if (w.bodyOf[c]) max = Math.max(max, w.cellPos(c)[1]);
    console.log('rubble top', max.toFixed(1));
    expect(max).toBeLessThan(9);
  });

  it('chimney falls and breaks its back', () => {
    const w = make('chimney');
    for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) w.command({ t: 'charge', o: [5 * Math.sin(a), 1.4, 5 * Math.cos(a)], d: [-Math.sin(a), 0, -Math.cos(a)] });
    w.command({ t: 'detonate' });
    for (let k = 0; k < 8; k++) { run(w, 1, 'chimney ' + k + 's'); const big = [...w.bodies].sort((a, b) => b.mass - a.mass).slice(0, 4); console.log('  biggest', big.map((b) => `${b.cells.length}${b.anchored ? 'A' : ''}@y${w['worldOf'](b, b.com).map((v: number) => v.toFixed(1))}`).join(' ')); }
  });

});

it('charges on one side of the chimney bring it down towards that side', () => {
  const w = make('chimney');
  for (let i = -2; i <= 2; i++) { const a = i * 0.42; w.command({ t: 'charge', o: [Math.sin(a) * 6, 1.3, Math.cos(a) * 6], d: [-Math.sin(a), 0, -Math.cos(a)] }); }
  w.command({ t: 'detonate' });
  for (let i = 0; i < 540; i++) { w.events = []; w.step(); }
  let z = 0, m = 0;
  for (let c = 0; c < w.d.n; c++) if (w.bodyOf[c] && w.d.c[c * 3 + 1]! > 10) { z += w.cellPos(c)[2] * w.d.mass[c]!; m += w.d.mass[c]!; }
  // Felled like a tree: the top lands well out on the blasted side.
  expect(z / m).toBeGreaterThan(12); expect(w.stats().standing).toBeLessThan(40000);
}, 60000);
