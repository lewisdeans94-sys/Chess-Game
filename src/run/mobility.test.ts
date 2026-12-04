import { describe, expect, it } from 'vitest';
import { idAt, pos, sq } from '../content/testing';
import type { Act } from '../content';
import { generateBattle } from './battle';
import { isOpenLayout, reachableSquares, trappedPieces } from './mobility';

describe('terrain mobility', () => {
  it('a bishop walled in by blocked squares of its colour is trapped (the 5×5 bug)', () => {
    // b3 and d3 are the only dark squares in the middle rank; with both blocked the b1 bishop can never cross.
    const s = pos('4k/5/1x1x1/5/1B2K w');
    expect(trappedPieces(s)).toEqual([idAt(s, 'b1')]);
    expect(isOpenLayout(s)).toBe(false);
  });

  it('sliders pass over hazards (they just cannot stop on one)', () => {
    const s = pos('4k/5/1h1h1/5/1B2K w');
    expect(reachableSquares(s, 'bishop', sq(s, 'b1')).has(sq(s, 'c4'))).toBe(true);
    expect(reachableSquares(s, 'bishop', sq(s, 'b1')).has(sq(s, 'b3'))).toBe(false);
    expect(isOpenLayout(s)).toBe(true);
  });

  it('kings never step onto hazards, so a wall of hazards and blocks traps them; knights jump it', () => {
    const s = pos('4k/5/xhxhx/5/N3K w');
    expect(trappedPieces(s)).toContain(idAt(s, 'e1'));
    expect(trappedPieces(s)).not.toContain(idAt(s, 'a1'));
  });

  it('a pawn that cannot make its first step is trapped; it may double-step over a hazard from its start square', () => {
    expect(trappedPieces(pos('4k/5/1x3/1P3/4K w'))).toHaveLength(1);
    expect(trappedPieces(pos('4k/5/1h3/1P3/4K w'))).toEqual([]);
    // A hazard it would have to step onto, with no double step to hop it.
    expect(trappedPieces(pos('4k/1h3/1P3/5/4K w'))).toHaveLength(1);
    // Terrain further up the file is fine: it can still capture onto another file.
    expect(trappedPieces(pos('4k/1x3/5/1P3/4K w'))).toEqual([]);
  });

  it('checks the enemy side too', () => {
    const s = pos('1b2k/5/1x1x1/5/4K w');
    expect(trappedPieces(s)).toEqual([idAt(s, 'b5')]);
  });

  it('generated battles never trap a piece, in any act, and still use terrain', () => {
    let withTerrain = 0;
    for (const act of [1, 2, 3] as Act[]) {
      for (let i = 0; i < 40; i++) {
        const { state } = generateBattle({ act, boss: false, seed: `open:${act}:${i}`, player: [{ type: 'king' }, { type: 'rook' }, { type: 'bishop' }, { type: 'knight' }, { type: 'pawn' }, { type: 'pawn' }, { type: 'pawn' }] });
        expect(trappedPieces(state), `act ${act} seed ${i}`).toEqual([]);
        if (state.terrain.some((t) => t !== 'normal')) withTerrain++;
      }
    }
    expect(withTerrain).toBeGreaterThan(60);
  }, 60_000);
});
