import { describe, expect, it } from 'vitest';
import { parseSquare, squareName, toAscii } from './board';
import { fromFen, toFen } from './fen';

describe('square names', () => {
  it('map to and from indices on any width', () => {
    const s = fromFen('5/5/5/5/K3k w');
    expect(squareName(s, 0)).toBe('a1');
    expect(squareName(s, 24)).toBe('e5');
    expect(parseSquare(s, 'c3')).toBe(12);
    expect(() => parseSquare(s, 'f1')).toThrow();
    expect(() => parseSquare(s, 'a6')).toThrow();
    expect(() => parseSquare(s, 'zz')).toThrow();
  });

  it('handle multi-digit ranks', () => {
    const s = fromFen(`k1/${'2/'.repeat(10)}K1 w`);
    expect(s.height).toBe(12);
    expect(squareName(s, parseSquare(s, 'a12'))).toBe('a12');
  });
});

describe('FEN-style notation', () => {
  it('round-trips the standard position (castling field dropped)', () => {
    const s = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(toFen(s)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1');
  });

  it('round-trips small boards, blocked squares, en passant and clocks', () => {
    for (const fen of ['4k/1x3/5/2x2/K4 w - - 0 1', '4k/5/2Pp1/5/K4/5 w - d5 3 12', 'k11/12/12/12/12/11K b - - 0 1']) {
      expect(toFen(fromFen(fen))).toBe(fen);
    }
  });

  it('fills in defaults when only the board is given', () => {
    const s = fromFen('4k/5/5/5/K3R');
    expect(s.turn).toBe('white');
    expect(s.ply).toBe(0);
    expect(toFen(s)).toBe('4k/5/5/5/K3R w - - 0 1');
  });

  it('draws boards as ASCII with white at the bottom', () => {
    expect(toAscii(fromFen('4k/1x3/5/5/K3R'))).toBe('....k\n.#...\n.....\n.....\nK...R');
  });

  it('infers pawn double-step rights from the home ranks', () => {
    const s = fromFen('4k/p4/1p3/2P2/3P1/K4 w'); // 6 ranks
    const at = (n: string) => s.pieces[s.squares[parseSquare(s, n)]!]!;
    expect(at('d2').hasMoved).toBe(false);
    expect(at('c3').hasMoved).toBe(true);
    expect(at('a5').hasMoved).toBe(false);
    expect(at('b4').hasMoved).toBe(true);
  });

  it('rejects malformed input', () => {
    expect(() => fromFen('')).toThrow();
    expect(() => fromFen('4k/5/5/5/K3 w')).toThrow(/same width/);
    expect(() => fromFen('4k/5/5/5/K3Z w')).toThrow(/Unknown piece/);
    expect(() => fromFen('4k/5/5/5/K3R x')).toThrow(/side to move/);
    expect(() => fromFen('4k/5/5/5/K0R3 w')).toThrow();
    expect(() => fromFen('4k/5/5/5/K3R w - - -1 1')).toThrow();
  });
});
