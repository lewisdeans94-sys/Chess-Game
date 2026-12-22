import { beforeAll, describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { RAPIER, make, run } from './testing';

beforeAll(async () => { await RAPIER.init(); });

describe('untouched', () => {
  for (const p of PRESETS)
    it(`${p.name} stands still untouched`, () => {
      const w = make(p.id);
      run(w, 3, p.name + ' idle');
      expect(w.broken).toBe(0);
    });

  it('contact forces push the way we assume', () => {
    // A dropped piece loads the structure downwards: total force on collider 2 from collider 1.
    const w = new RAPIER.World({ x: 0, y: -10, z: 0 }), q = new RAPIER.EventQueue(true);
    const g = w.createCollider(RAPIER.ColliderDesc.cuboid(5, 1, 5).setTranslation(0, -1, 0));
    const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.5, 0));
    const c = w.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(10).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS), b);
    let got: number[] = [];
    for (let i = 0; i < 30; i++) { w.step(q); q.drainContactForceEvents((e) => { const f = e.totalForce(); got = [e.collider1() === c.handle ? -f.y : f.y, e.collider1(), g.handle]; }); }
    console.log('force on box', got);
    expect(got[0]).toBeCloseTo(100, 0);
  });

});
