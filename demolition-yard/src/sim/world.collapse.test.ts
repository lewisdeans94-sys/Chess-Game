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
