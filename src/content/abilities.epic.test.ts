import { describe, expect, it } from 'vitest';
import { isInCheck, squareName } from '../engine';
import { dests, idAt, movesFrom, play, pos } from './testing';

describe('Amazon', () => {
  it('lets the queen leap like a knight', () => {
    expect(dests(pos('k4/5/5/5/Q3K w', { a1: ['amazon'] }), 'a1', 'amazon')).toEqual(['b3', 'c2']);
  });

  it('gives check with a knight leap', () => {
    const fen = '5/5/1k3/5/Q3K b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, { a1: ['amazon'] }), 'black')).toBe(true);
  });
});

describe('Chain Lightning', () => {
  // Rook d1 takes d3; the black pawn on e4 is adjacent to d3 and screens the e-file from the rook on e1.
  const fen = '4k/4p/3p1/5/K2RR w';

  it('destroys one adjacent enemy pawn when it captures (no gold for it)', () => {
    const s = pos(fen, { d1: ['chainLightning'] });
    const res = play(s, 'd1d3');
    expect(res.state.squares[19]).toBeNull(); // e4
    expect(res.state.gold.white).toBe(1);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'pieceDestroyed', abilityId: 'chainLightning' }));
  });

  it('lets the player choose when several pawns are adjacent', () => {
    const s = pos('4k/3pp/3p1/5/K2RR w', { d1: ['chainLightning'] });
    const options = movesFrom(s, 'd1')
      .filter((m) => squareName(s, m.to) === 'd3')
      .map((m) => squareName(s, m.riders!.chainLightning!))
      .sort();
    expect(options).toEqual(['d4', 'e4']);
    expect(() => play(s, 'd1d3')).toThrow(/Choose a target/);
    expect(play(s, 'd1d3', { riders: { chainLightning: 'd4' } }).state.squares[18]).toBeNull();
  });

  it('removing a shielding pawn can uncover a check', () => {
    const plain = play(pos(fen), 'd1d3');
    expect(plain.events.some((e) => e.type === 'check')).toBe(false);
    const lightning = play(pos(fen, { d1: ['chainLightning'] }), 'd1d3');
    expect(lightning.events).toContainEqual(expect.objectContaining({ type: 'check', side: 'black' }));
    // Here it is even mate: the rook on d3 covers d4 and d5.
    expect(lightning.state.status).toEqual({ kind: 'win', winner: 'white', reason: 'checkmate' });
  });
});

describe('Time Warp', () => {
  // White bishop d1 holds Time Warp.
  const fen = '3rk/5/5/5/K2B1 w';

  it("undoes the opponent's last move, then the warping side moves again", () => {
    const s = pos(fen, { d1: ['timeWarp'] });
    expect(movesFrom(s, 'd1').some((m) => m.ability === 'timeWarp')).toBe(false); // nothing to undo yet
    const afterWhite = play(s, 'd1e2').state;
    const afterBlack = play(afterWhite, 'd5a5').state; // check!
    expect(isInCheck(afterBlack, 'white')).toBe(true);

    const res = play(afterBlack, 'e2e2', { ability: 'timeWarp' });
    const warped = res.state;
    expect(warped.turn).toBe('white');
    expect(isInCheck(warped, 'white')).toBe(false);
    expect(squareName(s, warped.pieces[idAt(s, 'd5')]!.square)).toBe('d5');
    expect(warped.pieces[idAt(s, 'd1')]!.abilities[0]!.usedThisBattle).toBe(true);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'timeWarped', side: 'white' }));

    // White now plays normally, and can't warp again this battle.
    const next = play(warped, 'e2d3').state;
    expect(next.turn).toBe('black');
    const again = play(play(next, 'd5a5').state, 'a1b1').state;
    expect(movesFrom(play(again, 'a5a4').state, 'd3').some((m) => m.ability === 'timeWarp')).toBe(false);
  });

  it('restores captured pieces and the gold that changed hands', () => {
    // White plays a waiting move; black takes the white rook on a1; white warps it back.
    const s = pos('r3k/5/5/5/R2BK w', { d1: ['timeWarp'] });
    const afterWhite = play(s, 'e1e2').state;
    const afterBlack = play(afterWhite, 'a5a1').state;
    expect(afterBlack.gold.black).toBe(5);
    const warped = play(afterBlack, 'd1d1', { ability: 'timeWarp' }).state;
    expect(warped.pieces[idAt(s, 'a1')]).toBeDefined();
    expect(warped.gold.black).toBe(0);
  });
});

describe('Golden Touch', () => {
  it('doubles gold from its captures', () => {
    expect(play(pos('4k/5/q4/5/R3K w', { a1: ['goldenTouch'] }), 'a1a3').state.gold.white).toBe(18);
  });

  it('costs its owner 10g when captured (never below zero)', () => {
    const fen = '4k/5/r4/5/R3K b';
    expect(play(pos(fen, { a1: ['goldenTouch'] }, { gold: { white: 12 } }), 'a3a1').state.gold.white).toBe(2);
    const poor = play(pos(fen, { a1: ['goldenTouch'] }, { gold: { white: 4 } }), 'a3a1');
    expect(poor.state.gold.white).toBe(0);
    expect(poor.events).toContainEqual(expect.objectContaining({ type: 'goldLost', side: 'white', amount: 4 }));
  });
});
