/** Runs one world and packs what the renderer needs after each step. Used inside the worker and, if workers are
 *  unavailable, on the main thread. */
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { toSimData } from './blueprint';
import type { V3 } from './geom';
import { PRESETS } from './presets';
import { H, World } from './world';
import type { Command } from './world';

export interface Frame {
  t: 'frame';
  gen: number;
  time: number;
  pose: Float32Array;
  flags: Uint8Array;
  events: Float32Array;
  /** Per ball: position, radius, quaternion. The first is the wrecking ball. */
  balls: Float32Array;
  /** Per charge: position, outward normal. */
  charges: Float32Array;
  pivot: V3;
  shake: V3;
  lively: boolean;
  /** Kilograms still connected to the ground. */
  standing: number;
  /** Milliseconds this step took to compute. */
  ms: number;
}
export type ToSim = { t: 'load'; id: string; gen: number } | { t: 'step'; gen: number; n: number } | { t: 'cmd'; gen: number; c: Command };
export type FromSim = Frame | { t: 'error'; message: string };

export class Host {
  private w: World | null = null;
  private gen = 0;
  private queue: Command[] = [];
  static async create() { await RAPIER.init(); return new Host(); }

  load(id: string, gen: number): Frame {
    const p = PRESETS.find((q) => q.id === id)!, bp = p.build();
    this.w?.dispose();
    this.queue = [];
    this.gen = gen;
    this.w = new World(RAPIER, toSimData(bp), bp.height);
    return this.frame(0);
  }
  cmd(c: Command, gen: number) { if (gen === this.gen) this.queue.push(c); }
  step(n: number): Frame {
    const w = this.w!, t0 = performance.now();
    for (const c of this.queue.splice(0)) w.command(c);
    w.events = [];
    for (let i = 0; i < n; i++) w.step();
    return this.frame((performance.now() - t0) / n);
  }

  private frame(ms: number): Frame {
    const w = this.w!, list = w.ballList(), balls = new Float32Array(list.length * 8), charges = new Float32Array(w.charges.length * 6);
    list.forEach((b, i) => { const p = b.rb.translation(), q = b.rb.rotation(); balls.set([p.x, p.y, p.z, b.r, q.x, q.y, q.z, q.w], i * 8); });
    w.charges.forEach((c, i) => { const p = w.chargePos(c); if (p) charges.set([...p.p, ...p.n], i * 6); });
    return { t: 'frame', gen: this.gen, time: w.time, pose: w.pose.slice(), flags: w.flags.slice(), events: new Float32Array(w.events), balls, charges, pivot: [...w.wb.pivot], shake: [...w.groundShift], lively: w.lively, standing: w.stats().standing, ms };
  }
}
export { H };
