import { FOG_RADIUS } from '../../content';
import { distance, type GameState, type Square } from '../../engine';
import type { View } from './view';

/**
 * Fog of War (enemy modifier): the player only sees enemy pieces within FOG_RADIUS squares
 * (king-move distance) of one of their own pieces. Purely a display rule: the AI and the engine
 * are unaffected.
 */
export function visibleSquares(state: Pick<GameState, 'width' | 'height'>, view: View): Set<Square> {
  const visible = new Set<Square>();
  const own = Object.values(view).filter((p) => p.side === 'white' && !p.leaving);
  for (let sq = 0; sq < state.width * state.height; sq++) {
    if (own.some((p) => distance(state, p.square, sq) <= FOG_RADIUS)) visible.add(sq);
  }
  return visible;
}
