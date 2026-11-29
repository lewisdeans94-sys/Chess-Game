import { describe, expect, it } from 'vitest';
import { parseSquare, squareName } from './board';
import { fromFen, toFen } from './fen';
import { isInCheck } from './movegen';
import { applyMove, createGame, legalMoves, makeMove, type MoveRequest } from './rules';
import type { ActionSuccess, GameState } from './types';

/** Play a move given in "e2e4" / "c7c8q" style; fails the test if it is rejected. */
function play(state: GameState, uci: string): ActionSuccess {
  const m = /^([a-z]\d+)([a-z]\d+)([qrbn])?$/.exec(uci);
  if (!m) throw new Error(`bad move "${uci}"`);
  const promo = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' } as const;
  const req: MoveRequest = { from: parseSquare(state, m[1]!), to: parseSquare(state, m[2]!) };
  if (m[3]) req.promotion = promo[m[3] as keyof typeof promo];
  const res = applyMove(state, req);
  if (!res.ok) throw new Error(`${uci} rejected: ${res.reason}`);
  return res;
}

function playAll(state: GameState, moves: string[]): GameState {
  return moves.reduce((s, mv) => play(s, mv).state, state);
}

describe('check', () => {
  it('detects check from each piece type', () => {
    expect(isInCheck(fromFen('k4/5/5/5/K3R b'), 'black')).toBe(false);
    expect(isInCheck(fromFen('4k/5/5/5/K3R b'), 'black')).toBe(true); // rook up the e-file
    expect(isInCheck(fromFen('4k/5/2B2/5/K4 b'), 'black')).toBe(true);
    expect(isInCheck(fromFen('4k/5/3N1/5/K4 b'), 'black')).toBe(true);
    expect(isInCheck(fromFen('4k/3P1/5/5/K4 b'), 'black')).toBe(true);
    expect(isInCheck(fromFen('4k/4P/5/5/K4 b'), 'black')).toBe(false); // pawns don't attack straight ahead
  });

  it('a piece blocking the line stops the check', () => {
    expect(isInCheck(fromFen('4k/4p/5/5/K3R b'), 'black')).toBe(false);
  });

  it('only moves that answer a check are legal', () => {
    // Black king e5 checked by rook e1; black rook a4 can block on e4, king can step aside.
    const s = fromFen('4k/r4/5/5/K3R b');
    const moves = legalMoves(s).map((m) => `${squareName(s, m.from)}${squareName(s, m.to)}`).sort();
    expect(moves).toEqual(['a4e4', 'e5d4', 'e5d5']);
  });

  it('pinned pieces may not leave the line', () => {
    // White king e1, bishop e2, black rook e5: the bishop is pinned and has no legal move.
    const s = fromFen('4r/5/5/4B/k3K w');
    const bishop = s.squares[parseSquare(s, 'e2')]!;
    expect(legalMoves(s, bishop)).toEqual([]);
  });

  it('the king may not step into an attacked square or next to the enemy king', () => {
    // White king c1. b2/c2/d2 touch the black king on c3; d1 is covered by the rook on d5; only b1 is safe.
    const s = fromFen('3r1/5/2k2/5/2K2 w');
    const king = s.squares[parseSquare(s, 'c1')]!;
    const dests = legalMoves(s, king).map((m) => squareName(s, m.to)).sort();
    expect(dests).toEqual(['b1']);
  });
});

describe('game end', () => {
  it('checkmate on a 5×5 board ends the game with a win', () => {
    // Back-rank mate: black king e5 boxed in by its own pawns, white rook arrives on rank 5.
    const mate = fromFen('4k/3pp/5/5/K1R2 w');
    const done = play(mate, 'c1c5');
    expect(done.state.status).toEqual({ kind: 'win', winner: 'white', reason: 'checkmate' });
    expect(legalMoves(done.state)).toEqual([]);
    expect(done.events.map((e) => e.type)).toEqual(['moved', 'check', 'gameOver']);
  });

  it('fool’s mate on the standard board', () => {
    const s = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1');
    const end = playAll(s, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(end.status).toEqual({ kind: 'win', winner: 'black', reason: 'checkmate' });
  });

  it('stalemate is a draw', () => {
    // Black king a5, white queen b3, white king c4… black to move has no legal move and is not in check.
    const s = fromFen('k4/5/1Q3/5/4K b');
    expect(isInCheck(s, 'black')).toBe(false);
    expect(s.status).toEqual({ kind: 'draw', reason: 'stalemate' });
  });

  it('kings only (or king + one minor piece) is a draw by insufficient material', () => {
    expect(fromFen('4k/5/5/5/K4 w').status).toEqual({ kind: 'draw', reason: 'insufficientMaterial' });
    expect(fromFen('4k/5/5/5/KN3 w').status).toEqual({ kind: 'draw', reason: 'insufficientMaterial' });
    expect(fromFen('4k/5/5/5/KB3 w').status).toEqual({ kind: 'draw', reason: 'insufficientMaterial' });
    expect(fromFen('4k/5/5/5/KR3 w').status.kind).toBe('ongoing');
    expect(fromFen('3bk/5/5/5/KN3 w').status.kind).toBe('ongoing');
  });

  it('capturing the last enemy piece into a bare-kings position ends in a draw', () => {
    // White king takes the last black piece, an undefended rook.
    const before = fromFen('4k/5/5/5/Kr3 w');
    expect(before.status.kind).toBe('ongoing');
    const cap = play(before, 'a1b1');
    expect(cap.state.status).toEqual({ kind: 'draw', reason: 'insufficientMaterial' });
    expect(cap.events.map((e) => e.type)).toEqual(['moved', 'captured', 'goldEarned', 'gameOver']);
  });

  it('fifty-move rule (configurable)', () => {
    const s = fromFen('4k/5/5/5/KR3 w', { rules: { fiftyMoveLimit: 4 } });
    const end = playAll(s, ['b1b2', 'e5e4', 'b2b1', 'e4e5']);
    expect(end.status).toEqual({ kind: 'draw', reason: 'fiftyMove' });
  });

  it('pawn moves and captures reset the fifty-move clock', () => {
    const s = fromFen('4k/5/5/5/KRP2 w - - 7 1');
    expect(play(s, 'c1c2').state.halfmoveClock).toBe(0);
    expect(play(s, 'b1b2').state.halfmoveClock).toBe(8);
  });

  it('threefold repetition is a draw', () => {
    const s = fromFen('4k/5/5/5/KR3 w');
    const shuffle = ['b1b2', 'e5e4', 'b2b1', 'e4e5'];
    const twice = playAll(s, shuffle);
    expect(twice.status.kind).toBe('ongoing'); // start position seen twice so far
    const thrice = playAll(twice, shuffle);
    expect(thrice.status).toEqual({ kind: 'draw', reason: 'repetition' });
  });

  it('a side with no king has lost (setups and, later, abilities can cause this)', () => {
    const s = createGame({
      width: 5,
      height: 5,
      pieces: [
        { type: 'king', side: 'white', square: 'a1' },
        { type: 'rook', side: 'black', square: 'e5' },
      ],
    });
    expect(s.status).toEqual({ kind: 'win', winner: 'white', reason: 'kingCaptured' });
  });
});

describe('applyMove validation', () => {
  const start = fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w');

  it('rejects moving from an empty square', () => {
    const res = applyMove(start, { from: parseSquare(start, 'a3'), to: parseSquare(start, 'a4') });
    expect(res).toEqual({ ok: false, reason: 'No piece on a3' });
  });

  it('rejects moving the opponent’s piece', () => {
    const res = applyMove(start, { from: parseSquare(start, 'a4'), to: parseSquare(start, 'a3') });
    expect(res.ok).toBe(false);
  });

  it('rejects illegal destinations and off-board squares', () => {
    expect(applyMove(start, { from: parseSquare(start, 'a2'), to: parseSquare(start, 'a4') }).ok).toBe(false);
    expect(applyMove(start, { from: -1, to: 3 }).ok).toBe(false);
    expect(applyMove(start, { from: 0, to: 999 }).ok).toBe(false);
    expect(applyMove(start, { from: 0.5, to: 3 }).ok).toBe(false);
  });

  it('requires a promotion choice when a pawn reaches the far rank', () => {
    const s = fromFen('k4/2P2/5/5/4K w');
    const req = { from: parseSquare(s, 'c4'), to: parseSquare(s, 'c5') };
    expect(applyMove(s, req)).toEqual({ ok: false, reason: 'Choose a piece to promote to' });
    expect(applyMove(s, { ...req, promotion: 'king' }).ok).toBe(false);
    const res = applyMove(s, { ...req, promotion: 'knight' });
    expect(res.ok && res.state.pieces[s.squares[req.from]!]?.type).toBe('knight');
  });

  it('rejects moves after the game has ended', () => {
    const mated = play(fromFen('4k/3pp/5/5/K1R2 w'), 'c1c5').state;
    expect(applyMove(mated, { from: parseSquare(mated, 'a1'), to: parseSquare(mated, 'a2') })).toEqual({
      ok: false,
      reason: 'The game is over',
    });
  });
});

describe('events', () => {
  it('a quiet move emits a single moved event', () => {
    const s = fromFen('4k/5/5/5/KR3 w');
    const res = play(s, 'b1b3');
    expect(res.events).toEqual([{ type: 'moved', pieceId: s.squares[parseSquare(s, 'b1')], from: 1, to: 11 }]);
  });

  it('a capture emits moved then captured, naming the victim and attacker', () => {
    const s = fromFen('4k/5/1p3/5/KR3 w');
    const rook = s.squares[parseSquare(s, 'b1')]!;
    const pawn = s.squares[parseSquare(s, 'b3')]!;
    const res = play(s, 'b1b3');
    expect(res.events).toEqual([
      { type: 'moved', pieceId: rook, from: 1, to: 11 },
      { type: 'captured', pieceId: pawn, pieceType: 'pawn', side: 'black', square: 11, by: rook },
      { type: 'goldEarned', side: 'white', amount: 1, reason: 'capture', square: 11, sources: [] },
    ]);
    expect(res.state.gold).toEqual({ white: 1, black: 0 });
    expect(res.state.pieces[pawn]).toBeUndefined();
  });

  it('en passant reports the captured pawn’s real square', () => {
    // 6 ranks: black pawn d5 is on a home rank, double-steps over d4 and lands on d3 beside white's c3 pawn.
    let s = fromFen('4k/3p1/5/2P2/5/K4 b');
    s = play(s, 'd5d3').state;
    expect(s.enPassant && squareName(s, s.enPassant.square)).toBe('d4');
    const res = play(s, 'c3d4');
    const cap = res.events.find((e) => e.type === 'captured');
    expect(cap && cap.type === 'captured' && squareName(s, cap.square)).toBe('d3');
    expect(res.events[0]).toMatchObject({ type: 'moved', special: 'enPassant' });
    expect(res.state.squares[parseSquare(s, 'd3')]).toBeNull();
  });

  it('en passant expires after one turn', () => {
    let s = fromFen('4k/3p1/5/2P2/5/K4 b');
    s = playAll(s, ['d5d3', 'a1a2', 'e6e5']);
    expect(legalMoves(s).some((m) => m.special === 'enPassant')).toBe(false);
  });

  it('promotion with capture and check emits events in order', () => {
    const s = fromFen('1r2k/P4/5/5/K4 w');
    const res = play(s, 'a4b5q');
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'captured', 'goldEarned', 'promoted', 'check']);
    expect(res.events[2]).toMatchObject({ amount: 5 });
    expect(res.events[3]).toMatchObject({ from: 'pawn', to: 'queen' });
  });

  it('the promoted piece keeps its id', () => {
    const s = fromFen('k4/2P2/5/5/4K w');
    const id = s.squares[parseSquare(s, 'c4')]!;
    const res = play(s, 'c4c5r');
    expect(res.state.pieces[id]).toMatchObject({ type: 'rook', square: parseSquare(s, 'c5') });
  });
});

describe('state handling', () => {
  it('never mutates the input state', () => {
    const s = fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w');
    const snapshot = JSON.stringify(s);
    play(s, 'a2a3');
    legalMoves(s);
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  it('state survives a JSON round trip and play continues identically', () => {
    const s = playAll(fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w', { seed: 'abc' }), ['b2b3', 'c4c3']);
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    expect(copy).toEqual(s);
    const a = play(s, 'd2c3');
    const b = play(copy, 'd2c3');
    expect(b).toEqual(a);
  });

  it('makeMove on a legal move matches applyMove', () => {
    const s = fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w');
    const move = legalMoves(s)[0]!;
    const viaApply = applyMove(s, { from: move.from, to: move.to });
    expect(viaApply).toEqual({ ok: true, ...makeMove(s, move) });
  });

  it('tracks ply and turn', () => {
    const s = playAll(fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w'), ['a2a3', 'e4e3']);
    expect(s.ply).toBe(2);
    expect(s.turn).toBe('white');
    expect(toFen(s).endsWith(' w - - 0 2')).toBe(true);
  });
});
