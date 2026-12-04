import { describe, expect, it } from 'vitest';
import { movesFrom, pos, sq } from '../../content/testing';
import { captureGold, dangerSquares } from './previews';

describe('capture gold preview', () => {
  it('shows what a capture pays, abilities included', () => {
    const fen = '4k/5/q4/5/R3K w';
    const plain = pos(fen);
    expect(captureGold(plain, movesFrom(plain, 'a1').filter((m) => m.to === sq(plain, 'a3')))).toBe(9);
    const merc = pos(fen, { a1: ['mercenary'] });
    expect(captureGold(merc, movesFrom(merc, 'a1').filter((m) => m.to === sq(merc, 'a3')))).toBe(18);
  });

  it('is null for quiet moves', () => {
    const s = pos('4k/5/5/5/R3K w');
    expect(captureGold(s, movesFrom(s, 'a1'))).toBeNull();
  });
});

describe('danger marks', () => {
  it("marks the player's pieces the enemy could take next move, not the king", () => {
    // Black rook a5 attacks the knight on a2; the king on e1 is safe.
    const s = pos('r3k/5/5/N4/4K w');
    expect([...dangerSquares(s)]).toEqual([sq(s, 'a2')]);
  });

  it('respects protective abilities (Shield Pawn vs a pawn attack)', () => {
    const fen = '4k/5/1p3/P4/4K w';
    expect(dangerSquares(pos(fen)).has(sq(pos(fen), 'a2'))).toBe(true);
    const shielded = pos(fen, { a2: ['shieldPawn'] });
    expect(dangerSquares(shielded).has(sq(shielded, 'a2'))).toBe(false);
  });

  it('only counts attackers you can see', () => {
    const s = pos('r3k/5/5/N4/4K w');
    expect(dangerSquares(s, (x) => x !== sq(s, 'a5')).size).toBe(0);
  });
});
