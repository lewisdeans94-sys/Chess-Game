/**
 * Test helpers for ability content. Not part of the game build (only imported by *.test.ts).
 */
import {
  applyMove,
  fromFen,
  legalMoves,
  parseSquare,
  squareName,
  type ActionSuccess,
  type AbilityId,
  type AbilityInstance,
  type FenExtras,
  type GameState,
  type Move,
  type MoveRequest,
  type PieceType,
} from '../engine';
import './index';

/** A position from FEN-style notation with abilities attached by square. */
export function pos(fen: string, abilities: Record<string, (AbilityId | AbilityInstance)[]> = {}, extra: FenExtras = {}): GameState {
  return fromFen(fen, { ...extra, abilities });
}

export function sq(state: GameState, name: string): number {
  return parseSquare(state, name);
}

export function idAt(state: GameState, name: string): string {
  const id = state.squares[parseSquare(state, name)];
  if (!id) throw new Error(`No piece on ${name}`);
  return id;
}

/** Legal moves of the piece on a square. */
export function movesFrom(state: GameState, from: string): Move[] {
  return legalMoves(state, idAt(state, from));
}

/** Sorted destination names of a piece's legal moves (optionally only those granted by one ability). */
export function dests(state: GameState, from: string, ability?: AbilityId | null): string[] {
  let moves = movesFrom(state, from);
  if (ability !== undefined) moves = moves.filter((m) => (m.ability ?? null) === ability);
  return [...new Set(moves.map((m) => squareName(state, m.to)))].sort();
}

const PROMO: Record<string, PieceType> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

/**
 * Play "e2e4" / "c7c8q" style moves. `extra` adds ability, target (square name) and rider choices.
 * Throws if the engine rejects the move.
 */
export function play(
  state: GameState,
  uci: string,
  extra: { ability?: AbilityId; target?: string; capture?: string; riders?: Record<AbilityId, string | null> } = {},
): ActionSuccess {
  const m = /^([a-z]\d+)([a-z]\d+)([qrbn])?$/.exec(uci);
  if (!m) throw new Error(`bad move "${uci}"`);
  const req: MoveRequest = { from: parseSquare(state, m[1]!), to: parseSquare(state, m[2]!) };
  if (m[3]) req.promotion = PROMO[m[3]]!;
  if (extra.ability) req.ability = extra.ability;
  if (extra.target) req.target = parseSquare(state, extra.target);
  if (extra.capture) req.capture = parseSquare(state, extra.capture);
  if (extra.riders) {
    req.riders = Object.fromEntries(Object.entries(extra.riders).map(([k, v]) => [k, v === null ? null : parseSquare(state, v)]));
  }
  const res = applyMove(state, req);
  if (!res.ok) throw new Error(`${uci} rejected: ${res.reason}`);
  return res;
}

/** Play a sequence of plain moves. */
export function playAll(state: GameState, moves: string[]): GameState {
  return moves.reduce((s, mv) => play(s, mv).state, state);
}
