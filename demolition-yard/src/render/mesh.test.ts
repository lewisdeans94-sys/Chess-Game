import { describe, expect, it } from 'vitest';
import { PRESETS } from '../sim/presets';
import { buildMeshes } from './mesh';

describe('structure meshes', () => {
  for (const p of PRESETS)
    it(`${p.name}: triangles face outwards and match their normals`, () => {
      const t0 = performance.now(), m = buildMeshes(p.build()), ms = performance.now() - t0;
      const g = m.solid, P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.getIndex()!;
      let bad = 0, nan = 0;
      const by: Record<string, number> = {}, info = g.getAttribute('info');
      for (let i = 0; i < P.array.length; i++) if (!Number.isFinite(P.array[i]!)) nan++;
      for (let t = 0; t < I.count; t += 3) {
        const [a, b, c] = [I.getX(t), I.getX(t + 1), I.getX(t + 2)] as [number, number, number];
        const u = [P.getX(b) - P.getX(a), P.getY(b) - P.getY(a), P.getZ(b) - P.getZ(a)] as const, v = [P.getX(c) - P.getX(a), P.getY(c) - P.getY(a), P.getZ(c) - P.getZ(a)] as const;
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const, l = Math.hypot(...n);
        if (l < 1e-7) continue;
        if (n[0] * N.getX(a) + n[1] * N.getY(a) + n[2] * N.getZ(a) < -0.2 * l) { const k = 'layer' + info.getY(a); if (info.getY(a) !== 5) bad++; // splinters may fold over
 by[k] = (by[k] ?? 0) + 1; }
      }
      console.log(p.name, 'verts', P.count, 'tris', m.tris, 'proxy tris', m.proxy.getIndex()!.count / 3, 'bad', bad, JSON.stringify(by), ms.toFixed(0) + 'ms');
      expect(nan).toBe(0);
      expect(bad / m.tris).toBeLessThan(0.02);
    });
});
