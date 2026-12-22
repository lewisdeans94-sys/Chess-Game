import RAPIER from '@dimforge/rapier3d-simd-compat';
import { toSimData } from './blueprint';
import { PRESETS } from './presets';
import { World } from './world';

/** Test helpers. Only imported by tests. */
export { RAPIER };
export const make = (id: string) => { const bp = PRESETS.find((p) => p.id === id)!.build(); return new World(RAPIER, toSimData(bp), bp.height); };
export const run = (w: World, s: number, log?: string) => {
  let worst = 0;
  const t0 = performance.now();
  for (let i = 0; i < s * 60; i++) { const t = performance.now(); w.step(); worst = Math.max(worst, performance.now() - t); }
  if (log) { const st = w.stats(); console.log(log, 'broken', w.broken, 'bodies', st.bodies, 'moving', st.moving, 'standing t', (st.standing / 1000).toFixed(1), 'avg ms', ((performance.now() - t0) / (s * 60)).toFixed(2), 'worst', worst.toFixed(1)); }
};

