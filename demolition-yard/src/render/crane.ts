/** Tower crane that carries the wrecking ball: fixed mast, slewing jib, trolley, cable. Plus static yard props. */
import * as THREE from 'three';
import { basis, cross, norm, rng, sub } from '../sim/geom';
import type { V3 } from '../sim/geom';
import { Buf, bevelBox, tube } from './mesh';
import type { Stage } from './stage';
import { groundHeight } from './stage';
import { Layer } from './textures';

const YELLOW: [number, number, number, number] = [1.45, 0.86, 0.13, 0.56], DARK: [number, number, number, number] = [0.2, 0.2, 0.21, 0.5];
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
export const CRANE_AT: V3 = [-19.5, 0, -11];

function bar(B: Buf, a: V3, b: V3, w: number) {
  const d = norm(sub(b, a)), side = Math.abs(d[1]) > 0.9 ? X : norm(cross(Y, d)), up = cross(side, d), L = Math.hypot(...sub(b, a)) / 2;
  bevelBox(B, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [d, up, cross(d, up)], [L, w, w], 0, Layer.Steel, 0, a[1] + a[0]);
}

export class Crane {
  private readonly mast: THREE.Mesh;
  private readonly top: THREE.Mesh;
  private readonly trolley: THREE.Mesh;
  private readonly cable: THREE.Mesh;
  private readonly ball: THREE.Mesh;
  private angle = 0;
  private readonly parts: THREE.Mesh[];

  constructor(readonly stage: Stage, readonly height: number) {
    const m = new Buf(), h = height, s = 0.62, bay = 1.45;
    m.t = YELLOW;
    const c: [number, number][] = [[-s, -s], [s, -s], [s, s], [-s, s]];
    const n = Math.round((h - 0.4) / bay), b = (h - 0.4) / n;
    for (const [x, z] of c) bar(m, [x, 0.3, z], [x, h, z], 0.055);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const p = c[k]!, q = c[(k + 1) % 4]!, y0 = 0.4 + i * b, y1 = y0 + b, f = i % 2 === k % 2;
      bar(m, [p[0], y1, p[1]], [q[0], y1, q[1]], 0.026);
      bar(m, f ? [p[0], y0, p[1]] : [q[0], y0, q[1]], f ? [q[0], y1, q[1]] : [p[0], y1, p[1]], 0.026);
    }
    // Ballasted base.
    m.t = [1, 1, 1, 0.5];
    for (const [x, z] of c) bevelBox(m, [x * 2.6, 0.55, z * 2.6], [X, Y, Z], [0.85, 0.55, 0.85], 0, Layer.Concrete, 0.03, x + z * 3);
    m.t = YELLOW;
    bar(m, [-2.1, 0.32, -2.1], [2.1, 0.32, 2.1], 0.16); bar(m, [2.1, 0.32, -2.1], [-2.1, 0.32, 2.1], 0.16);

    const t = new Buf(), J = 38, jw = 0.5, jh = 0.95, C = 10;
    t.t = DARK;
    tube(t, [[0, -0.55, 0], [0, 0, 0]], 0.95, 20, 0, Layer.Steel);
    t.t = YELLOW;
    // Jib: triangular lattice with two bottom rails for the trolley.
    for (const z of [-jw, jw]) bar(t, [-C, 0.35, z], [J, 0.35, z], 0.055);
    bar(t, [1, 0.35 + jh, 0], [J - 0.6, 0.35 + jh, 0], 0.05);
    for (let x = 1, i = 0; x < J - 1; x += 1.5, i++) {
      bar(t, [x, 0.35, -jw], [x, 0.35, jw], 0.024);
      for (const z of [-jw, jw]) { bar(t, [x, 0.35, z], [x + 0.75, 0.35 + jh, 0], 0.022); bar(t, [x + 0.75, 0.35 + jh, 0], [x + 1.5, 0.35, z], 0.022); }
    }
    for (let x = -C; x < 0; x += 1.4) bar(t, [x, 0.35, -jw], [x + 1.4, 0.35, jw], 0.028);
    // Apex, tie bars and counterweights.
    const ap: V3 = [0, 5.2, 0];
    for (const [x, z] of c) bar(t, [x, 0.2, z], ap, 0.05);
    t.t = DARK;
    for (const e of [[J * 0.42, 0.35 + jh, 0], [J * 0.82, 0.35 + jh, 0], [-C + 0.8, 0.4, -jw], [-C + 0.8, 0.4, jw]] as V3[]) tube(t, [ap, e], 0.022, 5, 0, Layer.Steel, false);
    t.t = [0.95, 0.95, 0.95, 0.5];
    for (let i = 0; i < 4; i++) bevelBox(t, [-C + 0.7 + i * 0.62, -0.35, 0], [X, Y, Z], [0.28, 0.95, 0.55], 0, Layer.Concrete, 0.02, i);
    t.t = [1.7, 1.68, 1.6, 0.45];
    bevelBox(t, [1.35, -0.75, 1.25], [X, Y, Z], [0.75, 0.95, 0.6], 0, Layer.Steel, 0.05, 2);
    t.t = [0.07, 0.09, 0.1, 0.0];
    bevelBox(t, [1.55, -0.55, 1.25], [X, Y, Z], [0.57, 0.5, 0.62], 0, Layer.Steel, 0.02, 2);
    bevelBox(t, [1.6, -0.62, 1.25], [X, Y, Z], [0.53, 0.6, 0.5], 0, Layer.Steel, 0.02, 2);

    const k = new Buf();
    k.t = DARK;
    bevelBox(k, [0, 0.12, 0], [X, Y, Z], [0.55, 0.09, 0.55], 0, Layer.Steel, 0.02, 1);
    for (const x of [-0.4, 0.4]) for (const z of [-0.5, 0.5]) tube(k, [[x, 0.27, z - 0.05], [x, 0.27, z + 0.05]], 0.13, 12, 0, Layer.Steel);
    tube(k, [[0, 0.02, -0.12], [0, 0.02, 0.12]], 0.17, 14, 0, Layer.Steel);

    const w = new Buf();
    w.t = [0.3, 0.29, 0.28, 0.42];
    tube(w, [[0, 0, 0], [0, 1, 0]], 0.02, 6, 0, Layer.Steel, false);

    this.mast = stage.add(m.geometry()); this.top = stage.add(t.geometry()); this.trolley = stage.add(k.geometry()); this.cable = stage.add(w.geometry());
    this.ball = stage.add(ironBall(0.52, true));
    this.parts = [this.mast, this.top, this.trolley, this.cable, this.ball];
    this.mast.position.set(...CRANE_AT);
    this.top.position.set(CRANE_AT[0], h, CRANE_AT[2]);
  }

  /** Points the jib at the pivot and hangs the ball from it. */
  update(pivot: V3, ball: ArrayLike<number>, o: number) {
    const dx = pivot[0] - CRANE_AT[0], dz = pivot[2] - CRANE_AT[2];
    this.angle = Math.atan2(-dz, dx);
    this.top.rotation.y = this.angle;
    this.trolley.rotation.y = this.angle;
    this.trolley.position.set(pivot[0], this.height, pivot[2]);
    const p = new THREE.Vector3(ball[o]!, ball[o + 1]!, ball[o + 2]!), a = new THREE.Vector3(...pivot), d = a.clone().sub(p), L = d.length();
    d.normalize();
    this.cable.position.copy(p).addScaledVector(d, 0.5);
    this.cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    this.cable.scale.set(1, Math.max(0.1, L - 0.5), 1);
    this.ball.position.copy(p);
    this.ball.quaternion.copy(this.cable.quaternion);
  }
  dispose() { for (const p of this.parts) this.stage.remove(p); }
}

/** Forged iron ball, slightly dented, with a lifting eye when it hangs from the cable. */
export function ironBall(r: number, eye: boolean) {
  const B = new Buf(), g = new THREE.IcosahedronGeometry(1, eye ? 6 : 3), p = g.getAttribute('position');
  B.t = [0.34, 0.325, 0.31, 0.48];
  for (let i = 0; i < p.count; i++) {
    const v: V3 = [p.getX(i), p.getY(i), p.getZ(i)];
    const dent = 0.012 * (Math.sin(v[0] * 7 + 1) * Math.sin(v[1] * 6 + 2) * Math.sin(v[2] * 8) + 0.5 * Math.sin(v[0] * 15) * Math.sin(v[1] * 17 + v[2] * 13));
    const q: V3 = [v[0] * r * (1 + dent), v[1] * r * (1 + dent), v[2] * r * (1 + dent)];
    B.v(q, v, (Math.atan2(v[0], v[2]) / Math.PI) * r * 2, v[1] * r * 1.5, 0, Layer.Steel);
  }
  for (let i = 0; i < p.count; i += 3) B.tri(i, i + 1, i + 2);
  if (eye) { tube(B, [[0, r * 0.93, 0], [0, r * 1.12, 0]], 0.12, 14, 0, Layer.Steel); const ring: V3[] = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI * 2; ring.push([Math.sin(a) * 0.1, r * 1.2 + Math.cos(a) * 0.1, 0]); } tube(B, ring, 0.03, 8, 0, Layer.Steel, false); }
  return B.geometry();
}

/** Things around the edge of the yard: barriers, a container, stacked timber, spoil heaps. */
export function yardProps(stage: Stage) {
  const B = new Buf(), r = rng(21);
  const put = (x: number, z: number, a: number) => { const y = groundHeight(x, z) - 0.03, c = Math.cos(a), s = Math.sin(a), ax: V3 = [c, 0, -s], az: V3 = [s, 0, c]; return { ax, az, at: (u: number, v: number, w: number): V3 => [x + ax[0] * u + az[0] * w, y + v, z + ax[2] * u + az[2] * w] }; };
  // Concrete barriers in a broken line.
  for (let i = 0; i < 11; i++) {
    if (i === 5 || i === 8) continue;
    const a0 = -2.62 + i * 0.105, R = 27.5 + r() * 0.7, f = put(Math.cos(a0) * R, Math.sin(a0) * R, -a0 - Math.PI / 2 + (r() - 0.5) * 0.14);
    const t = 0.85 + r() * 0.3; B.t = [t, t, t, 0.5];
    const prof: [number, number][] = [[-0.3, 0], [0.3, 0], [0.3, 0.09], [0.12, 0.34], [0.085, 0.84], [-0.085, 0.84], [-0.12, 0.34], [-0.3, 0.09]], L = 1.32;
    for (let k = 0; k < 8; k++) { const p = prof[k]!, q = prof[(k + 1) % 8]!, nn = norm([q[1] - p[1], -(q[0] - p[0]), 0]); B.quad([f.at(-L, p[1], p[0]), f.at(L, p[1], p[0]), f.at(L, q[1], q[0]), f.at(-L, q[1], q[0])], [f.az[0] * nn[0], nn[1], f.az[2] * nn[0]], [[-L, k * 0.3], [L, k * 0.3], [L, k * 0.3 + 0.3], [-L, k * 0.3 + 0.3]] as [number, number][], 0, Layer.Concrete); }
    for (const s of [-1, 1]) { const ids = prof.map((p) => B.v(f.at(s * L, p[1], p[0]), [f.ax[0] * s, 0, f.ax[2] * s], p[0], p[1], 0, Layer.Concrete)); for (let k = 1; k < 7; k++) s > 0 ? B.tri(ids[0]!, ids[k + 1]!, ids[k]!) : B.tri(ids[0]!, ids[k]!, ids[k + 1]!); }
  }
  // Shipping container with corrugated sides.
  for (const [x, z, a, col] of [[23.5, -17.5, 0.5, [0.24, 0.42, 0.56, 0.6]], [26.2, -11.2, 0.42, [0.78, 0.26, 0.17, 0.6]]] as [number, number, number, [number, number, number, number]][]) {
    const f = put(x, z, a), L = 3.03, H = 1.3, W = 1.22, n = 44;
    B.t = col;
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const u0 = -L + (2 * L * i) / n, u1 = -L + (2 * L * (i + 1)) / n, ph = i % 4, w0 = W - (ph === 1 || ph === 2 ? 0.036 : 0), w1 = W - (ph === 0 || ph === 1 ? 0.036 : 0), sl = (w1 - w0) / (u1 - u0);
      const nn = norm([f.az[0] * s - f.ax[0] * sl, 0, f.az[2] * s - f.ax[2] * sl]);
      const q = [f.at(u0, 0.16, w0 * s), f.at(u1, 0.16, w1 * s), f.at(u1, 2 * H, w1 * s), f.at(u0, 2 * H, w0 * s)], uv: [number, number][] = [[u0 + a, 0], [u1 + a, 0], [u1 + a, 2.4], [u0 + a, 2.4]];
      s > 0 ? B.quad(q, nn, uv, 0, Layer.Steel) : B.quad(q.reverse(), nn, uv.reverse(), 0, Layer.Steel);
    }
    bevelBox(B, f.at(0, 2 * H, 0), [f.ax, Y, f.az], [L, 0.03, W], 0, Layer.Steel, 0.01, a);
    for (const s of [-1, 1]) { bevelBox(B, f.at(s * L, H + 0.05, 0), [f.ax, Y, f.az], [0.03, H - 0.05, W - 0.04], 0, Layer.Steel, 0.005, s + a); for (const w of [-1, 1]) bevelBox(B, f.at(s * L, H, w * W), [f.ax, Y, f.az], [0.06, H + 0.03, 0.06], 0, Layer.Steel, 0.01, s); for (const w of [-0.8, -0.3, 0.3, 0.8]) tube(B, [f.at(s * (L + 0.06), 0.25, w), f.at(s * (L + 0.06), 2.45, w)], 0.022, 6, 0, Layer.Steel); }
    for (const w of [-1, 1]) bevelBox(B, f.at(0, 0.08, w * W), [f.ax, Y, f.az], [L, 0.09, 0.05], 0, Layer.Steel, 0.01, w);
  }
  // Timber stack.
  { const f = put(-24.5, 13.5, 1.1); for (let y = 0; y < 5; y++) for (let k = 0; k < 6; k++) { const t = 0.8 + r() * 0.35; B.t = [t, t, t * 0.98, 0.5]; bevelBox(B, f.at((r() - 0.5) * 0.22, 0.12 + y * 0.115, -0.62 + k * 0.25), [f.ax, Y, f.az], [2.1, 0.05, 0.11], 0, Layer.Timber, 0.004, r() * 9); } for (const u of [-1.4, 0, 1.4]) bevelBox(B, f.at(u, 0.04, 0), [f.ax, Y, f.az], [0.05, 0.05, 0.75], 0, Layer.Timber, 0.004, u); }
  // Spoil heaps.
  for (const [cx, cz, R, H] of [[-26, -21, 5.2, 2.1], [-21.5, -25, 3.6, 1.35], [29, 6, 4.2, 1.5]] as [number, number, number, number][]) {
    const N = 26, A = 40, s0 = B.n, i0 = B.idx.length, y0 = groundHeight(cx, cz);
    B.t = [1.05, 1, 0.95, 0.5];
    for (let i = 0; i <= N; i++) for (let k = 0; k <= A; k++) { const q = i / N, a = (k / A) * 6.2832, w = 1 + 0.16 * Math.sin(a * 2 + cx) + 0.1 * Math.sin(a * 5 + cz) + 0.05 * Math.sin(a * 9), x = Math.cos(a) * R * q * w, z = Math.sin(a) * R * q * w; const hh = H * (Math.max(0, 1 - q * 1.03) ** 0.92) + (q < 0.97 ? 0.10 * Math.sin(x * 3.1 + 1) * Math.sin(z * 2.7) + 0.05 * Math.sin(x * 7.7) * Math.sin(z * 8.3) : 0) * Math.min(1, (1 - q) * 4) - (q > 0.99 ? 0.25 : 0); B.v([cx + x, y0 + hh, cz + z], [0, 1, 0], x + z * 0.3, z - x * 0.3 + hh, 0, Layer.Dirt); if (i && k) { const p = s0 + i * (A + 1) + k; B.tri(p, p - 1, p - A - 1); B.tri(p - 1, p - A - 2, p - A - 1); } }
    smoothFrom(B, s0, i0);
  }
  return stage.add(B.geometry());
}
function smoothFrom(B: Buf, s0: number, i0: number) {
  const g = new Map<number, V3>(), P = (i: number): V3 => [B.pos[i * 3]!, B.pos[i * 3 + 1]!, B.pos[i * 3 + 2]!];
  for (let t = i0; t < B.idx.length; t += 3) { const [a, b, c] = [B.idx[t]!, B.idx[t + 1]!, B.idx[t + 2]!], n = cross(sub(P(b), P(a)), sub(P(c), P(a))); for (const v of [a, b, c]) { const q = g.get(v) ?? [0, 0, 0]; g.set(v, [q[0] + n[0], q[1] + n[1], q[2] + n[2]]); } }
  for (const [v, n] of g) { const u = norm(n); for (let k = 0; k < 3; k++) B.nrm[v * 3 + k] = u[k]!; }
  void s0; void basis;
}
