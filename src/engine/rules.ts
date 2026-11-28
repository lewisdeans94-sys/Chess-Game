import {
  forward,
  inBounds,
  kingsOf,
  MAX_BOARD_SIZE,
  otherSide,
  parseSquare,
  pieceAt,
  piecesInBoardOrder,
  positionKey,
  squareName,
} from './board';
import { generatePieceMoves, isInCheck, pseudoLegalMoves } from './movegen';
import { seedRng } from './rng';
import type {
  ActionResult,
  EnPassantTarget,
  GameEvent,
  GameState,
  GameStatus,
  Move,
  Piece,
  PieceId,
  PieceType,
  RngState,
  RuleOptions,
  Side,
  Square,
  Terrain,
} from './types';

export const DEFAULT_RULES: RuleOptions = {
  promotionTypes: ['queen', 'rook', 'bishop', 'knight'],
  fiftyMoveLimit: 100,
  repetitionLimit: 3,
};

export interface PieceSetup {
  type: PieceType;
  side: Side;
  /** Square index or algebraic name ("c2"). */
  square: Square | string;
  hasMoved?: boolean;
  /** Optional explicit id; otherwise one is allocated. */
  id?: PieceId;
}

export interface GameSetup {
  width: number;
  height: number;
  pieces: PieceSetup[];
  /** Non-normal terrain by square index or algebraic name. */
  terrain?: Record<string, Terrain>;
  turn?: Side;
  /** Seed for the game's RNG. Ignored if `rng` is given. Defaults to "default". */
  seed?: string | number;
  rng?: RngState;
  rules?: Partial<RuleOptions>;
  halfmoveClock?: number;
  ply?: number;
  enPassant?: EnPassantTarget | null;
}

function resolveSquare(state: Pick<GameState, 'width' | 'height'>, sq: Square | string): Square {
  if (typeof sq === 'string') return parseSquare(state, sq);
  if (!Number.isInteger(sq) || sq < 0 || sq >= state.width * state.height) {
    throw new Error(`Square ${sq} is off a ${state.width}×${state.height} board`);
  }
  return sq;
}

/** Build a new game from a setup description. Throws on an invalid setup. */
export function createGame(setup: GameSetup): GameState {
  const { width, height } = setup;
  for (const [name, n] of [['width', width], ['height', height]] as const) {
    if (!Number.isInteger(n) || n < 2 || n > MAX_BOARD_SIZE) {
      throw new Error(`Board ${name} must be an integer from 2 to ${MAX_BOARD_SIZE}, got ${n}`);
    }
  }
  const dims = { width, height };
  const size = width * height;

  const terrain: Terrain[] = new Array<Terrain>(size).fill('normal');
  for (const [key, t] of Object.entries(setup.terrain ?? {})) {
    const sq = /^\d+$/.test(key) ? resolveSquare(dims, Number(key)) : resolveSquare(dims, key);
    terrain[sq] = t;
  }

  const squares: (PieceId | null)[] = new Array<PieceId | null>(size).fill(null);
  const pieces: Record<PieceId, Piece> = {};
  let nextPieceId = 1;
  for (const ps of setup.pieces) {
    const sq = resolveSquare(dims, ps.square);
    if (terrain[sq] === 'blocked') throw new Error(`Cannot place a piece on blocked square ${squareName(dims, sq)}`);
    if (squares[sq] != null) throw new Error(`Two pieces on ${squareName(dims, sq)}`);
    let id = ps.id;
    if (id === undefined) {
      id = `${ps.side[0]}${nextPieceId}`;
      nextPieceId++;
    }
    if (pieces[id]) throw new Error(`Duplicate piece id "${id}"`);
    pieces[id] = { id, type: ps.type, side: ps.side, square: sq, hasMoved: ps.hasMoved ?? false };
    squares[sq] = id;
  }
  // Keep allocated ids unique even when explicit numeric-looking ids were supplied.
  for (const id of Object.keys(pieces)) {
    const n = Number(id.slice(1));
    if (Number.isInteger(n) && n >= nextPieceId) nextPieceId = n + 1;
  }

  const rules: RuleOptions = { ...DEFAULT_RULES, ...setup.rules };
  if (rules.promotionTypes.includes('pawn') || rules.promotionTypes.includes('king')) {
    throw new Error('Pawns cannot promote to a pawn or a king');
  }

  const state: GameState = {
    width,
    height,
    terrain,
    squares,
    pieces,
    turn: setup.turn ?? 'white',
    ply: setup.ply ?? 0,
    halfmoveClock: setup.halfmoveClock ?? 0,
    enPassant: setup.enPassant ?? null,
    positionHistory: [],
    status: { kind: 'ongoing' },
    rng: setup.rng ? { ...setup.rng } : seedRng(setup.seed ?? 'default'),
    nextPieceId,
    rules,
  };
  state.positionHistory = [positionKey(state)];
  state.status = computeStatus(state);
  return state;
}

/**
 * Apply a move with no legality check and no status/event bookkeeping.
 * Returns a new state; the input is never mutated. Used for legality testing,
 * search and by makeMove.
 */
export function applyMoveRaw(state: GameState, move: Move): GameState {
  const mover = state.pieces[move.pieceId];
  if (!mover) throw new Error(`No piece "${move.pieceId}"`);

  const squares = state.squares.slice();
  const pieces: Record<PieceId, Piece> = { ...state.pieces };

  let captured: Piece | null = null;
  if (move.capture !== null) {
    captured = pieceAt(state, move.capture);
    if (captured) {
      delete pieces[captured.id];
      squares[move.capture] = null;
    }
  }

  squares[move.from] = null;
  squares[move.to] = mover.id;
  pieces[mover.id] = {
    ...mover,
    square: move.to,
    hasMoved: true,
    type: move.promotion ?? mover.type,
  };

  let enPassant: EnPassantTarget | null = null;
  if (move.special === 'doubleStep') {
    enPassant = { square: move.from + forward(mover.side) * state.width, pawnSquare: move.to };
  }

  const irreversible = mover.type === 'pawn' || captured !== null;
  const next: GameState = {
    ...state,
    squares,
    pieces,
    turn: otherSide(state.turn),
    ply: state.ply + 1,
    halfmoveClock: irreversible ? 0 : state.halfmoveClock + 1,
    enPassant,
  };
  const key = positionKey(next);
  next.positionHistory = irreversible ? [key] : [...state.positionHistory, key];
  return next;
}

function isLegalFor(state: GameState, move: Move, side: Side): boolean {
  return !isInCheck(applyMoveRaw(state, move), side);
}

/**
 * Legal moves for the side to move (or for one of its pieces). Empty once the
 * game is over. Moves come in board order of the moving piece.
 */
export function legalMoves(state: GameState, pieceId?: PieceId): Move[] {
  if (state.status.kind !== 'ongoing') return [];
  return legalMovesIgnoringStatus(state, pieceId);
}

function legalMovesIgnoringStatus(state: GameState, pieceId?: PieceId): Move[] {
  const side = state.turn;
  let candidates: Move[];
  if (pieceId !== undefined) {
    const piece = state.pieces[pieceId];
    if (!piece || piece.side !== side) return [];
    candidates = [];
    generatePieceMoves(state, piece, candidates);
  } else {
    candidates = pseudoLegalMoves(state, side);
  }
  return candidates.filter((m) => isLegalFor(state, m, side));
}

function hasAnyLegalMove(state: GameState): boolean {
  const side = state.turn;
  const scratch: Move[] = [];
  for (const piece of piecesInBoardOrder(state, side)) {
    scratch.length = 0;
    generatePieceMoves(state, piece, scratch);
    for (const m of scratch) if (isLegalFor(state, m, side)) return true;
  }
  return false;
}

/** Only kings plus at most one knight or bishop on the whole board: nobody can mate. */
function isInsufficientMaterial(state: GameState): boolean {
  let minors = 0;
  for (const p of Object.values(state.pieces)) {
    if (p.type === 'king') continue;
    if (p.type === 'knight' || p.type === 'bishop') {
      minors++;
      if (minors > 1) return false;
    } else {
      return false;
    }
  }
  return true;
}

/** Work out whether the game has ended, from the point of view of the side to move. */
export function computeStatus(state: GameState): GameStatus {
  const toMove = state.turn;
  const opponent = otherSide(toMove);

  // A side without a king has lost. (Unreachable in standard chess; abilities can make it possible.)
  if (kingsOf(state, toMove).length === 0) return { kind: 'win', winner: opponent, reason: 'kingCaptured' };
  if (kingsOf(state, opponent).length === 0) return { kind: 'win', winner: toMove, reason: 'kingCaptured' };

  if (!hasAnyLegalMove(state)) {
    return isInCheck(state, toMove)
      ? { kind: 'win', winner: opponent, reason: 'checkmate' }
      : { kind: 'draw', reason: 'stalemate' };
  }
  if (isInsufficientMaterial(state)) return { kind: 'draw', reason: 'insufficientMaterial' };
  const { fiftyMoveLimit, repetitionLimit } = state.rules;
  if (fiftyMoveLimit !== null && state.halfmoveClock >= fiftyMoveLimit) return { kind: 'draw', reason: 'fiftyMove' };
  if (repetitionLimit !== null) {
    const current = state.positionHistory[state.positionHistory.length - 1];
    const count = state.positionHistory.filter((k) => k === current).length;
    if (count >= repetitionLimit) return { kind: 'draw', reason: 'repetition' };
  }
  return { kind: 'ongoing' };
}

/**
 * Apply a move already known to be legal: returns the new state (with status)
 * and the ordered event list for the UI to animate.
 */
export function makeMove(state: GameState, move: Move): { state: GameState; events: GameEvent[] } {
  const mover = state.pieces[move.pieceId];
  if (!mover) throw new Error(`No piece "${move.pieceId}"`);
  const victim = move.capture !== null ? pieceAt(state, move.capture) : null;

  const next = applyMoveRaw(state, move);
  next.status = computeStatus(next);

  const events: GameEvent[] = [];
  const moved: GameEvent = { type: 'moved', pieceId: mover.id, from: move.from, to: move.to };
  if (move.special) moved.special = move.special;
  events.push(moved);
  if (victim) {
    events.push({ type: 'captured', pieceId: victim.id, pieceType: victim.type, side: victim.side, square: victim.square, by: mover.id });
  }
  if (move.promotion) {
    events.push({ type: 'promoted', pieceId: mover.id, square: move.to, from: mover.type, to: move.promotion });
  }
  if (isInCheck(next, next.turn)) {
    events.push({ type: 'check', side: next.turn, kingIds: kingsOf(next, next.turn).map((k) => k.id) });
  }
  if (next.status.kind !== 'ongoing') events.push({ type: 'gameOver', status: next.status });
  return { state: next, events };
}

/** The move shape the UI (or a network peer) sends. Promotion is required when reaching the far rank. */
export interface MoveRequest {
  from: Square;
  to: Square;
  promotion?: PieceType;
}

/**
 * Validate and apply a requested move. This is the authoritative entry point:
 * the request is matched against the legal move list, never trusted as-is.
 */
export function applyMove(state: GameState, request: MoveRequest): ActionResult {
  if (state.status.kind !== 'ongoing') return { ok: false, reason: 'The game is over' };
  const dims = state;
  if (!Number.isInteger(request.from) || !Number.isInteger(request.to)) return { ok: false, reason: 'Bad square' };
  const fx = request.from % dims.width;
  const tx = request.to % dims.width;
  if (!inBounds(dims, fx, Math.floor(request.from / dims.width)) || !inBounds(dims, tx, Math.floor(request.to / dims.width))) {
    return { ok: false, reason: 'Square is off the board' };
  }
  const piece = pieceAt(state, request.from);
  if (!piece) return { ok: false, reason: `No piece on ${squareName(state, request.from)}` };
  if (piece.side !== state.turn) return { ok: false, reason: `It is ${state.turn}'s turn` };

  const candidates = legalMoves(state, piece.id).filter((m) => m.to === request.to);
  if (candidates.length === 0) {
    return { ok: false, reason: `Illegal move ${squareName(state, request.from)}-${squareName(state, request.to)}` };
  }
  const needsPromotion = candidates.some((m) => m.promotion !== undefined);
  let chosen: Move | undefined;
  if (needsPromotion) {
    if (request.promotion === undefined) return { ok: false, reason: 'Choose a piece to promote to' };
    chosen = candidates.find((m) => m.promotion === request.promotion);
    if (!chosen) return { ok: false, reason: `Cannot promote to ${request.promotion}` };
  } else {
    chosen = candidates[0];
  }
  if (!chosen) return { ok: false, reason: 'Illegal move' };
  return { ok: true, ...makeMove(state, chosen) };
}

/** Count leaf nodes of the legal move tree (move-generator correctness test and benchmark). */
export function perft(state: GameState, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMovesIgnoringStatus(state);
  if (depth === 1) return moves.length;
  let total = 0;
  for (const m of moves) total += perft(applyMoveRaw(state, m), depth - 1);
  return total;
}
