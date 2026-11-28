import type { RngState } from './types';

/**
 * Seeded, serialisable pseudo-random number generator (sfc32).
 *
 * All randomness in the game must come from here so a run can be replayed
 * from its seed. The generator's whole state is four 32-bit integers, stored
 * as plain data (`RngState`) inside game state.
 */

/** Hash a string seed into four 32-bit words (cyrb128). */
function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Create a fresh generator state from a seed string or number. */
export function seedRng(seed: string | number): RngState {
  const [a, b, c, d] = cyrb128(String(seed));
  const state: RngState = { a, b, c, d };
  // Discard the first outputs so similar seeds diverge quickly.
  const rng = new Rng(state);
  for (let i = 0; i < 15; i++) rng.nextU32();
  return rng.state;
}

/**
 * A thin, mutable wrapper over an `RngState`. Construct one from a state,
 * draw numbers, then read `.state` back to store the advanced state.
 * The constructor copies its input, so the original state is never mutated.
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(state: RngState) {
    this.a = state.a >>> 0;
    this.b = state.b >>> 0;
    this.c = state.c >>> 0;
    this.d = state.d >>> 0;
  }

  /** The current state as plain data (a fresh copy). */
  get state(): RngState {
    return { a: this.a, b: this.b, c: this.c, d: this.d };
  }

  /** Next unsigned 32-bit integer. */
  nextU32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) >>> 0;
    this.c = (this.c + t) >>> 0;
    return t;
  }

  /** Float in [0, 1). */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Invalid range [${min}, ${max}]`);
    }
    const span = max - min + 1;
    // Rejection sampling to avoid modulo bias.
    const limit = Math.floor(4294967296 / span) * span;
    let x = this.nextU32();
    while (x >= limit) x = this.nextU32();
    return min + (x % span);
  }

  /** True with the given probability (0..1). */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** A uniformly random element. Throws on an empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Cannot pick from an empty array');
    return items[this.int(0, items.length - 1)] as T;
  }

  /** A new array with the items in random order (Fisher–Yates). */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = out[i] as T;
      out[i] = out[j] as T;
      out[j] = tmp;
    }
    return out;
  }

  /** Pick by weight. Weights must be non-negative with a positive sum. */
  weighted<T>(entries: readonly { value: T; weight: number }[]): T {
    let total = 0;
    for (const e of entries) {
      if (e.weight < 0) throw new RangeError('Weights must be non-negative');
      total += e.weight;
    }
    if (total <= 0) throw new RangeError('Total weight must be positive');
    let roll = this.next() * total;
    for (const e of entries) {
      roll -= e.weight;
      if (roll < 0) return e.value;
    }
    // Floating-point fallthrough: return the last positive-weight entry.
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (e && e.weight > 0) return e.value;
    }
    throw new Error('unreachable');
  }
}
