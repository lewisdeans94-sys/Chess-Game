/**
 * The demolition world: Rapier moves rigid bodies and finds contacts, the lattice decides what breaks.
 *
 * Pieces that are still joined share one rigid body. Pieces with a path to the ground sit on one fixed body.
 * When bonds fail, groups that lost their connection become bodies of their own and inherit the momentum they
 * physically could have kept: a broken bond only passes on as much force as it could carry.
 */
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import { Lattice } from './lattice';
import type { SimData } from './blueprint';
import { MATS, Mat } from './materials';
import { rng } from './geom';
import type { V3 } from './geom';

type R = typeof RAPIER;
export const H = 1 / 60;
const G = 9.81;

/** Per-piece flags sent to the renderer. */
export const F_BROKEN = 1, F_GLASSLESS = 2, F_GONE = 4;
/** Floats per piece in the pose buffer: position, stress ratio, quaternion. */
export const POSE = 8;
export const MAX_BALLS = 14;

export const Ev = { Break: 0, Impact: 1, Glass: 2, Blast: 3, Crush: 4, Clang: 5 } as const;
/** Events are flat records: type, x, y, z, material, amount, speed, piece. */
export const EVN = 8;

interface Body {
  rb: RAPIER.RigidBody;
  cells: number[];
  bonds: number[];
  anchored: boolean;
  mass: number;
  /** Centre of mass in the rest frame. */
  com: V3;
  /** Inverse inertia about the centre of mass, rest frame, row major. */
  iinv: Float64Array;
  pv: V3; pw: V3; pcom: V3;
  awake: boolean;
  quiet: number;
}
interface Ball { rb: RAPIER.RigidBody; r: number; mass: number; pv: V3; pw: V3; age: number }
interface Contact { cell: number; other: Body | Ball | null; fx: number; fy: number; fz: number; speed: number }
export interface Charge { cell: number; local: V3; n: V3 }

export type Command =
  | { t: 'swing'; o: V3; d: V3; power: number }
  | { t: 'shoot'; o: V3; d: V3 }
  | { t: 'charge'; o: V3; d: V3 }
  | { t: 'clearCharges' }
  | { t: 'detonate' }
  | { t: 'cut'; o: V3; d: V3 }
  | { t: 'quake'; level: number };

export interface WreckingBall { state: 'idle' | 'wind' | 'free'; r: number; pivot: V3; len: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class World {
  readonly w: RAPIER.World;
  readonly lat: Lattice;
  readonly q: RAPIER.EventQueue;
  readonly flags: Uint8Array;
  readonly pose: Float32Array;
  readonly x0: Float64Array;
  events: number[] = [];
  bodies = new Set<Body>();
  bodyOf: (Body | null)[] = [];
  charges: Charge[] = [];
  time = 0;
  broken = 0;
  quakeLevel = 0;
  private quake = 0;
  private quakeT = 0;
  groundShift: V3 = [0, 0, 0];
  private cols: (RAPIER.Collider | null)[] = [];
  private byHandle = new Map<number, number>();
  private balls: Ball[] = [];
  private ground!: RAPIER.Collider;
  private fixed!: Body;
  private dirty = true;
  private rand = rng(99);
  /** Impulses waiting to be applied to pieces (from explosions). */
  private kick = new Map<number, V3>();
  private fuse: { at: number; c: Charge }[] = [];
  // Wrecking ball
  wb: WreckingBall = { state: 'idle', r: 0.52, pivot: [0, 14, 9], len: 10 };
  private ball!: Ball;
  private pivotRb!: RAPIER.RigidBody;
  private rope: RAPIER.ImpulseJoint | null = null;
  private wind = { t: 0, dur: 1, p0: [0, 0, 0] as V3, p1: [0, 0, 0] as V3, b0: [0, 0, 0] as V3, b1: [0, 0, 0] as V3 };

  constructor(readonly R: R, readonly d: SimData, readonly top: number) {
    this.w = new R.World({ x: 0, y: -G, z: 0 });
    this.w.timestep = H;
    this.w.numSolverIterations = 5;
    this.w.maxCcdSubsteps = 2;
    this.q = new R.EventQueue(true);
    this.lat = new Lattice(d);
    this.flags = new Uint8Array(d.n);
    this.pose = new Float32Array(d.n * POSE);
    this.ground = this.w.createCollider(R.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0).setFriction(0.8));
    this.byHandle.set(this.ground.handle, -1);

    const cells = Array.from({ length: d.n }, (_, i) => i), bonds = Array.from({ length: d.bonds.count }, (_, i) => i);
    this.fixed = this.makeBody(this.w.createRigidBody(R.RigidBodyDesc.fixed()), cells, bonds, true);
    this.bodies.add(this.fixed);
    for (const c of cells) this.addCollider(c, this.fixed);
    for (const c of cells) this.lat.f[c * 6 + 1] = -G * d.mass[c]!;
    this.lat.precondition(cells, 0);
    this.lat.solve(cells, bonds, 0, 4000, 1e-5);
    this.lat.check(cells, bonds, 0, false);
    this.x0 = this.lat.x.slice();
    this.lat.precondition(cells, 1 / (H * H));
    this.fixed.awake = false;
    this.initBall();
    // One empty step builds the ray-cast structures, so tools can aim straight away.
    this.w.step();
    this.writePoses(true);
  }

  dispose() { this.q.free(); this.w.free(); }

  // ---------------------------------------------------------------- bodies

  private makeBody(rb: RAPIER.RigidBody, cells: number[], bonds: number[], anchored: boolean): Body {
    const { mass, c, inertia } = this.d;
    let M = 0;
    const com: V3 = [0, 0, 0];
    for (const i of cells) { M += mass[i]!; for (let k = 0; k < 3; k++) com[k]! += mass[i]! * c[i * 3 + k]!; }
    for (let k = 0; k < 3; k++) com[k]! /= M;
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (const i of cells) {
      const m = mass[i]!, x = c[i * 3]! - com[0], y = c[i * 3 + 1]! - com[1], z = c[i * 3 + 2]! - com[2];
      xx += m * (y * y + z * z) + inertia[i * 3]!; yy += m * (x * x + z * z) + inertia[i * 3 + 1]!; zz += m * (x * x + y * y) + inertia[i * 3 + 2]!;
      xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;
    }
    const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz);
    const I = new Float64Array([(yy * zz - yz * yz), (xz * yz - xy * zz), (xy * yz - xz * yy), (xz * yz - xy * zz), (xx * zz - xz * xz), (xy * xz - xx * yz), (xy * yz - xz * yy), (xy * xz - xx * yz), (xx * yy - xy * xy)]);
    for (let i = 0; i < 9; i++) I[i]! /= det;
    const b: Body = { rb, cells, bonds, anchored, mass: M, com, iinv: I, pv: [0, 0, 0], pw: [0, 0, 0], pcom: [...com], awake: true, quiet: 0 };
    for (const i of cells) this.bodyOf[i] = b;
    return b;
  }

  private addCollider(c: number, b: Body) {
    const { R, d } = this, src = d.colliders[c]!, m = MATS[d.mat[c]!]!;
    let desc: RAPIER.ColliderDesc | null;
    if ('box' in src) desc = R.ColliderDesc.cuboid(src.box.h[0], src.box.h[1], src.box.h[2]).setTranslation(...src.box.c);
    else {
      // Shrink hulls a touch so fresh cracks do not start out wedged together.
      const p = new Float32Array(src.hull), s = 0.992;
      for (let i = 0; i < p.length; i++) { const o = d.c[c * 3 + (i % 3)]!; p[i] = o + (p[i]! - o) * s; }
      desc = R.ColliderDesc.convexHull(p);
    }
    desc ??= R.ColliderDesc.ball(0.1).setTranslation(d.c[c * 3]!, d.c[c * 3 + 1]!, d.c[c * 3 + 2]!);
    desc.setMass(d.mass[c]!).setFriction(m.friction).setRestitution(m.restitution)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(Math.max(600, d.mass[c]! * 25));
    const col = this.w.createCollider(desc, b.rb);
    this.cols[c] = col;
    this.byHandle.set(col.handle, c);
  }

  private dropCollider(c: number) {
    const col = this.cols[c];
    if (!col) return;
    this.byHandle.delete(col.handle);
    this.w.removeCollider(col, true);
    this.cols[c] = null;
  }

  private worldOf(b: Body, p: V3): V3 {
    const t = b.rb.translation(), q = b.rb.rotation(), r = rot(q, p);
    return [r[0] + t.x, r[1] + t.y, r[2] + t.z];
  }
  cellPos(c: number): V3 {
    const b = this.bodyOf[c], o: V3 = [this.d.c[c * 3]!, this.d.c[c * 3 + 1]!, this.d.c[c * 3 + 2]!];
    return b ? this.worldOf(b, o) : o;
  }

  private emit(type: number, p: V3, mat: number, amount: number, speed: number, cell: number) {
    if (this.events.length < 260 * EVN) this.events.push(type, p[0], p[1], p[2], mat, amount, speed, cell);
  }

  // ---------------------------------------------------------------- tools

  private initBall() {
    const { R } = this, r = this.wb.r;
    this.wb.pivot = [-7.5, Math.max(13, this.top + 5.5), 9.5];
    this.wb.len = this.wb.pivot[1] - 2.2;
    const [x, y, z] = this.wb.pivot;
    this.pivotRb = this.w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    const rb = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y - this.wb.len, z).setCcdEnabled(true).setAngularDamping(0.8).setLinearDamping(0.03).setCanSleep(false));
    const col = this.w.createCollider(R.ColliderDesc.ball(r).setDensity(7000).setFriction(0.4).setRestitution(0.05).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(4000), rb);
    this.byHandle.set(col.handle, -2);
    this.ball = { rb, r, mass: (4 / 3) * Math.PI * r ** 3 * 7000, pv: [0, 0, 0], pw: [0, 0, 0], age: 0 };
    this.hang();
  }
  private hang() {
    this.rope = this.w.createImpulseJoint(this.R.JointData.rope(this.wb.len, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), this.pivotRb, this.ball.rb, true);
  }
  /** True while the wrecking ball or anything it hit is still moving noticeably. */
  get lively() {
    if (this.wb.state === 'wind' || this.fixed.awake || this.fuse.length || this.kick.size) return true;
    for (const b of this.ballList()) { const v = b.rb.linvel(); if (!b.rb.isSleeping() && Math.hypot(v.x, v.y, v.z) > 0.04) return true; }
    for (const b of this.bodies) if (!b.anchored && !b.rb.isSleeping()) return true;
    return false;
  }
  ballPos(): V3 { const t = this.ball.rb.translation(); return [t.x, t.y, t.z]; }

  pick(o: V3, d: V3): { cell: number; p: V3; n: V3; dist: number } | null {
    const ray = new this.R.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] });
    const h = this.w.castRayAndGetNormal(ray, 200, true, undefined, undefined, undefined, this.ball.rb);
    if (!h) return null;
    const t = h.timeOfImpact, id = this.byHandle.get(h.collider.handle) ?? -1;
    return { cell: id, p: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], n: [h.normal.x, h.normal.y, h.normal.z], dist: t };
  }

  command(c: Command) {
    if (c.t === 'swing') {
      const hit = this.pick(c.o, c.d);
      const p: V3 = hit ? hit.p : [c.o[0] + c.d[0] * 20, 3, c.o[2] + c.d[2] * 20];
      this.swing(p, c.d, c.power);
    } else if (c.t === 'shoot') this.shoot(c.o, c.d);
    else if (c.t === 'charge') {
      const hit = this.pick(c.o, c.d);
      if (!hit || hit.cell < 0) return;
      const b = this.bodyOf[hit.cell]!, t = b.rb.translation(), q = b.rb.rotation(), iq = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
      this.charges.push({ cell: hit.cell, local: rot(iq, [hit.p[0] - t.x, hit.p[1] - t.y, hit.p[2] - t.z]), n: rot(iq, hit.n) });
      if (this.charges.length > 24) this.charges.shift();
    } else if (c.t === 'clearCharges') this.charges = [];
    else if (c.t === 'detonate') {
      this.charges.forEach((ch, i) => this.fuse.push({ at: this.time + 0.05 + i * 0.16, c: ch }));
    } else if (c.t === 'cut') {
      const hit = this.pick(c.o, c.d);
      if (hit && hit.cell >= 0) this.crush(hit.cell);
    } else if (c.t === 'quake') this.quakeLevel = c.level;
  }

  /** Winds the ball back on its cable and lets go so the lowest point of the arc passes through p. */
  swing(p: V3, dir: V3, power: number) {
    const l = Math.hypot(dir[0], dir[2]) || 1, d: V3 = [dir[0] / l, 0, dir[2] / l], r = this.wb.r;
    const py = Math.max(r + 0.12, p[1]);
    // The crane's jib stays at one height, so the cable length follows from where you aim.
    const len = Math.max(4, this.wb.pivot[1] - py);
    const pivot: V3 = [p[0] - d[0] * r * 0.9, py + len, p[2] - d[2] * r * 0.9];
    // Real wrecking balls arrive at 5 to 12 m/s. Pick the wind-back angle that gives that at the bottom of the arc.
    const v = 4 + power * 8.5, a = Math.acos(Math.max(0.12, 1 - (v * v) / (2 * G * len)));
    const start: V3 = [pivot[0] - d[0] * Math.sin(a) * len, pivot[1] - Math.cos(a) * len, pivot[2] - d[2] * Math.sin(a) * len];
    if (this.rope) { this.w.removeImpulseJoint(this.rope, false); this.rope = null; }
    const b = this.ballPos();
    const far = Math.hypot(b[0] - start[0], b[1] - start[1], b[2] - start[2]);
    this.wind = { t: 0, dur: Math.min(1.5, 0.55 + far * 0.045), p0: [...this.wb.pivot], p1: pivot, b0: b, b1: start };
    this.wb.state = 'wind';
    this.wb.len = len;
    this.ball.rb.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
    this.ball.rb.collider(0).setCollisionGroups(0);
  }

  private stepBall() {
    const wb = this.wb;
    if (wb.state !== 'wind') return;
    const w = this.wind;
    w.t += H;
    const u = Math.min(1, w.t / w.dur), s = u * u * (3 - 2 * u);
    for (let i = 0; i < 3; i++) wb.pivot[i] = lerp(w.p0[i]!, w.p1[i]!, s);
    const [px, py, pz] = wb.pivot;
    this.pivotRb.setNextKinematicTranslation({ x: px, y: py, z: pz });
    this.ball.rb.setNextKinematicTranslation({ x: lerp(w.b0[0], w.b1[0], s), y: lerp(w.b0[1], w.b1[1], s) + Math.sin(u * Math.PI) * 1.2, z: lerp(w.b0[2], w.b1[2], s) });
    if (u < 1) return;
    wb.state = 'free';
    const rb = this.ball.rb;
    rb.setBodyType(this.R.RigidBodyType.Dynamic, true);
    rb.setTranslation({ x: w.b1[0], y: w.b1[1], z: w.b1[2] }, true);
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    rb.collider(0).setCollisionGroups(0xffffffff);
    this.pivotRb.setTranslation({ x: px, y: py, z: pz }, true);
    this.hang();
  }

  shoot(o: V3, d: V3) {
    const { R } = this, r = 0.2, v = 52;
    const rb = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o[0] + d[0], o[1] + d[1] - 0.4, o[2] + d[2]).setLinvel(d[0] * v, d[1] * v + 1.2, d[2] * v).setCcdEnabled(true));
    const col = this.w.createCollider(R.ColliderDesc.ball(r).setDensity(7000).setFriction(0.5).setRestitution(0.2).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(2000), rb);
    this.balls.push({ rb, r, mass: (4 / 3) * Math.PI * r ** 3 * 7000, pv: [0, 0, 0], pw: [0, 0, 0], age: 0 });
    if (this.balls.length > MAX_BALLS - 1) { const b = this.balls.shift()!; this.byHandle.delete(b.rb.collider(0).handle); this.w.removeRigidBody(b.rb); }
    this.reindexBalls();
    void col;
  }
  private reindexBalls() { this.balls.forEach((b, i) => this.byHandle.set(b.rb.collider(0).handle, -3 - i)); }
  ballList(): Ball[] { return [this.ball, ...this.balls]; }

  chargePos(ch: Charge): { p: V3; n: V3 } | null {
    const b = this.bodyOf[ch.cell];
    return b ? { p: this.worldOf(b, ch.local), n: rot(b.rb.rotation(), ch.n) } : null;
  }

  /** Removes one piece entirely (cut out, or pulverised). */
  crush(c: number) {
    const b = this.bodyOf[c];
    if (!b) return;
    this.emit(Ev.Crush, this.cellPos(c), this.d.mat[c]!, this.d.mass[c]!, 2, c);
    for (const i of this.lat.adj[c]!) if (this.lat.alive[i]) { const was = this.lat.alive[i] === 1; this.lat.crack(i, true); if (was) this.markBond(i, 0); }
    this.dropCollider(c);
    this.flags[c]! |= F_GONE;
    this.bodyOf[c] = null;
    b.cells = b.cells.filter((k) => k !== c);
    if (!b.cells.length) { if (!b.anchored) this.w.removeRigidBody(b.rb); this.bodies.delete(b); return; }
    this.split(b, new Map(), new Set(), []);
    b.awake = true; b.quiet = 0;
    this.dirty = true;
  }

  private markBond(i: number, speed: number) {
    const { bonds, mat } = this.d, a = bonds.a[i]!, b = bonds.b[i]!, o = i * 24;
    this.broken++;
    this.flags[a]! |= F_BROKEN;
    if (b >= 0) this.flags[b]! |= F_BROKEN;
    for (const c of [a, b]) if (c >= 0 && mat[c] === Mat.Glass) this.shatter(c);
    const body = this.bodyOf[a];
    if (body) this.emit(Ev.Break, this.worldOf(body, [bonds.f[o]!, bonds.f[o + 1]!, bonds.f[o + 2]!]), Math.min(mat[a]!, b >= 0 ? mat[b]! : 9), bonds.f[o + 12]!, speed, a);
  }

  private shatter(c: number) {
    if (this.flags[c]! & F_GLASSLESS) return;
    this.flags[c]! |= F_GLASSLESS;
    this.cols[c]?.setEnabled(false);
    this.dirty = true;
    this.emit(Ev.Glass, this.cellPos(c), Mat.Glass, this.d.mass[c]!, 1, c);
  }

  private explode(ch: Charge) {
    const b = this.bodyOf[ch.cell];
    if (!b) return;
    const p = this.worldOf(b, ch.local);
    this.emit(Ev.Blast, p, this.d.mat[ch.cell]!, 1, 0, ch.cell);
    const RAD = 4.2;
    // A cutting charge pulverises what it is strapped to; everything further out is cracked and shoved.
    const near: { c: number; D: number }[] = [];
    for (let c = 0; c < this.d.n; c++) if (this.bodyOf[c]) { const q = this.cellPos(c), D = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (c === ch.cell || D < 0.62) near.push({ c, D: c === ch.cell ? 0 : D }); }
    near.sort((a, k) => a.D - k.D);
    for (const { c } of near.slice(0, 4)) this.crush(c);
    const touched = new Set<Body>();
    for (let c = 0; c < this.d.n; c++) {
      const cb = this.bodyOf[c];
      if (!cb) continue;
      const q = this.cellPos(c), dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], D = Math.hypot(dx, dy, dz);
      if (this.d.mat[c] === Mat.Glass && D < 13) this.shatter(c);
      if (D > RAD) continue;
      const J = Math.min(5200 / (0.35 + D * D), this.d.mass[c]! * 16) * (1 - D / RAD), inv = 1 / Math.max(D, 0.15);
      const k = this.kick.get(c) ?? [0, 0, 0];
      this.kick.set(c, [k[0] + dx * inv * J, k[1] + (dy * inv + 0.15) * J, k[2] + dz * inv * J]);
      touched.add(cb);
      const f = this.d.bonds.f;
      const qrot = cb.rb.rotation(), t = cb.rb.translation(), lp = rot({ x: -qrot.x, y: -qrot.y, z: -qrot.z, w: qrot.w }, [p[0] - t.x, p[1] - t.y, p[2] - t.z]);
      for (const i of this.lat.adj[c]!) {
        if (this.lat.alive[i] !== 1) continue;
        const e = Math.hypot(f[i * 24]! - lp[0], f[i * 24 + 1]! - lp[1], f[i * 24 + 2]! - lp[2]);
        if (e < 1.05) this.lat.damage[i] = 2; else if (e < 2.3) this.lat.damage[i]! += 0.7 * (1 - (e - 1.05) / 1.25);
      }
    }
    for (const x of touched) {
      const dead = x.bonds.filter((i) => this.lat.alive[i] === 1 && this.lat.damage[i]! >= 1);
      for (const i of dead) { this.lat.crack(i, this.lat.damage[i]! >= 2); this.markBond(i, 6); }
      if (dead.length) this.split(x, new Map(), new Set(), dead);
    }
    for (const b2 of this.ballList()) {
      const t = b2.rb.translation(), dx = t.x - p[0], dy = t.y - p[1], dz = t.z - p[2], D = Math.hypot(dx, dy, dz);
      if (D < RAD * 1.4 && b2.rb.isDynamic()) { const J = Math.min(9000 / (0.4 + D * D), b2.mass * 20); b2.rb.applyImpulse({ x: (dx / D) * J, y: (dy / D) * J, z: (dz / D) * J }, true); }
    }
  }

  // ---------------------------------------------------------------- stepping

  step() {
    this.time += H;
    this.stepBall();
    // Earthquake: in the shaking frame of the ground, every mass feels the opposite acceleration.
    this.quake += (this.quakeLevel - this.quake) * 0.05;
    if (this.quake < 0.003) this.quake = 0;
    const g: V3 = [0, -G, 0];
    this.groundShift = [0, 0, 0];
    if (this.quake > 0) {
      this.quakeT += H;
      const t = this.quakeT, A = this.quake * 7.5;
      const waves: [number, number, number, number][] = [[1.1, 0.55, 0.2, 0], [1.9, 0.5, -0.45, 1.3], [2.8, -0.4, 0.5, 2.1], [4.3, 0.3, 0.35, 0.4], [6.7, -0.22, 0.2, 5]];
      for (const [hz, ax, az, ph] of waves) {
        const w = hz * Math.PI * 2, s = Math.sin(w * t + ph) * A;
        g[0] -= ax * s; g[2] -= az * s; g[1] -= 0.25 * ax * Math.sin(w * 1.7 * t + ph) * A;
        this.groundShift[0] -= (ax * s) / (w * w); this.groundShift[2] -= (az * s) / (w * w);
      }
      if (Math.floor(t * 60) % 10 === 0) for (const b of this.bodies) if (!b.anchored) b.rb.wakeUp();
      this.fixed.awake = true; this.fixed.quiet = 0;
    }
    this.w.gravity = { x: g[0], y: g[1], z: g[2] };

    while (this.fuse.length && this.fuse[0]!.at <= this.time) {
      const { c } = this.fuse.shift()!;
      this.charges = this.charges.filter((k) => k !== c);
      this.explode(c);
    }
    for (const [c, J] of this.kick) {
      const b = this.bodyOf[c];
      if (b && !b.anchored) {
        const p = this.cellPos(c), s = Math.min(1, 26 / (Math.hypot(...J) / b.mass + 1e-9));
        b.rb.applyImpulseAtPoint({ x: J[0] * s, y: J[1] * s, z: J[2] * s }, { x: p[0], y: p[1], z: p[2] }, true);
        this.kick.delete(c);
      }
    }

    for (const b of this.bodies) if (!b.anchored && !b.rb.isSleeping()) {
      const v = b.rb.linvel(), w = b.rb.angvel();
      b.pv = [v.x, v.y, v.z]; b.pw = [w.x, w.y, w.z]; b.pcom = this.worldOf(b, b.com);
    }
    for (const b of this.ballList()) { const v = b.rb.linvel(); b.pv = [v.x, v.y, v.z]; b.age += H; }

    this.w.step(this.q);

    const contacts = this.readContacts();
    this.structure(contacts, g);
    this.writePoses(false);
  }

  private other(id: number): Body | Ball | null { return id === -1 ? null : id === -2 ? this.ball : id < -2 ? (this.balls[-3 - id] ?? null) : this.bodyOf[id]!; }

  private velAt(o: Body | Ball | null, p: V3): V3 {
    if (!o) return [0, 0, 0];
    if ('cells' in o) {
      if (o.anchored) return [0, 0, 0];
      const r: V3 = [p[0] - o.pcom[0], p[1] - o.pcom[1], p[2] - o.pcom[2]], w = o.pw;
      return [o.pv[0] + w[1] * r[2] - w[2] * r[1], o.pv[1] + w[2] * r[0] - w[0] * r[2], o.pv[2] + w[0] * r[1] - w[1] * r[0]];
    }
    return o.pv;
  }

  private readContacts(): Contact[] {
    const out: Contact[] = [];
    this.q.drainContactForceEvents((e) => {
      const a = this.byHandle.get(e.collider1()), b = this.byHandle.get(e.collider2());
      if (a === undefined || b === undefined) return;
      const f = e.totalForce();
      // The force points from collider 1 to collider 2, so it pushes collider 2.
      const F = Math.hypot(f.x, f.y, f.z);
      const p = a >= 0 ? this.cellPos(a) : b >= 0 ? this.cellPos(b) : null;
      if (!p) {
        const k = this.other(a < -1 ? a : b) as Ball | null;
        if (k) { const v = Math.hypot(...k.pv); if (v > 2) { const t = k.rb.translation(); this.emit(Ev.Clang, [t.x, t.y - k.r, t.z], -1, F * H, v, -1); } }
        return;
      }
      const A = this.other(a), B = this.other(b), va = this.velAt(A, p), vb = this.velAt(B, p);
      const speed = Math.abs((vb[0] - va[0]) * f.x + (vb[1] - va[1]) * f.y + (vb[2] - va[2]) * f.z) / (F || 1);
      if (a >= 0) out.push({ cell: a, other: B, fx: -f.x, fy: -f.y, fz: -f.z, speed });
      if (b >= 0) out.push({ cell: b, other: A, fx: f.x, fy: f.y, fz: f.z, speed });
      const J = F * H;
      if (speed > 1.2 && J * speed > 120) {
        const c = a >= 0 ? a : b;
        this.emit(a < -1 || b < -1 ? Ev.Clang : Ev.Impact, p, this.d.mat[c]!, J, speed, c);
      }
    });
    return out;
  }

  /** Feeds loads into the lattice, breaks what is overloaded and splits bodies. */
  private structure(contacts: Contact[], g: V3) {
    const { lat, d } = this, per = new Map<Body, Contact[]>();
    for (const k of contacts) {
      if (d.mat[k.cell] === Mat.Glass && (k.speed > 0.8 || Math.hypot(k.fx, k.fy, k.fz) > 2500)) this.shatter(k.cell);
      const b = this.bodyOf[k.cell];
      if (!b) continue;
      const l = per.get(b);
      if (l) l.push(k); else per.set(b, [k]);
    }
    for (const c of this.kick.keys()) { const b = this.bodyOf[c]; if (b && !per.has(b)) per.set(b, []); }
    if (this.fixed.awake && !per.has(this.fixed) && this.bodies.has(this.fixed)) per.set(this.fixed, []);

    this.limitImpacts(contacts);
    const freed = new Map<number, { mass: number; cap: number; body: Body }>();
    const splitBodies = new Set<Body>();
    for (const [b, list] of per) {
      if (!b.bonds.length) continue;
      const { f } = lat;
      for (const c of b.cells) for (let i = 0; i < 6; i++) f[c * 6 + i] = 0;
      const q = b.rb.rotation(), iq = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
      let load = 0;
      for (const k of list) {
        const l = b.anchored ? ([k.fx, k.fy, k.fz] as V3) : rot(iq, [k.fx, k.fy, k.fz]), o = k.cell * 6;
        f[o]! += l[0]; f[o + 1]! += l[1]; f[o + 2]! += l[2];
        load += Math.abs(l[0]) + Math.abs(l[1]) + Math.abs(l[2]);
      }
      const kicked: number[] = [];
      for (const [c, J] of this.kick) if (this.bodyOf[c] === b) {
        kicked.push(c);
        const l = b.anchored ? J : rot(iq, J), o = c * 6;
        for (let i = 0; i < 3; i++) f[o + i]! += l[i]! / H;
        load += Math.abs(l[0]) / H;
        this.kick.delete(c);
      }
      for (const c of new Set([...list.map((k) => k.cell), ...kicked])) {
        const o = c * 6, F = Math.hypot(f[o]!, f[o + 1]!, f[o + 2]!), cap = 1.3 * lat.localCapacity(c, f[o]!, f[o + 1]!, f[o + 2]!);
        if (F > cap) for (let i = 0; i < 3; i++) f[o + i]! *= cap / F;
      }
      if (b.anchored) for (const c of b.cells) { const m = d.mass[c]!; f[c * 6]! += m * g[0]; f[c * 6 + 1]! += m * g[1]; f[c * 6 + 2]! += m * g[2]; }
      else {
        if (load < b.mass * 4 && b.quiet > 3) continue;
        b.quiet = load < b.mass * 4 ? b.quiet + 1 : 0;
        this.inertiaRelief(b, iq);
      }
      const mv = lat.solve(b.cells, b.bonds, H, b.cells.length > 60 ? 22 : 14, 1e-4);
      const dead = lat.check(b.cells, b.bonds, 1 / (H * H));
      if (!b.anchored) this.centre(b);
      if (b.anchored) {
        b.quiet = mv < 0.0015 && !list.length ? b.quiet + 1 : 0;
        if (b.quiet > 30) b.awake = false; else b.awake = true;
      }
      if (!dead.length) continue;
      b.awake = true; b.quiet = 0;
      const sp = list.reduce((m, k) => Math.max(m, k.speed), 0);
      for (const i of dead) this.markBond(i, sp);
      const touched = new Set(list.map((k) => k.cell));
      splitBodies.add(b);
      this.split(b, freed, touched, dead);
    }
    if (freed.size) this.passThrough(contacts, freed, splitBodies);
  }

  /**
   * Rapier treats the standing structure as immovable. A piece can only push back as hard as its bonds allow, so
   * whatever a contact force exceeds that by is handed back to the body that hit it. A crack opens in a few
   * milliseconds, not a whole time step, so only part of the resisting impulse counts.
   */
  private limitImpacts(contacts: Contact[]) {
    const back = new Map<Body | Ball, V3>();
    for (const k of contacts) {
      const b = this.bodyOf[k.cell], o = k.other;
      if (!b?.anchored || !o || k.speed < 0.6 || ('cells' in o && o.anchored)) continue;
      const F = Math.hypot(k.fx, k.fy, k.fz);
      const cap = this.d.mat[k.cell] === Mat.Glass ? 1500 : 1.3 * this.lat.localCapacity(k.cell, k.fx, k.fy, k.fz);
      if (F <= cap) continue;
      const s = ((1 - (0.3 * cap) / F) * H) / o.mass, v = back.get(o) ?? [0, 0, 0];
      back.set(o, [v[0] + k.fx * s, v[1] + k.fy * s, v[2] + k.fz * s]);
    }
    for (const [o, d] of back) {
      const v = o.rb.linvel(), l = Math.hypot(...d), n: V3 = [d[0] / l, d[1] / l, d[2] / l];
      // Never hand back more speed than the body arrived with.
      const now = v.x * n[0] + v.y * n[1] + v.z * n[2], pre = o.pv[0] * n[0] + o.pv[1] * n[1] + o.pv[2] * n[2], a = Math.min(l, Math.max(0, pre - now));
      o.rb.setLinvel({ x: v.x + n[0] * a, y: v.y + n[1] * a, z: v.z + n[2] * a }, true);
    }
  }

  /** Loads on a free body balance out: subtract the rigid acceleration the contacts cause, add spin loads. */
  private inertiaRelief(b: Body, iq: Q) {
    const { f } = this.lat, { c, mass } = this.d;
    let fx = 0, fy = 0, fz = 0, tx = 0, ty = 0, tz = 0;
    for (const i of b.cells) {
      const o = i * 6, X = f[o]!, Y = f[o + 1]!, Z = f[o + 2]!;
      if (!X && !Y && !Z) continue;
      const rx = c[i * 3]! - b.com[0], ry = c[i * 3 + 1]! - b.com[1], rz = c[i * 3 + 2]! - b.com[2];
      fx += X; fy += Y; fz += Z;
      tx += ry * Z - rz * Y; ty += rz * X - rx * Z; tz += rx * Y - ry * X;
    }
    const I = b.iinv, ax = I[0]! * tx + I[1]! * ty + I[2]! * tz, ay = I[3]! * tx + I[4]! * ty + I[5]! * tz, az = I[6]! * tx + I[7]! * ty + I[8]! * tz;
    const w = rot(iq, b.pw);
    for (const i of b.cells) {
      const m = mass[i]!, o = i * 6, rx = c[i * 3]! - b.com[0], ry = c[i * 3 + 1]! - b.com[1], rz = c[i * 3 + 2]! - b.com[2];
      const wr = w[0] * rx + w[1] * ry + w[2] * rz, ww = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
      f[o]! -= m * (fx / b.mass + ay * rz - az * ry + w[0] * wr - rx * ww);
      f[o + 1]! -= m * (fy / b.mass + az * rx - ax * rz + w[1] * wr - ry * ww);
      f[o + 2]! -= m * (fz / b.mass + ax * ry - ay * rx + w[2] * wr - rz * ww);
      for (let k = 0; k < 3; k++) f[o + 3 + k]! -= this.d.inertia[i * 3 + k]! * (k === 0 ? ax : k === 1 ? ay : az);
    }
  }

  /**
   * Bending is measured relative to the rigid body, so a loose chunk's bending must have no net shift or spin of its
   * own. Without this the solver's rounding slowly carries the drawn pieces away from the simulated ones.
   */
  private centre(b: Body) {
    const { c, mass, inertia } = this.d, I = b.iinv;
    for (const a of [this.lat.x, this.lat.v]) {
      let mx = 0, my = 0, mz = 0, lx = 0, ly = 0, lz = 0;
      for (const i of b.cells) { const o = i * 6, m = mass[i]!; mx += m * a[o]!; my += m * a[o + 1]!; mz += m * a[o + 2]!; }
      mx /= b.mass; my /= b.mass; mz /= b.mass;
      for (const i of b.cells) {
        const o = i * 6, m = mass[i]!, rx = c[i * 3]! - b.com[0], ry = c[i * 3 + 1]! - b.com[1], rz = c[i * 3 + 2]! - b.com[2], x = a[o]! - mx, y = a[o + 1]! - my, z = a[o + 2]! - mz;
        lx += m * (ry * z - rz * y) + inertia[i * 3]! * a[o + 3]!; ly += m * (rz * x - rx * z) + inertia[i * 3 + 1]! * a[o + 4]!; lz += m * (rx * y - ry * x) + inertia[i * 3 + 2]! * a[o + 5]!;
      }
      const wx = I[0]! * lx + I[1]! * ly + I[2]! * lz, wy = I[3]! * lx + I[4]! * ly + I[5]! * lz, wz = I[6]! * lx + I[7]! * ly + I[8]! * lz;
      for (const i of b.cells) {
        const o = i * 6, rx = c[i * 3]! - b.com[0], ry = c[i * 3 + 1]! - b.com[1], rz = c[i * 3 + 2]! - b.com[2];
        a[o]! -= mx + wy * rz - wz * ry; a[o + 1]! -= my + wz * rx - wx * rz; a[o + 2]! -= mz + wx * ry - wy * rx;
        a[o + 3]! -= wx; a[o + 4]! -= wy; a[o + 5]! -= wz;
      }
    }
  }

  /** Splits a body into its connected groups after bonds broke. */
  private split(b: Body, freed: Map<number, { mass: number; cap: number; body: Body }>, touched: Set<number>, dead: number[]) {
    const { lat, d } = this, { a: ba, b: bb } = d.bonds;
    const comp = new Map<number, number>(), groups: number[][] = [], rooted: boolean[] = [];
    for (const s of b.cells) {
      if (comp.has(s)) continue;
      const id = groups.length, g: number[] = [s];
      let root = false;
      comp.set(s, id);
      for (let h = 0; h < g.length; h++) for (const i of lat.adj[g[h]!]!) {
        if (lat.alive[i] !== 1) continue;
        if (bb[i]! < 0) { root = true; continue; }
        const o = ba[i] === g[h] ? bb[i]! : ba[i]!;
        if (!comp.has(o)) { comp.set(o, id); g.push(o); }
      }
      groups.push(g); rooted.push(root);
    }
    // A crack between two separate bodies is Rapier's business from here on.
    const cutOff = new Set<number>();
    for (const c of b.cells) for (const i of lat.adj[c]!) if (lat.alive[i] === 2 && (bb[i]! < 0 ? !(b.anchored && rooted[comp.get(c)!]) : comp.get(ba[i]!) !== comp.get(bb[i]!) && !(b.anchored && rooted[comp.get(ba[i]!) ?? -1] && rooted[comp.get(bb[i]!) ?? -1]))) { lat.crack(i, true); cutOff.add(ba[i]!); if (bb[i]! >= 0) cutOff.add(bb[i]!); }
    // Force each group could still receive through the bonds that just failed.
    const cap = new Float64Array(groups.length);
    for (const i of dead) { const k = lat.capacity(i); cap[comp.get(ba[i]!) ?? 0]! += k; if (bb[i]! >= 0) cap[comp.get(bb[i]!) ?? 0]! += k; }

    let keep = -1;
    if (b.anchored) keep = -2; else groups.forEach((g, i) => { if (keep < 0 || g.length > groups[keep]!.length) keep = i; });
    const stay = b.anchored ? groups.filter((_, i) => rooted[i]).flat() : groups[keep]!;
    const leave = groups.map((g, i) => ({ g, i })).filter(({ i }) => (b.anchored ? !rooted[i] : i !== keep));

    const t = b.rb.translation(), q = b.rb.rotation(), lv = b.rb.linvel(), av = b.rb.angvel(), post = this.worldOf(b, b.com);
    const oldV: V3 = [lv.x, lv.y, lv.z], oldW: V3 = [av.x, av.y, av.z];
    const field = (v: V3, w: V3, o: V3, p: V3): V3 => { const r = [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; return [v[0] + w[1] * r[2]! - w[2] * r[1]!, v[1] + w[2] * r[0]! - w[0] * r[2]!, v[2] + w[0] * r[1]! - w[1] * r[0]!]; };
    const settle = (nb: Body, gi: number) => {
      const p = this.worldOf(nb, nb.com);
      const v1 = field(oldV, oldW, post, p), v0 = field(b.pv, b.pw, post, p);
      v0[1] -= G * H;
      let a = 1;
      if (!nb.cells.some((c) => touched.has(c))) { const D = Math.hypot(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]) * nb.mass; a = D > 1e-6 ? Math.min(1, (cap[gi]! * H) / D) : 1; }
      nb.rb.setLinvel({ x: lerp(v0[0], v1[0], a), y: lerp(v0[1], v1[1], a), z: lerp(v0[2], v1[2], a) }, true);
      nb.rb.setAngvel({ x: lerp(b.pw[0], oldW[0], a), y: lerp(b.pw[1], oldW[1], a), z: lerp(b.pw[2], oldW[2], a) }, true);
    };

    const bondsOf = (cells: number[]) => { const s = new Set<number>(); for (const c of cells) for (const i of lat.adj[c]!) if (lat.alive[i]) s.add(i); return [...s]; };
    const fresh: { nb: Body; i: number }[] = [];
    for (const { g, i } of leave) {
      const rb = this.w.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(t.x, t.y, t.z).setRotation(q).setLinearDamping(0.02).setAngularDamping(0.08));
      let vx = 0, vy = 0, vz = 0;
      for (const c of g) { const m = d.mass[c]!; vx += m * lat.v[c * 6]!; vy += m * lat.v[c * 6 + 1]!; vz += m * lat.v[c * 6 + 2]!; }
      for (const c of g) { this.dropCollider(c); }
      const nb = this.makeBody(rb, g, bondsOf(g), false);
      nb.pv = b.pv; nb.pw = b.pw; nb.pcom = this.worldOf(nb, nb.com);
      for (const c of g) {
        this.addCollider(c, nb);
        if (g.length === 1) this.flags[c]! |= F_BROKEN;
      }
      for (const c of g) for (let k = 0; k < 6; k++) { if (b.anchored) lat.x[c * 6 + k]! -= this.x0[c * 6 + k]!; this.x0[c * 6 + k] = 0; lat.v[c * 6 + k]! *= g.length > 1 ? 0.5 : 0; }
      if (g.length === 1) lat.x.fill(0, g[0]! * 6, g[0]! * 6 + 6);
      lat.precondition(g, 1 / (H * H));
      this.bodies.add(nb);
      fresh.push({ nb, i });
      if (b.anchored) {
        const m = nb.mass, s = Math.min(1, 1.5 / (Math.hypot(vx, vy, vz) / m + 1e-9));
        rb.setLinvel({ x: (vx / m) * s, y: (vy / m) * s, z: (vz / m) * s }, true);
      }
      for (const c of g) if (touched.has(c)) freed.set(c, { mass: nb.mass, cap: cap[i]!, body: nb });
    }
    if (!b.anchored) for (const { nb, i } of fresh) settle(nb, i);

    const alive = stay.length > 0;
    if (alive) {
      const nb = this.makeBody(b.rb, stay, bondsOf(stay), b.anchored);
      Object.assign(b, { cells: nb.cells, bonds: nb.bonds, mass: nb.mass, com: nb.com, iinv: nb.iinv });
      for (const c of stay) this.bodyOf[c] = b;
      const changed = new Set<number>(cutOff);
      for (const i of dead) { if (comp.has(ba[i]!)) changed.add(ba[i]!); if (bb[i]! >= 0) changed.add(bb[i]!); }
      lat.precondition(dead.length ? [...changed].filter((c) => this.bodyOf[c] === b) : stay, 1 / (H * H));
      if (!b.anchored) { b.rb.recomputeMassPropertiesFromColliders(); settle(b, keep); }
    } else {
      this.bodies.delete(b);
      if (!b.anchored) this.w.removeRigidBody(b.rb);
    }
    this.dirty = true;
  }

  /**
   * Rapier stops a body dead against a structure that then breaks. Give back the momentum the broken bonds could
   * not absorb: body and freed pieces carry on together (a plastic collision, minus what the bonds took).
   */
  private passThrough(contacts: Contact[], freed: Map<number, { mass: number; cap: number; body: Body }>, skip: Set<Body>) {
    const hits = new Map<Body | Ball, { fx: number; fy: number; fz: number; all: number; part: number; bodies: Set<Body>; cap: number }>();
    for (const k of contacts) {
      const o = k.other;
      if (!o || ('cells' in o && (o.anchored || skip.has(o) || !this.bodies.has(o)))) continue;
      const F = Math.hypot(k.fx, k.fy, k.fz);
      let h = hits.get(o);
      if (!h) hits.set(o, (h = { fx: 0, fy: 0, fz: 0, all: 0, part: 0, bodies: new Set(), cap: 0 }));
      h.all += F;
      const fr = freed.get(k.cell);
      if (!fr) continue;
      h.part += F; h.fx += k.fx; h.fy += k.fy; h.fz += k.fz;
      if (!h.bodies.has(fr.body)) { h.bodies.add(fr.body); h.cap += fr.cap; }
    }
    for (const [o, h] of hits) {
      if (!h.part) continue;
      const l = Math.hypot(h.fx, h.fy, h.fz) || 1, n: V3 = [h.fx / l, h.fy / l, h.fz / l];
      const vn = o.pv[0] * n[0] + o.pv[1] * n[1] + o.pv[2] * n[2];
      if (vn <= 0.2) continue;
      let ms = 0;
      for (const b of h.bodies) ms += b.mass;
      const vc = Math.max(0, (o.mass * vn - h.cap * H * 0.15) / (o.mass + ms));
      if (vc <= 0) continue;
      const share = h.part / h.all, v = o.rb.linvel(), now = v.x * n[0] + v.y * n[1] + v.z * n[2], add = Math.max(0, vc - now) * share;
      o.rb.setLinvel({ x: v.x + n[0] * add, y: v.y + n[1] * add, z: v.z + n[2] * add }, true);
      if ('cells' in o) { const w = o.rb.angvel(), a = (vc / vn) * share; o.rb.setAngvel({ x: lerp(w.x, o.pw[0], a), y: lerp(w.y, o.pw[1], a), z: lerp(w.z, o.pw[2], a) }, true); }
      for (const b of h.bodies) {
        if (!this.bodies.has(b) || b.mass > o.mass * 6) continue;
        const u = b.rb.linvel(), un = u.x * n[0] + u.y * n[1] + u.z * n[2], k = Math.max(0, vc - un), j = 0.08 * vc;
        const r = () => (this.rand() - 0.5) * j;
        b.rb.setLinvel({ x: u.x + n[0] * k + r(), y: u.y + n[1] * k + r(), z: u.z + n[2] * k + r() }, true);
      }
    }
  }

  // ---------------------------------------------------------------- output

  private writePoses(all: boolean) {
    const { pose, lat, d, x0 } = this;
    for (const b of this.bodies) {
      const still = b.anchored ? !b.awake : b.rb.isSleeping();
      if (still && !all && !this.dirty) continue;
      const t = b.rb.translation(), q = b.rb.rotation(), many = b.cells.length > 1, x = lat.x;
      if (!b.anchored && b.quiet > 3) for (const c of b.cells) for (let i = 0; i < 6; i++) x[c * 6 + i]! *= 0.9;
      for (const c of b.cells) {
        const o = c * POSE, e = c * 6;
        let qx = q.x, qy = q.y, qz = q.z, qw = q.w, px = t.x, py = t.y, pz = t.z;
        if (many) {
          // Elastic bending: rotate by the small angle about the piece's own centre, then shift.
          const cx = d.c[c * 3]!, cy = d.c[c * 3 + 1]!, cz = d.c[c * 3 + 2]!;
          const hx = (x[e + 3]! - x0[e + 3]!) / 2, hy = (x[e + 4]! - x0[e + 4]!) / 2, hz = (x[e + 5]! - x0[e + 5]!) / 2;
          const dx = x[e]! - x0[e]!, dy = x[e + 1]! - x0[e + 1]!, dz = x[e + 2]! - x0[e + 2]!, lim = b.anchored ? 1 : Math.min(1, 0.16 / (Math.hypot(dx, dy, dz) + 1e-9));
          const a: V3 = rot(q, [cx + dx * lim, cy + dy * lim, cz + dz * lim]);
          const ix = qx + qw * hx + qy * hz - qz * hy, iy = qy + qw * hy + qz * hx - qx * hz, iz = qz + qw * hz + qx * hy - qy * hx, iw = qw - qx * hx - qy * hy - qz * hz;
          const l = 1 / Math.hypot(ix, iy, iz, iw);
          qx = ix * l; qy = iy * l; qz = iz * l; qw = iw * l;
          const r = rot({ x: qx, y: qy, z: qz, w: qw }, [cx, cy, cz]);
          px += a[0] - r[0]; py += a[1] - r[1]; pz += a[2] - r[2];
        }
        pose[o] = px; pose[o + 1] = py; pose[o + 2] = pz;
        pose[o + 3] = b.bonds.length ? Math.min(1.5, lat.ratio[c]!) : -1;
        pose[o + 4] = qx; pose[o + 5] = qy; pose[o + 6] = qz; pose[o + 7] = qw;
      }
    }
    this.dirty = false;
  }

  stats() {
    let moving = 0;
    for (const b of this.bodies) if (!b.anchored && !b.rb.isSleeping()) moving++;
    let up = 0;
    // Standing means still about where it was built, whether or not cracks run through it.
    for (let c = 0; c < this.d.n; c++) {
      const b = this.bodyOf[c];
      if (!b) continue;
      const p = b.anchored ? null : this.cellPos(c), o = this.d.c;
      if (!p || Math.hypot(p[0] - o[c * 3]!, p[1] - o[c * 3 + 1]!, p[2] - o[c * 3 + 2]!) < 0.7) up += this.d.mass[c]!;
    }
    return { moving, bodies: this.bodies.size, standing: up };
  }
}

type Q = { x: number; y: number; z: number; w: number };
export function rot(q: Q, v: V3): V3 {
  const x = 2 * (q.y * v[2] - q.z * v[1]), y = 2 * (q.z * v[0] - q.x * v[2]), z = 2 * (q.x * v[1] - q.y * v[0]);
  return [v[0] + q.w * x + q.y * z - q.z * y, v[1] + q.w * y + q.z * x - q.x * z, v[2] + q.w * z + q.x * y - q.y * x];
}
