import { beforeAll, expect, it } from 'vitest';
import { RAPIER, make } from './testing';
beforeAll(() => RAPIER.init());

it('the ball arrives at the speed the slider asks for, whatever the building height', () => {
  for (const id of ['warehouse', 'chimney'] as const) for (const power of [0, 0.7, 1]) {
    const w = make(id);
    // Swing beside the building so nothing is in the way.
    w.swing([14, 2, 6], [0, 0, -1], power);
    let v = 0;
    for (let i = 0; i < 360; i++) { w.step(); if (w.wb.state === 'free') { const q = w.ballList()[0]!.rb.linvel(); v = Math.max(v, Math.hypot(q.x, q.y, q.z)); } }
    expect(Math.abs(v - (4 + power * 8.5))).toBeLessThan(0.8);
  }
}, 60000);
