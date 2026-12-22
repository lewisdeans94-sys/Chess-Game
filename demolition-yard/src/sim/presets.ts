/** The structures in the yard. */
import { BRICK_L, Builder } from './blueprint';
import type { Blueprint, Cell, Opening } from './blueprint';
import type { V3 } from './geom';
import { Mat } from './materials';

export interface Preset { id: string; name: string; blurb: string; build: () => Blueprint }

/** Two-storey brick warehouse with concrete floors on a central row of columns. */
function warehouse(): Blueprint {
  const b = new Builder('Brick warehouse', 7);
  const L = BRICK_L, W = 40 * L, D = 28 * L, x0 = -W / 2, z0 = -D / 2, t = 0.1125;
  const slab = 0.2;
  for (let s = 0; s < 2; s++) {
    const y = s * 3.2;
    const win = (n: number, total: number): Opening[] => {
      const o: Opening[] = [], pitch = Math.floor(total / n), w = 5;
      for (let i = 0; i < n; i++) { const a = i * pitch + Math.floor((pitch - w) / 2); o.push({ a0: a * L, a1: (a + w) * L, y0: y + 0.9, y1: y + 2.4, glass: true }); }
      return o;
    };
    const shift = (ops: Opening[], d: number) => ops.map((o) => ({ ...o, a0: o.a0 + d, a1: o.a1 + d }));
    const front = shift(win(4, 40), x0);
    // A wide loading door in the middle of the front wall.
    const door: Opening = { a0: x0 + 15 * L, a1: x0 + 25 * L, y0: y, y1: y + 2.4 };
    const f = s === 0 ? [front[0]!, door, front[3]!] : front;
    b.brickWall({ ax: 0, at: -z0 - t, from: x0, to: -x0, y0: y, rows: 10, openings: f });
    b.brickWall({ ax: 0, at: z0 + t, from: x0, to: -x0, y0: y, rows: 10, openings: shift(win(4, 40), x0) });
    for (const side of [-1, 1]) b.brickWall({ ax: 2, at: side * (W / 2 - t), from: z0 + 2 * t, to: -z0 - 2 * t, y0: y, rows: 10, openings: shift(win(3, 26), z0 + 2 * t) });
    for (const x of [-1.5, 1.5]) b.solid(Mat.Concrete, [x, y + 1.35, 0], [0.16, 1.35, 0.16], [1, 3, 1]);
    b.solid(Mat.Concrete, [0, y + 2.85, 0], [W / 2 - 2 * t, 0.15, 0.15], [8, 1, 1], { grain: 0 });
    b.solid(Mat.Concrete, [0, y + 3 + slab / 2, 0], [W / 2, slab / 2, D / 2], [8, 1, 6], { grain: 0 });
  }
  const py = 6.4;
  b.brickWall({ ax: 0, at: -z0 - t, from: x0, to: -x0, y0: py, rows: 2 });
  b.brickWall({ ax: 0, at: z0 + t, from: x0, to: -x0, y0: py, rows: 2 });
  for (const side of [-1, 1]) b.brickWall({ ax: 2, at: side * (W / 2 - t), from: z0 + 2 * t, to: -z0 - 2 * t, y0: py, rows: 2 });
  return b.finish();
}

/** Five-storey reinforced concrete frame with glazed bays. */
function office(): Blueprint {
  const b = new Builder('Concrete office', 11);
  const nx = 3, nz = 2, P = 3.6, H = 3, c = 0.19, beam = 0.36, slab = 0.2, W = nx * P, D = nz * P;
  for (let s = 0; s < 5; s++) {
    const y = s * H, colH = H - beam - slab;
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) b.solid(Mat.Concrete, [-W / 2 + i * P, y + colH / 2, -D / 2 + k * P], [c, colH / 2, c], [1, 3, 1]);
    const by = y + colH + beam / 2;
    for (let k = 0; k <= nz; k++) b.solid(Mat.Concrete, [0, by, -D / 2 + k * P], [W / 2 + c, beam / 2, c], [nx * 3, 1, 1], { grain: 0 });
    for (let i = 0; i <= nx; i++) for (let k = 0; k < nz; k++) b.solid(Mat.Concrete, [-W / 2 + i * P, by, -D / 2 + (k + 0.5) * P], [c * 0.8, beam / 2, P / 2 - c], [1, 1, 3], { grain: 2 });
    b.solid(Mat.Concrete, [0, y + H - slab / 2, 0], [W / 2 + 0.45, slab / 2, D / 2 + 0.45], [9, 1, 6], { grain: 0 });
    if (s === 0) continue;
    for (let i = 0; i < nx; i++) for (const side of [-1, 1]) b.window(0, [-W / 2 + (i + 0.5) * P, y + colH / 2, (side * D) / 2], P - 2 * c, colH, 3);
    for (let k = 0; k < nz; k++) for (const side of [-1, 1]) b.window(2, [(side * W) / 2, y + colH / 2, -D / 2 + (k + 0.5) * P], P - 2 * c, colH, 3);
  }
  return b.finish();
}

/** A tall tapering factory chimney. */
function chimney(): Blueprint {
  const b = new Builder('Factory chimney', 3);
  const H = 25.2, ring = 0.6, n = Math.round(H / ring);
  const r = (y: number) => 1.65 - 0.75 * (y / H), t = (y: number) => 0.42 - 0.16 * (y / H);
  for (let i = 0; i < n; i++) {
    const y0 = i * ring, y1 = y0 + ring;
    const cap = i >= n - 2 && i < n - 1 ? 0.09 : 0;
    b.ring({ c: [0, 0, 0], y0, y1, r0: r(y0) + cap, r1: r(y1) + cap, t0: t(y0) + cap, t1: t(y1) + cap, seg: 12, off: (i % 2) * 0.5, skip: i < 3 ? (a) => Math.abs(Math.sin(a) + 1) < 0.04 : undefined });
  }
  return b.finish();
}

/** Steel truss footbridge with a concrete deck on concrete piers. */
function bridge(): Blueprint {
  const b = new Builder('Truss bridge', 5);
  const N = 8, P = 2.7, L = N * P, w = 1.9, y0 = 4.4, TH = 2.7, s = 0.2, pl = 0.17;
  const nodes: { bot: Cell[]; top: Cell[] }[] = [];
  for (const side of [-1, 1]) {
    const z = side * w, bot: Cell[] = [], top: Cell[] = [];
    const plate = (x: number, y: number) => b.solid(Mat.Steel, [x, y, z], [pl, pl, 0.1], [1, 1, 1], { fill: 0.5, jitter: 0, tint: 0.4 })[0]!;
    for (let i = 0; i <= N; i++) bot.push(plate(-L / 2 + i * P, y0));
    for (let i = 1; i < N; i++) top.push(plate(-L / 2 + i * P, y0 + TH));
    const link = (p: Cell, q: Cell, n: number, k: number) => {
      const cs = b.strut(Mat.Steel, p.c, q.c, k, s, n, { trim: pl * (Math.abs(p.c[1] - q.c[1]) > 0.1 && Math.abs(p.c[0] - q.c[0]) > 0.1 ? 1.44 : 1.01), look: 'ibeam', fill: 0.16, tint: 0.4 });
      const at = (a: V3, c: V3, f: number): V3 => [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, a[2] + (c[2] - a[2]) * f];
      b.joint(cs[0]!, p, at(p.c, q.c, pl / P), 0.0055, 0.2, 'bolted');
      b.joint(cs[cs.length - 1]!, q, at(q.c, p.c, pl / P), 0.0055, 0.2, 'bolted');
    };
    for (let i = 0; i < N; i++) link(bot[i]!, bot[i + 1]!, 2, 0.16);
    for (let i = 0; i + 1 < top.length; i++) link(top[i]!, top[i + 1]!, 2, 0.16);
    for (let i = 1; i < N; i++) link(bot[i]!, top[i - 1]!, 2, 0.12);
    link(bot[0]!, top[0]!, 3, 0.16);
    link(bot[N]!, top[N - 2]!, 3, 0.16);
    for (let i = 1; i < N / 2; i++) { link(top[i - 1]!, bot[i + 1]!, 3, 0.12); link(top[N - 1 - i]!, bot[N - 1 - i]!, 3, 0.12); }
    nodes.push({ bot, top });
  }
  for (let i = 0; i <= N; i++) {
    const a = nodes[0]!.bot[i]!, c = nodes[1]!.bot[i]!;
    const cs = b.strut(Mat.Steel, a.c, c.c, 0.16, 0.24, 3, { trim: 0.105, look: 'ibeam', fill: 0.18, tint: 0.4 });
    b.joint(cs[0]!, a, [a.c[0], a.c[1], a.c[2] + 0.1], 0.006, 0.24, 'bolted');
    b.joint(cs[2]!, c, [c.c[0], c.c[1], c.c[2] - 0.1], 0.006, 0.24, 'bolted');
  }
  for (let i = 1; i < N; i += 2) {
    const a = nodes[0]!.top[i - 1]!, c = nodes[1]!.top[i - 1]!;
    const cs = b.strut(Mat.Steel, a.c, c.c, 0.12, 0.16, 3, { trim: 0.105, look: 'ibeam', fill: 0.18, tint: 0.4 });
    b.joint(cs[0]!, a, [a.c[0], a.c[1], a.c[2] + 0.1], 0.004, 0.16, 'bolted');
    b.joint(cs[2]!, c, [c.c[0], c.c[1], c.c[2] - 0.1], 0.004, 0.16, 'bolted');
  }
  // Deck slab sits on the cross beams.
  b.solid(Mat.Concrete, [0, y0 + 0.12 + 0.09, 0], [L / 2 + 0.15, 0.09, w - 0.2], [22, 1, 4], { grain: 0 });
  for (const x of [-L / 2, 0, L / 2]) for (const side of x === 0 ? [] : [0]) {
    b.solid(Mat.Concrete, [x, y0 - pl - 0.25, side], [0.5, 0.25, w + 0.45], [1, 1, 6], { grain: 2 });
    for (const z of [-w, w]) b.solid(Mat.Concrete, [x, (y0 - pl - 0.5) / 2, z], [0.34, (y0 - pl - 0.5) / 2, 0.34], [1, 5, 1]);
  }
  return b.finish();
}

/** Braced timber tower carrying a full water tank. */
function waterTower(): Blueprint {
  const b = new Builder('Timber water tower', 9);
  const H = 3.2, half = (y: number) => 2.15 - y * 0.0, leg = 0.13, levels = 3, r = half(0);
  const legs: Cell[][] = [];
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const deck = 0.05, girt = 0.11;
  for (let s = 0; s < levels; s++) {
    const y = s * H, colH = H - 2 * girt - deck * 2;
    corners.forEach(([i, k]) => legs.push(b.solid(Mat.Timber, [i * r, y + colH / 2, k * r], [leg, colH / 2, leg], [1, 3, 1])));
    const gy = y + colH + girt;
    for (const k of [-1, 1]) b.solid(Mat.Timber, [0, gy, k * r], [r + 0.35, girt, leg * 0.8], [5, 1, 1], { grain: 0 });
    for (const i of [-1, 1]) b.solid(Mat.Timber, [i * r, gy, 0], [leg * 0.8, girt, r - leg * 0.8], [1, 1, 4], { grain: 2 });
    b.solid(Mat.Timber, [0, gy, 0], [0.08, girt, r - leg * 0.8], [1, 1, 4], { grain: 2 });
    const n = 11, w = (2 * (r + 0.3)) / n;
    for (let i = 0; i < n; i++) b.solid(Mat.Timber, [0, y + H - deck, -r - 0.3 + (i + 0.5) * w], [r + 0.4, deck, w / 2 - 0.008], [3, 1, 1], { grain: 0, look: 'plank' });
    // Cross bracing on all four sides, one diagonal outside the legs and one inside.
    for (let q = 0; q < 4; q++) {
      const [ax, az] = corners[q]!, [bx, bz] = corners[(q + 1) % 4]!;
      const nrm: V3 = [(ax + bx) / 2, 0, (az + bz) / 2];
      for (const d of [0, 1]) {
        const off = (d ? 1 : -1) * (leg + 0.035), y1 = y + 0.35, y2 = y + colH - 0.3;
        const A: V3 = [ax * r + nrm[0] * off, d ? y1 : y2, az * r + nrm[2] * off], B: V3 = [bx * r + nrm[0] * off, d ? y2 : y1, bz * r + nrm[2] * off];
        const cs = b.strut(Mat.Timber, A, B, 0.06, 0.16, 4, { look: 'plank', up: [0, 1, 0] });
        const la = legs[s * 4 + q]!, lb = legs[s * 4 + ((q + 1) % 4)]!;
        const near = (l: Cell[], p: V3) => l.reduce((m, c) => (Math.abs(c.c[1] - p[1]) < Math.abs(m.c[1] - p[1]) ? c : m));
        b.joint(cs[0]!, near(la, A), A, 0.012, 0.12, 'nailed');
        b.joint(cs[3]!, near(lb, B), B, 0.012, 0.12, 'nailed');
      }
    }
  }
  const y = levels * H;
  // Tank: a floor disc, staves in two bands, a lid. The floor pieces carry the weight of the water.
  const R = 1.75, TH = 2.4;
  b.solid(Mat.Timber, [0, y + 0.08, 0], [R * 0.86, 0.08, R * 0.86], [4, 1, 4], { grain: 0, look: 'plank' });
  for (let j = 0; j < 2; j++) b.ring({ c: [0, 0, 0], y0: y + (j * TH) / 2, y1: y + ((j + 1) * TH) / 2, r0: R + 0.28, r1: R + 0.28, t0: 0.09, t1: 0.09, seg: 18, off: j * 0.5, mat: Mat.Timber, rows: 1 });
  b.solid(Mat.Timber, [0, y + TH + 0.05, 0], [R + 0.05, 0.05, R + 0.05], [4, 1, 4], { grain: 0, look: 'plank' });
  return b.finish();
}

export const PRESETS: Preset[] = [
  { id: 'warehouse', name: 'Warehouse', blurb: 'Brick walls, concrete floors', build: warehouse },
  { id: 'office', name: 'Office', blurb: 'Concrete frame, five floors', build: office },
  { id: 'chimney', name: 'Chimney', blurb: 'Brick, 25 metres tall', build: chimney },
  { id: 'bridge', name: 'Bridge', blurb: 'Bolted steel truss', build: bridge },
  { id: 'tower', name: 'Water tower', blurb: 'Braced timber', build: waterTower },
];
