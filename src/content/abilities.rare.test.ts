import { describe, expect, it } from 'vitest';
import { isInCheck, rankOf, squareName, type GameState } from '../engine';
import { dests, idAt, movesFrom, play, playAll, pos } from './testing';

describe('Martyr', () => {
  it('destroys the piece that captures it', () => {
    const s = pos('4k/4p/r4/5/N3K b', { a1: ['martyr'] }); // spare pawn so it isn't a bare-kings draw
    const res = play(s, 'a3a1');
    expect(res.state.squares[0]).toBeNull();
    expect(res.state.pieces[idAt(s, 'a3')]).toBeUndefined();
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'captured', 'goldEarned', 'abilityTriggered', 'pieceDestroyed']);
    expect(res.state.gold).toEqual({ white: 0, black: 3 });
  });

  it("a king can't capture a Martyr, which can turn a check into mate", () => {
    // Black rook c2 -> a2 checks the king on a1; the rook on b5 covers b1 and b2.
    const fen = '1r2k/5/5/2r2/K4 b';
    expect(play(pos(fen), 'c2a2').state.status.kind).toBe('ongoing'); // Kxa2 is fine normally
    const mated = play(pos(fen, { c2: ['martyr'] }), 'c2a2').state;
    expect(mated.status).toEqual({ kind: 'win', winner: 'black', reason: 'checkmate' });
  });
});

describe('Double Strike', () => {
  it('may step one square after capturing', () => {
    const s = pos('4k/5/2p2/5/2R1K w', { c1: ['doubleStrike'] });
    const choices = movesFrom(s, 'c1')
      .filter((m) => squareName(s, m.to) === 'c3')
      .map((m) => m.riders?.doubleStrike ?? null)
      .map((c) => (c === null ? '-' : squareName(s, c)))
      .sort();
    expect(choices).toEqual(['-', 'b2', 'b3', 'b4', 'c2', 'c4', 'd2', 'd3', 'd4']);
    const res = play(s, 'c1c3', { riders: { doubleStrike: 'd4' } });
    expect(squareName(s, res.state.pieces[idAt(s, 'c1')]!.square)).toBe('d4');
    expect(play(s, 'c1c3').state.pieces[idAt(s, 'c1')]!.square).toBe(12); // no step requested
  });

  it("the extra step can't leave its own king in check", () => {
    // After Rxa3 the rook still screens the king on a1 from the rook on a5; stepping off the file exposes it.
    const s = pos('r3k/5/p4/R4/K4 w', { a2: ['doubleStrike'] });
    const choices = movesFrom(s, 'a2')
      .filter((m) => squareName(s, m.to) === 'a3')
      .map((m) => m.riders?.doubleStrike ?? null)
      .map((c) => (c === null ? '-' : squareName(s, c)))
      .sort();
    expect(choices).toEqual(['-', 'a2', 'a4']);
  });
});

describe('Archer', () => {
  it('captures along its line without moving, then cools down for 3 turns', () => {
    const s = pos('p3k/5/5/R3p/K4 w', { a2: ['archer'] });
    const shots = (st: GameState) => movesFrom(st, 'a2').filter((m) => m.ability === 'archer').map((m) => squareName(st, m.capture!));
    expect(shots(s).sort()).toEqual(['a5', 'e2']);
    expect(() => play(s, 'a2a2', { ability: 'archer' })).toThrow(/Choose what to capture/);
    let st = play(s, 'a2a2', { ability: 'archer', capture: 'e2' }).state;
    expect(st.pieces[idAt(s, 'a2')]!.square).toBe(s.pieces[idAt(s, 'a2')]!.square);
    expect(st.pieces[idAt(s, 'a2')]!.abilities[0]!.cooldown).toBe(3);
    st = play(st, 'e5e4').state;
    expect(shots(st)).toEqual([]);
    st = playAll(st, ['a1b1', 'e4e5']);
    expect(shots(st)).toEqual([]);
    st = playAll(st, ['b1a1', 'e5e4']);
    expect(shots(st).length).toBeGreaterThan(0);
  });

  it('can shoot even when pinned, because it stays on its square', () => {
    // The rook on a2 is pinned to the king by the rook on a5, so Rxe2 is illegal — but shooting e2 is fine.
    const s = pos('r3k/5/5/R3n/K4 w', { a2: ['archer'] });
    const moves = movesFrom(s, 'a2');
    expect(moves.some((m) => m.ability === undefined && squareName(s, m.to) === 'e2')).toBe(false);
    expect(moves.some((m) => m.ability === 'archer' && squareName(s, m.capture!) === 'e2')).toBe(true);
  });
});

describe('Necromancer', () => {
  const withDeadPawn = (s: GameState): GameState => ({ ...s, graveyard: { ...s.graveyard, white: [{ id: 'w99', type: 'pawn', side: 'white' }] } });

  it('revives the last captured pawn on the back rank, once per battle', () => {
    const s = withDeadPawn(pos('4k/5/2N2/5/K4 w', { c3: ['necromancer'] }));
    const targets = movesFrom(s, 'c3').filter((m) => m.ability === 'necromancer').map((m) => squareName(s, m.target!));
    expect(targets).toEqual(['b1', 'c1', 'd1', 'e1']);
    const res = play(s, 'c3c3', { ability: 'necromancer', target: 'c1' });
    const pawn = res.state.pieces[res.state.squares[2]!]!;
    expect(pawn).toMatchObject({ type: 'pawn', side: 'white', hasMoved: false });
    expect(res.state.graveyard.white).toEqual([]);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'pieceSpawned', abilityId: 'necromancer' }));
  });

  it('needs a captured pawn', () => {
    const s = pos('4k/5/2N2/5/K4 w', { c3: ['necromancer'] });
    expect(movesFrom(s, 'c3').filter((m) => m.ability === 'necromancer')).toEqual([]);
  });

  it('a revived pawn can block a check', () => {
    // Rook e1 checks along rank 1: every empty back-rank square blocks it.
    const s = withDeadPawn(pos('4k/5/2N2/5/K3r w', { c3: ['necromancer'] }));
    const targets = movesFrom(s, 'c3').filter((m) => m.ability === 'necromancer').map((m) => squareName(s, m.target!));
    expect(targets).toEqual(['b1', 'c1', 'd1']);
  });
});

describe('Fortify', () => {
  it("can't be captured until it moves, and is safe again once its side moves something else", () => {
    const s = pos('4k/5/2r2/5/2R1K b', { c3: ['fortify'] });
    const afterKing = play(s, 'e5e4').state;
    expect(dests(afterKing, 'c1')).not.toContain('c3');
    const afterRook = play(s, 'c3c4').state;
    expect(dests(afterRook, 'c1')).toContain('c4');
  });

  it("a fortified piece giving check can't be captured", () => {
    // Black rook a3 checks the king on a1; the white rook on c3 can't take it.
    const fen = '4k/5/r1R2/5/K4 w';
    expect(dests(pos(fen), 'c3')).toContain('a3');
    expect(dests(pos(fen, { a3: ['fortify'] }), 'c3')).not.toContain('a3');
  });
});

describe('Knightrider', () => {
  it('repeats its leap while the squares are empty', () => {
    expect(dests(pos('k4/5/5/5/N3K w', { a1: ['knightrider'] }), 'a1', 'knightrider')).toEqual(['c5', 'e3']);
    expect(dests(pos('k4/5/1P3/5/N3K w', { a1: ['knightrider'] }), 'a1', 'knightrider')).toEqual(['e3']);
  });

  it('gives check from long range unless the line is blocked', () => {
    expect(isInCheck(pos('2k2/5/5/5/N3K b'), 'black')).toBe(false);
    expect(isInCheck(pos('2k2/5/5/5/N3K b', { a1: ['knightrider'] }), 'black')).toBe(true);
    expect(isInCheck(pos('2k2/5/1P3/5/N3K b', { a1: ['knightrider'] }), 'black')).toBe(false);
  });
});

describe('Teleport', () => {
  it('moves to any empty square on its own half, once per battle', () => {
    const s = pos('4k/5/5/5/K3B w', { e1: ['teleport'] });
    const targets = movesFrom(s, 'e1').filter((m) => m.ability === 'teleport');
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((m) => rankOf(s, m.to) <= 2)).toBe(true);
    const after = playAll(play(s, 'e1a3', { ability: 'teleport' }).state, ['e5e4']);
    expect(movesFrom(after, 'a3').some((m) => m.ability === 'teleport')).toBe(false);
  });

  it('can teleport into the line of a check', () => {
    // Black rook a5 checks the king on a1. a2 and a3 block; a4 is on the enemy half.
    expect(dests(pos('r3k/5/5/5/K3B w', { e1: ['teleport'] }), 'e1', 'teleport')).toEqual(['a2', 'a3']);
  });
});
