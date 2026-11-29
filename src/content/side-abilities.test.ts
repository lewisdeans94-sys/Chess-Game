import { describe, expect, it } from 'vitest';
import { fromFen, isInCheck, legalMoves, squareName, type GameState } from '../engine';
import { dests, idAt, play, pos } from './testing';

const W = (...ids: string[]) => ({ sideAbilities: { white: ids } });
const B = (...ids: string[]) => ({ sideAbilities: { black: ids } });

describe("Bishop's Mitre", () => {
  it('lets bishops pass through one friendly piece', () => {
    const s = pos('k4/5/5/1P3/B3K w', {}, W('relic.bishopsMitre'));
    expect(dests(s, 'a1', 'relic.bishopsMitre')).toEqual(['c3', 'd4', 'e5']);
    expect(dests(pos('k4/5/5/1P3/B3K w'), 'a1')).toEqual([]);
  });

  it('only through one piece, and never onto a friendly one', () => {
    const s = pos('k4/5/2P2/1P3/B3K w', {}, W('relic.bishopsMitre'));
    expect(dests(s, 'a1', 'relic.bishopsMitre')).toEqual([]);
  });

  it('gives check through a friendly piece', () => {
    const fen = 'K4/3k1/5/1P3/B4 b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, {}, W('relic.bishopsMitre')), 'black')).toBe(true);
  });

  it('applies to bishops created mid-battle (e.g. by promotion)', () => {
    const s = pos('k4/2P2/5/5/4K w', {}, W('relic.bishopsMitre'));
    const promoted = play(s, 'c4c5b').state;
    expect(promoted.sideAbilities.white).toContain('relic.bishopsMitre');
  });
});

describe('Iron Pawns', () => {
  // Black rook c5 can take the white pawn on c2; c1 behind it is empty.
  const fen = '2r1k/5/5/2P2/K4 b';

  it('the first capture knocks the pawn back instead, with no gold', () => {
    const s = pos(fen, {}, W('relic.ironPawns'));
    const pawn = idAt(s, 'c2');
    const res = play(s, 'c5c2');
    expect(squareName(s, res.state.pieces[pawn]!.square)).toBe('c1');
    expect(res.state.pieces[idAt(s, 'c5')]!.square).toBe(s.squares.indexOf(pawn));
    expect(res.state.gold.black).toBe(0);
    // The pawn is knocked back first, then the rook moves into the vacated square.
    expect(res.events.map((e) => e.type)).toEqual(['abilityTriggered', 'pushed', 'moved']);
    expect(res.state.pieces[pawn]!.spent).toEqual(['relic.ironPawns']);
  });

  it('a second capture in the same battle removes the pawn', () => {
    const s = pos(fen, {}, W('relic.ironPawns'));
    const pawn = idAt(s, 'c2');
    let state: GameState = play(s, 'c5c2').state; // knocked back to c1
    state = play(state, 'a1b1').state;
    // Rook c2 takes c1 directly (adjacent): the pawn has used its protection.
    const res = play(state, 'c2c1');
    expect(res.state.pieces[pawn]).toBeUndefined();
    expect(res.state.gold.black).toBe(1);
  });

  it("can't knock back into an occupied square", () => {
    const s = pos('2r1k/5/5/2P2/K1N2 b', {}, W('relic.ironPawns'));
    const res = play(s, 'c5c2');
    expect(res.events.some((e) => e.type === 'captured')).toBe(true);
  });
});

describe('Armoured (enemy modifier)', () => {
  it("enemy pawns survive the player's first capture", () => {
    const s = pos('4k/2p2/5/5/K1R2 w', {}, B('mod.armoured'));
    const res = play(s, 'c1c4');
    expect(res.events.some((e) => e.type === 'captured')).toBe(false);
    expect(squareName(s, res.state.pieces[idAt(s, 'c4')]!.square)).toBe('c5');
    expect(res.state.gold.white).toBe(0);
  });
});

describe('Cavalry Charter', () => {
  it('knights earn +1g per capture; other pieces do not', () => {
    const s = pos('4k/5/1p3/5/R1N1K w', {}, W('relic.cavalryCharter'));
    expect(play(s, 'c1b3').state.gold.white).toBe(2);
    expect(play(s, 'a1a3').state.gold.white).toBe(0); // a3 is empty: no capture
  });
});

describe('Blood Price', () => {
  it('captures earn +1g; losing a piece costs 2g', () => {
    const s = pos('4k/5/r4/5/R3K w', {}, { sideAbilities: { white: ['relic.bloodPrice'] }, gold: { white: 5 } });
    expect(play(s, 'a1a3').state.gold.white).toBe(5 + 5 + 1);
    const lose = pos('4k/5/r4/5/R3K b', {}, { sideAbilities: { white: ['relic.bloodPrice'] }, gold: { white: 5 } });
    expect(play(lose, 'a3a1').state.gold.white).toBe(3);
  });
});

describe('Crown Jewel', () => {
  it('the king captures like a knight (but only captures)', () => {
    const s = pos('4k/5/2p2/5/1K3 w', {}, W('relic.crownJewel'));
    expect(dests(s, 'b1', 'relic.crownJewel')).toEqual(['c3']);
  });

  it('the king gives check from a knight’s distance', () => {
    const fen = '5/2k2/5/1K3/5 b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, {}, W('relic.crownJewel')), 'black')).toBe(true);
  });
});

describe('Last Stand', () => {
  it('a lone king moves like a queen', () => {
    const s = pos('4k/4p/5/5/K4 w', {}, W('relic.lastStand'));
    expect(dests(s, 'a1').length).toBeGreaterThan(8);
    const withFriend = pos('4k/4p/5/5/K3P w', {}, W('relic.lastStand'));
    expect(dests(withFriend, 'a1')).toEqual(['a2', 'b1', 'b2']);
  });

  it('a lone king gives check along a queen line', () => {
    // White king a1 alone; black king e5 on the long diagonal (b2, c3, d4 empty).
    const fen = '4k/4p/5/5/K4 b';
    expect(isInCheck(pos(fen), 'black')).toBe(false);
    expect(isInCheck(pos(fen, {}, W('relic.lastStand')), 'black')).toBe(true);
  });
});

describe('Taxman (enemy modifier)', () => {
  it('halves the player’s capture gold (rounded down)', () => {
    expect(play(pos('4k/5/r4/5/R3K w', {}, W('mod.taxman')), 'a1a3').state.gold.white).toBe(2);
    expect(play(pos('4k/5/p4/5/R3K w', {}, W('mod.taxman')), 'a1a3').state.gold.white).toBe(0);
  });
});

describe('Reinforcements (enemy modifier)', () => {
  it('spawns an enemy pawn on their back rank every 5 turns', () => {
    const s = fromFen('2k2/4p/5/5/K4 w - - 0 5', { sideAbilities: { black: ['mod.reinforcements'] } });
    const res = play(s, 'a1a2');
    const spawn = res.events.find((e) => e.type === 'pieceSpawned');
    expect(spawn).toMatchObject({ pieceType: 'pawn', side: 'black', abilityId: 'mod.reinforcements' });
    expect(spawn && spawn.type === 'pieceSpawned' && squareName(s, spawn.square).endsWith('5')).toBe(true);
    const quiet = fromFen('2k2/4p/5/5/K4 w - - 0 4', { sideAbilities: { black: ['mod.reinforcements'] } });
    expect(play(quiet, 'a1a2').events.some((e) => e.type === 'pieceSpawned')).toBe(false);
  });
});

describe('Shrinking Board (enemy modifier)', () => {
  it('blocks the outer ring at the start of turn 11 and pushes pieces inward', () => {
    // Black to move on turn 10; when white's turn 11 begins, the ring closes.
    const s = fromFen('4k/1p3/2P2/5/K4 b - - 0 10', { sideAbilities: { white: ['mod.shrinkingBoard'] } });
    const res = play(s, 'b4b3');
    const st = res.state;
    for (let sq = 0; sq < 25; sq++) {
      const x = sq % 5;
      const y = Math.floor(sq / 5);
      const ring = x === 0 || y === 0 || x === 4 || y === 4;
      expect(st.terrain[sq]).toBe(ring ? 'blocked' : 'normal');
      if (ring) expect(st.squares[sq]).toBeNull();
    }
    expect(res.events.some((e) => e.type === 'terrainChanged')).toBe(true);
    expect(Object.values(st.pieces).filter((p) => p.type === 'king')).toHaveLength(2);
  });

  it("doesn't trigger before turn 11", () => {
    const s = fromFen('4k/1p3/2P2/5/K4 b - - 0 9', { sideAbilities: { white: ['mod.shrinkingBoard'] } });
    expect(play(s, 'b4b3').state.terrain.every((t) => t === 'normal')).toBe(true);
  });
});

describe('The Necromancer (boss power)', () => {
  it('revives a captured piece on its back rank every 4 turns', () => {
    const base = fromFen('2k2/4p/5/5/K3R w - - 0 4', { sideAbilities: { black: ['boss.necromancer'] } });
    const s: GameState = { ...base, graveyard: { ...base.graveyard, black: [{ id: 'b9', type: 'rook', side: 'black' }] } };
    const res = play(s, 'a1a2');
    const spawn = res.events.find((e) => e.type === 'pieceSpawned');
    expect(spawn).toMatchObject({ pieceType: 'rook', side: 'black', abilityId: 'boss.necromancer' });
    expect(res.state.graveyard.black).toEqual([]);
  });
});
