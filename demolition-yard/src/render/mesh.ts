/**
 * Builds one big mesh for a whole structure. Each vertex knows which piece it belongs to, and the shader moves
 * pieces by looking their pose up in a texture, so thousands of moving parts cost one draw call.
 *
 * Fracture faces are roughened with a noise field shared by both sides of every cut: pieces fit together
 * invisibly while whole and show jagged, matching breaks once they separate.
 */
import * as THREE from 'three';
import { BRICK_H, BRICK_L } from '../sim/blueprint';
import type { Blueprint, Cell, Visual } from '../sim/blueprint';
import { add, basis, cross, dot, mul, norm, polyArea, rng, sub } from '../sim/geom';
import type { Face, Poly, V3 } from '../sim/geom';
import { Mat } from '../sim/materials';
import { Layer } from './textures';

/** Weathered bridge paint. */
const GREEN: [number, number, number, number] = [0.27, 0.38, 0.33, 0.5];

export class Buf {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; info: number[] = []; tint: number[] = []; idx: number[] = [];
  /** Colour multiplier and extra roughness written with each vertex. */
  t: [number, number, number, number] = [1, 1, 1, 0.5];
  get n() { return this.pos.length / 3; }
  v(p: V3, n: V3, u: number, w: number, cell: number, layer: number) {
    this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.uv.push(u, w); this.info.push(cell, layer);
    this.tint.push(...this.t);
    return this.n - 1;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(p: V3[], n: V3, uv: [number, number][], cell: number, layer: number) {
    const s = p.map((q, i) => this.v(q, n, uv[i]![0], uv[i]![1], cell, layer));
    this.tri(s[0]!, s[1]!, s[2]!); this.tri(s[0]!, s[2]!, s[3]!);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    const n = new Int16Array(this.nrm.length);
    for (let i = 0; i < n.length; i++) n[i] = Math.round(Math.max(-1, Math.min(1, this.nrm[i]!)) * 32767);
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('info', new THREE.BufferAttribute(new Float32Array(this.info), 2));
    g.setAttribute('tint', new THREE.BufferAttribute(new Uint8ClampedArray(this.tint.map((v, i) => (i % 4 === 3 ? v * 255 : v * 127.5))), 4, true));
    g.setIndex(this.n > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }
}

// ---- noise shared by both sides of a cut
const hash = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
function noise(x: number, y: number, z: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  let fx = x - X, fy = y - Y, fz = z - Z;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (i: number, j: number, k: number) => hash(X + i, Y + j, Z + k);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy), L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz) * 2 - 1;
}

/** Box with a small bevel that catches the light. Axes a, b, c must be right-handed. */
export function bevelBox(B: Buf, o: V3, ax: [V3, V3, V3], h: V3, cell: number, layer: number, bevel = 0.008, uvo = 0) {
  const b = Math.min(bevel, h[0] * 0.4, h[1] * 0.4, h[2] * 0.4);
  const P = (x: number, y: number, z: number): V3 => [o[0] + ax[0][0] * x + ax[1][0] * y + ax[2][0] * z, o[1] + ax[0][1] * x + ax[1][1] * y + ax[2][1] * z, o[2] + ax[0][2] * x + ax[1][2] * y + ax[2][2] * z];
  const D = (x: number, y: number, z: number): V3 => norm([ax[0][0] * x + ax[1][0] * y + ax[2][0] * z, ax[0][1] * x + ax[1][1] * y + ax[2][1] * z, ax[0][2] * x + ax[1][2] * y + ax[2][2] * z]);
  for (let d = 0; d < 3; d++) for (const s of [-1, 1]) {
    const e = (d + 1) % 3, f = (d + 2) % 3;
    const c: [number, number][] = s > 0 ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[-1, -1], [-1, 1], [1, 1], [1, -1]];
    const loc = c.map(([u, v]) => { const q: V3 = [0, 0, 0]; q[d] = s * h[d]!; q[e] = u * (h[e]! - b); q[f] = v * (h[f]! - b); return q; });
    // Texture runs along the longest of the two face axes.
    const long = h[e]! >= h[f]! ? e : f, other = long === e ? f : e;
    const n: V3 = [0, 0, 0]; n[d] = s;
    B.quad(loc.map((q) => P(...q)), D(...n), loc.map((q) => [q[long]! + uvo, q[other]! + uvo * 0.37 + d * 0.31]), cell, layer);
  }
  for (let d = 0; d < 3; d++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const e = (d + 1) % 3, f = (d + 2) % 3;
    const mk = (w: number, inE: boolean): V3 => { const q: V3 = [0, 0, 0]; q[d] = w * (h[d]! - b); q[e] = s * (h[e]! - (inE ? b : 0)); q[f] = t * (h[f]! - (inE ? 0 : b)); return q; };
    const n: V3 = [0, 0, 0]; n[e] = s; n[f] = t;
    let q = [mk(-1, false), mk(1, false), mk(1, true), mk(-1, true)];
    const nn = cross(sub(q[1]!, q[0]!), sub(q[2]!, q[0]!));
    if (dot(nn, n) < 0) q = q.reverse();
    B.quad(q.map((v) => P(...v)), D(...n), q.map((v) => [v[d]! + uvo, (v[e]! + v[f]!) * 0.7]), cell, layer);
  }
}

function polyFaceUV(n: V3, grain: number): [number, number] {
  let d = 0;
  if (Math.abs(n[1]) > Math.abs(n[d]!)) d = 1;
  if (Math.abs(n[2]) > Math.abs(n[d]!)) d = 2;
  if (d === grain) return [(d + 1) % 3, (d + 2) % 3];
  return [grain, 3 - d - grain];
}

/** Voronoi piece: flat outside faces, displaced fracture faces, sometimes with bent reinforcement. */
function meshPoly(B: Buf, S: Buf, cell: Cell, local: Poly, polys: Map<number, { cell: Cell; local: Poly }>, r: () => number) {
  const m = cell.m, wood = m.mat === Mat.Timber, conc = m.mat === Mat.Concrete;
  const thin = Math.min(...m.h);
  const amp = conc ? Math.min(0.05, thin * 0.28) : wood ? 0.02 : 0;
  const seg = conc ? 0.15 : wood ? Math.max(0.028, thin * 0.35) : 9;
  const off = m.id * 13.7;
  const W = (p: V3): V3 => add(m.o, add(mul(m.ax[0], p[0]), add(mul(m.ax[1], p[1]), mul(m.ax[2], p[2]))));
  const N = (p: V3): V3 => norm(add(mul(m.ax[0], p[0]), add(mul(m.ax[1], p[1]), mul(m.ax[2], p[2]))));
  const D = (p: V3): V3 => {
    if (!amp) return p;
    const q: V3 = [...p];
    for (let d = 0; d < 3; d++) {
      const gap = m.h[d]! - Math.abs(p[d]!);
      if (gap < 1e-4) continue;
      let v: number;
      if (wood && d === m.grain) {
        // Splinters: long, sharp, running with the grain.
        const e = (d + 1) % 3, f = (d + 2) % 3;
        const a = noise(p[e]! * 34 + off, p[f]! * 34, p[d]! * 0.7), b = noise(p[e]! * 85, p[f]! * 85 + off, p[d]! * 0.7);
        v = 0.13 * a + 0.07 * b;
      } else {
        v = amp * (noise(p[0] * 4.1 + d * 31 + off, p[1] * 4.1, p[2] * 4.1) + 0.55 * noise(p[0] * 11 + d * 17, p[1] * 11 + off, p[2] * 11));
        v *= Math.min(1, gap / 0.09);
      }
      q[d] = Math.max(-m.h[d]! + 1e-3, Math.min(m.h[d]! - 1e-3, p[d]! + v));
    }
    return q;
  };
  const outL = conc ? Layer.Concrete : wood ? Layer.Timber : Layer.Steel, inL = conc ? Layer.ConcreteIn : wood ? Layer.TimberIn : Layer.Steel;
  const tone = 0.9 + 0.2 * m.tint;
  for (const f of local) {
    const cut = f.tag >= 0;
    const [ua, va] = polyFaceUV(f.n, m.grain), layer = cut ? inL : outL;
    B.t = cut ? [1, 1, 1, 0.5] : [tone, tone, tone, 0.5];
    const ring: V3[] = [];
    const k = f.pts.length / 3;
    for (let i = 0; i < k; i++) {
      const a: V3 = [f.pts[i * 3]!, f.pts[i * 3 + 1]!, f.pts[i * 3 + 2]!], j = ((i + 1) % k) * 3, b: V3 = [f.pts[j]!, f.pts[j + 1]!, f.pts[j + 2]!];
      // Walk every edge in the same direction on both sides so shared points are identical.
      const flip = a[0] - b[0] || a[1] - b[1] || a[2] - b[2], n = Math.max(1, Math.min(9, Math.round(Math.hypot(...sub(a, b)) / seg)));
      for (let s = 0; s < n; s++) { const t = flip > 0 ? 1 - s / n : s / n, p = flip > 0 ? b : a, q = flip > 0 ? a : b; ring.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]); }
    }
    const c = mul(ring.reduce(add, [0, 0, 0] as V3), 1 / ring.length);
    const put = (p: V3, n: V3) => { const d = D(p); return B.v(W(d), n, d[ua]! + off * 0.1, d[va]! + off * 0.173, cell.id, layer); };
    const nw = N(f.n);
    if (!cut || !amp) {
      const ci = put(c, nw), ids = ring.map((p) => put(p, nw));
      ids.forEach((a, i) => B.tri(ci, a, ids[(i + 1) % ids.length]!));
    } else {
      const s0 = B.n, i0 = B.idx.length;
      const ci = put(c, nw), mid = ring.map((p) => put(add(c, mul(sub(p, c), 0.55)), nw)), out = ring.map((p) => put(p, nw)), L = ring.length;
      for (let i = 0; i < L; i++) { const j = (i + 1) % L; B.tri(ci, mid[i]!, mid[j]!); B.tri(mid[i]!, out[i]!, out[j]!); B.tri(mid[i]!, out[j]!, mid[j]!); }
      smooth(B, s0, i0);
    }
    if (conc && cut && f.tag > cell.id - firstId(polys)) rebar(S, cell, f, local, polys, W, r);
  }
}
const firstId = (m: Map<number, unknown>) => m.keys().next().value as number;

/** Averages triangle normals inside one face. */
function smooth(B: Buf, s0: number, i0: number) {
  for (let i = s0 * 3; i < B.nrm.length; i++) B.nrm[i] = 0;
  const P = (i: number): V3 => [B.pos[i * 3]!, B.pos[i * 3 + 1]!, B.pos[i * 3 + 2]!];
  for (let t = i0; t < B.idx.length; t += 3) {
    const a = B.idx[t]!, b = B.idx[t + 1]!, c = B.idx[t + 2]!, n = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) B.nrm[v * 3 + k]! += n[k]!;
  }
  for (let v = s0; v < B.n; v++) { const n = norm([B.nrm[v * 3]!, B.nrm[v * 3 + 1]!, B.nrm[v * 3 + 2]!]); for (let k = 0; k < 3; k++) B.nrm[v * 3 + k] = n[k]!; }
}

/** Steel bars that stick out of this piece into its neighbour, so they only show once the two part. */
function rebar(S: Buf, cell: Cell, f: Face, _l: Poly, polys: Map<number, { cell: Cell; local: Poly }>, W: (p: V3) => V3, r: () => number) {
  const m = cell.m, nb = polys.get(firstId(polys) + f.tag);
  if (!nb || polyArea(f) < 0.03) return;
  let d = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(f.n[k]!) > Math.abs(f.n[d]!)) d = k;
  if (m.h[d]! < 0.25) return;
  const dir: V3 = [0, 0, 0]; dir[d] = Math.sign(f.n[d]!);
  const c = mul([0, 1, 2].map((k) => { let s = 0; for (let i = k; i < f.pts.length; i += 3) s += f.pts[i]!; return s; }) as V3, 3 / f.pts.length);
  const bars = 1 + Math.floor(r() * 3);
  const inside = (p: V3, pad: number) => nb.local.every((g) => dot(g.n, sub(p, [g.pts[0]!, g.pts[1]!, g.pts[2]!])) < -pad);
  for (let b = 0; b < bars; b++) {
    const k = Math.floor(r() * (f.pts.length / 3)) * 3, v: V3 = [f.pts[k]!, f.pts[k + 1]!, f.pts[k + 2]!];
    const start = add(c, mul(sub(v, c), 0.25 + r() * 0.4));
    let L = 0.14 + r() * 0.34;
    const [t1, t2] = basis(dir), bend = 0.06 + r() * 0.1, ang = r() * 6.28;
    const at = (t: number): V3 => add(start, add(mul(dir, t * L), mul(add(mul(t1, Math.cos(ang)), mul(t2, Math.sin(ang))), bend * t * t * L)));
    let tries = 0;
    while (tries++ < 4 && !(inside(at(1), 0.055) && inside(at(0.6), 0.05))) L *= 0.7;
    if (tries > 4 || L < 0.09) continue;
    const rad = 0.0085, p0 = add(start, mul(dir, -0.09));
    S.t = [0.42, 0.27, 0.19, 0.8];
    tube(S, [p0, at(0.3), at(0.65), at(1)].map(W), rad, 5, cell.id, Layer.Steel);
  }
}

/** Round bar through a list of points. */
export function tube(B: Buf, p: V3[], rad: number, sides: number, cell: number, layer: number, cap = true) {
  let prev: number[] = [], len = 0;
  p.forEach((q, i) => {
    const d = norm(sub(p[Math.min(i + 1, p.length - 1)]!, p[Math.max(i - 1, 0)]!)), [a, b] = basis(d), ring: number[] = [];
    if (i) len += Math.hypot(...sub(q, p[i - 1]!));
    for (let s = 0; s <= sides; s++) { const t = (s / sides) * Math.PI * 2, n = add(mul(a, Math.cos(t)), mul(b, Math.sin(t))); ring.push(B.v(add(q, mul(n, rad)), n, len, (s / sides) * rad * 6.28, cell, layer)); }
    if (i) for (let s = 0; s < sides; s++) { B.tri(prev[s]!, prev[s + 1]!, ring[s + 1]!); B.tri(prev[s]!, ring[s + 1]!, ring[s]!); }
    if (cap && (i === 0 || i === p.length - 1)) {
      const e = i === 0 ? mul(d, -1) : d, c = B.v(q, e, 0, 0, cell, layer), rr: number[] = [];
      for (let s = 0; s <= sides; s++) { const t = (s / sides) * Math.PI * 2; rr.push(B.v(add(q, mul(add(mul(a, Math.cos(t)), mul(b, Math.sin(t))), rad)), e, Math.cos(t) * rad, Math.sin(t) * rad, cell, layer)); }
      for (let s = 0; s < sides; s++) if (i === 0) B.tri(c, rr[s + 1]!, rr[s]!); else B.tri(c, rr[s]!, rr[s + 1]!);
    }
    prev = ring;
  });
}

/** Four courses of brick with toothed ends that interlock with the next piece. */
function meshBricks(B: Buf, cell: Cell, v: Extract<Visual, { k: 'bricks' }>) {
  const half = BRICK_L / 2, P = (a: number, y: number, t: number): V3 => (v.ax === 0 ? [a, y, v.at + t] : [v.at - t, y, a]);
  const na: V3 = v.ax === 0 ? [1, 0, 0] : [0, 0, 1], nt: V3 = v.ax === 0 ? [0, 0, 1] : [-1, 0, 0];
  const neg = (n: V3): V3 => mul(n, -1), T = v.t, o = cell.id * 0.137;
  for (let r = 0; r < v.rows; r++) {
    const s = r % 2 ? half : 0, a0 = v.a0 + (v.sl ? s : 0), a1 = v.a1 + (v.sr ? s : 0), y0 = v.y0 + r * BRICK_H, y1 = y0 + BRICK_H;
    const u = (a: number) => a - v.u0;
    B.t = [1, 1, 1, 0.5];
    B.quad([P(a0, y0, T), P(a1, y0, T), P(a1, y1, T), P(a0, y1, T)], nt, [[u(a0), y0], [u(a1), y0], [u(a1), y1], [u(a0), y1]], cell.id, Layer.Brick);
    B.quad([P(a1, y0, -T), P(a0, y0, -T), P(a0, y1, -T), P(a1, y1, -T)], neg(nt), [[u(a1), y0], [u(a0), y0], [u(a0), y1], [u(a1), y1]], cell.id, Layer.Brick);
    // Ends: brick headers at openings, broken brick where another piece was attached.
    const endL = v.sl ? Layer.BrickIn : Layer.Brick, endR = v.sr ? Layer.BrickIn : Layer.Brick;
    B.quad([P(a1, y0, T), P(a1, y0, -T), P(a1, y1, -T), P(a1, y1, T)], na, [[T, y0], [-T, y0], [-T, y1], [T, y1]].map(([p, q]) => [p! + (endR === Layer.BrickIn ? o : 0), q!] as [number, number]), cell.id, endR);
    B.quad([P(a0, y0, -T), P(a0, y0, T), P(a0, y1, T), P(a0, y1, -T)], neg(na), [[-T, y0], [T, y0], [T, y1], [-T, y1]].map(([p, q]) => [p! + (endL === Layer.BrickIn ? o : 0), q!] as [number, number]), cell.id, endL);
    B.quad([P(a0, y1, T), P(a1, y1, T), P(a1, y1, -T), P(a0, y1, -T)], [0, 1, 0], [[a0, T], [a1, T], [a1, -T], [a0, -T]].map(([p, q]) => [p! + o, q! + o] as [number, number]), cell.id, Layer.BrickIn);
    B.quad([P(a0, y0, -T), P(a1, y0, -T), P(a1, y0, T), P(a0, y0, T)], [0, -1, 0], [[a0, -T], [a1, -T], [a1, T], [a0, T]].map(([p, q]) => [p! + o, q! + o] as [number, number]), cell.id, Layer.BrickIn);
  }
}

function meshWedge(B: Buf, cell: Cell, v: Extract<Visual, { k: 'wedge' }>, top: number) {
  const wood = cell.m.mat === Mat.Timber, H = v.y1 - v.y0, bricks = Math.max(1, Math.round(((v.a1 - v.a0) * (v.r0 + v.r1)) / 2 / BRICK_L));
  const uw = bricks * BRICK_L, half = (v.a1 - v.a0) / bricks / 2;
  const P = (r: number, a: number, y: number): V3 => [v.o[0] + r * Math.cos(a), y, v.o[2] - r * Math.sin(a)];
  const Rd = (a: number, s: number): V3 => [Math.cos(a) * s, 0, -Math.sin(a) * s];
  const out = wood ? Layer.Timber : Layer.Brick, inn = wood ? Layer.TimberIn : Layer.BrickIn;
  const u0 = Math.round((v.a0 / (v.a1 - v.a0)) * bricks) * BRICK_L;
  for (let r = 0; r < v.rows; r++) {
    const y0 = v.y0 + (r / v.rows) * H, y1 = v.y0 + ((r + 1) / v.rows) * H, f0 = r / v.rows, f1 = (r + 1) / v.rows;
    const s = !wood && r % 2 ? half : 0, a0 = v.a0 + s, a1 = v.a1 + s;
    const ro = (f: number) => v.r0 + (v.r1 - v.r0) * f, ri = (f: number) => ro(f) - (v.t0 + (v.t1 - v.t0) * f);
    const soot = wood ? 1 : 1 - 0.62 * Math.max(0, Math.min(1, (y0 - top + 5) / 5)) ** 1.4;
    for (const side of [1, -1]) for (let k = 0, sub2 = side > 0 ? bricks * 2 : 3; k < sub2; k++) {
      const b0 = a0 + ((a1 - a0) * k) / sub2, b1 = a0 + ((a1 - a0) * (k + 1)) / sub2;
      const U = (a: number) => (wood ? 0 : u0 + ((a - v.a0) / (v.a1 - v.a0)) * uw);
      {
        const R0 = side > 0 ? ro(f0) : ri(f0), R1 = side > 0 ? ro(f1) : ri(f1), g = side > 0 ? soot : soot * 0.45;
        B.t = [g, g, g, 0.5];
        const p = [P(R0, b0, y0), P(R0, b1, y0), P(R1, b1, y1), P(R1, b0, y1)], an = [b0, b1, b1, b0], yy = [y0, y0, y1, y1];
        const ids = p.map((q, i) => B.v(q, Rd(an[i]!, side), wood ? yy[i]! : U(an[i]!), wood ? an[i]! * v.r0 * 1.0 + cell.id * 0.13 : yy[i]!, cell.id, out));
        if (side > 0) { B.tri(ids[0]!, ids[1]!, ids[2]!); B.tri(ids[0]!, ids[2]!, ids[3]!); } else { B.tri(ids[0]!, ids[2]!, ids[1]!); B.tri(ids[0]!, ids[3]!, ids[2]!); }
      }
    }
    B.t = [1, 1, 1, 0.5];
    const o = cell.id * 0.137;
    for (const [y, f, n] of [[y1, f1, 1], [y0, f0, -1]] as const) {
      if (wood && r > 0 && r < v.rows - 1) continue;
      const lip = r > 0 && r < v.rows - 1 ? 0.012 : 0.004, q: V3[] = [P(ri(f), a0, y), P(ro(f) - lip, a0, y), P(ro(f) - lip, a1, y), P(ri(f), a1, y)];
      if (n < 0) q.reverse();
      B.quad(q, [0, n, 0], q.map((w) => [w[0] + o, w[2] + o]), cell.id, inn);
    }
    const e0: V3 = [Math.sin(a0), 0, Math.cos(a0)], e1: V3 = [-Math.sin(a1), 0, -Math.cos(a1)];
    B.quad([P(ro(f0), a0, y0), P(ri(f0), a0, y0), P(ri(f1), a0, y1), P(ro(f1), a0, y1)].reverse(), e0, [[0.3, y1], [0, y1], [0, y0], [0.3, y0]].map(([p, q]) => [p! + o, q!] as [number, number]), cell.id, inn);
    B.quad([P(ro(f0), a1, y0), P(ri(f0), a1, y0), P(ri(f1), a1, y1), P(ro(f1), a1, y1)], e1, [[0.3, y0], [0, y0], [0, y1], [0.3, y1]].map(([p, q]) => [p! + o, q!] as [number, number]), cell.id, inn);
  }
}

function meshBeam(B: Buf, cell: Cell, local: Poly) {
  const m = cell.m;
  let x0 = 1e9, x1 = -1e9;
  for (const f of local) for (let i = 0; i < f.pts.length; i += 3) { x0 = Math.min(x0, f.pts[i]!); x1 = Math.max(x1, f.pts[i]!); }
  const at = (y: number): V3 => add(m.o, add(mul(m.ax[0], (x0 + x1) / 2), mul(m.ax[1], y)));
  const L = (x1 - x0) / 2, h = m.h[1], w = m.h[2], tf = 0.011;
  B.t = GREEN;
  bevelBox(B, at(h - tf), m.ax, [L, tf, w], cell.id, Layer.Steel, 0.004, m.id * 0.7 + x0);
  bevelBox(B, at(-h + tf), m.ax, [L, tf, w], cell.id, Layer.Steel, 0.004, m.id * 0.9 + x0);
  bevelBox(B, at(0), m.ax, [L, h - tf * 2, 0.0075], cell.id, Layer.Steel, 0.002, m.id * 1.3 + x0);
}

function meshWindow(B: Buf, G: Buf, cell: Cell, v: Extract<Visual, { k: 'window' }>) {
  const ax: [V3, V3, V3] = v.ax === 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [[0, 0, -1], [0, 1, 0], [1, 0, 0]];
  const at = (x: number, y: number, z = 0): V3 => add(v.c, add(mul(ax[0], x), add(mul(ax[1], y), mul(ax[2], z))));
  const w = v.w / 2, h = v.h / 2, t = 0.028, d = 0.03;
  B.t = [0.11, 0.12, 0.125, 0.44];
  const bar = (x: number, y: number, hx: number, hy: number, dd = d) => bevelBox(B, at(x, y), ax, [hx, hy, dd], cell.id, Layer.Steel, 0.006, x + y + cell.id);
  bar(0, h - t, w, t); bar(0, -h + t, w, t); bar(-w + t, 0, t, h - 2 * t); bar(w - t, 0, t, h - 2 * t);
  for (let i = 1; i < v.mull; i++) bar(-w + (v.w * i) / v.mull, 0, 0.016, h - 2 * t, d * 0.8);
  bar(0, h * 0.42, w - 2 * t, 0.015, d * 0.78);
  const cols = v.mull;
  for (let i = 0; i < cols; i++) {
    const x0 = -w + (v.w * i) / cols, x1 = -w + (v.w * (i + 1)) / cols;
    // Each pane sits at a slightly different angle, so reflections break up like real glazing.
    const j = (Math.sin(cell.id * 12.9 + i * 78.2) * 43758.5) % 1, n = norm(add(ax[2], add(mul(ax[0], j * 0.016), mul(ax[1], ((j * 7.3) % 1) * 0.014))));
    G.quad([at(x0, -h), at(x1, -h), at(x1, h), at(x0, h)], n, [[x0, -h], [x1, -h], [x1, h], [x0, h]], cell.id, 0);
  }
}

const radial = (n: V3, c: V3, o: V3) => { const x = c[0] - o[0], z = c[2] - o[2]; return Math.abs(n[0] * x + n[2] * z) > 0.8 * Math.hypot(x, z); };

export interface Meshes { solid: THREE.BufferGeometry; glass: THREE.BufferGeometry; proxy: THREE.BufferGeometry; tris: number }

export function buildMeshes(bp: Blueprint): Meshes {
  const B = new Buf(), G = new Buf(), P = new Buf(), r = rng(5);
  const groups = new Map<number, Map<number, { cell: Cell; local: Poly }>>();
  for (const c of bp.cells) if (c.vis.k === 'poly') { let g = groups.get(c.m.id); if (!g) groups.set(c.m.id, (g = new Map())); g.set(c.id, { cell: c, local: c.vis.local }); }
  for (const c of bp.cells) {
    const v = c.vis;
    if (v.k === 'bricks') meshBricks(B, c, v);
    else if (v.k === 'wedge') meshWedge(B, c, v, bp.height);
    else if (v.k === 'window') meshWindow(B, G, c, v);
    else if (c.m.look === 'ibeam') meshBeam(B, c, v.local);
    else if (c.m.mat === Mat.Steel) plate(B, c);
    else meshPoly(B, B, c, v.local, groups.get(c.m.id)!, r);
    // Simplified solid for shadows and sky occlusion.
    if (v.k !== 'window') for (const f of c.poly) {
      // Faces buried in joints would speckle the surface with false shadows.
      if (f.tag >= 0 || (v.k === 'bricks' && (Math.abs(f.n[1]) > 0.9 || (v.sl && f.n[v.ax]! < -0.9) || (v.sr && f.n[v.ax]! > 0.9))) || (v.k === 'wedge' && !radial(f.n, c.c, v.o))) continue;
      const s = P.n; for (let i = 0; i < f.pts.length; i += 3) P.v([f.pts[i]!, f.pts[i + 1]!, f.pts[i + 2]!], f.n, 0, 0, c.id, 0); for (let i = 2; i < f.pts.length / 3; i++) P.tri(s, s + i - 1, s + i); }
  }
  return { solid: B.geometry(), glass: G.geometry(), proxy: P.geometry(), tris: B.idx.length / 3 };
}

/** Gusset plate with bolt heads. */
function plate(B: Buf, c: Cell) {
  const m = c.m, X = m.ax;
  B.t = GREEN;
  for (const s of [-1, 1]) {
    bevelBox(B, add(c.c, mul(X[2], s * (m.h[2] - 0.008))), X, [m.h[0], m.h[1], 0.008], c.id, Layer.Steel, 0.003, c.id);
    for (const x of [-0.6, 0, 0.6]) for (const y of [-0.6, 0.6]) {
      const p = add(c.c, add(mul(X[0], x * m.h[0]), add(mul(X[1], y * m.h[1]), mul(X[2], s * m.h[2]))));
      tube(B, s > 0 ? [p, add(p, mul(X[2], 0.016))] : [p, add(p, mul(X[2], -0.016))], 0.017, 6, c.id, Layer.Steel);
    }
  }
  bevelBox(B, c.c, X, [m.h[0] * 0.75, m.h[1] * 0.75, m.h[2] - 0.016], c.id, Layer.Steel, 0.003, c.id);
}
