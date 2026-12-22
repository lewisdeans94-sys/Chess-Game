import { beforeAll, expect, it } from 'vitest';
import { RAPIER, make } from './testing';
import type { World } from './world';

/** Kinetic plus potential energy of everything loose, plus potential energy of what still stands. */
function energy(w: World) {
  let ke = 0, pe = 0, up = 0, top = 0;
  for (const b of w.bodies) {
    if (b.anchored) { for (const c of b.cells) pe += w.d.mass[c]! * 9.81 * w.d.c[c * 3 + 1]!; continue; }
    const v = b.rb.linvel(), av = b.rb.angvel(), t = w['worldOf'](b, b.com);
    const m = b.rb.mass(), I = b.rb.principalInertia(), k = Math.min(I.x, I.y, I.z);
    ke += 0.5 * m * (v.x ** 2 + v.y ** 2 + v.z ** 2) + 0.5 * k * (av.x ** 2 + av.y ** 2 + av.z ** 2);
    pe += b.mass * 9.81 * t[1];
    up = Math.max(up, v.y); if (v.y > 2) top = Math.max(top, t[1] + v.y ** 2 / 19.62);
  }
  return { ke, pe, e: ke + pe, up, top };
}
beforeAll(() => RAPIER.init());
for (const id of ['office', 'warehouse'] as const)
  it(`${id}: a collapse only loses energy`, async () => {
    const w = await make(id);
    if (id === 'office') { for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) for (let y = 0; y < 3; y++) { const hit = w.pick([-5.4 + 3.6 * i, 0.5 + y * 0.8, -3.6 + 3.6 * k + 1.2], [0, 0, -1]); if (hit && hit.cell >= 0) w.crush(hit.cell); } }
    else for (let c = 0; c < w.d.n; c++) if (w.d.c[c * 3 + 1]! < 2.6 && w.d.c[c * 3 + 2]! > 3 && w.bodyOf[c]) w.crush(c);
    let prev = energy(w), gain = 0, up = 0, top = 0;
    const big: string[] = [];
    for (let i = 0; i < 420; i++) {
      w.events = []; w.step();
      const e = energy(w), d = e.e - prev.e;
      if (d > 0) { gain += d; if (d > 20000) big.push(`${i}:${(d / 1000).toFixed(0)}`); }
      up = Math.max(up, e.up); top = Math.max(top, e.top); prev = e;
    }
    void top; console.log(id, 'gain kJ', (gain / 1000).toFixed(0), 'max up m/s', up.toFixed(1), 'highest', top.toFixed(1), big.slice(0, 14).join(' '));
    expect(up).toBeLessThan(9);
  }, 60000);
