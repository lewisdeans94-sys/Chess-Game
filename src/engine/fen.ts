import { charToPiece, forward, parseSquare, pieceAt, pieceChar, squareName, terrainAt, toSquare } from './board';
import { createGame, type GameSetup, type PieceSetup } from './rules';
import type { AbilityId, AbilityInstance, EnPassantTarget, GameState, Side, Terrain } from './types';

/**
 * FEN-like notation generalised to any board size:
 *
 *   <ranks> <turn> <castling> <en passant> <halfmove clock> <fullmove number>
 *
 * - Ranks run from the top (highest rank) down, separated by "/".
 * - Pieces use the standard letters (KQRBNP white, kqrbnp black).
 * - Empty runs are numbers and may be multi-digit ("12").
 * - "x" marks a blocked square, "h" a hazard square (both empty).
 * - The castling field is accepted for compatibility and ignored (no castling in this game).
 * - Only the ranks field is required; the rest default to "w - - 0 1".
 *
 * Pawn `hasMoved` is inferred: a pawn counts as unmoved (may double-step) only
 * if it stands on its side's first or second rank.
 */
export interface FenExtras extends Partial<Omit<GameSetup, 'width' | 'height' | 'pieces'>> {
  /** Abilities to attach, keyed by the algebraic square of the piece ("c2": ["sprinter"]). */
  abilities?: Record<string, (AbilityId | AbilityInstance)[]>;
}

export function fromFen(fen: string, extra: FenExtras = {}): GameState {
  const fields = fen.trim().split(/\s+/);
  const [placement, turnField = 'w', , epField = '-', halfField = '0', fullField = '1'] = fields;
  if (!placement) throw new Error('Empty FEN');

  const rows = placement.split('/');
  const height = rows.length;
  const parsedRows: (string | null)[][] = rows.map((row) => {
    const cells: (string | null)[] = [];
    const re = /(\d+)|([a-zA-Z])/g;
    let consumed = 0;
    for (let m = re.exec(row); m; m = re.exec(row)) {
      if (m.index !== consumed) throw new Error(`Bad FEN rank "${row}"`);
      consumed = re.lastIndex;
      if (m[1]) {
        const n = Number(m[1]);
        if (n < 1) throw new Error(`Bad empty-run "${m[1]}" in "${row}"`);
        for (let i = 0; i < n; i++) cells.push(null);
      } else {
        cells.push(m[2] as string);
      }
    }
    if (consumed !== row.length) throw new Error(`Bad FEN rank "${row}"`);
    return cells;
  });
  const width = parsedRows[0]?.length ?? 0;
  if (parsedRows.some((r) => r.length !== width)) throw new Error('All FEN ranks must be the same width');

  const pieces: PieceSetup[] = [];
  const terrain: Record<string, Terrain> = {};
  parsedRows.forEach((cells, rowIndex) => {
    const y = height - 1 - rowIndex;
    cells.forEach((ch, x) => {
      if (ch === null) return;
      const sq = toSquare(width, x, y);
      if (ch === 'x' || ch === 'h') {
        terrain[String(sq)] = ch === 'x' ? 'blocked' : 'hazard';
        return;
      }
      const p = charToPiece(ch);
      if (!p) throw new Error(`Unknown piece letter "${ch}"`);
      let hasMoved = false;
      if (p.type === 'pawn') {
        const homeRanks = p.side === 'white' ? [0, 1] : [height - 1, height - 2];
        hasMoved = !homeRanks.includes(y);
      }
      const setup: PieceSetup = { type: p.type, side: p.side, square: sq, hasMoved };
      const abilities = extra.abilities?.[squareName({ width }, sq)];
      if (abilities) setup.abilities = abilities;
      pieces.push(setup);
    });
  });

  if (turnField !== 'w' && turnField !== 'b') throw new Error(`Bad side to move "${turnField}"`);
  const turn: Side = turnField === 'w' ? 'white' : 'black';
  const dims = { width, height };

  let enPassant: EnPassantTarget | null = null;
  if (epField !== '-') {
    const square = parseSquare(dims, epField);
    // The pawn that just double-stepped belongs to the side NOT to move.
    const mover: Side = turn === 'white' ? 'black' : 'white';
    enPassant = { square, pawnSquare: square + forward(mover) * width };
  }

  const halfmoveClock = Number(halfField);
  const fullmove = Number(fullField);
  if (!Number.isInteger(halfmoveClock) || halfmoveClock < 0) throw new Error(`Bad halfmove clock "${halfField}"`);
  if (!Number.isInteger(fullmove) || fullmove < 1) throw new Error(`Bad fullmove number "${fullField}"`);

  return createGame({
    width,
    height,
    pieces,
    terrain: { ...terrain, ...extra.terrain },
    turn,
    enPassant,
    halfmoveClock,
    ply: (fullmove - 1) * 2 + (turn === 'black' ? 1 : 0),
    ...(extra.seed !== undefined ? { seed: extra.seed } : {}),
    ...(extra.rng ? { rng: extra.rng } : {}),
    ...(extra.rules ? { rules: extra.rules } : {}),
    ...(extra.gold ? { gold: extra.gold } : {}),
    ...(extra.sideAbilities ? { sideAbilities: extra.sideAbilities } : {}),
  });
}

/** Serialise a position to the notation read by `fromFen`. */
export function toFen(state: GameState): string {
  const rows: string[] = [];
  for (let y = state.height - 1; y >= 0; y--) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < state.width; x++) {
      const sq = toSquare(state.width, x, y);
      const p = pieceAt(state, sq);
      const t = terrainAt(state, sq);
      if (!p && t === 'normal') {
        empty++;
        continue;
      }
      if (empty) row += String(empty);
      empty = 0;
      // A piece standing on a hazard is written as the piece (the hazard itself isn't recorded).
      row += p ? pieceChar(p.type, p.side) : t === 'blocked' ? 'x' : 'h';
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  const ep = state.enPassant ? squareName(state, state.enPassant.square) : '-';
  const fullmove = Math.floor(state.ply / 2) + 1;
  return `${rows.join('/')} ${state.turn === 'white' ? 'w' : 'b'} - ${ep} ${state.halfmoveClock} ${fullmove}`;
}
