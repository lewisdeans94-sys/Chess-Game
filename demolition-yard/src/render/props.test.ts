import { expect, it } from 'vitest';
import type * as THREE from 'three';
import { Crane, ironBall, yardProps } from './crane';

/** Counts triangles that face against their own normals. */
function flipped(g: THREE.BufferGeometry) {
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.getIndex()!;
  let bad = 0;
  for (let t = 0; t < I.count; t += 3) {
    const [a, b, c] = [I.getX(t), I.getX(t + 1), I.getX(t + 2)] as [number, number, number], v = (i: number) => [P.getX(i), P.getY(i), P.getZ(i)] as [number, number, number], p = v(a), q = v(b), r = v(c);
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const, w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]] as const, n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]] as const, l = Math.hypot(...n);
    if (l > 1e-9 && n[0] * N.getX(a) + n[1] * N.getY(a) + n[2] * N.getZ(a) < -0.2 * l) bad++;
  }
  return bad / (I.count / 3);
}

it('crane, ball and yard props face outwards', () => {
  const made: THREE.BufferGeometry[] = [], stage = { add: (g: THREE.BufferGeometry) => { made.push(g); return { position: { set() {} }, userData: {} }; } };
  yardProps(stage as never);
  new Crane(stage as never, 13);
  made.push(ironBall(0.2, false));
  for (const g of made) expect(flipped(g)).toBeLessThan(0.02);
});
