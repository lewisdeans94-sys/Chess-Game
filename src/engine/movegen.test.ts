import { describe, expect, it } from 'vitest';
import { parseSquare, squareName } from './board';
import { fromFen } from './fen';
import { createGame, legalMoves } from './rules';
import type { GameState, Move } from './types';

/** Destination names for a piece's legal moves, sorted. */
function targets(state: GameState, from: string): string[] {
  const sq = parseSquare(state, from);
  const id = state.squares[sq];
  if (!id) throw new Error(`no piece on ${from}`);
  return [...new Set(legalMoves(state, id).map((m) => squareName(state, m.to)))].sort();
}

function movesFrom(state: GameState, from: string): Move[] {
  const id = state.squares[parseSquare(state, from)];
  if (!id) throw new Error(`no piece on ${from}`);
  return legalMoves(state, id);
}

describe('board geometry', () => {
  it('supports non-square and small boards', () => {
    const s = createGame({
      width: 3,
      height: 7,
      pieces: [
        { type: 'king', side: 'white', square: 'a1' },
        { type: 'king', side: 'black', square: 'c7' },
        { type: 'rook', side: 'white', square: 'b2' },
      ],
    });
    expect(s.squares).toHaveLength(21);
    expect(targets(s, 'b2')).toEqual(['a2', 'b1', 'b3', 'b4', 'b5', 'b6', 'b7', 'c2']);
  });

  it('rejects invalid setups', () => {
    const k = { type: 'king', side: 'white', square: 'a1' } as const;
    expect(() => createGame({ width: 1, height: 5, pieces: [] })).toThrow();
    expect(() => createGame({ width: 27, height: 5, pieces: [] })).toThrow();
    expect(() => createGame({ width: 5, height: 5, pieces: [k, { ...k }] })).toThrow(/Two pieces/);
    expect(() => createGame({ width: 5, height: 5, pieces: [{ ...k, square: 'f1' }] })).toThrow(/off/);
    expect(() => createGame({ width: 5, height: 5, pieces: [k], terrain: { a1: 'blocked' } })).toThrow(/blocked/);
  });
});

describe('piece movement on a 5×5 board', () => {
  it('knight leaps and ignores pieces in between', () => {
    const s = fromFen('4k/5/2N2/1PPP1/K4 w');
    expect(targets(s, 'c3')).toEqual(['a2', 'a4', 'b1', 'b5', 'd1', 'd5', 'e2', 'e4']);
  });

  it('bishop slides diagonally and stops at pieces', () => {
    const s = fromFen('4k/3p1/2B2/1P3/K4 w');
    // b2 is own pawn (blocked), d4 is an enemy pawn (capturable, stop).
    expect(targets(s, 'c3')).toEqual(['a5', 'b4', 'd2', 'd4', 'e1']);
  });

  it('rook slides orthogonally', () => {
    const s = fromFen('4k/5/2R2/5/K4 w');
    expect(targets(s, 'c3')).toEqual(['a3', 'b3', 'c1', 'c2', 'c4', 'c5', 'd3', 'e3']);
  });

  it('queen combines rook and bishop', () => {
    // Kings on a2 and e4 are off every line through c3.
    const s = fromFen('5/4k/2Q2/K4/5 w');
    expect(targets(s, 'c3')).toHaveLength(16);
  });

  it('king steps one square in any direction', () => {
    // 6×6 so the enemy king is out of reach; the spare pawn avoids an insufficient-material draw.
    const s = fromFen('5k/6/6/2K3/6/P5 w');
    expect(targets(s, 'c3')).toEqual(['b2', 'b3', 'b4', 'c2', 'c4', 'd2', 'd3', 'd4']);
  });

  it('pieces cannot capture their own side', () => {
    const s = fromFen('4k/5/1PPP1/1PNP1/KPPP1 w');
    // Knight on c2 leaps out of its ring of pawns; a1 holds its own king.
    expect(targets(s, 'c2')).toEqual(['a3', 'b4', 'd4', 'e1', 'e3']);
  });
});

describe('pawns', () => {
  it('white pawns move up, black pawns move down', () => {
    const s = fromFen('4k/2p2/5/2P2/K4 w');
    expect(targets(s, 'c2')).toEqual(['c3']);
    const b = fromFen('4k/2p2/5/2P2/K4 b');
    expect(targets(b, 'c4')).toEqual(['c3']);
  });

  it('an unmoved pawn may double-step; a moved one may not', () => {
    const s = createGame({
      width: 5,
      height: 6,
      pieces: [
        { type: 'king', side: 'white', square: 'a1' },
        { type: 'king', side: 'black', square: 'e6' },
        { type: 'pawn', side: 'white', square: 'b1' },
        { type: 'pawn', side: 'white', square: 'd2', hasMoved: true },
      ],
    });
    expect(targets(s, 'b1')).toEqual(['b2', 'b3']);
    expect(targets(s, 'd2')).toEqual(['d3']);
    const double = movesFrom(s, 'b1').find((m) => squareName(s, m.to) === 'b3');
    expect(double?.special).toBe('doubleStep');
  });

  it('double step is blocked by a piece on either square', () => {
    expect(targets(fromFen('4k/5/2p2/5/K1P2/5 w'), 'c2')).toEqual(['c3']);
    expect(targets(fromFen('4k/5/5/2p2/K1P2/5 w'), 'c2')).toEqual([]);
  });

  it('captures diagonally forward only', () => {
    const s = fromFen('4k/5/1p1p1/2P2/K4 w');
    // c2 is a home rank, so the double step to c4 is also available.
    expect(targets(s, 'c2')).toEqual(['b3', 'c3', 'c4', 'd3']);
    // Pieces behind or beside the pawn are never capturable.
    const t = fromFen('K3k/5/5/1pPp1/2p2 w');
    expect(targets(t, 'c2')).toEqual(['c3', 'c4']);
  });

  it('cannot capture straight ahead', () => {
    const s = fromFen('4k/5/2p2/2P2/K4 w');
    expect(targets(s, 'c2')).toEqual([]);
  });

  it('promotes on the far rank to each allowed piece', () => {
    const s = fromFen('k4/2P2/5/5/4K w');
    const promos = movesFrom(s, 'c4').map((m) => m.promotion).sort();
    expect(promos).toEqual(['bishop', 'knight', 'queen', 'rook']);
  });

  it('promotion choices come from the rules', () => {
    const s = fromFen('k4/2P2/5/5/4K w', { rules: { promotionTypes: ['queen', 'knight'] } });
    expect(movesFrom(s, 'c4').map((m) => m.promotion).sort()).toEqual(['knight', 'queen']);
  });

  it('black promotes on rank 1', () => {
    const s = fromFen('4K/5/5/2p2/k4 b');
    expect(movesFrom(s, 'c2').every((m) => m.promotion !== undefined && squareName(s, m.to) === 'c1')).toBe(true);
  });

  it('captures en passant right after a double step', () => {
    const s = fromFen('4k/5/2Pp1/5/K4/5 w - d5');
    // Note the 6-rank board: c4 is white's pawn, d4 the black pawn that just double-stepped over d5.
    const ep = movesFrom(s, 'c4').find((m) => m.special === 'enPassant');
    expect(ep).toBeDefined();
    expect(squareName(s, ep!.to)).toBe('d5');
    expect(squareName(s, ep!.capture!)).toBe('d4');
  });

  it('en passant is illegal if it exposes the king along the rank', () => {
    // White K a5, pawn b5; black pawn c5 just arrived; black rook h5 pins both pawns.
    const s = fromFen('8/8/8/KPp4r/8/8/8/k7 w - c6 0 1');
    expect(movesFrom(s, 'b5').some((m) => m.special === 'enPassant')).toBe(false);
  });
});

describe('blocked squares', () => {
  it('stop sliders, cannot be landed on, but can be leapt over', () => {
    const s = fromFen('4k/5/1xRx1/2x2/K1N2 w');
    expect(targets(s, 'c3')).toEqual(['c4', 'c5']);
    // Knight on c1 jumps the blocked c2; b3/d3 are blocked so it can't land there.
    expect(targets(s, 'c1')).toEqual(['a2', 'e2']);
  });

  it('block pawn pushes', () => {
    const s = fromFen('4k/5/5/2x2/K1P2/5 w');
    expect(targets(s, 'c2')).toEqual([]);
  });
});
