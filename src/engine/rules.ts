import { abilityIndex, effectiveAbilities, getAbility, isReady, MAX_ABILITIES_PER_PIECE, newAbilityInstance } from './abilities';
import { inBounds, kingsOf, MAX_BOARD_SIZE, otherSide, parseSquare, pieceAt, piecesInBoardOrder, positionKey, squareName } from './board';
import { generatePieceMoves, isInCheck, pseudoLegalMoves } from './movegen';
import { PIECE_VALUE } from './pieces';
import { applyEffects, beginTurn, passTurn, resolveMove } from './resolve';
import { seedRng } from './rng';
import type {
  AbilityId,
  AbilityInstance,
  ActionResult,
  BySide,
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
  captureGold: { ...PIECE_VALUE },
};

export interface PieceSetup {
  type: PieceType;
  side: Side;
  /** Square index or algebraic name ("c2"). */
  square: Square | string;
  hasMoved?: boolean;
  /** Optional explicit id; otherwise one is allocated. */
  id?: PieceId;
  /** Ability ids or full instances (to carry counters such as a used Second Wind). */
  abilities?: (AbilityId | AbilityInstance)[];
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
  gold?: Partial<BySide<number>>;
  /** Side-wide abilities (relics, modifiers, boss powers). */
  sideAbilities?: Partial<BySide<AbilityId[]>>;
}

function resolveSquare(state: Pick<GameState, 'width' | 'height'>, sq: Square | string): Square {
  if (typeof sq === 'string') return parseSquare(state, sq);
  if (!Number.isInteger(sq) || sq < 0 || sq >= state.width * state.height) {
    throw new Error(`Square ${sq} is off a ${state.width}×${state.height} board`);
  }
  return sq;
}

function setupAbilities(ps: PieceSetup): AbilityInstance[] {
  const list = (ps.abilities ?? []).map((a) => (typeof a === 'string' ? newAbilityInstance(a) : { ...a }));
  if (list.length > MAX_ABILITIES_PER_PIECE) throw new Error(`A piece holds at most ${MAX_ABILITIES_PER_PIECE} abilities`);
  const ids = new Set<AbilityId>();
  for (const inst of list) {
    const def = getAbility(inst.id);
    if (!def.pieces.includes(ps.type)) throw new Error(`${def.name} can't be given to a ${ps.type}`);
    if (ids.has(inst.id)) throw new Error(`Duplicate ability ${def.name}`);
    ids.add(inst.id);
  }
  return list;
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
    pieces[id] = { id, type: ps.type, side: ps.side, square: sq, hasMoved: ps.hasMoved ?? false, abilities: setupAbilities(ps) };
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
    gold: { white: setup.gold?.white ?? 0, black: setup.gold?.black ?? 0 },
    graveyard: { white: [], black: [] },
    lastMover: { white: null, black: null },
    decree: null,
    turnStart: null,
    previousTurnStart: null,
    sideAbilities: { white: [...(setup.sideAbilities?.white ?? [])], black: [...(setup.sideAbilities?.black ?? [])] },
  };
  for (const id of [...state.sideAbilities.white, ...state.sideAbilities.black]) getAbility(id); // fail fast on unknown ids
  state.positionHistory = [positionKey(state)];
  state.status = computeStatus(state);
  return state;
}

/**
 * Apply a move with no legality check and no status bookkeeping (no Second Wind, no game-end
 * detection). Returns a new state; the input is never mutated. Used for legality testing and search.
 */
export function applyMoveRaw(state: GameState, move: Move): GameState {
  return resolveMove(state, move).state;
}

function opponentIsMated(after: GameState): boolean {
  return !hasAnyLegalMove(after) && isInCheck(after, after.turn);
}

/** The position right after a move, before the next turn's start-of-turn effects: what legality is judged on. */
function afterMoveOnly(state: GameState, move: Move): GameState {
  return resolveMove(state, move, { startTurn: false }).state;
}

function isLegalFor(state: GameState, move: Move, side: Side): boolean {
  return isLegalResult(state, move, side, afterMoveOnly(state, move));
}

/** Finish a legally-checked position: start the next turn (if it passed) and apply turn-flow rules. */
function completeChild(state: GameState, after: GameState): GameState {
  const started = after.turn !== state.turn ? beginTurn(after).state : after;
  const needsFlow = (started.decree !== null && started.decree.stage === 'second') || kingsOf(started, started.turn).some((k) => effectiveAbilities(started, k).length > 0);
  return needsFlow ? afterTurnFlow(started, []) : started;
}

function isLegalResult(state: GameState, move: Move, side: Side, after: GameState): boolean {
  if (kingsOf(state, side).length > 0 && kingsOf(after, side).length === 0) return false;
  if (isInCheck(after, side)) return false;
  if (move.ability) {
    const hook = getAbility(move.ability).hooks.isLegal;
    const piece = state.pieces[move.pieceId];
    if (hook && piece && !hook({ before: state, after, move, piece })) return false;
  }
  // Royal Decree: the bonus move may not capture a king or deliver checkmate.
  if (state.decree && state.decree.side === side && state.decree.stage === 'second') {
    const victim = move.capture !== null ? pieceAt(state, move.capture) : null;
    if (victim && victim.type === 'king') return false;
    if (after.turn !== side && opponentIsMated(after)) return false;
  }
  return true;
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

/** Only kings plus at most one knight or bishop, and no abilities anywhere: nobody can mate. */
function isInsufficientMaterial(state: GameState): boolean {
  if (abilityIndex(state).any) return false;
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

  // A side without a king has lost.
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

/** If the side to move is checkmated, let a ready onCheckmated ability (Second Wind) intervene. */
function interceptCheckmate(state: GameState): { state: GameState; events: GameEvent[] } | null {
  const side = state.turn;
  // Cheap test first: only kings holding a ready onCheckmated ability can intervene.
  const savers = kingsOf(state, side).flatMap((king) =>
    effectiveAbilities(state, king)
      .map((instance) => ({ king, instance, def: getAbility(instance.id) }))
      .filter(({ instance, def }) => def.hooks.onCheckmated && isReady(instance, def)),
  );
  if (savers.length === 0) return null;
  if (hasAnyLegalMove(state) || !isInCheck(state, side)) return null;
  for (const { king, instance, def } of savers) {
    let saved = false;
    const res = applyEffects(state, side, (fx) => {
      saved = def.hooks.onCheckmated!(fx, king, instance);
      if (saved) fx.markUsed(king.id, def.id);
    });
    if (saved) return res;
  }
  return null;
}

/**
 * Apply a legal move and the turn-flow rules that follow it (Royal Decree passing the turn,
 * Second Wind saving a mated king), without computing game status. This is what play does
 * minus the bookkeeping, so search uses it to stay faithful to the rules.
 */
export function advance(state: GameState, move: Move): { state: GameState; events: GameEvent[] } {
  const resolved = resolveMove(state, move);
  return { state: afterTurnFlow(resolved.state, resolved.events), events: resolved.events };
}

/** Royal Decree turn passing and Second Wind, applied to a freshly resolved state. Appends events. */
function afterTurnFlow(resolved: GameState, events: GameEvent[]): GameState {
  let next = resolved;

  // Royal Decree, after the first of the two moves: if it already mated, the game ends there;
  // if there is no legal bonus move, the turn simply passes.
  if (next.decree && next.decree.side === next.turn && next.decree.stage === 'second') {
    const passed = passTurn(next);
    if (opponentIsMated(passed.state) || !hasAnyLegalMove(next)) {
      next = passed.state;
      events.push(...passed.events);
    }
  }

  const intercepted = interceptCheckmate(next);
  if (intercepted) {
    next = intercepted.state;
    events.push(...intercepted.events);
  }
  return next;
}

/**
 * The position a pseudo-legal move leads to (after turn-flow rules), or null if the move is
 * illegal. Lets a search test legality lazily, only for the moves it actually explores.
 */
export function legalChild(state: GameState, move: Move): GameState | null {
  const after = afterMoveOnly(state, move);
  if (!isLegalResult(state, move, state.turn, after)) return null;
  return completeChild(state, after);
}

/**
 * Every legal move of the side to move paired with the position it leads to (after turn-flow
 * rules, as `advance` would give). The legality test already resolves each move, so search gets
 * the children for free instead of resolving every move twice. Empty once the game is over.
 * An optional filter skips moves before the (expensive) legality test.
 */
export function legalSuccessors(state: GameState, filter?: (move: Move) => boolean): { move: Move; state: GameState }[] {
  if (state.status.kind !== 'ongoing') return [];
  const side = state.turn;
  const out: { move: Move; state: GameState }[] = [];
  for (const move of pseudoLegalMoves(state, side)) {
    if (filter && !filter(move)) continue;
    const after = afterMoveOnly(state, move);
    if (!isLegalResult(state, move, side, after)) continue;
    out.push({ move, state: completeChild(state, after) });
  }
  return out;
}

/**
 * Apply a move already known to be legal: returns the new state (with status)
 * and the ordered event list for the UI to animate.
 */
export function makeMove(state: GameState, move: Move): { state: GameState; events: GameEvent[] } {
  const { state: next, events } = advance(state, move);

  next.status = computeStatus(next);
  if (isInCheck(next, next.turn)) {
    events.push({ type: 'check', side: next.turn, kingIds: kingsOf(next, next.turn).map((k) => k.id) });
  }
  if (next.status.kind !== 'ongoing') events.push({ type: 'gameOver', status: next.status });
  return { state: next, events };
}

/**
 * The move shape the UI (or a network peer) sends. Promotion is required when reaching the
 * far rank. For ability moves, name the ability and any target or rider choices; base moves
 * are preferred when the request doesn't name an ability.
 */
export interface MoveRequest {
  from: Square;
  to: Square;
  promotion?: PieceType;
  ability?: AbilityId;
  target?: Square;
  /** The square being captured, to tell apart actions that capture without moving (Archer). */
  capture?: Square;
  riders?: Record<AbilityId, Square | null>;
}

/**
 * Validate and apply a requested move. This is the authoritative entry point:
 * the request is matched against the legal move list, never trusted as-is.
 */
export function applyMove(state: GameState, request: MoveRequest): ActionResult {
  if (state.status.kind !== 'ongoing') return { ok: false, reason: 'The game is over' };
  const size = state.width * state.height;
  for (const sq of [request.from, request.to]) {
    if (!Number.isInteger(sq) || sq < 0 || sq >= size || !inBounds(state, sq % state.width, Math.floor(sq / state.width))) {
      return { ok: false, reason: 'Square is off the board' };
    }
  }
  const piece = pieceAt(state, request.from);
  if (!piece) return { ok: false, reason: `No piece on ${squareName(state, request.from)}` };
  if (piece.side !== state.turn) return { ok: false, reason: `It is ${state.turn}'s turn` };

  let candidates = legalMoves(state, piece.id).filter((m) => m.to === request.to);
  if (request.ability !== undefined) candidates = candidates.filter((m) => m.ability === request.ability);
  else if (candidates.some((m) => m.ability === undefined)) candidates = candidates.filter((m) => m.ability === undefined);
  if (request.target !== undefined) candidates = candidates.filter((m) => m.target === request.target);
  if (request.capture !== undefined) candidates = candidates.filter((m) => m.capture === request.capture);
  if (candidates.length === 0) {
    return { ok: false, reason: `Illegal move ${squareName(state, request.from)}-${squareName(state, request.to)}` };
  }
  if (new Set(candidates.map((m) => m.ability ?? '')).size > 1) return { ok: false, reason: 'Choose which ability to use' };
  if (new Set(candidates.map((m) => m.target ?? -1)).size > 1) return { ok: false, reason: 'Choose a target' };
  if (new Set(candidates.map((m) => m.capture ?? -1)).size > 1) return { ok: false, reason: 'Choose what to capture' };

  if (candidates.some((m) => m.promotion !== undefined)) {
    if (request.promotion === undefined) return { ok: false, reason: 'Choose a piece to promote to' };
    candidates = candidates.filter((m) => m.promotion === request.promotion);
    if (candidates.length === 0) return { ok: false, reason: `Cannot promote to ${request.promotion}` };
  }

  // Rider choices: use the requested one; if none was given, take "no choice" when allowed,
  // or the only option when there is just one.
  const riderIds = new Set(candidates.flatMap((m) => Object.keys(m.riders ?? {})));
  for (const id of riderIds) {
    const requested = request.riders && id in request.riders ? request.riders[id] : undefined;
    const options = new Set(candidates.map((m) => m.riders?.[id] ?? null));
    let pick: Square | null;
    if (requested !== undefined) pick = requested;
    else if (options.has(null)) pick = null;
    else if (options.size === 1) pick = [...options][0] ?? null;
    else return { ok: false, reason: `Choose a target for ${getAbility(id).name}` };
    candidates = candidates.filter((m) => (m.riders?.[id] ?? null) === pick);
  }
  const chosen = candidates[0];
  if (!chosen) return { ok: false, reason: 'Choose how the ability resolves' };
  return { ok: true, ...makeMove(state, chosen) };
}

/**
 * The side to move passes without moving (used when a mid-battle shop purchase costs the turn).
 * Not allowed while in check (the king would be left en prise) or in the middle of a Royal Decree.
 * Counts as a quiet half-move for the fifty-move rule.
 */
export function endTurn(state: GameState): ActionResult {
  if (state.status.kind !== 'ongoing') return { ok: false, reason: 'The game is over' };
  if (isInCheck(state, state.turn)) return { ok: false, reason: "You can't pass while in check" };
  if (state.decree && state.decree.side === state.turn) return { ok: false, reason: 'Finish your Royal Decree moves first' };
  const passed = passTurn({ ...state, ply: state.ply + 1, halfmoveClock: state.halfmoveClock + 1, lastMover: { ...state.lastMover, [state.turn]: null } });
  const next: GameState = { ...passed.state };
  next.status = computeStatus(next);
  const events: GameEvent[] = [...passed.events];
  if (isInCheck(next, next.turn)) events.push({ type: 'check', side: next.turn, kingIds: kingsOf(next, next.turn).map((k) => k.id) });
  if (next.status.kind !== 'ongoing') events.push({ type: 'gameOver', status: next.status });
  return { ok: true, state: next, events };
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
