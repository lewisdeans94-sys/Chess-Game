import { describe, expect, it } from 'vitest';
import { abilityPrice, grantAbility, isInCheck, legalMoves } from '../engine';
import { dests, idAt, movesFrom, play, pos } from './testing';

describe('Bloodthirsty', () => {
  // White K e5, black k a5; black pawns b2 and d2 sit beside the white pawn on c2.
  const fen = 'k3K/5/5/1pPp1/5 w';

  it('lets a pawn capture sideways', () => {
    expect(dests(pos(fen), 'c2')).toEqual(['c3', 'c4']);
    expect(dests(pos(fen, { c2: ['bloodthirsty'] }), 'c2')).toEqual(['b2', 'c3', 'c4', 'd2']);
  });

  it('never moves sideways without capturing', () => {
    expect(dests(pos('k3K/5/5/2P2/5 w', { c2: ['bloodthirsty'] }), 'c2')).toEqual(['c3', 'c4']);
  });

  it('gives check sideways', () => {
    const f = '5/5/5/5/K1Pk1 b';
    expect(isInCheck(pos(f), 'black')).toBe(false);
    expect(isInCheck(pos(f, { c1: ['bloodthirsty'] }), 'black')).toBe(true);
  });
});

describe('Promotion Fast-track', () => {
  it('promotes one rank early', () => {
    const fen = 'k4/5/2P2/5/4K w';
    expect(movesFrom(pos(fen), 'c3').every((m) => m.promotion === undefined)).toBe(true);
    const promos = movesFrom(pos(fen, { c3: ['promotionFastTrack'] }), 'c3').map((m) => m.promotion);
    expect(promos.sort()).toEqual(['bishop', 'knight', 'queen', 'rook']);
  });

  it('the early queen can give check, and the pawn-only ability is refunded at half price', () => {
    // Black king a4 on the rank the pawn promotes on.
    const s = pos('5/k4/2P2/5/4K w', { c3: ['promotionFastTrack'] });
    const res = play(s, 'c3c4q');
    expect(res.state.pieces[idAt(s, 'c3')]).toMatchObject({ type: 'queen', abilities: [] });
    expect(res.state.gold.white).toBe(1); // floor(3 / 2)
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'promoted', 'abilityRemoved', 'goldEarned', 'check']);
  });
});

describe('Shield Pawn', () => {
  it("can't be captured by pawns, but other pieces still can", () => {
    const fen = 'k4/5/2p2/1PN2/4K w'; // black pawn c3; white pawn b2 and knight c2
    const shielded = pos(fen, { c3: ['shieldPawn'] });
    expect(dests(pos(fen), 'b2')).toContain('c3');
    expect(dests(shielded, 'b2')).not.toContain('c3');
    expect(dests(shielded, 'c2')).not.toContain('c3'); // knights don't reach c3 from c2 anyway
    expect(dests(pos('k4/5/2p2/1P3/N3K w', { c3: ['shieldPawn'] }), 'a1')).toEqual(['b3', 'c2']);
    expect(dests(pos('k4/1N3/2p2/1P3/4K w', { c3: ['shieldPawn'] }), 'b4')).toContain('c2');
  });

  it("a shielded pawn giving check can't be answered by a pawn capture", () => {
    // Black pawn b2 checks the white king on a1; white pawn c1 could normally take it.
    const fen = '4k/5/5/1p3/K1P2 w';
    expect(dests(pos(fen), 'c1')).toContain('b2');
    expect(dests(pos(fen, { b2: ['shieldPawn'] }), 'c1')).not.toContain('b2');
  });
});

describe('Sprinter', () => {
  // 6×6. White pawn c3 has already left its home ranks.
  it('may double-step after its first move', () => {
    expect(dests(pos('k5/6/6/2P3/6/5K w'), 'c3')).toEqual(['c4']);
    const s = pos('k5/6/6/2P3/6/5K w', { c3: ['sprinter'] });
    expect(dests(s, 'c3')).toEqual(['c4', 'c5']);
    const res = play(s, 'c3c5');
    expect(res.state.enPassant).not.toBeNull();
  });

  it('the long step can give check', () => {
    const s = pos('3k2/6/6/2P3/6/K5 w', { c3: ['sprinter'] });
    const res = play(s, 'c3c5');
    expect(res.events.some((e) => e.type === 'check')).toBe(true);
  });
});

describe('Retreat', () => {
  it('moves one square back, never capturing', () => {
    const s = pos('k4/5/2P2/5/4K w', { c3: ['retreat'] });
    expect(dests(s, 'c3')).toEqual(['c2', 'c4']);
    expect(dests(pos('k3K/5/2P2/2n2/5 w', { c3: ['retreat'] }), 'c3')).toEqual(['c4']); // knight on c2 blocks the step back
  });

  it('can block a check', () => {
    // Black rook e2 checks the white king on a2 along rank 2.
    const fen = '4k/5/2P2/K3r/5 w';
    expect(dests(pos(fen), 'c3')).toEqual([]);
    expect(dests(pos(fen, { c3: ['retreat'] }), 'c3')).toEqual(['c2']);
  });
});

describe('Sidestep', () => {
  it('moves one square sideways, never capturing', () => {
    expect(dests(pos('k4/5/1P3/5/4K w', { b3: ['sidestep'] }), 'b3')).toEqual(['a3', 'b4', 'c3']);
    expect(dests(pos('k4/5/pPn2/5/4K w', { b3: ['sidestep'] }), 'b3')).toEqual(['b4']);
  });

  it('can block a check along a file', () => {
    // Black rook c5 checks the white king on c1.
    const fen = '2r1k/5/1P3/5/2K2 w';
    expect(dests(pos(fen), 'b3')).toEqual([]);
    expect(dests(pos(fen, { b3: ['sidestep'] }), 'b3')).toEqual(['c3']);
  });
});

describe('Short Hop', () => {
  it('adds one orthogonal step to a bishop', () => {
    const s = pos('k4/5/2B2/5/4K w', { c3: ['shortHop'] });
    expect(dests(s, 'c3', 'shortHop')).toEqual(['b3', 'c2', 'c4', 'd3']);
  });

  it('gives check orthogonally', () => {
    const fen = '5/2k2/2B2/5/4K b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, { c3: ['shortHop'] }), 'black')).toBe(true);
  });
});

describe('Steady Rook', () => {
  it('adds one diagonal step to a rook', () => {
    const s = pos('k4/5/2R2/5/4K w', { c3: ['steadyRook'] });
    expect(dests(s, 'c3', 'steadyRook')).toEqual(['b2', 'b4', 'd2', 'd4']);
  });

  it('gives check diagonally', () => {
    const fen = '5/3k1/2R2/5/K4 b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, { c3: ['steadyRook'] }), 'black')).toBe(true);
  });
});

describe('Scavenger', () => {
  // White rook a1 takes the black pawn on a3. Knight on b3 is adjacent to a3; knight on d1 is not.
  it('earns 1g when an adjacent friendly piece captures', () => {
    const near = play(pos('4k/5/pN3/5/R3K w', { b3: ['scavenger'] }), 'a1a3');
    expect(near.state.gold.white).toBe(2);
    expect(near.events).toContainEqual(expect.objectContaining({ type: 'abilityTriggered', abilityId: 'scavenger' }));
    const far = play(pos('4k/5/p4/5/R2NK w', { d1: ['scavenger'] }), 'a1a3');
    expect(far.state.gold.white).toBe(1);
  });

  it("doesn't count its own captures", () => {
    const res = play(pos('4k/5/p4/5/R3K w', { a1: ['scavenger'] }), 'a1a3');
    expect(res.state.gold.white).toBe(1);
  });
});

describe('Bounty Hunter', () => {
  it("earns 2g for taking the enemy's most valuable piece", () => {
    // Black has a rook on a3 and a pawn on c1-file… white rook a1 can take either.
    const s = pos('4k/5/r3p/5/R3K w', { a1: ['bountyHunter'] });
    expect(play(s, 'a1a3').state.gold.white).toBe(7);
    const s2 = pos('4k/r4/2p2/5/2R1K w', { c1: ['bountyHunter'] });
    expect(play(s2, 'c1c3').state.gold.white).toBe(1); // the rook on a4 is worth more
  });

  it('counts ties as the most valuable', () => {
    const s = pos('4k/r4/r4/5/R3K w', { a1: ['bountyHunter'] });
    expect(play(s, 'a1a3').state.gold.white).toBe(7);
  });
});

describe('Pack Tactics', () => {
  it('earns 1g when the capturing pawn lands next to a friendly pawn', () => {
    // White pawn b2 takes c3; white pawn d2 is adjacent to c3.
    const s = pos('k4/5/2p2/1P1P1/4K w', { b2: ['packTactics'] });
    expect(play(s, 'b2c3').state.gold.white).toBe(2);
    const alone = pos('k4/5/2p2/1P3/4K w', { b2: ['packTactics'] });
    expect(play(alone, 'b2c3').state.gold.white).toBe(1);
  });
});

describe('Thrifty', () => {
  it("cuts the price of the piece's next ability by 2g, then is consumed", () => {
    const s = pos('k4/5/5/5/R3K w', { a1: ['thrifty'] });
    const rook = idAt(s, 'a1');
    expect(abilityPrice(s, rook, 'mercenary')).toBe(3); // 5 - 2
    expect(abilityPrice(s, idAt(s, 'e1'), 'mercenary')).toBe(5);
    const res = grantAbility(s, rook, 'mercenary');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.pieces[rook]!.abilities.map((a) => a.id)).toEqual(['mercenary']);
    expect(res.events).toEqual([{ type: 'abilityRemoved', pieceId: rook, abilityId: 'thrifty', reason: 'consumed' }]);
    expect(abilityPrice(res.state, rook, 'guardian')).toBe(5);
  });

  it('frees its slot, so a full piece holding Thrifty can still buy', () => {
    const s = pos('k4/5/5/5/R3K w', { a1: ['thrifty', 'mercenary'] });
    const res = grantAbility(s, idAt(s, 'a1'), 'guardian');
    expect(res.ok && res.state.pieces[idAt(s, 'a1')]!.abilities.map((a) => a.id)).toEqual(['mercenary', 'guardian']);
  });
});

describe('gold-only abilities leave check and checkmate unchanged', () => {
  const mate = '4k/3pp/5/5/K1R2 w'; // c1c5 is a back-rank mate
  for (const id of ['scavenger', 'bountyHunter', 'thrifty', 'mercenary', 'lootMagnet', 'vengeance', 'goldenTouch']) {
    it(id, () => {
      const plain = pos(mate);
      const withAbility = pos(mate, { c1: [id], a1: [id], e5: [id] });
      expect(legalMoves(withAbility).length).toBe(legalMoves(plain).length);
      expect(play(withAbility, 'c1c5').state.status).toEqual({ kind: 'win', winner: 'white', reason: 'checkmate' });
    });
  }
  it('packTactics', () => {
    const fen = '4k/5/5/1PP2/4K w';
    expect(legalMoves(pos(fen, { b2: ['packTactics'] })).length).toBe(legalMoves(pos(fen)).length);
  });
});
