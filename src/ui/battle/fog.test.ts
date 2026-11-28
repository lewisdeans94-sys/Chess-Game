import { describe, expect, it } from 'vitest';
import { fromFen, parseSquare } from '../../engine';
import { visibleSquares } from './fog';
import { viewFromState } from './view';

describe('fog of war', () => {
  it('reveals squares within 2 of the player’s pieces only', () => {
    const s = fromFen('4k/5/5/5/K4 w');
    const vis = visibleSquares(s, viewFromState(s));
    expect(vis.has(parseSquare(s, 'c3'))).toBe(true);
    expect(vis.has(parseSquare(s, 'd4'))).toBe(false);
    expect(vis.has(parseSquare(s, 'e5'))).toBe(false);
  });
});
