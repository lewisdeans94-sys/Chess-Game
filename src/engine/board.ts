import type { GameState, Piece, PieceId, PieceType, Side, Square, Terrain } from './types';

export const FILES = 'abcdefghijklmnopqrstuvwxyz';
export const MAX_BOARD_SIZE = FILES.length;

export function otherSide(side: Side): Side {
  return side === 'white' ? 'black' : 'white';
}

/** Rank direction a side's pawns move in. */
export function forward(side: Side): 1 | -1 {
  return side === 'white' ? 1 : -1;
}

export function toSquare(width: number, x: number, y: number): Square {
  return y * width + x;
}

export function fileOf(state: Pick<GameState, 'width'>, sq: Square): number {
  return sq % state.width;
}

export function rankOf(state: Pick<GameState, 'width'>, sq: Square): number {
  return Math.floor(sq / state.width);
}

export function inBounds(state: Pick<GameState, 'width' | 'height'>, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < state.width && y < state.height;
}

/** The rank on which a side's pawns promote. */
export function promotionRank(state: Pick<GameState, 'height'>, side: Side): number {
  return side === 'white' ? state.height - 1 : 0;
}

/** Algebraic name, e.g. 0 -> "a1". */
export function squareName(state: Pick<GameState, 'width'>, sq: Square): string {
  return `${FILES[fileOf(state, sq)]}${rankOf(state, sq) + 1}`;
}

/** Parse an algebraic name ("c3") into a square index. Throws if malformed or off-board. */
export function parseSquare(state: Pick<GameState, 'width' | 'height'>, name: string): Square {
  const m = /^([a-z])(\d+)$/.exec(name);
  if (!m) throw new Error(`Bad square name "${name}"`);
  const x = FILES.indexOf(m[1] as string);
  const y = Number(m[2]) - 1;
  if (!inBounds(state, x, y)) throw new Error(`Square "${name}" is off a ${state.width}×${state.height} board`);
  return toSquare(state.width, x, y);
}

export function pieceAt(state: GameState, sq: Square): Piece | null {
  const id = state.squares[sq];
  return id == null ? null : (state.pieces[id] ?? null);
}

export function terrainAt(state: GameState, sq: Square): Terrain {
  return state.terrain[sq] ?? 'normal';
}

/** Pieces of a side (or all pieces), in board order: a1, b1, … then up the ranks. */
export function piecesInBoardOrder(state: GameState, side?: Side): Piece[] {
  const out: Piece[] = [];
  for (let sq = 0; sq < state.squares.length; sq++) {
    const id = state.squares[sq];
    if (id == null) continue;
    const p = state.pieces[id];
    if (p && (side === undefined || p.side === side)) out.push(p);
  }
  return out;
}

export function kingsOf(state: GameState, side: Side): Piece[] {
  return piecesInBoardOrder(state, side).filter((p) => p.type === 'king');
}

const PIECE_CHAR: Record<PieceType, string> = {
  king: 'k',
  queen: 'q',
  rook: 'r',
  bishop: 'b',
  knight: 'n',
  pawn: 'p',
};

export function pieceChar(type: PieceType, side: Side): string {
  const c = PIECE_CHAR[type];
  return side === 'white' ? c.toUpperCase() : c;
}

export function charToPiece(ch: string): { type: PieceType; side: Side } | null {
  const lower = ch.toLowerCase();
  const entry = (Object.entries(PIECE_CHAR) as [PieceType, string][]).find(([, c]) => c === lower);
  if (!entry) return null;
  return { type: entry[0], side: ch === lower ? 'black' : 'white' };
}

/**
 * A compact key identifying a position for repetition detection:
 * piece placement, side to move and en passant target.
 */
export function positionKey(state: GameState): string {
  let key = '';
  let abilities = '';
  for (let sq = 0; sq < state.squares.length; sq++) {
    const p = pieceAt(state, sq);
    key += p ? pieceChar(p.type, p.side) : '.';
    if (p && (p.abilities.length > 0 || p.spent?.length)) {
      abilities += `|${sq}:${p.abilities.map((a) => `${a.id}${a.cooldown}${a.usedThisBattle ? 'u' : ''}${a.usedThisRun ? 'r' : ''}`).join(',')}`;
      if (p.spent?.length) abilities += `/${p.spent.join(',')}`;
    }
  }
  key += state.turn === 'white' ? 'w' : 'b';
  if (state.enPassant) key += `e${state.enPassant.square}`;
  if (state.decree) key += `d${state.decree.stage}`;
  // Terrain can change mid-battle (Shrinking Board): include blocked squares.
  for (let sq = 0; sq < state.terrain.length; sq++) if (state.terrain[sq] === 'blocked') key += `#${sq}`;
  return key + abilities;
}

/** Human-readable board, white at the bottom. Blocked squares show as "#". Handy in tests. */
export function toAscii(state: GameState): string {
  const rows: string[] = [];
  for (let y = state.height - 1; y >= 0; y--) {
    let row = '';
    for (let x = 0; x < state.width; x++) {
      const sq = toSquare(state.width, x, y);
      const p = pieceAt(state, sq);
      row += p ? pieceChar(p.type, p.side) : terrainAt(state, sq) === 'blocked' ? '#' : '.';
    }
    rows.push(row);
  }
  return rows.join('\n');
}

/**
 * Shallow copy of a pieces record. A for-in loop is ~2.5× faster than object spread here, and
 * this runs for every move the search tries.
 */
export function copyPieces<T>(pieces: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const k in pieces) out[k] = pieces[k] as T;
  return out;
}

export function newPieceId(state: GameState, side: Side): { id: PieceId; nextPieceId: number } {
  return { id: `${side[0]}${state.nextPieceId}`, nextPieceId: state.nextPieceId + 1 };
}
