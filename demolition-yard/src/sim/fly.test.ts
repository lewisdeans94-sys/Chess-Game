import { beforeAll, describe, expect, it } from 'vitest';
import { RAPIER, make } from './testing';
import type { World } from './world';

beforeAll(() => RAPIER.init());

/** Largest distance between where a piece is drawn and where the simulation has it, and the highest drawn piece. */
function drift(w: World) {
  let d = 0, top = 0;
  for (let c = 0; c < w.d.n; c++) {
    if (!w.bodyOf[c] || w.bodyOf[c]!.anchored) continue;
    const o = c * 8, p = w.pose, x = w.d.c[c * 3]!, y = w.d.c[c * 3 + 1]!, z = w.d.c[c * 3 + 2]!, X = p[o + 4]!, Y = p[o + 5]!, Z = p[o + 6]!, W = p[o + 7]!;
    const tx = 2 * (Y * z - Z * y), ty = 2 * (Z * x - X * z), tz = 2 * (X * y - Y * x);
    const q = [x + W * tx + Y * tz - Z * ty + p[o]!, y + W * ty + Z * tx - X * tz + p[o + 1]!, z + W * tz + X * ty - Y * tx + p[o + 2]!], r = w.cellPos(c);
    d = Math.max(d, Math.hypot(q[0]! - r[0], q[1]! - r[1], q[2]! - r[2])); top = Math.max(top, q[1]!);
  }
  return { d, top };
}

describe('pieces are drawn where they are', () => {
  it('blown-up office', () => {
    const w = make('office');
    for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) w.command({ t: 'charge', o: [-5.4 + 3.6 * i, 1.2, -3.6 + 3.6 * k + 1.2], d: [0, 0, -1] });
    w.command({ t: 'detonate' });
    let d = 0, top = 0, end = 0;
    for (let i = 0; i < 480; i++) { w.events = []; w.step(); if (i % 10 === 0) { const q = drift(w); d = Math.max(d, q.d); top = Math.max(top, q.top); end = q.top; } }
    console.log('office worst', d.toFixed(3), 'top', top.toFixed(1), 'end', end.toFixed(1));
    expect(d).toBeLessThan(0.2); expect(top).toBeLessThan(17); expect(end).toBeLessThan(8);
  }, 60000);
  it('warehouse hit twice', () => {
    const w = make('warehouse');
    let d = 0, top = 0;
    for (const o of [[3.4, 2.2, 12], [-1, 4.6, 12]] as [number, number, number][]) { w.command({ t: 'swing', o, d: [0, 0, -1], power: 1 }); for (let i = 0; i < 330; i++) { w.events = []; w.step(); if (i % 10 === 0) { const q = drift(w); d = Math.max(d, q.d); top = Math.max(top, q.top); } } }
    console.log('warehouse worst', d.toFixed(3), 'top', top.toFixed(1), 'standing', w.stats().standing);
    expect(d).toBeLessThan(0.2); expect(top).toBeLessThan(9);
  }, 60000);
});
