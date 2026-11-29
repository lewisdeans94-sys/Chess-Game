import { fileOf, inBounds, pieceAt, promotionRank, rankOf, terrainAt, toSquare } from './board';
import type { Rng } from './rng';
import type {
  AbilityId,
  AbilityInstance,
  GameState,
  GraveyardEntry,
  Move,
  Piece,
  PieceId,
  PieceType,
  Rarity,
  Side,
  Square,
  Terrain,
} from './types';

/**
 * The ability framework.
 *
 * An ability is a definition (data plus hook functions) registered by id. Pieces carry only
 * plain-data `AbilityInstance`s that name a definition. The engine calls the hooks at fixed
 * points; no ability is special-cased anywhere in move generation or resolution.
 *
 * Hook points:
 *  - extraMoves      add moves the piece can make (new patterns, swaps, pushes, ranged captures…)
 *  - pawn            declarative pawn tweaks (always double-step, promote earlier)
 *  - vetoCapture     aura check run for every ability on the board: may forbid a capture
 *  - riderOptions    choices attached to every capture this piece makes (follow-up step, chain target)
 *  - afterCapture    resolves a rider choice once the capture has happened (moving side's effect)
 *  - captureGold     gold multipliers/bonuses when a friendly piece captures
 *  - onCaptured      effects when the holder is captured (Martyr, Hydra, Vengeance…)
 *  - isLegal         extra legality test for moves this ability grants (Royal Step's "no passing through check")
 *  - resolve         custom resolution for moves this ability grants (swap, push, revive, rewind, extra move)
 *  - onCheckmated    intercept a checkmate of the holder (Second Wind)
 *  - purchaseDiscount  reduces the price of the next ability bought for this piece; consumed on that purchase
 *  - limit           once per battle / once per run / cooldown, enforced by the engine
 *
 * Because check detection is built on move generation (with vetoes applied), any move an ability
 * adds — or any capture it forbids — automatically counts for check and checkmate.
 */

export const MAX_ABILITIES_PER_PIECE = 2;

export type AbilityLimit = { kind: 'oncePerBattle' } | { kind: 'oncePerRun' } | { kind: 'cooldown'; turns: number };

export interface MoveGenContext {
  state: GameState;
  piece: Piece;
  instance: AbilityInstance;
  /** True when moves are only being generated to test for attacks (check detection). Non-capturing moves may be skipped. */
  forAttack: boolean;
}

/** A move as an ability proposes it. The engine fills in `pieceId`, `from` and `ability`. */
export type ProposedMove = Omit<Move, 'pieceId' | 'from' | 'ability'>;

export interface CaptureContext {
  state: GameState;
  /** The piece holding the ability being asked. */
  holder: Piece;
  attacker: Piece;
  victim: Piece;
  move: Move;
}

export interface RiderContext {
  state: GameState;
  piece: Piece;
  move: Move;
}

export interface GoldContext {
  /** State before the move began. */
  before: GameState;
  holder: Piece;
  attacker: Piece;
  victim: Piece;
  /** Where the victim stood. */
  captureSquare: Square;
  /** Where the attacker stands after capturing. */
  landingSquare: Square;
}

export interface GoldModifier {
  multiplier?: number;
  bonus?: number;
  /** Modifiers sharing a key don't stack: only the largest multiplier and bonus for that key apply. */
  stackKey?: string;
}

export interface LegalityContext {
  before: GameState;
  after: GameState;
  move: Move;
  piece: Piece;
}

/** Mutation API handed to resolution hooks. Changes apply to a draft of the next state. */
export interface Effects {
  /** State before the current action began. */
  readonly before: GameState;
  /** The side taking the action. */
  readonly mover: Side;
  readonly width: number;
  readonly height: number;
  piece(id: PieceId): Piece | null;
  pieceAt(sq: Square): Piece | null;
  /** On the board, passable and unoccupied (in the draft). */
  isFree(sq: Square): boolean;
  /** Relocate a piece (no capture). Emits `moved`. */
  movePiece(id: PieceId, to: Square, abilityId?: AbilityId): void;
  swap(id: PieceId, otherId: PieceId, abilityId: AbilityId): void;
  push(id: PieceId, to: Square, by: PieceId, abilityId: AbilityId): void;
  /** Full capture: removes the victim, pays gold, and queues its on-captured effects. */
  capture(victimId: PieceId, by: PieceId): void;
  /** Remove a piece without it counting as a capture (no gold, no on-captured effects). */
  destroy(id: PieceId, abilityId: AbilityId, by: PieceId | null): void;
  spawn(type: PieceType, side: Side, sq: Square, abilityId: AbilityId, opts?: { hasMoved?: boolean }): PieceId;
  gainGold(side: Side, amount: number, square: Square | null, sources: AbilityId[]): void;
  loseGold(side: Side, amount: number, square: Square | null, sources: AbilityId[]): void;
  /** Emit an `abilityTriggered` event for animation. Pass `square` for a piece no longer on the board. */
  trigger(pieceId: PieceId, abilityId: AbilityId, square?: Square): void;
  markUsed(pieceId: PieceId, abilityId: AbilityId): void;
  /** Remove and return the most recent graveyard entry matching the predicate. */
  takeFromGraveyard(side: Side, match: (e: GraveyardEntry) => boolean): GraveyardEntry | null;
  /** Royal Decree: the mover takes two more moves this turn. */
  grantExtraMoves(pieceId: PieceId): void;
  /** Time Warp: restore the state from the start of the opponent's last turn, then the mover plays. */
  rewindOpponentTurn(pieceId: PieceId): void;
  terrainAt(sq: Square): Terrain;
  /** Change terrain mid-battle (Shrinking Board). Emits `terrainChanged`. */
  setTerrain(squares: Square[], terrain: Terrain, abilityId: AbilityId): void;
  /** The side's pieces, in board order, as they stand in the draft. */
  piecesOf(side: Side): Piece[];
  readonly rng: Rng;
}

export interface OnCapturedContext {
  fx: Effects;
  /** The holder, as it was when captured. */
  victim: Piece;
  instance: AbilityInstance;
  attackerId: PieceId;
  square: Square;
}

export interface AfterCaptureContext {
  fx: Effects;
  attackerId: PieceId;
  instance: AbilityInstance;
  move: Move;
  choice: Square | null;
}

export interface InterceptContext {
  fx: Effects;
  /** The piece about to be captured (the holder). */
  victim: Piece;
  attackerId: PieceId;
  instance: AbilityInstance;
}

export interface TurnContext {
  /** The side whose turn is starting. */
  side: Side;
  /** Full-move number of the turn that is starting (1 for the first move of the game). */
  turn: number;
}

export interface AbilityHooks {
  extraMoves?(ctx: MoveGenContext): ProposedMove[];
  pawn?: { alwaysDoubleStep?: boolean; promotionRankOffset?: number };
  vetoCapture?(ctx: CaptureContext): boolean;
  riderOptions?(ctx: RiderContext): Square[];
  /** When true, "no choice" (null) is always offered alongside riderOptions. */
  riderOptional?: boolean;
  afterCapture?(ctx: AfterCaptureContext): void;
  captureGold?(ctx: GoldContext): GoldModifier | null;
  onCaptured?(ctx: OnCapturedContext): void;
  isLegal?(ctx: LegalityContext): boolean;
  resolve?(fx: Effects, move: Move): void;
  onCheckmated?(fx: Effects, king: Piece, instance: AbilityInstance): boolean;
  purchaseDiscount?: number;
  /**
   * Called before the holder is captured. Return true after doing something else instead (e.g. a
   * knock-back): the capture doesn't happen and no gold is paid. Only called while the ability is ready.
   */
  interceptCapture?(ctx: InterceptContext): boolean;
  /** Side-wide abilities only: called once at the start of each turn of the side that has it. */
  onTurnStart?(fx: Effects, ctx: TurnContext): void;
}

export interface AbilityDef {
  id: AbilityId;
  name: string;
  rarity: Rarity;
  price: number;
  /** Piece types this ability may be attached to. */
  pieces: readonly PieceType[];
  description: string;
  limit?: AbilityLimit;
  hooks: AbilityHooks;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const REGISTRY = new Map<AbilityId, AbilityDef>();

/** Register (or replace) ability definitions. Content calls this once at start-up. */
export function registerAbilities(defs: readonly AbilityDef[]): void {
  for (const def of defs) REGISTRY.set(def.id, def);
}

export function getAbility(id: AbilityId): AbilityDef {
  const def = REGISTRY.get(id);
  if (!def) throw new Error(`Unknown ability "${id}" (is the content registered?)`);
  return def;
}

export function hasAbilityDef(id: AbilityId): boolean {
  return REGISTRY.has(id);
}

export function registeredAbilities(): AbilityDef[] {
  return [...REGISTRY.values()];
}

// ---------------------------------------------------------------------------
// Instances
// ---------------------------------------------------------------------------

export function newAbilityInstance(id: AbilityId): AbilityInstance {
  return { id, cooldown: 0, usedThisBattle: false, usedThisRun: false };
}

/** Whether a limited ability can be used right now. Unlimited abilities are always ready. */
export function isReady(instance: AbilityInstance, def: AbilityDef = getAbility(instance.id)): boolean {
  const limit = def.limit;
  if (!limit) return true;
  if (limit.kind === 'oncePerBattle') return !instance.usedThisBattle;
  if (limit.kind === 'oncePerRun') return !instance.usedThisRun;
  return instance.cooldown === 0;
}

/** The instance after it has been used once. */
export function afterUse(instance: AbilityInstance, def: AbilityDef = getAbility(instance.id)): AbilityInstance {
  const limit = def.limit;
  if (!limit) return instance;
  if (limit.kind === 'oncePerBattle') return { ...instance, usedThisBattle: true };
  if (limit.kind === 'oncePerRun') return { ...instance, usedThisRun: true };
  return { ...instance, cooldown: limit.turns };
}

/** Per-battle counters reset (cooldowns, once-per-battle flags). Once-per-run flags are kept. */
export function resetForBattle(abilities: readonly AbilityInstance[]): AbilityInstance[] {
  return abilities.map((a) => ({ ...a, cooldown: 0, usedThisBattle: false }));
}

export function hasAbility(piece: Piece, id: AbilityId): boolean {
  return piece.abilities.some((a) => a.id === id);
}

const EFFECTIVE_CACHE = new WeakMap<Piece, { list: readonly AbilityId[]; result: AbilityInstance[] }>();

/**
 * A piece's abilities including the side-wide ones that fit its type (relics, modifiers, boss
 * powers). Hooks always read this. Side-wide instances are synthesised; their "used" flag comes
 * from the piece's `spent` list.
 */
export function effectiveAbilities(state: Pick<GameState, 'sideAbilities'>, piece: Piece): AbilityInstance[] {
  const side = state.sideAbilities?.[piece.side];
  if (!side || side.length === 0) return piece.abilities;
  const hit = EFFECTIVE_CACHE.get(piece);
  if (hit && hit.list === side) return hit.result;
  const extra: AbilityInstance[] = [];
  for (const id of side) {
    if (piece.abilities.some((a) => a.id === id) || !getAbility(id).pieces.includes(piece.type)) continue;
    extra.push({ id, cooldown: 0, usedThisBattle: piece.spent?.includes(id) ?? false, usedThisRun: false });
  }
  const result = extra.length > 0 ? [...piece.abilities, ...extra] : piece.abilities;
  EFFECTIVE_CACHE.set(piece, { list: side, result });
  return result;
}

/** True if `id` reaches this piece only through its side's side-wide list. */
export function isSideWide(state: Pick<GameState, 'sideAbilities'>, piece: Piece, id: AbilityId): boolean {
  return !piece.abilities.some((a) => a.id === id) && (state.sideAbilities?.[piece.side]?.includes(id) ?? false);
}

// ---------------------------------------------------------------------------
// Per-state index of ability holders (cached; states are immutable)
// ---------------------------------------------------------------------------

export interface HeldAbility {
  holder: Piece;
  instance: AbilityInstance;
  def: AbilityDef;
}

interface AbilityIndex {
  all: HeldAbility[];
  vetoes: HeldAbility[];
  any: boolean;
}

const INDEX_CACHE = new WeakMap<GameState, AbilityIndex>();

/** Every ability on the board in board order (holder by square, then slot order). */
export function abilityIndex(state: GameState): AbilityIndex {
  let idx = INDEX_CACHE.get(state);
  if (idx) return idx;
  const all: HeldAbility[] = [];
  for (let sq = 0; sq < state.squares.length; sq++) {
    const id = state.squares[sq];
    if (id == null) continue;
    const holder = state.pieces[id];
    if (!holder) continue;
    for (const instance of effectiveAbilities(state, holder)) all.push({ holder, instance, def: getAbility(instance.id) });
  }
  idx = { all, vetoes: all.filter((h) => h.def.hooks.vetoCapture), any: all.length > 0 };
  INDEX_CACHE.set(state, idx);
  return idx;
}

// ---------------------------------------------------------------------------
// Helpers for ability content
// ---------------------------------------------------------------------------

export type MoveMode = 'both' | 'moveOnly' | 'captureOnly';

export function isPassable(state: GameState, sq: Square): boolean {
  return terrainAt(state, sq) !== 'blocked';
}

/** Chebyshev distance between two squares (king steps). */
export function distance(state: Pick<GameState, 'width'>, a: Square, b: Square): number {
  return Math.max(Math.abs(fileOf(state, a) - fileOf(state, b)), Math.abs(rankOf(state, a) - rankOf(state, b)));
}

/** The up-to-8 on-board squares touching `sq`. */
export function neighbours(state: Pick<GameState, 'width' | 'height'>, sq: Square): Square[] {
  const x = fileOf(state, sq);
  const y = rankOf(state, sq);
  const out: Square[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && inBounds(state, x + dx, y + dy)) out.push(toSquare(state.width, x + dx, y + dy));
    }
  }
  return out;
}

/** True if putting this piece on `sq` would strand a pawn on its far rank (where it could never move again). */
export function strandsPawn(state: Pick<GameState, 'width' | 'height'>, piece: Pick<Piece, 'type' | 'side'>, sq: Square): boolean {
  return piece.type === 'pawn' && rankOf(state, sq) === promotionRank(state, piece.side);
}

/** Single jumps to each offset. */
export function leapMoves(state: GameState, piece: Piece, offsets: readonly (readonly [number, number])[], mode: MoveMode = 'both'): ProposedMove[] {
  const out: ProposedMove[] = [];
  const x = fileOf(state, piece.square);
  const y = rankOf(state, piece.square);
  for (const [dx, dy] of offsets) {
    const tx = x + dx;
    const ty = y + dy;
    if (!inBounds(state, tx, ty)) continue;
    const to = toSquare(state.width, tx, ty);
    if (!isPassable(state, to)) continue;
    const occupant = pieceAt(state, to);
    if (!occupant) {
      if (mode !== 'captureOnly') out.push({ to, capture: null });
    } else if (occupant.side !== piece.side && mode !== 'moveOnly') {
      out.push({ to, capture: to });
    }
  }
  return out;
}

/** Repeated steps in each direction until something is in the way. */
export function slideMoves(state: GameState, piece: Piece, dirs: readonly (readonly [number, number])[], mode: MoveMode = 'both'): ProposedMove[] {
  const out: ProposedMove[] = [];
  const x = fileOf(state, piece.square);
  const y = rankOf(state, piece.square);
  for (const [dx, dy] of dirs) {
    let tx = x + dx;
    let ty = y + dy;
    while (inBounds(state, tx, ty)) {
      const to = toSquare(state.width, tx, ty);
      if (!isPassable(state, to)) break;
      const occupant = pieceAt(state, to);
      if (occupant) {
        if (occupant.side !== piece.side && mode !== 'moveOnly') out.push({ to, capture: to });
        break;
      }
      if (mode !== 'captureOnly') out.push({ to, capture: null });
      tx += dx;
      ty += dy;
    }
  }
  return out;
}

/** The first piece along each direction (with a clear path to it), if any. */
export function firstPieceInDirection(state: GameState, from: Square, dx: number, dy: number): Piece | null {
  let tx = fileOf(state, from) + dx;
  let ty = rankOf(state, from) + dy;
  while (inBounds(state, tx, ty)) {
    const sq = toSquare(state.width, tx, ty);
    if (!isPassable(state, sq)) return null;
    const p = pieceAt(state, sq);
    if (p) return p;
    tx += dx;
    ty += dy;
  }
  return null;
}

/** Ranks belonging to a side's half of the board (the middle rank of an odd board belongs to both). */
export function isOwnHalf(state: Pick<GameState, 'width' | 'height'>, side: Side, sq: Square): boolean {
  const y = rankOf(state, sq);
  const depth = Math.ceil(state.height / 2);
  return side === 'white' ? y < depth : y >= state.height - depth;
}
