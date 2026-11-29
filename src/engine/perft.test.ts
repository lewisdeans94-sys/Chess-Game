import { describe, expect, it } from 'vitest';
import { fromFen } from './fen';
import { perft } from './rules';

/**
 * Perft counts every leaf of the legal move tree and compares with published
 * reference numbers (chessprogramming.org/Perft_Results). Any bug in move
 * generation, check detection, en passant or promotion changes these counts.
 *
 * Positions are chosen to need no castling, which this game doesn't have.
 */
describe('perft (standard 8×8 reference counts)', () => {
  it('initial position to depth 4', () => {
    const s = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1');
    expect(perft(s, 1)).toBe(20);
    expect(perft(s, 2)).toBe(400);
    expect(perft(s, 3)).toBe(8902);
    expect(perft(s, 4)).toBe(197281);
  }, 60_000);

  it('position 3: en passant, discovered and pinned checks', () => {
    const s = fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
    expect(perft(s, 1)).toBe(14);
    expect(perft(s, 2)).toBe(191);
    expect(perft(s, 3)).toBe(2812);
    expect(perft(s, 4)).toBe(43238);
  }, 60_000);

  it('position 6: busy middlegame without castling rights', () => {
    const s = fromFen('r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10');
    expect(perft(s, 1)).toBe(46);
    expect(perft(s, 2)).toBe(2079);
    expect(perft(s, 3)).toBe(89890);
  }, 60_000);

  it('promotion-heavy position', () => {
    const s = fromFen('n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1');
    expect(perft(s, 1)).toBe(24);
    expect(perft(s, 2)).toBe(496);
    expect(perft(s, 3)).toBe(9483);
    expect(perft(s, 4)).toBe(182838);
  }, 60_000);
});
