import { getAbility, squareName, type GameEvent, type GameState, type GameStatus, type PieceType, type Side } from '../../engine';
import type { View } from './view';

const PIECE_NAME: Record<PieceType, string> = { king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn' };

export function sideName(side: Side): string {
  return side === 'white' ? 'You' : 'Enemy';
}

function owner(side: Side): string {
  return side === 'white' ? 'Your' : 'Enemy';
}

export function statusText(status: GameStatus): string {
  if (status.kind === 'ongoing') return '';
  if (status.kind === 'win') {
    const who = status.winner === 'white' ? 'Victory' : 'Defeat';
    return `${who}: ${status.reason === 'checkmate' ? 'checkmate' : 'king lost'}`;
  }
  const reasons = { stalemate: 'stalemate', insufficientMaterial: 'not enough pieces to mate', fiftyMove: 'fifty quiet moves', repetition: 'repetition' };
  return `Draw: ${reasons[status.reason]}`;
}

/** One line for the battle log, or null for events not worth a line. `view` is the board just before the event. */
export function describeEvent(event: GameEvent, view: View, state: Pick<GameState, 'width'>): string | null {
  const sq = (s: number) => squareName(state, s);
  const piece = (id: string) => view[id];
  switch (event.type) {
    case 'moved': {
      const p = piece(event.pieceId);
      if (!p) return null;
      const how = event.ability ? ` (${getAbility(event.ability).name})` : event.special === 'enPassant' ? ' (en passant)' : '';
      return `${owner(p.side)} ${PIECE_NAME[p.type]} ${sq(event.from)} → ${sq(event.to)}${how}`;
    }
    case 'captured':
      return `${owner(event.side)} ${PIECE_NAME[event.pieceType]} on ${sq(event.square)} captured`;
    case 'pieceDestroyed':
      if (event.cause === 'hazard' || event.abilityId === null) return `${owner(event.side)} ${PIECE_NAME[event.pieceType]} fell into the hazard on ${sq(event.square)}`;
      return `${owner(event.side)} ${PIECE_NAME[event.pieceType]} destroyed by ${getAbility(event.abilityId).name}`;
    case 'pieceSpawned':
      return `${getAbility(event.abilityId).name}: a ${PIECE_NAME[event.pieceType]} appears on ${sq(event.square)}`;
    case 'swapped':
      return `${getAbility(event.abilityId).name}: ${sq(event.from)} ⇄ ${sq(event.to)}`;
    case 'pushed':
      return `${getAbility(event.abilityId).name}: pushed ${sq(event.from)} → ${sq(event.to)}`;
    case 'abilityTriggered':
      return null; // the move or effect line names the ability
    case 'goldEarned':
      return event.side === 'white' ? `+${event.amount}g${event.reason === 'refund' ? ' (refund)' : ''}` : null;
    case 'goldLost':
      return event.side === 'white' ? `−${event.amount}g (${event.sources.map((s) => getAbility(s).name).join(', ')})` : null;
    case 'promoted':
      return `Promoted to ${PIECE_NAME[event.to]}`;
    case 'abilityRemoved':
      return `${getAbility(event.abilityId).name} removed (${event.reason})`;
    case 'terrainChanged':
      return `${getAbility(event.abilityId).name}: ${event.squares.length} squares became ${event.terrain === 'blocked' ? 'impassable' : event.terrain}`;
    case 'timeWarped':
      return `${sideName(event.side)} warped time: the last move is undone`;
    case 'extraMove':
      return `${sideName(event.side)} issued a Royal Decree: two moves this turn`;
    case 'check':
      return event.side === 'white' ? 'You are in check!' : 'Check!';
    case 'gameOver':
      return statusText(event.status);
  }
}
