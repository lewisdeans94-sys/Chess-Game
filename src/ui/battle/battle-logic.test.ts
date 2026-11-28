import { describe, expect, it } from 'vitest';
import { pos, play } from '../../content/testing';
import { fromFen, legalMoves, makeMove, squareName, type GameState, type Move } from '../../engine';
import { answer, groupMoves, nextQuestion } from './choices';
import { describeEvent } from './describe';
import { applyEventToView, scaledDuration, viewFromState } from './view';

function movesTo(state: GameState, from: string, to: string): Move[] {
  const id = state.squares[parseSq(state, from)]!;
  return legalMoves(state, id).filter((m) => squareName(state, m.to) === to);
}

function parseSq(state: GameState, name: string): number {
  return (name.charCodeAt(0) - 97) + (Number(name.slice(1)) - 1) * state.width;
}

describe('move choices', () => {
  it('asks nothing for a plain move', () => {
    const s = fromFen('4k/5/5/5/R3K w');
    expect(nextQuestion(movesTo(s, 'a1', 'a3'))).toBeNull();
  });

  it('asks for the promotion piece', () => {
    const s = fromFen('k4/2P2/5/5/4K w');
    const q = nextQuestion(movesTo(s, 'c4', 'c5'));
    expect(q).toMatchObject({ kind: 'promotion' });
    const left = answer(movesTo(s, 'c4', 'c5'), { kind: 'promotion', piece: 'knight' });
    expect(left).toHaveLength(1);
    expect(nextQuestion(left)).toBeNull();
  });

  it('asks Double Strike for a follow-up square, with "none" allowed', () => {
    const s = pos('4k/5/2p2/5/2R1K w', { c1: ['doubleStrike'] });
    const q = nextQuestion(movesTo(s, 'c1', 'c3'));
    expect(q).toMatchObject({ kind: 'square', field: 'rider:doubleStrike', allowNone: true });
    if (q?.kind !== 'square') return;
    expect(q.squares.map((x) => squareName(s, x))).toContain('d4');
    const skipped = answer(movesTo(s, 'c1', 'c3'), { kind: 'square', field: q.field, square: null });
    expect(nextQuestion(skipped)).toBeNull();
    expect(skipped[0]!.riders).toEqual({ doubleStrike: null });
  });

  it('asks an Archer which piece to shoot', () => {
    const s = pos('p3k/5/5/R3p/K4 w', { a2: ['archer'] });
    const { actions } = groupMoves(legalMoves(s, s.squares[parseSq(s, 'a2')]!));
    const shots = actions.get('archer')!;
    const q = nextQuestion(shots);
    expect(q).toMatchObject({ kind: 'square', field: 'capture', allowNone: false });
  });

  it('separates stay-put actions from destinations', () => {
    const s = pos('4k/5/5/5/K3R w', { e1: ['royalDecree'] });
    const { destinations, actions } = groupMoves(legalMoves(s, s.squares[parseSq(s, 'e1')]!));
    expect([...actions.keys()]).toEqual(['royalDecree']);
    expect(destinations.size).toBeGreaterThan(0);
  });

  it('offers one move when two abilities do the same thing, keeping the unlimited one', () => {
    // Swap (once per battle) and Phase Knight (unlimited) can both swap the knight with the pawn on c3.
    for (const order of [['swap', 'phaseKnight'], ['phaseKnight', 'swap']]) {
      const s = pos('4k/5/2P2/5/1N2K w', { b1: order });
      const moves = movesTo(s, 'b1', 'c3');
      expect(moves.map((m) => m.ability)).toEqual(['phaseKnight']);
      expect(nextQuestion(moves)).toBeNull();
    }
  });

  it('asks which ability when candidates genuinely differ', () => {
    const base: Move = { pieceId: 'w1', from: 0, to: 2, capture: null };
    const q = nextQuestion([base, { ...base, ability: 'teleport' }]);
    expect(q).toMatchObject({ kind: 'ability' });
    if (q?.kind !== 'ability') return;
    expect(q.options.map((o) => o.label)).toEqual(['Normal move', 'Teleport']);
    expect(answer([base, { ...base, ability: 'teleport' }], { kind: 'ability', ability: null })).toEqual([base]);
  });
});

describe('animation view', () => {
  it('replays events into the final board', () => {
    const s = fromFen('4k/5/1p3/5/KR3 w');
    const { state: next, events } = makeMove(s, legalMoves(s).find((m) => m.capture !== null)!);
    let view = viewFromState(s);
    for (const e of events) view = applyEventToView(view, e);
    const shown = Object.values(view).filter((p) => !p.leaving).map((p) => [p.id, p.square]).sort();
    const truth = Object.values(next.pieces).map((p) => [p.id, p.square]).sort();
    expect(shown).toEqual(truth);
  });

  it('handles swaps, pushes, spawns and promotions', () => {
    const swapState = pos('4k/5/2P2/5/1N2K w', { b1: ['phaseKnight'] });
    const res = play(swapState, 'b1c3', { ability: 'phaseKnight', target: 'c3' });
    let view = viewFromState(swapState);
    for (const e of res.events) view = applyEventToView(view, e);
    expect(Object.values(view).map((p) => [p.id, p.square]).sort()).toEqual(Object.values(res.state.pieces).map((p) => [p.id, p.square]).sort());

    const hydra = pos('4k/5/r1N2/5/4K b', { c3: ['hydra'] });
    const split = play(hydra, 'a3c3');
    let v2 = viewFromState(hydra);
    for (const e of split.events) v2 = applyEventToView(v2, e);
    expect(Object.values(v2).filter((p) => p.arriving)).toHaveLength(2);
  });

  it('scales durations and supports instant', () => {
    const e = { type: 'moved', pieceId: 'w1', from: 0, to: 1 } as const;
    expect(scaledDuration(e, 1)).toBe(260);
    expect(scaledDuration(e, 2)).toBe(130);
    expect(scaledDuration(e, 'instant')).toBe(0);
  });

  it('describes events for the log', () => {
    const s = fromFen('4k/5/1p3/5/KR3 w');
    const { events } = makeMove(s, legalMoves(s).find((m) => m.capture !== null)!);
    const view = viewFromState(s);
    const lines = events.map((e) => describeEvent(e, view, s)).filter(Boolean);
    expect(lines).toEqual(['Your rook b1 → b3', 'Enemy pawn on b3 captured', '+1g']);
  });
});
