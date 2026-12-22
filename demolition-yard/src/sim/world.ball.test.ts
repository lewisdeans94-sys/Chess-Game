import { beforeAll, describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { RAPIER, make, run } from './testing';
import type { V3 } from './geom';

beforeAll(async () => { await RAPIER.init(); });

describe('wrecking ball', () => {
  for (const id of PRESETS.map((p) => p.id))
    it(`wrecking ball vs ${id}`, () => {
      const w = make(id), tgt: Record<string, V3> = { warehouse: [2, 4.6, 3.1], office: [-1.8, 4.2, 3.6], chimney: [0, 5, 1.5], bridge: [0, 4.6, 1.9], tower: [2.15, 5, 2.15] };
      w.swing(tgt[id]!, [0, 0, -1], 1);
      let top = 0;
      for (let i = 0; i < 60 * 5; i++) { w.step(); const v = w.ballList()[0]!.rb.linvel(); top = Math.max(top, Math.hypot(v.x, v.y, v.z)); if (i % 20 === 0 && i > 60 && i < 260) { const p = w.ballPos(); console.log(id, i, 'ball', p.map((n) => n.toFixed(2)).join(','), 'v', Math.hypot(v.x, v.y, v.z).toFixed(1), 'broken', w.broken, JSON.stringify(w.stats())); } }
      run(w, 3, id + ' after ball');
      expect(w.broken).toBeGreaterThan(0);
    });

});
