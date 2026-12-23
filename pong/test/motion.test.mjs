import test from 'node:test';
import assert from 'node:assert/strict';
import { along, createFollower, createHold, fingertip, isPointing, mirror, palm, pose, pushReach, reachFrom } from '../js/motion.js';

/** A hand with the index finger up, its tip at `x` in the camera picture. */
function hand(x, { size = 0.16, curled = false, turn = 0 } = {}) {
  const p = Array.from({ length: 21 }, () => [x, 0.7]);
  const put = (i, dx, dy) => {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    p[i] = [x + (dx * c - dy * s) * size, 0.7 + (dx * s + dy * c) * size];
  };
  put(0, 0, 0); put(9, 0.05, -1); put(5, 0, -1);
  if (curled) { put(6, 0, -1.4); put(7, 0, -1.15); put(8, 0, -0.95); } else { put(6, 0, -1.45); put(7, 0, -1.75); put(8, 0, -2); }
  return p;
}

test('moving your finger to your right moves the bat right', () => {
  // The camera faces you, so your right is the left of its picture.
  const reach = reachFrom(0.5, 0.16);
  const right = along(fingertip(mirror(hand(0.35))), reach);
  const left = along(fingertip(mirror(hand(0.65))), reach);
  assert.ok(right > 0.5 && left < 0.5);
});

test('a raised index finger is recognised; a curled or sideways one is not', () => {
  assert.equal(isPointing(hand(0.5), 1), true);
  assert.equal(isPointing(hand(0.5, { curled: true }), 1), false);
  assert.equal(isPointing(hand(0.5, { turn: Math.PI / 2 }), 1), false);
  assert.equal(isPointing(hand(0.5, { turn: 0.4 }), 1), true);
});

test('the place you first hold your finger is the middle of the court', () => {
  assert.ok(Math.abs(along(0.58, reachFrom(0.58, 0.14)) - 0.5) < 1e-9);
});

test('the reach stays inside the picture even when you start near its edge', () => {
  for (const x of [0, 0.1, 0.5, 0.93, 1]) {
    for (const size of [0.03, 0.1, 0.2, 0.5]) {
      const r = reachFrom(x, size);
      assert.ok(r.from >= 0.08 && r.to <= 0.92, `${x} ${size}`);
      assert.ok(r.to - r.from >= 0.299);
    }
  }
});

test('sitting closer makes the reach wider in the picture, so the sweep of the hand stays the same', () => {
  const far = reachFrom(0.5, 0.13);
  const near = reachFrom(0.5, 0.2);
  const sweep = (r, size) => (r.to - r.from) / size;
  assert.ok(Math.abs(sweep(far, 0.13) - sweep(near, 0.2)) < 1e-9);
});

test('a player who drifts sideways takes the reach with them, but small overshoots leave it alone', () => {
  const reach = reachFrom(0.5, 0.12);
  assert.equal(pushReach(reach, reach.to + 0.02), reach);
  const pushed = pushReach(reach, 0.86);
  assert.ok(Math.abs(along(0.86, pushed) - 1.12) < 1e-9);
  assert.ok(Math.abs((pushed.to - pushed.from) - (reach.to - reach.from)) < 1e-9);
  // It never slides so far that the hand would have to leave the picture.
  for (const x of [-1, 0, 1, 2]) {
    const r = pushReach(reach, x);
    assert.ok(r.from > 0.089 && r.to < 0.911, `${x}: ${r.from} ${r.to}`);
  }
});

test('the drawn hand is the same whatever its size and place in the picture', () => {
  const a = pose(hand(0.3, { size: 0.1 }), 0.75);
  const b = pose(hand(0.6, { size: 0.22 }), 0.75);
  assert.deepEqual(a[8], [0, 0]);
  a.forEach(([x, y], i) => assert.ok(Math.hypot(x - b[i][0], y - b[i][1]) < 1e-9));
});

test('a game starts once a raised finger has been held still for a moment, and not before', () => {
  const run = (path, seconds = 3) => {
    const hold = createHold(0.8);
    for (let t = 0; t < seconds; t += 1 / 30) {
      const [up, x] = path(t);
      hold.sample(up, x, 0.13, t + 5);
      if (hold.progress === 1) return { at: t, x: hold.x };
    }
    return null;
  };
  const still = run((t) => [true, 0.44 + 0.004 * Math.sin(t * 40)]);
  assert.ok(still.at > 0.7 && still.at < 1, `after ${still.at} s`);
  assert.ok(Math.abs(still.x - 0.44) < 0.01);
  assert.equal(run(() => [false, 0.5]), null, 'a hand that is not pointing');
  assert.equal(run(() => [false, null]), null, 'no hand');
  assert.equal(run((t) => [true, 0.5 + 0.2 * Math.sin(t * 6)]), null, 'a finger that keeps moving');
  const settles = run((t) => [true, t < 1 ? 0.3 + 0.3 * t : 0.6]);
  assert.ok(settles.at > 1.4 && Math.abs(settles.x - 0.6) < 0.02, JSON.stringify(settles));
});

/** Feeds the follower a path as a 30 fps camera with `delay` seconds of lag, and reads it at 60 fps. */
function follow(path, { delay = 0.08, noise = 0, seconds = 6 } = {}) {
  const f = createFollower();
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const out = [];
  let next = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    while (next + delay <= t) { f.sample(path(next) + rand() * noise, next); next += 1 / 30; }
    const x = f.at(t, 1 / 60);
    if (x !== null && t > 1) out.push([t, x]);
  }
  return out;
}

test('a still finger gives a still bat', () => {
  const xs = follow(() => 0.5, { noise: 0.005 }).map(([, x]) => x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.008, `wobble ${Math.max(...xs) - Math.min(...xs)}`);
});

test('a sweeping finger is followed with little lag and little overshoot', () => {
  const path = (t) => 0.5 + 0.4 * Math.sin(2 * Math.PI * 0.6 * t); // a full sweep and back every 1.7 s
  const out = follow(path);
  const error = (lag) => Math.sqrt(out.reduce((s, [t, x]) => s + (x - path(t - lag)) ** 2, 0) / out.length);
  let best = 0;
  for (let lag = -0.05; lag < 0.2; lag += 0.002) if (error(lag) < error(best)) best = lag;
  assert.ok(best < 0.05, `lag ${best}`); // the camera alone is 80 ms behind here
  const peak = Math.max(...out.map(([, x]) => x));
  assert.ok(peak < 0.93, `overshoot to ${peak}`);
});
