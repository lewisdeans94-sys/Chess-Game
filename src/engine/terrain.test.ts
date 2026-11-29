import { describe, expect, it } from 'vitest';
import { fromFen, toFen } from './fen';
import { applyMove, endTurn, legalMoves } from './rules';
import { parseSquare } from './board';
import type { GameState } from './types';

function mv(state: GameState, from: string, to: string) {
  const res = applyMove(state, { from: parseSquare(state, from), to: parseSquare(state, to) });
  if (!res.ok) throw new Error(res.reason);
  return res;
}

describe('hazard squares', () => {
  it('round-trip in FEN notation', () => {
    expect(toFen(fromFen('4k/5/1h1x1/5/K4 w'))).toBe('4k/5/1h1x1/5/K4 w - - 0 1');
    expect(fromFen('4k/5/1h3/5/K4 w').terrain[11]).toBe('hazard');
  });

  it('destroy a pawn that ends its move there (no gold for anyone)', () => {
    // 6 ranks so the pawn on c2 can step onto the hazard on c3; the black pawn avoids a bare-kings draw.
    const s = fromFen('4k/4p/5/2h2/2P2/K4 w');
    const res = mv(s, 'c2', 'c3');
    expect(res.state.squares[parseSquare(s, 'c3')]).toBeNull();
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'pieceDestroyed']);
    expect(res.events[1]).toMatchObject({ cause: 'hazard', abilityId: null, pieceType: 'pawn', side: 'white' });
    expect(res.state.gold).toEqual({ white: 0, black: 0 });
    expect(res.state.halfmoveClock).toBe(0);
  });

  it('destroy any piece that ends its move there', () => {
    const s = fromFen('4k/4p/2h2/5/K1R2 w');
    const res = mv(s, 'c1', 'c3');
    expect(res.state.squares[parseSquare(s, 'c3')]).toBeNull();
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'pieceDestroyed']);
    expect(res.events[1]).toMatchObject({ cause: 'hazard', pieceType: 'rook' });
  });

  it("a king can never step onto one (losing your own king isn't legal)", () => {
    const s = fromFen('4k/4p/5/1h3/K4 w');
    expect(legalMoves(s).some((m) => m.to === parseSquare(s, 'b2'))).toBe(false);
  });

  it('a piece sliding over a hazard without stopping is safe', () => {
    const res = mv(fromFen('4k/4p/5/2h2/K1R2 w'), 'c1', 'c4');
    expect(res.events.some((e) => e.type === 'pieceDestroyed')).toBe(false);
  });

  it('a pawn passing over a hazard with a double step is safe; landing on one is not', () => {
    const over = mv(fromFen(['4k', '4p', '5', '2h2', 'K1P2', '5'].join('/') + ' w'), 'c2', 'c4'); // hazard c3
    expect(over.events.some((e) => e.type === 'pieceDestroyed')).toBe(false);
    const onto = mv(fromFen(['4k', '4p', '2h2', '5', 'K1P2', '5'].join('/') + ' w'), 'c2', 'c4'); // hazard c4
    expect(onto.events.some((e) => e.type === 'pieceDestroyed')).toBe(true);
  });

  it('a pawn promoting on a hazard is destroyed too', () => {
    const res = applyMove(fromFen('k1h2/2P2/5/4p/4K w'), { from: 17, to: 22, promotion: 'queen' });
    expect(res.ok && res.events.some((e) => e.type === 'pieceDestroyed')).toBe(true);
  });

  it('the AI-facing move list still offers the suicidal step (it is legal)', () => {
    const s = fromFen('4k/5/5/2h2/2P2/K4 w');
    expect(legalMoves(s).some((m) => m.to === parseSquare(s, 'c3'))).toBe(true);
  });
});

describe('endTurn', () => {
  it('passes the turn without moving', () => {
    const s = fromFen('4k/4p/5/5/K3R w');
    const res = endTurn(s);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.turn).toBe('black');
    expect(res.state.squares).toEqual(s.squares);
    expect(res.state.ply).toBe(1);
    expect(res.state.halfmoveClock).toBe(1);
    expect(res.events).toEqual([]);
  });

  it("isn't allowed while in check or after the game", () => {
    expect(endTurn(fromFen('4k/5/5/5/K3r w'))).toEqual({ ok: false, reason: "You can't pass while in check" });
    const mated = mv(fromFen('4k/3pp/5/5/K1R2 w'), 'c1', 'c5').state;
    expect(endTurn(mated).ok).toBe(false);
  });

  it('computes the status for the side that now moves (here: stalemate)', () => {
    const res = endTurn(fromFen('k4/2Q2/5/5/4K w'));
    expect(res.ok && res.state.status).toEqual({ kind: 'draw', reason: 'stalemate' });
  });
});
