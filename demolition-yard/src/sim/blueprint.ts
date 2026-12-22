/**
 * Turns building parts (slabs, columns, brick walls, struts, chimney rings) into loose pieces plus the bonds
 * that hold them together. Everything is in the "rest" frame: metres, y up, ground at y = 0.
 */
import { add, box, cross, dot, faceOverlap, hexa, len, mapPoly, massProps, mul, norm, rng, sub, voronoi, basis } from './geom';
import type { Face, Overlap, Poly, V3 } from './geom';
import { JOINTS, MATS, Mat, jointBetween, within } from './materials';
import type { JointName } from './materials';

export type Collider = { box: { c: V3; h: V3; q: [number, number, number, number] } } | { hull: number[] };

export interface Member {
  id: number;
  mat: Mat;
  /** Local frame: origin and axes. */
  o: V3; ax: [V3, V3, V3];
  h: V3;
  /** Local axis the material runs along (wood grain, steel section, column height). */
  grain: 0 | 1 | 2;
  /** Share of the bounding box that is really material (steel sections, hollow parts). */
  fill: number;
  look: 'solid' | 'ibeam' | 'bricks' | 'wedge' | 'window' | 'plank';
  tint: number;
}

export type Visual =
  | { k: 'poly'; local: Poly }
  | { k: 'bricks'; ax: 0 | 2; a0: number; a1: number; y0: number; rows: number; at: number; t: number; u0: number; sl: boolean; sr: boolean }
  | { k: 'wedge'; r0: number; r1: number; t0: number; t1: number; a0: number; a1: number; y0: number; y1: number; o: V3; rows: number; smooth: boolean }
  | { k: 'window'; ax: 0 | 2; c: V3; w: number; h: number; mull: number };

export interface Cell { id: number; m: Member; poly: Poly; col: Collider; c: V3; mass: number; inertia: V3; vol: number; lo: V3; hi: V3; vis: Visual }
export interface Bond { a: number; b: number; o: Overlap; L: number; joint: JointName; fill: number }

export interface Blueprint { name: string; cells: Cell[]; bonds: Bond[]; height: number; radius: number }

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
export const BRICK_L = 0.225, BRICK_H = 0.075;

export interface Opening { a0: number; a1: number; y0: number; y1: number; glass?: boolean }

export class Builder {
  cells: Cell[] = [];
  bonds: Bond[] = [];
  private manual: Bond[] = [];
  private members = 0;
  rand: () => number;
  constructor(readonly name: string, seed = 1) { this.rand = rng(seed); }

  private newMember(p: Partial<Member> & { mat: Mat; o: V3; h: V3 }): Member {
    return { id: this.members++, ax: [X, Y, Z], grain: 1, fill: 1, look: 'solid', tint: this.rand(), ...p };
  }

  private cell(m: Member, poly: Poly, vis: Visual, col?: Collider): Cell {
    const mp = massProps(poly);
    const mass = mp.volume * MATS[m.mat]!.density * m.fill;
    const [x, y, z] = sub(mp.hi, mp.lo);
    const c: Cell = {
      id: this.cells.length, m, poly, vis, c: mp.c, lo: mp.lo, hi: mp.hi, vol: mp.volume, mass,
      inertia: [(mass * (y * y + z * z)) / 12, (mass * (x * x + z * z)) / 12, (mass * (x * x + y * y)) / 12],
      col: col ?? { hull: hullPoints(poly) },
    };
    this.cells.push(c);
    return c;
  }

  /** A solid block broken into irregular Voronoi pieces. `n` pieces along each local axis. */
  solid(mat: Mat, o: V3, h: V3, n: V3, opt: { jitter?: number; ax?: [V3, V3, V3]; grain?: 0 | 1 | 2; fill?: number; look?: Member['look']; tint?: number } = {}): Cell[] {
    const { jitter = 0.6, ax = [X, Y, Z], grain = 1, fill = 1, look = 'solid' } = opt;
    const m = this.newMember({ mat, o, h, ax, grain, fill, look, ...(opt.tint === undefined ? {} : { tint: opt.tint }) });
    const seeds: V3[] = [];
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      const s = [i, j, k].map((v, d) => {
        const w = (2 * h[d]!) / n[d]!;
        // Along an axis with one piece, a little sideways jitter still slants the cuts.
        const jit = n[d] === 1 ? w * 0.22 * (look === 'ibeam' ? 0 : jitter) : w * jitter;
        return -h[d]! + (v + 0.5) * w + (this.rand() - 0.5) * jit;
      }) as V3;
      seeds.push(s);
    }
    const local = voronoi(box([0, 0, 0], h), seeds);
    const toW = (p: V3): V3 => add(o, add(mul(ax[0], p[0]), add(mul(ax[1], p[1]), mul(ax[2], p[2]))));
    const rot = (p: V3): V3 => add(mul(ax[0], p[0]), add(mul(ax[1], p[1]), mul(ax[2], p[2])));
    return local.filter((p) => p.length >= 4).map((p) => this.cell(m, mapPoly(p, toW, rot), { k: 'poly', local: p }));
  }

  /** A strut between two points, cut into `n` pieces along its length. Returns them in order from p0 to p1. */
  strut(mat: Mat, p0: V3, p1: V3, w: number, d: number, n: number, opt: { trim?: number; look?: Member['look']; fill?: number; up?: V3; tint?: number } = {}): Cell[] {
    const dir = norm(sub(p1, p0)), trim = opt.trim ?? 0;
    const L = len(sub(p1, p0)) - 2 * trim;
    let side = cross(opt.up ?? (Math.abs(dir[1]) > 0.95 ? Z : Y), dir);
    side = norm(side);
    const up = cross(side, dir);
    const cells = this.solid(mat, mul(add(p0, p1), 0.5), [L / 2, d / 2, w / 2], [n, 1, 1], { ax: [dir, up, side], grain: 0, jitter: 0.35, ...opt });
    return cells.sort((a, b) => dot(sub(a.c, p0), dir) - dot(sub(b.c, p0), dir));
  }

  /** An explicit connection (bolted or nailed joint) for parts whose faces do not lie flat against each other. */
  joint(a: Cell, b: Cell, at: V3, area: number, depth: number, joint: JointName) {
    const n = norm(sub(b.c, a.c));
    const [t1, t2] = basis(n);
    const i = (area * depth * depth) / 12;
    this.manual.push({ a: a.id, b: b.id, joint, fill: 1, L: Math.max(0.2, len(sub(b.c, a.c))), o: { area, n, t1, t2, c: at, i1: i, i2: i, h1: depth / 2, h2: depth / 2 } });
  }

  /** Wall one brick thick, laid in running bond, with openings (concrete lintels, optional windows). */
  brickWall(o: { ax: 0 | 2; at: number; from: number; to: number; y0: number; rows: number; openings?: Opening[]; t?: number; flushA?: boolean; flushB?: boolean }) {
    const t = o.t ?? 0.1125, RH = BRICK_H * 4, W = BRICK_L * 3;
    const m = this.newMember({ mat: Mat.Brick, o: [0, 0, 0], h: [1, 1, 1], look: 'bricks' });
    const ops = o.openings ?? [];
    const place = (a: number, y: number): V3 => (o.ax === 0 ? [a, y, o.at] : [o.at, y, a]);
    const lintels = ops.map((q) => ({ a0: Math.max(o.from, q.a0 - BRICK_L), a1: Math.min(o.to, q.a1 + BRICK_L), y0: q.y1, y1: q.y1 + RH }));
    for (const l of lintels) {
      const w = (l.a1 - l.a0) / 2;
      this.solid(Mat.Concrete, place((l.a0 + l.a1) / 2, (l.y0 + l.y1) / 2), o.ax === 0 ? [w, RH / 2, t] : [t, RH / 2, w], o.ax === 0 ? [Math.max(2, Math.round(w * 2)), 1, 1] : [1, 1, Math.max(2, Math.round(w * 2))], { grain: o.ax });
    }
    for (let r = 0; r < o.rows; r++) {
      const y = o.y0 + r * RH;
      let free: [number, number][] = [[o.from, o.to]];
      for (const h of [...ops, ...lintels]) {
        if (h.y0 > y + 0.01 || h.y1 < y + RH - 0.01) continue;
        free = free.flatMap(([a, b]) => ([[a, Math.min(b, h.a0)], [Math.max(a, h.a1), b]] as [number, number][]).filter(([p, q]) => q - p > 0.05));
      }
      for (const [a, b] of free) {
        const cuts = [a];
        for (let u = o.from + BRICK_L * ((r * 2) % 3); u < b; u += W) if (u > a + 0.4 && u < b - 0.4) cuts.push(u);
        cuts.push(b);
        for (let i = 0; i + 1 < cuts.length; i++) {
          const a0 = cuts[i]!, a1 = cuts[i + 1]!, h: V3 = o.ax === 0 ? [(a1 - a0) / 2, RH / 2, t] : [t, RH / 2, (a1 - a0) / 2], c = place((a0 + a1) / 2, y + RH / 2);
          this.cell(m, box(c, h), { k: 'bricks', ax: o.ax, a0, a1, y0: y, rows: 4, at: o.at, t, u0: o.from, sl: i > 0, sr: i + 2 < cuts.length }, { box: { c, h, q: [0, 0, 0, 1] } });
        }
      }
    }
    for (const q of ops) if (q.glass) this.window(o.ax, place((q.a0 + q.a1) / 2, (q.y0 + q.y1) / 2), q.a1 - q.a0, q.y1 - q.y0);
  }

  /** A framed window. Physically a light plate; the glass shatters when hit or bent. */
  window(ax: 0 | 2, c: V3, w: number, h: number, mull = 2) {
    const m = this.newMember({ mat: Mat.Glass, o: c, h: [w / 2, h / 2, 0.03], look: 'window', fill: 0.3 });
    const hh: V3 = ax === 0 ? [w / 2, h / 2, 0.03] : [0.03, h / 2, w / 2];
    this.cell(m, box(c, hh), { k: 'window', ax, c, w, h, mull }, { box: { c, h: hh, q: [0, 0, 0, 1] } });
  }

  /** One course band of a round, tapering brick shaft. */
  ring(o: { c: V3; y0: number; y1: number; r0: number; r1: number; t0: number; t1: number; seg: number; off: number; mat?: Mat; rows?: number; skip?: (a: number) => boolean }) {
    const mat = o.mat ?? Mat.Brick;
    const m = this.newMember({ mat, o: o.c, h: [1, 1, 1], look: 'wedge' });
    for (let i = 0; i < o.seg; i++) {
      const a0 = ((i + o.off) / o.seg) * Math.PI * 2, a1 = ((i + 1 + o.off) / o.seg) * Math.PI * 2;
      if (o.skip?.((a0 + a1) / 2)) continue;
      const p = (r: number, a: number, y: number): V3 => [o.c[0] + r * Math.cos(a), y, o.c[2] - r * Math.sin(a)];
      const ri0 = o.r0 - o.t0, ri1 = o.r1 - o.t1;
      const poly = hexa([p(ri0, a0, o.y0), p(o.r0, a0, o.y0), p(o.r0, a1, o.y0), p(ri0, a1, o.y0), p(ri1, a0, o.y1), p(o.r1, a0, o.y1), p(o.r1, a1, o.y1), p(ri1, a1, o.y1)]);
      this.cell(m, poly, { k: 'wedge', r0: o.r0, r1: o.r1, t0: o.t0, t1: o.t1, a0, a1, y0: o.y0, y1: o.y1, o: o.c, rows: o.rows ?? Math.round((o.y1 - o.y0) / BRICK_H), smooth: mat !== Mat.Brick });
    }
  }

  /** Finds every pair of touching faces (and faces on the ground) and bonds them. */
  finish(): Blueprint {
    const S = 1.2, grid = new Map<string, number[]>();
    const G = 0.012;
    for (const c of this.cells)
      for (let x = Math.floor((c.lo[0] - G) / S); x <= Math.floor((c.hi[0] + G) / S); x++)
        for (let y = Math.floor((c.lo[1] - G) / S); y <= Math.floor((c.hi[1] + G) / S); y++)
          for (let z = Math.floor((c.lo[2] - G) / S); z <= Math.floor((c.hi[2] + G) / S); z++) {
            const k = `${x},${y},${z}`;
            const l = grid.get(k);
            if (l) l.push(c.id); else grid.set(k, [c.id]);
          }
    const seen = new Set<number>(), N = this.cells.length;
    const linked = new Set(this.manual.map((b) => Math.min(b.a, b.b) * N + Math.max(b.a, b.b)));
    for (const l of grid.values())
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
        const a = this.cells[Math.min(l[i]!, l[j]!)]!, b = this.cells[Math.max(l[i]!, l[j]!)]!, key = a.id * N + b.id;
        if (seen.has(key)) continue;
        seen.add(key);
        if (linked.has(key) || [0, 1, 2].some((k) => a.lo[k]! > b.hi[k]! + G || b.lo[k]! > a.hi[k]! + G)) continue;
        let best: Overlap | null = null;
        for (const f of a.poly) for (const g of b.poly) {
          const o = faceOverlap(f, g, G);
          if (o && o.area > (best?.area ?? 0.0008)) best = o;
        }
        if (!best) continue;
        const same = a.m === b.m;
        const fill = same ? a.m.fill : Math.min(1, Math.max(a.m.fill, b.m.fill));
        this.bonds.push({ a: a.id, b: b.id, o: best, L: span(a, b, best.n), joint: same ? within(a.m.mat) : jointBetween(a.m.mat, b.m.mat), fill });
      }
    const E = 200, ground: Face = { pts: [-E, 0, E, E, 0, E, E, 0, -E, -E, 0, -E], n: [0, 1, 0], tag: 0 };
    for (const c of this.cells) {
      if (c.lo[1] > 0.02) continue;
      for (const f of c.poly) {
        const o = faceOverlap(f, ground, 0.02);
        if (o) this.bonds.push({ a: c.id, b: -1, o, L: Math.max(0.15, c.c[1] * 2), joint: ([ 'rc', 'mortar', 'nailed', 'bolted', 'frame' ] as const)[c.m.mat], fill: c.m.fill });
      }
    }
    this.bonds.push(...this.manual);
    let height = 0, radius = 0;
    for (const c of this.cells) { height = Math.max(height, c.hi[1]); radius = Math.max(radius, Math.hypot(c.c[0], c.c[2])); }
    return { name: this.name, cells: this.cells, bonds: this.bonds, height, radius };
  }
}

const span = (a: Cell, b: Cell, n: V3) => Math.max(0.12, Math.abs(dot(sub(b.c, a.c), n)));

function hullPoints(poly: Poly): number[] {
  const seen = new Set<string>(), out: number[] = [];
  for (const f of poly) for (let i = 0; i < f.pts.length; i += 3) {
    const k = `${f.pts[i]!.toFixed(4)},${f.pts[i + 1]!.toFixed(4)},${f.pts[i + 2]!.toFixed(4)}`;
    if (!seen.has(k)) { seen.add(k); out.push(f.pts[i]!, f.pts[i + 1]!, f.pts[i + 2]!); }
  }
  return out;
}

/** What the physics needs, as flat arrays that can be sent to the worker. */
export interface SimData {
  n: number;
  mat: Uint8Array; mass: Float64Array; c: Float64Array; inertia: Float64Array;
  colliders: Collider[];
  height: number;
  bonds: { count: number; a: Int32Array; b: Int32Array; f: Float64Array };
}
export const BF = 24;

export function toSimData(bp: Blueprint): SimData {
  const n = bp.cells.length, B = bp.bonds.length;
  const d: SimData = {
    n, height: bp.height, mat: new Uint8Array(n), mass: new Float64Array(n), c: new Float64Array(n * 3), inertia: new Float64Array(n * 3), colliders: bp.cells.map((c) => c.col),
    bonds: { count: B, a: new Int32Array(B), b: new Int32Array(B), f: new Float64Array(B * BF) },
  };
  bp.cells.forEach((c, i) => { d.mat[i] = c.m.mat; d.mass[i] = c.mass; d.c.set(c.c, i * 3); d.inertia.set(c.inertia, i * 3); });
  bp.bonds.forEach((b, i) => {
    const o = b.o, j = JOINTS[b.joint], A = o.area * b.fill, sec = b.fill < 1 ? Math.min(1, b.fill * 2) : 1;
    d.bonds.a[i] = b.a; d.bonds.b[i] = b.b;
    // centre, normal, tangent1, tangent2, area, i1, i2, h1, h2, length, E, ft, fs, fc, mu, brittle
    d.bonds.f.set([...o.c, ...o.n, ...o.t1, ...o.t2, A, Math.max(o.i1 * sec, 1e-9), Math.max(o.i2 * sec, 1e-9), o.h1, o.h2, b.L, j.E, j.ft, j.fs, j.fc, j.mu, j.brittle], i * BF);
  });
  return d;
}
