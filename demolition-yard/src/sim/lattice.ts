/**
 * Structural solver. Every piece is a rigid block with six degrees of freedom; every bond is a short elastic
 * beam (axial, shear, bending, torsion) between two blocks, or between a block and the ground. Each step solves
 * (M/h² + K) x = f + M/h² (x0 + h v0) by preconditioned conjugate gradients, so loads travel, structures sway,
 * and removing a support gives the real dynamic overshoot. Stresses then come from the beam forces.
 */
import { BF } from './blueprint';
import type { SimData } from './blueprint';

/** Stiffness is scaled down so sway is visible and the solve stays cheap. Force distribution is unaffected. */
const SOFT = 0.05;

/** Fields kept per bond. */
const S = 30;

export class Lattice {
  readonly x: Float64Array;
  readonly v: Float64Array;
  /** External load per piece: force and torque about its centre. */
  readonly f: Float64Array;
  /** 0 gone, 1 intact, 2 cracked: the faces still press and rub on each other but cannot pull. */
  readonly alive: Uint8Array;
  /** Whether a bond carries load in the current solve (cracked bonds only while they are closed). */
  private readonly active: Uint8Array;
  readonly damage: Float32Array;
  /** Highest load ratio per piece (1 = at its limit), for the stress view. */
  readonly ratio: Float32Array;
  /** Bonds of each piece. */
  readonly adj: number[][];
  private readonly k: Float64Array;
  private readonly minv: Float64Array;
  private readonly b: Float64Array;
  private readonly r: Float64Array;
  private readonly z: Float64Array;
  private readonly p: Float64Array;
  private readonly q: Float64Array;
  iterations = 0;

  constructor(readonly d: SimData) {
    const n = d.n;
    const arr = () => new Float64Array(n * 6);
    this.x = arr(); this.v = arr(); this.f = arr(); this.b = arr(); this.r = arr(); this.z = arr(); this.p = arr(); this.q = arr();
    this.minv = new Float64Array(n * 36);
    this.ratio = new Float32Array(n);
    const B = d.bonds.count;
    this.alive = new Uint8Array(B).fill(1);
    this.active = new Uint8Array(B).fill(1);
    this.damage = new Float32Array(B);
    this.adj = Array.from({ length: n }, () => []);
    this.k = new Float64Array(B * S);
    for (let i = 0; i < B; i++) {
      const a = d.bonds.a[i]!, b = d.bonds.b[i]!, f = d.bonds.f, o = i * BF, k = this.k, s = i * S;
      this.adj[a]!.push(i);
      if (b >= 0) this.adj[b]!.push(i);
      for (let c = 0; c < 3; c++) { k[s + c] = f[o + c]! - d.c[a * 3 + c]!; k[s + 3 + c] = b >= 0 ? f[o + c]! - d.c[b * 3 + c]! : 0; }
      for (let c = 0; c < 9; c++) k[s + 6 + c] = f[o + 3 + c]!;
      const A = f[o + 12]!, i1 = f[o + 13]!, i2 = f[o + 14]!, h1 = f[o + 15]!, h2 = f[o + 16]!, L = f[o + 17]!, E = f[o + 18]! * SOFT;
      k[s + 15] = (E * A) / L; k[s + 16] = (0.35 * E * A) / L;
      k[s + 17] = (0.4 * E * (i1 + i2)) / L; k[s + 18] = (E * i1) / L; k[s + 19] = (E * i2) / L;
      k[s + 20] = 1 / A; k[s + 21] = h1 / i1; k[s + 22] = h2 / i2; k[s + 23] = Math.hypot(h1, h2) / (i1 + i2);
      k[s + 24] = 1 / f[o + 19]!; k[s + 25] = f[o + 20]!; k[s + 26] = 1 / f[o + 21]!; k[s + 27] = f[o + 22]!; k[s + 28] = f[o + 23]!;
      k[s + 29] = (0.5 * f[o + 19]! + 0.5 * f[o + 20]!) * A;
    }
  }

  /** Marks a bond as failed. It keeps resisting compression unless it is gone altogether. */
  crack(i: number, gone: boolean) { this.alive[i] = gone ? 0 : 2; this.active[i] = gone ? 0 : 1; }

  /** Rough force a bond can pass on before it lets go. */
  capacity(b: number) { return this.k[b * S + 29]!; }

  /**
   * The most force piece c can pass to its neighbours in direction (x, y, z) before it is knocked loose. The
   * bonds nearest an impact fail first and stop transmitting, so impact loads are capped with this.
   */
  localCapacity(c: number, x: number, y: number, z: number): number {
    const { k, d } = this, l = 1 / (Math.hypot(x, y, z) || 1);
    let sum = 0;
    for (const i of this.adj[c]!) {
      if (this.alive[i] !== 1) continue;
      const s = i * S, side = d.bonds.a[i] === c ? this.facing(i) : -this.facing(i);
      const u = (k[s + 6]! * x + k[s + 7]! * y + k[s + 8]! * z) * l * side, uu = u * u;
      sum += (uu * (u > 0 ? 1 / k[s + 26]! : 1 / k[s + 24]!) + (1 - uu) * k[s + 25]!) / k[s + 20]!;
    }
    return sum;
  }
  /** +1 when the stored normal points from piece a towards the bond. */
  private facing(i: number) { const { k } = this, s = i * S; return k[s]! * k[s + 6]! + k[s + 1]! * k[s + 7]! + k[s + 2]! * k[s + 8]! >= 0 ? 1 : -1; }

  /** y += K x over the given bonds. */
  private mulK(bonds: Int32Array | number[], x: Float64Array, y: Float64Array) {
    const { k, active, alive } = this, ba = this.d.bonds.a, bb = this.d.bonds.b;
    for (let e = 0; e < bonds.length; e++) {
      const i = bonds[e]!;
      if (!active[i]) continue;
      const s = i * S, a = ba[i]! * 6, b = bb[i]! * 6;
      const rx = k[s]!, ry = k[s + 1]!, rz = k[s + 2]!;
      const ax = x[a + 3]!, ay = x[a + 4]!, az = x[a + 5]!;
      let dx = -(x[a]! + ay * rz - az * ry), dy = -(x[a + 1]! + az * rx - ax * rz), dz = -(x[a + 2]! + ax * ry - ay * rx);
      let px = -ax, py = -ay, pz = -az, qx = 0, qy = 0, qz = 0;
      if (b >= 0) {
        qx = k[s + 3]!; qy = k[s + 4]!; qz = k[s + 5]!;
        const cx = x[b + 3]!, cy = x[b + 4]!, cz = x[b + 5]!;
        dx += x[b]! + cy * qz - cz * qy; dy += x[b + 1]! + cz * qx - cx * qz; dz += x[b + 2]! + cx * qy - cy * qx;
        px += cx; py += cy; pz += cz;
      }
      const nx = k[s + 6]!, ny = k[s + 7]!, nz = k[s + 8]!, ux = k[s + 9]!, uy = k[s + 10]!, uz = k[s + 11]!, wx = k[s + 12]!, wy = k[s + 13]!, wz = k[s + 14]!;
      const cracked = alive[i] === 2, kt = cracked ? k[s + 16]! * 0.4 : k[s + 16]!, dn = (k[s + 15]! - kt) * (dx * nx + dy * ny + dz * nz);
      const Fx = kt * dx + dn * nx, Fy = kt * dy + dn * ny, Fz = kt * dz + dn * nz;
      let Mx = 0, My = 0, Mz = 0;
      if (!cracked) {
        const mn = k[s + 17]! * (px * nx + py * ny + pz * nz), m1 = k[s + 18]! * (px * ux + py * uy + pz * uz), m2 = k[s + 19]! * (px * wx + py * wy + pz * wz);
        Mx = mn * nx + m1 * ux + m2 * wx; My = mn * ny + m1 * uy + m2 * wy; Mz = mn * nz + m1 * uz + m2 * wz;
      }
      y[a] -= Fx; y[a + 1] -= Fy; y[a + 2] -= Fz;
      y[a + 3] -= ry * Fz - rz * Fy + Mx; y[a + 4] -= rz * Fx - rx * Fz + My; y[a + 5] -= rx * Fy - ry * Fx + Mz;
      if (b >= 0) {
        y[b] += Fx; y[b + 1] += Fy; y[b + 2] += Fz;
        y[b + 3] += qy * Fz - qz * Fy + Mx; y[b + 4] += qz * Fx - qx * Fz + My; y[b + 5] += qx * Fy - qy * Fx + Mz;
      }
    }
  }

  /** Rebuilds the 6×6 block preconditioner of the given pieces (call after their bonds change). */
  precondition(cells: Int32Array | number[], ih2: number) {
    const m = new Float64Array(36), K = this.k, d = this.d;
    for (let e = 0; e < cells.length; e++) {
      const c = cells[e]!;
      m.fill(0);
      const mass = d.mass[c]! * ih2;
      m[0] = m[7] = m[14] = mass + 1e-3;
      for (let i = 0; i < 3; i++) m[21 + i * 7] = d.inertia[c * 3 + i]! * ih2 + 1e-3;
      for (const i of this.adj[c]!) {
        if (!this.active[i]) continue;
        const cracked = this.alive[i] === 2, s = i * S, off = d.bonds.a[i] === c ? 0 : 3;
        const rx = K[s + off]!, ry = K[s + off + 1]!, rz = K[s + off + 2]!;
        for (let g = 0; g < 3; g++) {
          const dx = K[s + 6 + g * 3]!, dy = K[s + 7 + g * 3]!, dz = K[s + 8 + g * 3]!;
          const kl = g === 0 ? K[s + 15]! : K[s + 16]! * (cracked ? 0.4 : 1), kr = cracked ? 0 : K[s + 17 + g]!;
          const j = [dx, dy, dz, ry * dz - rz * dy, rz * dx - rx * dz, rx * dy - ry * dx];
          for (let u = 0; u < 6; u++) for (let v = 0; v < 6; v++) m[u * 6 + v] += kl * j[u]! * j[v]!;
          const w = [dx, dy, dz];
          for (let u = 0; u < 3; u++) for (let v = 0; v < 3; v++) m[(u + 3) * 6 + v + 3] += kr * w[u]! * w[v]!;
        }
      }
      invert6(m, this.minv, c * 36);
    }
  }

  /**
   * Advances the elastic state of one connected group. With h = 0 it solves the static equilibrium instead.
   * Returns the largest change, so callers can let quiet structures sleep.
   */
  solve(cells: Int32Array | number[], bonds: Int32Array | number[], h: number, maxIter: number, tol = 1e-4): number {
    const { x, v, f, b, r, z, p, q, minv, d } = this, ih2 = h > 0 ? 1 / (h * h) : 0, N = cells.length;
    let bn = 0;
    for (let e = 0; e < N; e++) {
      const c = cells[e]!, o = c * 6, m = d.mass[c]! * ih2;
      for (let i = 0; i < 6; i++) {
        const mi = i < 3 ? m : d.inertia[c * 3 + i - 3]! * ih2, pred = x[o + i]! + h * v[o + i]!;
        b[o + i] = f[o + i]! + mi * pred;
        z[o + i] = x[o + i]!;
        x[o + i] = pred;
        q[o + i] = mi * pred;
        bn += f[o + i]! * f[o + i]!;
      }
    }
    this.mulK(bonds, x, q);
    let rz = 0;
    // z temporarily holds the old displacement; keep it in v until the end.
    for (let e = 0; e < N; e++) { const o = cells[e]! * 6; for (let i = 0; i < 6; i++) { v[o + i] = z[o + i]!; r[o + i] = b[o + i]! - q[o + i]!; } }
    const pre = () => {
      let s = 0;
      for (let e = 0; e < N; e++) {
        const c = cells[e]!, o = c * 6, w = c * 36;
        for (let i = 0; i < 6; i++) {
          let t = 0;
          for (let j = 0; j < 6; j++) t += minv[w + i * 6 + j]! * r[o + j]!;
          z[o + i] = t;
          s += t * r[o + i]!;
        }
      }
      return s;
    };
    rz = pre();
    for (let e = 0; e < N; e++) { const o = cells[e]! * 6; for (let i = 0; i < 6; i++) p[o + i] = z[o + i]!; }
    let it = 0;
    const stop = tol * tol * (bn + 1);
    for (; it < maxIter && rz > 1e-14; it++) {
      for (let e = 0; e < N; e++) {
        const c = cells[e]!, o = c * 6, m = d.mass[c]! * ih2;
        q[o] = m * p[o]!; q[o + 1] = m * p[o + 1]!; q[o + 2] = m * p[o + 2]!;
        for (let i = 0; i < 3; i++) q[o + 3 + i] = d.inertia[c * 3 + i]! * ih2 * p[o + 3 + i]!;
      }
      this.mulK(bonds, p, q);
      let pq = 0;
      for (let e = 0; e < N; e++) { const o = cells[e]! * 6; for (let i = 0; i < 6; i++) pq += p[o + i]! * q[o + i]!; }
      if (pq <= 0) break;
      const a = rz / pq;
      let rr = 0;
      for (let e = 0; e < N; e++) { const o = cells[e]! * 6; for (let i = 0; i < 6; i++) { x[o + i] += a * p[o + i]!; r[o + i] -= a * q[o + i]!; rr += r[o + i]! * r[o + i]!; } }
      if (rr < stop) { it++; break; }
      const nz = pre(), be = nz / rz;
      rz = nz;
      for (let e = 0; e < N; e++) { const o = cells[e]! * 6; for (let i = 0; i < 6; i++) p[o + i] = z[o + i]! + be * p[o + i]!; }
    }
    this.iterations = it;
    let mv = 0;
    for (let e = 0; e < N; e++) {
      const o = cells[e]! * 6;
      for (let i = 0; i < 6; i++) {
        const nv = h > 0 ? ((x[o + i]! - v[o + i]!) / h) * 0.99 : 0;
        v[o + i] = nv;
        mv = Math.max(mv, Math.abs(nv));
      }
    }
    return mv;
  }

  /**
   * Checks every bond against its material limits (tension, crushing, and shear with friction). Overloaded ones
   * gather damage, the worst first, since a failing bond unloads its neighbours. Failed bonds stay on as cracks
   * while their faces touch, or disappear if they were crushed. Returns the bonds that failed.
   */
  check(cells: Int32Array | number[], bonds: Int32Array | number[], ih2 = 0, apply = true): number[] {
    const { k, x, alive, active, ratio } = this, ba = this.d.bonds.a, bb = this.d.bonds.b, out: number[] = [];
    const over: number[] = [], toggled = new Set<number>();
    let worst = 1;
    for (let e = 0; e < cells.length; e++) ratio[cells[e]!] = 0;
    for (let e = 0; e < bonds.length; e++) {
      const i = bonds[e]!;
      if (!alive[i]) continue;
      const s = i * S, a = ba[i]! * 6, b = bb[i]! * 6;
      const rx = k[s]!, ry = k[s + 1]!, rz = k[s + 2]!, ax = x[a + 3]!, ay = x[a + 4]!, az = x[a + 5]!;
      let dx = -(x[a]! + ay * rz - az * ry), dy = -(x[a + 1]! + az * rx - ax * rz), dz = -(x[a + 2]! + ax * ry - ay * rx), px = -ax, py = -ay, pz = -az;
      if (b >= 0) {
        const qx = k[s + 3]!, qy = k[s + 4]!, qz = k[s + 5]!, cx = x[b + 3]!, cy = x[b + 4]!, cz = x[b + 5]!;
        dx += x[b]! + cy * qz - cz * qy; dy += x[b + 1]! + cz * qx - cx * qz; dz += x[b + 2]! + cx * qy - cy * qx;
        px += cx; py += cy; pz += cz;
      }
      const g = (o: number, X: number, Y: number, Z: number) => X * k[s + o]! + Y * k[s + o + 1]! + Z * k[s + o + 2]!;
      const N = k[s + 15]! * g(6, dx, dy, dz) * k[s + 20]!;
      if (alive[i] === 2) {
        // Closed while pressed together and not sliding; crushed bonds are gone for good.
        const slide = 0.4 * k[s + 16]! * Math.hypot(g(9, dx, dy, dz), g(12, dx, dy, dz)) * k[s + 20]!;
        const on = N < 0 && slide < 0.9 * -N + 2e4 ? 1 : 0;
        if (-N * k[s + 26]! > 1) alive[i] = 0;
        const next = alive[i] ? on : 0;
        if (next !== active[i]) { active[i] = next; toggled.add(ba[i]!); if (bb[i]! >= 0) toggled.add(bb[i]!); }
        continue;
      }
      const V = k[s + 16]! * Math.hypot(g(9, dx, dy, dz), g(12, dx, dy, dz)) * k[s + 20]!;
      const T = Math.abs(k[s + 17]! * g(6, px, py, pz)) * k[s + 23]!;
      const M = Math.abs(k[s + 18]! * g(9, px, py, pz)) * k[s + 21]! + Math.abs(k[s + 19]! * g(12, px, py, pz)) * k[s + 22]!;
      const tension = (N + M) * k[s + 24]!, crush = (M - N) * k[s + 26]!, shear = (V + T) / (k[s + 25]! + k[s + 27]! * Math.max(0, -N));
      const R = Math.max(tension, crush, shear);
      const ia = ba[i]!, ib = bb[i]!;
      if (R > ratio[ia]!) ratio[ia] = R;
      if (ib >= 0 && R > ratio[ib]!) ratio[ib] = R;
      if (apply && R > 1) { over.push(i, R, crush === R ? 1 : 0); if (R > worst) worst = R; }
    }
    for (let e = 0; e < over.length; e += 3) {
      const i = over[e]!, Rr = over[e + 1]!, br = k[i * S + 28]!;
      if (Rr < worst * 0.5) continue;
      const dmg = (this.damage[i]! += br >= 1 ? 1 : (Rr - 1) * br * 2 + 0.02);
      if (dmg < 1) continue;
      out.push(i);
      this.crack(i, over[e + 2] === 1);
    }
    if (toggled.size) this.precondition([...toggled], ih2);
    return out;
  }
}

/** Inverts a 6×6 symmetric positive matrix (Gauss-Jordan) into dst at offset o. */
function invert6(m: Float64Array, dst: Float64Array, o: number) {
  const a = m, inv = dst;
  for (let i = 0; i < 36; i++) inv[o + i] = i % 7 === 0 ? 1 : 0;
  for (let c = 0; c < 6; c++) {
    const p = 1 / a[c * 7]!;
    for (let j = 0; j < 6; j++) { a[c * 6 + j]! *= p; inv[o + c * 6 + j]! *= p; }
    for (let r = 0; r < 6; r++) {
      if (r === c) continue;
      const f = a[r * 6 + c]!;
      if (f === 0) continue;
      for (let j = 0; j < 6; j++) { a[r * 6 + j]! -= f * a[c * 6 + j]!; inv[o + r * 6 + j]! -= f * inv[o + c * 6 + j]!; }
    }
  }
}
