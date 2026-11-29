import { describe, expect, it } from 'vitest';
import { isInCheck, legalMoves, squareName } from '../engine';
import { dests, idAt, movesFrom, play, playAll, pos } from './testing';

describe('Second Wind', () => {
  // c1c5 is a back-rank mate against the black king on e5.
  const fen = '4k/3pp/5/5/K1R2 w';

  it('survives a checkmate by moving the king to a random safe square', () => {
    const s = pos(fen, { e5: ['secondWind'] }, { seed: 'wind' });
    const res = play(s, 'c1c5');
    expect(res.state.status.kind).toBe('ongoing');
    expect(res.state.turn).toBe('black');
    expect(isInCheck(res.state, 'black')).toBe(false);
    const king = res.state.pieces[idAt(s, 'e5')]!;
    expect(squareName(s, king.square)).not.toBe('e5');
    expect(king.abilities[0]!.usedThisRun).toBe(true);
    // No check event: by the time the move is over, the king has slipped away.
    expect(res.events.map((e) => e.type)).toEqual(['moved', 'abilityTriggered', 'moved']);
    // Deterministic for a seed.
    expect(play(pos(fen, { e5: ['secondWind'] }, { seed: 'wind' }), 'c1c5').state).toEqual(res.state);
  });

  it('only works once per run', () => {
    const used = { id: 'secondWind', cooldown: 0, usedThisBattle: false, usedThisRun: true };
    const res = play(pos(fen, { e5: [used] }), 'c1c5');
    expect(res.state.status).toEqual({ kind: 'win', winner: 'white', reason: 'checkmate' });
  });

  it("doesn't trigger on a plain check", () => {
    const s = pos('4k/5/5/5/K1R2 w', { e5: ['secondWind'] });
    const res = play(s, 'c1c5');
    expect(res.events.some((e) => e.type === 'abilityTriggered')).toBe(false);
  });
});

describe('Hydra', () => {
  it('splits into two pawns on adjacent empty squares when captured', () => {
    const s = pos('4k/5/r1N2/5/4K b', { c3: ['hydra'] });
    const res = play(s, 'a3c3');
    const spawned = res.events.filter((e) => e.type === 'pieceSpawned');
    expect(spawned.map((e) => e.type === 'pieceSpawned' && squareName(s, e.square))).toEqual(['b2', 'c2']);
    for (const name of ['b2', 'c2']) {
      expect(res.state.pieces[idAt(res.state, name)]).toMatchObject({ type: 'pawn', side: 'white', abilities: [] });
    }
  });

  it("a king can't capture it if the new pawns would check that king", () => {
    // The pawn appearing on b2 would attack c3.
    const fen = '4p/2k2/2N2/5/4K b'; // the spare pawn avoids a king-and-knight draw
    expect(dests(pos(fen), 'c4')).toContain('c3');
    expect(dests(pos(fen, { c3: ['hydra'] }), 'c4')).not.toContain('c3');
  });
});

describe('Royal Decree', () => {
  it('grants two moves in one turn, once per battle', () => {
    const s = pos('4k/5/5/5/K1R2 w', { a1: ['royalDecree'] });
    const activated = play(s, 'a1a1', { ability: 'royalDecree' });
    expect(activated.state.turn).toBe('white');
    expect(activated.state.decree).toEqual({ side: 'white', stage: 'first' });
    expect(activated.events).toContainEqual(expect.objectContaining({ type: 'extraMove', side: 'white' }));
    const first = play(activated.state, 'a1a2').state;
    expect(first.turn).toBe('white');
    expect(first.decree).toEqual({ side: 'white', stage: 'second' });
    const second = play(first, 'c1c2').state;
    expect(second.turn).toBe('black');
    expect(second.decree).toBeNull();
    const later = play(second, 'e5e4').state;
    expect(movesFrom(later, 'a2').some((m) => m.ability === 'royalDecree')).toBe(false);
  });

  it("the second move can't give checkmate", () => {
    const fen = '4k/3pp/5/5/K1R2 w'; // c1c5 mates
    const s = pos(fen, { a1: ['royalDecree'] });
    const ready = playAll(play(s, 'a1a1', { ability: 'royalDecree' }).state, ['a1b1']);
    expect(ready.decree?.stage).toBe('second');
    expect(dests(ready, 'c1')).not.toContain('c5');
    expect(dests(ready, 'c1')).toContain('c4');
  });

  it('a first move that mates ends the game at once', () => {
    const s = pos('4k/3pp/5/5/K1R2 w', { a1: ['royalDecree'] });
    const activated = play(s, 'a1a1', { ability: 'royalDecree' }).state;
    const res = play(activated, 'c1c5');
    expect(res.state.status).toEqual({ kind: 'win', winner: 'white', reason: 'checkmate' });
  });

  it("the bonus move can't capture a king left in check by the first move", () => {
    const s = pos('4k/5/5/5/K1R2 w', { a1: ['royalDecree'] });
    const checked = playAll(play(s, 'a1a1', { ability: 'royalDecree' }).state, ['c1c5']);
    expect(isInCheck(checked, 'black')).toBe(true);
    expect(legalMoves(checked).some((m) => m.capture !== null && checked.pieces[checked.squares[m.capture]!]?.type === 'king')).toBe(false);
  });
});

describe('Hydra and hazards', () => {
  it('never splits pawns onto hazard squares', () => {
    // Black rook takes the Hydra knight on c3; b2 (the first neighbour) is a hazard, so the pawns go elsewhere.
    const s = pos('4k/5/r1N2/1h3/4K b', { c3: ['hydra'] });
    const res = play(s, 'a3c3');
    const spawned = res.events.filter((e) => e.type === 'pieceSpawned').map((e) => (e.type === 'pieceSpawned' ? squareName(s, e.square) : ''));
    expect(spawned).toHaveLength(2);
    expect(spawned).not.toContain('b2');
  });
});

describe('Second Wind and hazards', () => {
  it('never rescues the king onto a hazard square', () => {
    // Back-rank mate; every square but the hazards is unsafe or occupied, so the king lands on a non-hazard square.
    const s = pos('4k/3pp/hhhhh/5/K1R2 w', { e5: ['secondWind'] }, { seed: 'wind' });
    const res = play(s, 'c1c5');
    const king = res.state.pieces[idAt(s, 'e5')]!;
    expect(res.state.terrain[king.square]).not.toBe('hazard');
  });
});
