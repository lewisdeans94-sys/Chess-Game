import type { AbilityInstance, GameEvent, GameState, PieceId, PieceType, Side, Square } from '../../engine';

/**
 * What the board shows. The UI animates by applying engine events to this view one at a time
 * (never by diffing states), then snaps to the final state when the batch is done.
 */
export interface ViewPiece {
  id: PieceId;
  type: PieceType;
  side: Side;
  square: Square;
  abilities: AbilityInstance[];
  /** Leaving the board (captured/destroyed): drawn fading out until the batch ends. */
  leaving?: boolean;
  /** Just arrived (spawned): drawn fading in. */
  arriving?: boolean;
}

export type View = Record<PieceId, ViewPiece>;

export function viewFromState(state: GameState): View {
  const view: View = {};
  for (const p of Object.values(state.pieces)) {
    view[p.id] = { id: p.id, type: p.type, side: p.side, square: p.square, abilities: p.abilities };
  }
  return view;
}

function patch(view: View, id: PieceId, change: Partial<ViewPiece>): View {
  const p = view[id];
  return p ? { ...view, [id]: { ...p, ...change } } : view;
}

/** The view after one event. Events the board doesn't draw (gold, check, …) leave it unchanged. */
export function applyEventToView(view: View, event: GameEvent): View {
  switch (event.type) {
    case 'moved':
    case 'pushed':
      return patch(view, event.pieceId, { square: event.to });
    case 'captured':
    case 'pieceDestroyed':
      return patch(view, event.pieceId, { leaving: true });
    case 'swapped': {
      const a = view[event.pieceId];
      const b = view[event.otherId];
      if (!a || !b) return view;
      return { ...view, [a.id]: { ...a, square: b.square }, [b.id]: { ...b, square: a.square } };
    }
    case 'promoted':
      return patch(view, event.pieceId, { type: event.to });
    case 'pieceSpawned':
      return { ...view, [event.pieceId]: { id: event.pieceId, type: event.pieceType, side: event.side, square: event.square, abilities: [], arriving: true } };
    default:
      return view;
  }
}

/** Base duration (ms at 1× speed) the queue waits after showing each event. */
export function eventDuration(event: GameEvent): number {
  switch (event.type) {
    case 'moved':
      return event.ability ? 380 : 260;
    case 'captured':
      return 260;
    case 'pieceDestroyed':
    case 'pieceSpawned':
    case 'swapped':
      return 380;
    case 'pushed':
      return 320;
    case 'abilityTriggered':
      return 420;
    case 'promoted':
      return 420;
    case 'goldEarned':
    case 'goldLost':
      return 180;
    case 'check':
      return 320;
    case 'timeWarped':
      return 650;
    case 'extraMove':
      return 450;
    default:
      return 0;
  }
}

export type AnimationSpeed = 1 | 2 | 'instant';

export function scaledDuration(event: GameEvent, speed: AnimationSpeed): number {
  if (speed === 'instant') return 0;
  return eventDuration(event) / speed;
}
