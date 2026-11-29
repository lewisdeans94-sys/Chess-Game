import { describe, expect, it } from 'vitest';
import { isInCheck, squareName } from '../engine';
import { dests, idAt, movesFrom, play, playAll, pos } from './testing';

describe('Mercenary', () => {
  it('doubles gold from its own captures', () => {
    expect(play(pos('4k/5/r4/5/R3K w', { a1: ['mercenary'] }), 'a1a3').state.gold.white).toBe(10);
  });
});

describe('Phase Knight', () => {
  it('leaps onto a friendly piece and swaps places', () => {
    const s = pos('4k/5/2P2/5/1N2K w', { b1: ['phaseKnight'] });
    expect(dests(s, 'b1', 'phaseKnight')).toEqual(['c3']);
    const res = play(s, 'b1c3', { ability: 'phaseKnight', target: 'c3' });
    expect(squareName(s, res.state.pieces[idAt(s, 'b1')]!.square)).toBe('c3');
    expect(squareName(s, res.state.pieces[idAt(s, 'c3')]!.square)).toBe('b1');
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'swapped', abilityId: 'phaseKnight' }));
  });

  it("won't strand a pawn on its far rank", () => {
    expect(dests(pos('1N2k/5/P4/5/4K w', { b5: ['phaseKnight'] }), 'b5', 'phaseKnight')).toEqual([]);
  });

  it('can rescue the king from check by swapping with it', () => {
    // Black rook a5 checks the king on a1; the knight on b3 swaps the king to safety.
    const s = pos('r3k/5/1N3/5/K4 w', { b3: ['phaseKnight'] });
    expect(dests(s, 'b3', 'phaseKnight')).toEqual(['a1']);
    expect(dests(pos('r3k/5/1N3/5/K4 w'), 'b3')).toEqual(['a5']); // without it, only capturing the rook helps
  });
});

describe('Long Knight', () => {
  it('adds the 3-1 leap', () => {
    expect(dests(pos('4k/5/5/5/N3K w', { a1: ['longKnight'] }), 'a1', 'longKnight')).toEqual(['b4', 'd2']);
  });

  it('gives check with the long leap', () => {
    const fen = '4K/5/5/3k1/N4 b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, { a1: ['longKnight'] }), 'black')).toBe(true);
  });
});

describe('Ricochet', () => {
  it('bounces off one board edge', () => {
    // From c1: b2, a3 then bounce to b4, c5; d2, e3 then bounce to d4 (c5 again).
    expect(dests(pos('k4/5/5/5/2B1K w', { c1: ['ricochet'] }), 'c1', 'ricochet')).toEqual(['b4', 'c5', 'd4']);
  });

  it('only bounces once and stops at pieces', () => {
    // An enemy pawn on b4 ends the left bounce with a capture; a friendly one ends it before b4.
    expect(dests(pos('k4/1p3/5/5/2B1K w', { c1: ['ricochet'] }), 'c1', 'ricochet')).toEqual(['b4', 'c5', 'd4']);
    expect(dests(pos('k4/1P3/5/5/2B1K w', { c1: ['ricochet'] }), 'c1', 'ricochet')).toEqual(['c5', 'd4']);
  });

  it('gives check around the corner and covers escape squares', () => {
    const fen = '2k2/5/5/5/2B1K b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    const s = pos(fen, { c1: ['ricochet'] });
    expect(isInCheck(s, 'black')).toBe(true);
    expect(dests(s, 'c5')).toEqual(['b5', 'c4', 'd5']);
  });
});

describe('Battering Ram', () => {
  it('pushes an adjacent enemy one square away instead of moving', () => {
    const s = pos('4k/5/2n2/2R2/K4 w', { c2: ['batteringRam'] });
    const pushes = movesFrom(s, 'c2').filter((m) => m.ability === 'batteringRam');
    expect(pushes.map((m) => squareName(s, m.target!))).toEqual(['c3']);
    const res = play(s, 'c2c2', { ability: 'batteringRam', target: 'c3' });
    expect(squareName(s, res.state.pieces[idAt(s, 'c3')]!.square)).toBe('c4');
    expect(res.state.pieces[idAt(s, 'c2')]!.square).toBe(s.pieces[idAt(s, 'c2')]!.square);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'pushed', abilityId: 'batteringRam' }));
  });

  it("can't push off the board or into an occupied square", () => {
    const s = pos('4k/5/5/rR3/4K w', { b2: ['batteringRam'] });
    expect(movesFrom(s, 'b2').filter((m) => m.ability === 'batteringRam')).toEqual([]);
    const blocked = pos('4k/2p2/2n2/2R2/K4 w', { c2: ['batteringRam'] });
    expect(movesFrom(blocked, 'c2').filter((m) => m.ability === 'batteringRam')).toEqual([]);
  });

  it('can shove a checking piece off its line', () => {
    // Black rook b4 checks the king on b1; the ram on c4 pushes it to a4.
    const s = pos('4k/1rR2/5/5/1K3 w', { c4: ['batteringRam'] });
    const res = play(s, 'c4c4', { ability: 'batteringRam', target: 'b4' });
    expect(isInCheck(res.state, 'white')).toBe(false);
    expect(squareName(s, res.state.pieces[idAt(s, 'b4')]!.square)).toBe('a4');
  });
});

describe('Guardian', () => {
  it("stops pawns capturing adjacent friendly pieces (but not the guardian itself or other attackers)", () => {
    // Black pawn c3 can take b2 or d2; a guardian on c1 protects both. The guardian itself is not protected.
    const fen = '4k/5/2p2/1N1B1/2R1K b';
    expect(dests(pos(fen), 'c3').sort()).toEqual(['b2', 'c2', 'd2']);
    expect(dests(pos(fen, { c1: ['guardian'] }), 'c3')).toEqual(['c2']);
    const self = pos('k4/5/5/1p3/2R1K b', { c1: ['guardian'] });
    expect(dests(self, 'b2')).toContain('c1');
  });

  it('a guardian next to the king blocks pawn checks', () => {
    const fen = 'k4/5/5/3p1/1NK2 w';
    expect(isInCheck(pos(fen), 'white')).toBe(true);
    expect(isInCheck(pos(fen, { b1: ['guardian'] }), 'white')).toBe(false);
  });
});

describe('Loot Magnet', () => {
  // White rook a1 takes the black queen on a3.
  const fen = '4k/5/q4/1N3/R3K w';

  it('adds 50% (rounded down) to friendly captures within 2 squares', () => {
    expect(play(pos(fen, { b2: ['lootMagnet'] }), 'a1a3').state.gold.white).toBe(13);
    expect(play(pos(fen, { e1: ['lootMagnet'] }), 'a1a3').state.gold.white).toBe(9);
  });

  it("doesn't stack with another Loot Magnet, but multiplies with Mercenary", () => {
    expect(play(pos(fen, { b2: ['lootMagnet'], a1: ['lootMagnet'] }), 'a1a3').state.gold.white).toBe(13);
    expect(play(pos(fen, { b2: ['lootMagnet'], a1: ['mercenary'] }), 'a1a3').state.gold.white).toBe(27);
  });
});

describe('Swap', () => {
  it('trades places with any friendly piece once per battle', () => {
    const s = pos('4k/5/5/P4/R2NK w', { d1: ['swap'] });
    expect(dests(s, 'd1', 'swap')).toEqual(['a1', 'a2', 'e1']);
    const swapped = play(s, 'd1a2', { ability: 'swap', target: 'a2' }).state;
    expect(squareName(s, swapped.pieces[idAt(s, 'a2')]!.square)).toBe('d1');
    expect(swapped.pieces[idAt(s, 'd1')]!.abilities[0]!.usedThisBattle).toBe(true);
    const later = play(swapped, 'e5e4').state;
    expect(dests(later, 'a2', 'swap')).toEqual([]);
  });

  it('can pull the king out of check, but never into it', () => {
    expect(dests(pos('r3k/5/5/4N/K4 w', { e2: ['swap'] }), 'e2', 'swap')).toEqual(['a1']);
    // The knight on b5 shares rank 5 with the rook, so swapping the king there is illegal.
    expect(dests(pos('rN2k/5/5/5/K4 w', { b5: ['swap'] }), 'b5', 'swap')).toEqual([]);
  });
});

describe('Vengeance', () => {
  it("pays the owner the captured piece's value", () => {
    const res = play(pos('4k/5/r4/5/R3K b', { a1: ['vengeance'] }), 'a3a1');
    expect(res.state.gold).toEqual({ white: 5, black: 5 });
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'goldEarned', side: 'white', amount: 5, sources: ['vengeance'] }));
  });
});

describe('Royal Step', () => {
  it("moves the king two squares, once per battle, and can't capture", () => {
    const s = pos('4k/5/5/5/K4 w', { a1: ['royalStep'] });
    expect(dests(s, 'a1', 'royalStep')).toEqual(['a3', 'c1', 'c3']);
    const after = playAll(play(s, 'a1c3', { ability: 'royalStep' }).state, ['e5e4']);
    expect(dests(after, 'c3', 'royalStep')).toEqual([]);
    expect(dests(pos('4k/5/2p2/5/K4 w', { a1: ['royalStep'] }), 'a1', 'royalStep')).toEqual(['a3', 'c1']);
  });

  it("can't pass through an attacked square", () => {
    // Rook on b5 covers b1 and b2.
    expect(dests(pos('1r2k/5/5/5/K4 w', { a1: ['royalStep'] }), 'a1', 'royalStep')).toEqual(['a3']);
  });

  it('can escape check', () => {
    // Rook on e1 checks along rank 1; c1 is still on that rank.
    expect(dests(pos('4k/5/5/5/K3r w', { a1: ['royalStep'] }), 'a1', 'royalStep')).toEqual(['a3', 'c3']);
  });
});

describe('Battering Ram and hazards', () => {
  it("pushes ordinary pieces into a hazard (destroying them) but never shoves a king into one", () => {
    // Ram on c2; enemy knight c3 with a hazard behind it on c4.
    const s = pos('4k/2h2/2n2/2R2/4K w', { c2: ['batteringRam'] });
    const res = play(s, 'c2c2', { ability: 'batteringRam', target: 'c3' });
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'pieceDestroyed', cause: 'hazard', pieceType: 'knight' }));
    const king = pos('4K/5/2h2/2k2/2R2/5 w', { c2: ['batteringRam'] });
    expect(movesFrom(king, 'c2').filter((m) => m.ability === 'batteringRam')).toEqual([]);
  });
});
