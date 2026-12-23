// From hand points to a bat position. Pure maths, no browser APIs.
//
// A hand is 21 points as [x, y] fractions of the camera picture. The ones used here: 0 wrist, 5–8 index
// finger from knuckle to tip, 9 middle knuckle. The camera sees you from the front, so its left is your
// right; `mirror` turns that round, and everything after it is from the player's point of view.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TIP = 8;
const MARGIN = 0.09; // kept clear at each side of the picture, where a hand would be cut off and lost

export const mirror = (points) => points.map(([x, y]) => [1 - x, y]);

export const fingertip = (points) => points[TIP][0];

/** `shape` is the picture's height over its width, so distances come out in picture widths. */
const distance = (a, b, shape) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * shape);

export const palm = (points, shape) => distance(points[0], points[9], shape);

/** Is the index finger held up: straight, and pointing more up than sideways? */
export function isPointing(points, shape) {
  const [knuckle, middle, last, tip] = [points[5], points[6], points[7], points[TIP]];
  const length = distance(knuckle, tip, shape);
  const bones = distance(knuckle, middle, shape) + distance(middle, last, shape) + distance(last, tip, shape);
  const up = (knuckle[1] - tip[1]) * shape;
  return length > bones * 0.9 && up > length * 0.6 && length > palm(points, shape) * 0.45;
}

/**
 * The stretch of the picture that covers the whole court. It is centred where the player first holds the
 * finger still, and scaled by the size of the hand, so it takes the same comfortable sweep (about 25 cm)
 * whether they sit close to the camera or far from it.
 */
export function reachFrom(x, palmSize) {
  const half = clamp(palmSize * 1.35, 0.15, 0.3);
  const middle = clamp(x, half + MARGIN, 1 - half - MARGIN);
  return { from: middle - half, to: middle + half };
}

/** Where along the court a finger is: 0 left wall, 1 right wall, and past those when it goes further. */
export const along = (x, reach) => (x - reach.from) / (reach.to - reach.from);

/**
 * Going well past the end of the reach pulls it along, the way a mouse pointer stops at the edge of a screen.
 * A player who drifts sideways during a game never runs out of court.
 */
export function pushReach(reach, x, slack = 0.12) {
  const at = along(x, reach);
  const past = at < -slack ? at + slack : at > 1 + slack ? at - 1 - slack : 0;
  if (!past) return reach;
  const shift = clamp(past * (reach.to - reach.from), MARGIN - reach.from, 1 - MARGIN - reach.to);
  return { from: reach.from + shift, to: reach.to + shift };
}

/** The hand as a drawing: its points measured from the fingertip, in palm lengths, whatever its size or place. */
export function pose(points, shape) {
  const size = palm(points, shape) || 1;
  const [x0, y0] = points[TIP];
  return points.map(([x, y]) => [(x - x0) / size, ((y - y0) * shape) / size]);
}

/**
 * Waits for a finger that points up and stays put. `progress` runs from 0 to 1 as it does, and falls back when
 * it moves off or drops. `x` and `palm` are where it settled and how big the hand looked there.
 */
export function createHold(seconds = 0.8) {
  let time = null; // of the last reading
  const hold = {
    x: null, palm: 0, progress: 0,
    sample(pointing, x, size, seen) {
      const dt = time === null ? 0 : clamp(seen - time, 0, 0.1);
      time = seen;
      let steady = false;
      if (pointing) {
        if (hold.x === null) { hold.x = x; hold.palm = size; }
        steady = Math.abs(x - hold.x) < size * 0.3;
        const follow = 1 - Math.exp(-dt / 0.3);
        hold.x += (x - hold.x) * follow;
        hold.palm += (size - hold.palm) * follow;
      }
      hold.progress = clamp(hold.progress + (steady ? dt / seconds : -dt / 0.3), 0, 1);
    },
    reset() { time = hold.x = null; hold.progress = 0; },
  };
  return hold;
}

/**
 * Turns camera samples (about 30 a second, already old when they arrive) into a smooth position for every
 * drawn frame. A still finger is steadied hard and a moving one hardly at all; once it moves with purpose,
 * its speed carries the position forward to make up for the camera's delay. The settings come from a search
 * over human-like reaches, sweeps and holds with an 80 ms delay: less than half the lag of the raw samples
 * on a sweep, and a steadier bat at rest.
 */
export function createFollower({ steady = 0.6, quick = 24, settle = 20, moving = 0.15, lead = 0.88, longest = 0.12, ease = 0.02 } = {}) {
  let x = null; // steadied position
  let v = 0; // its speed, per second
  let time = 0; // when the camera saw it, in seconds
  let shown = null;
  const blend = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return {
    sample(value, seen) {
      const dt = seen - time;
      if (x === null || dt > 0.4) { x = value; v = 0; time = seen; return; }
      if (dt <= 0) return;
      const step = (value - x) * blend(steady + quick * Math.abs((value - x) / dt), dt);
      x += step;
      v += (step / dt - v) * blend(settle, dt);
      time = seen;
    },
    /** Position to draw at `now`, given `dt` seconds since the last drawn frame. */
    at(now, dt) {
      if (x === null) return null;
      const purpose = clamp((Math.abs(v) - moving * 0.4) / moving, 0, 1);
      const goal = x + v * purpose * lead * clamp(now - time, 0, longest);
      shown = shown === null ? goal : shown + (goal - shown) * (1 - Math.exp(-dt / ease));
      return shown;
    },
    reset() { x = shown = null; v = 0; },
  };
}
