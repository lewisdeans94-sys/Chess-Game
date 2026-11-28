import { describe, expect, it } from 'vitest';
import { Rng, seedRng } from './rng';

function draw(seed: string, n: number): number[] {
  const rng = new Rng(seedRng(seed));
  return Array.from({ length: n }, () => rng.nextU32());
}

describe('seeded RNG', () => {
  it('is deterministic for a seed', () => {
    expect(draw('run-42', 50)).toEqual(draw('run-42', 50));
  });

  it('differs between similar seeds', () => {
    expect(draw('run-42', 10)).not.toEqual(draw('run-43', 10));
  });

  it('numeric and string seeds are interchangeable', () => {
    expect(seedRng(7)).toEqual(seedRng('7'));
  });

  it('can be serialised mid-stream and resumed exactly', () => {
    const rng = new Rng(seedRng('resume'));
    for (let i = 0; i < 17; i++) rng.next();
    const saved = JSON.parse(JSON.stringify(rng.state));
    const resumed = new Rng(saved);
    const a = Array.from({ length: 20 }, () => rng.nextU32());
    const b = Array.from({ length: 20 }, () => resumed.nextU32());
    expect(b).toEqual(a);
  });

  it('never mutates the state it was built from', () => {
    const state = seedRng('immutable');
    const copy = { ...state };
    const rng = new Rng(state);
    rng.next();
    expect(state).toEqual(copy);
  });

  it('next() stays in [0, 1)', () => {
    const rng = new Rng(seedRng('range'));
    for (let i = 0; i < 10_000; i++) {
      const x = rng.next();
      expect(x >= 0 && x < 1).toBe(true);
    }
  });

  it('int() covers the inclusive range roughly uniformly', () => {
    const rng = new Rng(seedRng('uniform'));
    const counts = new Array(6).fill(0) as number[];
    const n = 60_000;
    for (let i = 0; i < n; i++) counts[rng.int(1, 6) - 1]!++;
    for (const c of counts) expect(Math.abs(c - n / 6)).toBeLessThan(n * 0.01);
  });

  it('int() rejects bad ranges', () => {
    const rng = new Rng(seedRng('x'));
    expect(() => rng.int(3, 2)).toThrow();
    expect(() => rng.int(0.5, 2)).toThrow();
    expect(rng.int(4, 4)).toBe(4);
  });

  it('shuffle() is a permutation and leaves the input alone', () => {
    const rng = new Rng(seedRng('shuffle'));
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = rng.shuffle(input);
    expect(out.slice().sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('pick() and weighted() respect their inputs', () => {
    const rng = new Rng(seedRng('pick'));
    expect(() => rng.pick([])).toThrow();
    const tally = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 20_000; i++) {
      const v = rng.weighted([
        { value: 'a' as const, weight: 50 },
        { value: 'b' as const, weight: 50 },
        { value: 'c' as const, weight: 0 },
      ]);
      tally[v]++;
    }
    expect(tally.c).toBe(0);
    expect(Math.abs(tally.a - tally.b)).toBeLessThan(800);
    expect(() => rng.weighted([{ value: 1, weight: 0 }])).toThrow();
  });
});
