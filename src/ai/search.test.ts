import { describe, expect, it } from 'vitest';
import { AI_DIFFICULTY, bossDifficulty, difficultyFor } from '../content';
import { pos, play } from '../content/testing';
import { fromFen, legalMoves, squareName, type GameState, type Move } from '../engine';
import { searchOptionsFor } from './difficulty';
import { evaluate } from './evaluate';
import { chooseMove, MATE_THRESHOLD } from './search';

const MIDDLEGAME = 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w';

function uci(state: GameState, m: Move | null): string {
  if (!m) return '-';
  return `${squareName(state, m.from)}${squareName(state, m.to)}`;
}

function isLegal(state: GameState, m: Move | null): boolean {
  return m !== null && legalMoves(state).some((l) => JSON.stringify(l) === JSON.stringify(m));
}

describe('evaluation', () => {
  it('is zero-sum between the two points of view', () => {
    const s = fromFen(MIDDLEGAME);
    expect(evaluate(s, 'white')).toBe(-evaluate(s, 'black'));
  });

  it('prefers the side with more material', () => {
    expect(evaluate(fromFen('4k/5/5/5/QR2K w'), 'white')).toBeGreaterThan(800);
    expect(evaluate(fromFen('4k/5/5/5/QR2K b'), 'black')).toBeLessThan(-800);
  });

  it('values abilities', () => {
    const plain = evaluate(pos('4k/4p/5/5/R3K w'), 'white');
    const equipped = evaluate(pos('4k/4p/5/5/R3K w', { a1: ['archer'] }), 'white');
    expect(equipped).toBeGreaterThan(plain);
  });
});

describe('search', () => {
  it('finds a mate in one', () => {
    const s = fromFen('4k/3pp/5/5/K1R2 w');
    const r = chooseMove(s, { maxDepth: 2, timeLimitMs: Infinity });
    expect(uci(s, r.move)).toBe('c1c5');
    expect(r.score).toBeGreaterThanOrEqual(MATE_THRESHOLD);
  });

  it('takes a free queen', () => {
    const s = fromFen('k4/5/2q2/5/2R1K w');
    expect(uci(s, chooseMove(s, { maxDepth: 2, timeLimitMs: Infinity }).move)).toBe('c1c3');
  });

  it('rescues an attacked queen', () => {
    // The black pawn on d3 attacks the queen on c2 (and e2).
    const s = fromFen('k4/5/3p1/2Q2/4K w');
    const r = chooseMove(s, { maxDepth: 3, timeLimitMs: Infinity });
    const after = play(s, uci(s, r.move)).state;
    const queenSquare = Object.values(after.pieces).find((p) => p.type === 'queen')!.square;
    expect(legalMoves(after).some((m) => m.capture === queenSquare)).toBe(false);
  });

  it('defends against a mate threat', () => {
    // Black threatens Re8-e1 mate on the back rank. White must make room or cover e1.
    const s = fromFen('k3r3/8/8/8/8/8/5PPP/6K1 w');
    // The threat is real: after a careless king move, black has mate.
    expect(chooseMove(play(s, 'g1h1').state, { maxDepth: 2, timeLimitMs: Infinity }).score).toBeGreaterThanOrEqual(MATE_THRESHOLD);
    const r = chooseMove(s, { maxDepth: 3, timeLimitMs: Infinity });
    const after = play(s, uci(s, r.move)).state;
    const reply = chooseMove(after, { maxDepth: 2, timeLimitMs: Infinity });
    expect(reply.score).toBeLessThan(MATE_THRESHOLD);
  });

  it('uses abilities: an Archer wins a queen even while pinned', () => {
    // The rook on a2 is pinned by the rook on a5 and can't take d2 normally, but it can shoot it.
    const s = pos('r3k/5/5/R2q1/K4 w', { a2: ['archer'] });
    const r = chooseMove(s, { maxDepth: 3, timeLimitMs: Infinity });
    expect(r.move?.ability).toBe('archer');
    expect(squareName(s, r.move!.capture!)).toBe('d2');
  });

  it("doesn't count a mate against an unused Second Wind king as a win", () => {
    const s = pos('4k/3pp/5/5/K1R2 w', { e5: ['secondWind'] });
    expect(chooseMove(s, { maxDepth: 2, timeLimitMs: Infinity }).score).toBeLessThan(MATE_THRESHOLD);
  });

  it('plays legally in the middle of a Royal Decree (same side moves twice)', () => {
    const s = pos('4k/4p/5/5/K1R2 w', { a1: ['royalDecree'] });
    const activated = play(s, 'a1a1', { ability: 'royalDecree' }).state;
    const r = chooseMove(activated, { maxDepth: 3, timeLimitMs: Infinity });
    expect(isLegal(activated, r.move)).toBe(true);
  });

  it('returns the only move straight away, and null when there is none', () => {
    const forced = fromFen('k4/5/5/1r3/K1r2 w'); // only Ka1-a2? the king's sole escape
    const r = chooseMove(forced, { maxDepth: 4 });
    expect(legalMoves(forced)).toHaveLength(1);
    expect(r.move).toEqual(legalMoves(forced)[0]);
    const mated = play(fromFen('4k/3pp/5/5/K1R2 w'), 'c1c5').state;
    expect(chooseMove(mated, { maxDepth: 2 }).move).toBeNull();
  });

  it('respects the time limit', () => {
    const s = fromFen(MIDDLEGAME);
    const r = chooseMove(s, { maxDepth: 12, timeLimitMs: 150 });
    expect(r.timedOut).toBe(true);
    expect(r.elapsedMs).toBeLessThan(600);
    expect(r.depth).toBeGreaterThanOrEqual(1);
    expect(isLegal(s, r.move)).toBe(true);
  });

  it('is deterministic for a fixed node budget', () => {
    const s = fromFen(MIDDLEGAME);
    const a = chooseMove(s, { maxDepth: 6, nodeLimit: 3000, timeLimitMs: Infinity });
    const b = chooseMove(s, { maxDepth: 6, nodeLimit: 3000, timeLimitMs: Infinity });
    expect({ ...a, elapsedMs: 0 }).toEqual({ ...b, elapsedMs: 0 });
  });
});

describe('blunders', () => {
  it('never blunders at 0%, and picks among the top few at 100%', () => {
    const s = fromFen('k4/5/2q2/5/2R1K w');
    expect(chooseMove(s, { maxDepth: 2, timeLimitMs: Infinity, blunderChance: 0 }).blundered).toBe(false);
    const r = chooseMove(s, { maxDepth: 2, timeLimitMs: Infinity, blunderChance: 1, blunderPool: [3, 3] });
    expect(isLegal(s, r.move)).toBe(true);
  });

  it('are deterministic per position and vary between positions', () => {
    const picks = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const s = fromFen(MIDDLEGAME, { seed });
      const once = chooseMove(s, { maxDepth: 1, timeLimitMs: Infinity, blunderChance: 1 });
      const again = chooseMove(s, { maxDepth: 1, timeLimitMs: Infinity, blunderChance: 1 });
      expect(again.move).toEqual(once.move);
      picks.add(uci(s, once.move));
    }
    expect(picks.size).toBeGreaterThan(1);
  });
});

describe('difficulty presets', () => {
  it('match the design table', () => {
    expect(AI_DIFFICULTY[1]).toMatchObject({ minDepth: 1, maxDepth: 2, blunderChance: 0.25, maxEnemyAbilityRarity: null });
    expect(AI_DIFFICULTY[2]).toMatchObject({ minDepth: 2, maxDepth: 3, blunderChance: 0.1, maxEnemyAbilityRarity: 'uncommon' });
    expect(AI_DIFFICULTY[3]).toMatchObject({ minDepth: 3, maxDepth: 4, blunderChance: 0.05, maxEnemyAbilityRarity: 'rare' });
    expect(bossDifficulty(2)).toMatchObject({ minDepth: 3, maxDepth: 4, blunderChance: 0, maxEnemyAbilityRarity: 'epic' });
    expect(difficultyFor(1, true).maxDepth).toBe(3);
    for (const d of Object.values(AI_DIFFICULTY)) expect(d.timeLimitMs).toBeLessThanOrEqual(1000);
  });

  it('turn into search options with a depth in range, deterministically', () => {
    const s = fromFen(MIDDLEGAME);
    const opts = searchOptionsFor(s, AI_DIFFICULTY[3]);
    expect(opts.maxDepth).toBeGreaterThanOrEqual(3);
    expect(opts.maxDepth).toBeLessThanOrEqual(4);
    expect(searchOptionsFor(s, AI_DIFFICULTY[3])).toEqual(opts);
    expect(opts).toMatchObject({ timeLimitMs: 1000, blunderChance: 0.05 });
  });
});
