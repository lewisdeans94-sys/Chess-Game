import { describe, expect, it } from 'vitest';
import { ABILITY_BY_ID } from '../content';
import { isInCheck, legalMoves, rankOf } from '../engine';
import { createSkirmish, isFairStart } from './skirmish';

describe('skirmish generation', () => {
  it('uses the act board size and the default army', () => {
    for (const [act, size] of [[1, 5], [2, 6], [3, 8]] as const) {
      const { state } = createSkirmish({ act, seed: 'size' });
      expect([state.width, state.height]).toEqual([size, size]);
      const white = Object.values(state.pieces).filter((p) => p.side === 'white').map((p) => p.type).sort();
      expect(white).toEqual(['bishop', 'king', 'knight', 'pawn', 'pawn', 'pawn', 'rook']);
    }
  });

  it('rolls enemy armies within the act range, always with a king', () => {
    const ranges = { 1: [4, 6], 2: [6, 9], 3: [9, 14] } as const;
    for (const act of [1, 2, 3] as const) {
      for (let i = 0; i < 10; i++) {
        const { state } = createSkirmish({ act, seed: `army-${i}` });
        const enemy = Object.values(state.pieces).filter((p) => p.side === 'black');
        expect(enemy.length).toBeGreaterThanOrEqual(ranges[act][0]);
        expect(enemy.length).toBeLessThanOrEqual(ranges[act][1]);
        expect(enemy.filter((p) => p.type === 'king')).toHaveLength(1);
      }
    }
  });

  it('places each side within its back two ranks', () => {
    const { state } = createSkirmish({ act: 3, seed: 'ranks' });
    for (const p of Object.values(state.pieces)) {
      const y = rankOf(state, p.square);
      expect(p.side === 'white' ? y <= 1 : y >= state.height - 2).toBe(true);
    }
  });

  it('starts fair: nobody in check, both sides can move, white to move', () => {
    for (let i = 0; i < 20; i++) {
      const { state } = createSkirmish({ act: ((i % 3) + 1) as 1 | 2 | 3, seed: `fair-${i}` });
      expect(state.turn).toBe('white');
      expect(isInCheck(state, 'white') || isInCheck(state, 'black')).toBe(false);
      expect(legalMoves(state).length).toBeGreaterThan(0);
      expect(isFairStart(state, false)).toBe(true);
    }
  });

  it('is deterministic for a seed and differs between seeds', () => {
    expect(createSkirmish({ act: 2, seed: 'same' })).toEqual(createSkirmish({ act: 2, seed: 'same' }));
    expect(createSkirmish({ act: 2, seed: 'one' }).state.squares).not.toEqual(createSkirmish({ act: 2, seed: 'two' }).state.squares);
  });

  it('gives enemies abilities only from Act 2, within the rarity cap', () => {
    const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const enemyAbilities = (act: 1 | 2 | 3, seed: string) =>
      Object.values(createSkirmish({ act, seed }).state.pieces)
        .filter((p) => p.side === 'black')
        .flatMap((p) => p.abilities.map((a) => ABILITY_BY_ID[a.id]!.rarity));
    expect(enemyAbilities(1, 'x')).toEqual([]);
    let seen = 0;
    for (let i = 0; i < 10; i++) {
      for (const r of enemyAbilities(2, `cap2-${i}`)) {
        expect(order.indexOf(r)).toBeLessThanOrEqual(order.indexOf('uncommon'));
        seen++;
      }
      for (const r of enemyAbilities(3, `cap3-${i}`)) expect(order.indexOf(r)).toBeLessThanOrEqual(order.indexOf('rare'));
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('can hand the player random abilities that fit their pieces', () => {
    const { state } = createSkirmish({ act: 1, seed: 'gifts', playerAbilities: 4 });
    const held = Object.values(state.pieces).filter((p) => p.side === 'white').flatMap((p) => p.abilities);
    expect(held.length).toBeGreaterThan(0);
    expect(held.length).toBeLessThanOrEqual(4);
  });
});
