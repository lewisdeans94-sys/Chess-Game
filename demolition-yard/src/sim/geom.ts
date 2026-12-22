/** Convex polyhedra: boxes, plane clipping, Voronoi cells, mass properties and face overlap. No DOM. */

export type V3 = [number, number, number];

export interface Face {
  /** Flat xyz list, counter-clockwise seen from outside. */
  pts: number[];
  n: V3;
  /** < 0: an outside face of the source box (-1..-6). >= 0: a cut shared with another cell. */
  tag: number;
}
export type Poly = Face[];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Small seeded random generator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hexahedron from 8 corners: bottom 0..3 counter-clockwise seen from above, top 4..7 above them. */
export function hexa(c: V3[]): Poly {
  const quads: [number, number, number, number, number][] = [
    [0, 1, 2, 3, -1], [7, 6, 5, 4, -2], [0, 4, 5, 1, -3], [1, 5, 6, 2, -4], [2, 6, 7, 3, -5], [3, 7, 4, 0, -6],
  ];
  const mid = mul(c.reduce(add, [0, 0, 0] as V3), 1 / 8);
  return quads.map(([a, b, d, e, tag]) => {
    let q = [c[a]!, c[b]!, c[d]!, c[e]!];
    let n = norm(cross(sub(q[2]!, q[0]!), sub(q[3]!, q[1]!)));
    if (dot(n, sub(q[0]!, mid)) < 0) { q = q.reverse(); n = mul(n, -1); }
    return { pts: q.flat(), n, tag };
  });
}

/** Axis-aligned box. Tags: -1 -x, -2 +x, -3 -y, -4 +y, -5 -z, -6 +z. */
export function box(c: V3, h: V3): Poly {
  const [x, y, z] = c, [a, b, d] = h;
  const f = (tag: number, n: V3, ...p: V3[]): Face => ({ tag, n, pts: p.flat() });
  const P = (i: number, j: number, k: number): V3 => [x + i * a, y + j * b, z + k * d];
  return [
    f(-1, [-1, 0, 0], P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)),
    f(-2, [1, 0, 0], P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)),
    f(-3, [0, -1, 0], P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)),
    f(-4, [0, 1, 0], P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)),
    f(-5, [0, 0, -1], P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)),
    f(-6, [0, 0, 1], P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)),
  ];
}

/** Keeps the part of the solid where n·p <= d, and closes the hole with a new face carrying `tag`. */
export function clip(poly: Poly, n: V3, d: number, tag: number): Poly {
  const out: Poly = [];
  const cut: V3[] = [];
  const EPS = 1e-7;
  for (const f of poly) {
    const p = f.pts, m = p.length / 3, r: number[] = [];
    for (let i = 0; i < m; i++) {
      const a = i * 3, b = ((i + 1) % m) * 3;
      const da = n[0] * p[a]! + n[1] * p[a + 1]! + n[2] * p[a + 2]! - d;
      const db = n[0] * p[b]! + n[1] * p[b + 1]! + n[2] * p[b + 2]! - d;
      if (da <= EPS) r.push(p[a]!, p[a + 1]!, p[a + 2]!);
      if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS)) {
        const t = da / (da - db);
        const q: V3 = [p[a]! + (p[b]! - p[a]!) * t, p[a + 1]! + (p[b + 1]! - p[a + 1]!) * t, p[a + 2]! + (p[b + 2]! - p[a + 2]!) * t];
        r.push(...q);
        cut.push(q);
      } else if (Math.abs(da) <= EPS) cut.push([p[a]!, p[a + 1]!, p[a + 2]!]);
    }
    if (r.length >= 9) out.push({ pts: r, n: f.n, tag: f.tag });
  }
  const uniq: V3[] = [];
  for (const q of cut) if (!uniq.some((u) => Math.abs(u[0] - q[0]) + Math.abs(u[1] - q[1]) + Math.abs(u[2] - q[2]) < 1e-6)) uniq.push(q);
  if (uniq.length >= 3 && out.length >= 3) {
    const c = mul(uniq.reduce(add, [0, 0, 0] as V3), 1 / uniq.length);
    const [t1, t2] = basis(n);
    uniq.sort((a, b) => Math.atan2(dot(sub(a, c), t2), dot(sub(a, c), t1)) - Math.atan2(dot(sub(b, c), t2), dot(sub(b, c), t1)));
    const face = { pts: uniq.flat(), n, tag };
    if (polyArea(face) > 1e-6) out.push(face);
  }
  return out;
}

/** Two tangents with t1 × t2 = n. */
export function basis(n: V3): [V3, V3] {
  const a: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm(cross(a, n));
  return [t1, cross(n, t1)];
}

export function polyArea(f: Face): number {
  const p = f.pts;
  let x = 0, y = 0, z = 0;
  for (let i = 3; i + 5 < p.length; i += 3) {
    const c = cross([p[i]! - p[0]!, p[i + 1]! - p[1]!, p[i + 2]! - p[2]!], [p[i + 3]! - p[0]!, p[i + 4]! - p[1]!, p[i + 5]! - p[2]!]);
    x += c[0]; y += c[1]; z += c[2];
  }
  return Math.hypot(x, y, z) / 2;
}

export interface MassProps { volume: number; c: V3; lo: V3; hi: V3 }

export function massProps(poly: Poly): MassProps {
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const f of poly) for (let i = 0; i < f.pts.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, f.pts[i]!); hi[k] = Math.max(hi[k]!, f.pts[i]!); }
  const o = mul(add(lo, hi), 0.5);
  let v = 0;
  const c: V3 = [0, 0, 0];
  for (const f of poly) {
    const p = f.pts, a: V3 = [p[0]! - o[0], p[1]! - o[1], p[2]! - o[2]];
    for (let i = 3; i + 5 < p.length; i += 3) {
      const b: V3 = [p[i]! - o[0], p[i + 1]! - o[1], p[i + 2]! - o[2]], d: V3 = [p[i + 3]! - o[0], p[i + 4]! - o[1], p[i + 5]! - o[2]];
      const t = dot(a, cross(b, d)) / 6;
      v += t;
      for (let k = 0; k < 3; k++) c[k]! += (t * (a[k]! + b[k]! + d[k]!)) / 4;
    }
  }
  return { volume: v, c: v > 1e-12 ? [o[0] + c[0] / v, o[1] + c[1] / v, o[2] + c[2] / v] : o, lo, hi };
}

/** Voronoi cells of `seeds` inside a convex solid. Cut faces are tagged with the neighbouring seed's index. */
export function voronoi(solid: Poly, seeds: V3[]): Poly[] {
  return seeds.map((s, i) => {
    const near = seeds.map((q, j) => ({ j, q, d: len(sub(q, s)) })).filter((o) => o.j !== i).sort((a, b) => a.d - b.d);
    let cell = solid;
    for (const { j, q, d } of near) {
      let r = 0;
      for (const f of cell) for (let k = 0; k < f.pts.length; k += 3) r = Math.max(r, Math.hypot(f.pts[k]! - s[0], f.pts[k + 1]! - s[1], f.pts[k + 2]! - s[2]));
      if (d / 2 > r) break;
      const n = norm(sub(q, s));
      cell = clip(cell, n, dot(n, mul(add(s, q), 0.5)), j);
    }
    return cell;
  });
}

export function mapPoly(poly: Poly, fn: (p: V3) => V3, rot: (n: V3) => V3): Poly {
  return poly.map((f) => {
    const pts: number[] = [];
    for (let i = 0; i < f.pts.length; i += 3) pts.push(...fn([f.pts[i]!, f.pts[i + 1]!, f.pts[i + 2]!]));
    return { pts, n: rot(f.n), tag: f.tag };
  });
}

export interface Overlap {
  area: number;
  c: V3;
  n: V3;
  t1: V3;
  t2: V3;
  /** Second moments of area about the axes t1 and t2, and the half depths along t2 and t1. */
  i1: number; i2: number; h1: number; h2: number;
}

/** Shared patch of two touching faces that look at each other, with its section properties. */
export function faceOverlap(a: Face, b: Face, gap: number): Overlap | null {
  if (dot(a.n, b.n) > -0.995) return null;
  const o: V3 = [a.pts[0]!, a.pts[1]!, a.pts[2]!];
  if (Math.abs(dot(a.n, sub([b.pts[0]!, b.pts[1]!, b.pts[2]!], o))) > gap) return null;
  const n = a.n;
  const [t1, t2] = basis(n);
  const flat = (f: Face, rev: boolean) => {
    const r: [number, number][] = [];
    for (let i = 0; i < f.pts.length; i += 3) { const d = sub([f.pts[i]!, f.pts[i + 1]!, f.pts[i + 2]!], o); r.push([dot(d, t1), dot(d, t2)]); }
    return rev ? r.reverse() : r;
  };
  let s = flat(a, false);
  const c = flat(b, true);
  for (let i = 0; i < c.length && s.length; i++) {
    const p = c[i]!, q = c[(i + 1) % c.length]!, ex = q[0] - p[0], ey = q[1] - p[1];
    if (ex * ex + ey * ey < 1e-12) continue;
    const side = (v: [number, number]) => ex * (v[1] - p[1]) - ey * (v[0] - p[0]);
    const r: [number, number][] = [];
    for (let k = 0; k < s.length; k++) {
      const u = s[k]!, w = s[(k + 1) % s.length]!, du = side(u), dw = side(w);
      if (du >= 0) r.push(u);
      if (du * dw < 0) { const t = du / (du - dw); r.push([u[0] + (w[0] - u[0]) * t, u[1] + (w[1] - u[1]) * t]); }
    }
    s = r;
  }
  if (s.length < 3) return null;
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < s.length; i++) {
    const p = s[i]!, q = s[(i + 1) % s.length]!, k = p[0] * q[1] - q[0] * p[1];
    A += k / 2; cx += ((p[0] + q[0]) * k) / 6; cy += ((p[1] + q[1]) * k) / 6;
  }
  if (A < 1e-5) return null;
  cx /= A; cy /= A;
  let i1 = 0, i2 = 0, h1 = 0, h2 = 0;
  for (let i = 0; i < s.length; i++) {
    const p = s[i]!, q = s[(i + 1) % s.length]!;
    const px = p[0] - cx, py = p[1] - cy, qx = q[0] - cx, qy = q[1] - cy, k = px * qy - qx * py;
    i1 += (k * (py * py + py * qy + qy * qy)) / 12;
    i2 += (k * (px * px + px * qx + qx * qx)) / 12;
    h1 = Math.max(h1, Math.abs(py)); h2 = Math.max(h2, Math.abs(px));
  }
  return { area: A, n, t1, t2, c: add(o, add(mul(t1, cx), mul(t2, cy))), i1, i2, h1, h2 };
}
