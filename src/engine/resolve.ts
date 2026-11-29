import { abilityIndex, afterUse, effectiveAbilities, getAbility, isReady, isSideWide, type Effects, type GoldModifier, type HeldAbility } from './abilities';
import { copyPieces, forward, otherSide, piecesInBoardOrder, positionKey } from './board';
import { Rng } from './rng';
import type {
  AbilityId,
  AbilityInstance,
  BySide,
  GameEvent,
  GameState,
  GraveyardEntry,
  Move,
  Piece,
  PieceId,
  PieceType,
  Side,
  Square,
  Terrain,
} from './types';

interface PendingCaptured {
  victim: Piece;
  attackerId: PieceId;
  square: Square;
}

/**
 * A mutable draft of the next state. Inputs are never mutated: every array or record is
 * copied before its first change.
 */
class Draft implements Effects {
  readonly before: GameState;
  readonly mover: Side;
  readonly width: number;
  readonly height: number;
  squares: (PieceId | null)[];
  pieces: Record<PieceId, Piece>;
  terrain: Terrain[];
  gold: BySide<number>;
  graveyard: BySide<GraveyardEntry[]>;
  nextPieceId: number;
  events: GameEvent[] = [];
  /** A capture, destruction, spawn or pawn displacement happened (resets the fifty-move clock). */
  irreversible = false;
  extraMovesBy: PieceId | null = null;
  rewindBy: PieceId | null = null;
  private pending: PendingCaptured[] = [];
  private rngInstance: Rng | null = null;

  constructor(state: GameState, mover: Side) {
    this.before = state;
    this.mover = mover;
    this.width = state.width;
    this.height = state.height;
    this.squares = state.squares.slice();
    this.pieces = copyPieces(state.pieces);
    this.terrain = state.terrain;
    this.gold = { ...state.gold };
    this.graveyard = { white: state.graveyard.white, black: state.graveyard.black };
    this.nextPieceId = state.nextPieceId;
  }

  get rng(): Rng {
    if (!this.rngInstance) this.rngInstance = new Rng(this.before.rng);
    return this.rngInstance;
  }

  rngState() {
    return this.rngInstance ? this.rngInstance.state : this.before.rng;
  }

  piece(id: PieceId): Piece | null {
    return this.pieces[id] ?? null;
  }

  pieceAt(sq: Square): Piece | null {
    const id = this.squares[sq];
    return id == null ? null : (this.pieces[id] ?? null);
  }

  isFree(sq: Square): boolean {
    return sq >= 0 && sq < this.squares.length && this.squares[sq] == null && this.terrain[sq] !== 'blocked';
  }

  terrainAt(sq: Square): Terrain {
    return this.terrain[sq] ?? 'normal';
  }

  setTerrain(squares: Square[], terrain: Terrain, abilityId: AbilityId): void {
    const changed = squares.filter((sq) => this.terrain[sq] !== terrain);
    if (changed.length === 0) return;
    if (this.terrain === this.before.terrain) this.terrain = this.terrain.slice();
    for (const sq of changed) this.terrain[sq] = terrain;
    this.emit({ type: 'terrainChanged', squares: changed, terrain, abilityId });
  }

  piecesOf(side: Side): Piece[] {
    return piecesInBoardOrder({ ...this.before, squares: this.squares, pieces: this.pieces }, side);
  }

  /** The draft as a state (for queries such as check tests from inside effects). */
  snapshot(): GameState {
    return { ...this.before, squares: this.squares, pieces: this.pieces, terrain: this.terrain };
  }

  private update(id: PieceId, patch: Partial<Piece>): Piece {
    const p = this.pieces[id];
    if (!p) throw new Error(`No piece "${id}"`);
    const next = { ...p, ...patch };
    this.pieces[id] = next;
    return next;
  }

  /** Relocate without events. */
  private place(id: PieceId, to: Square): void {
    const p = this.pieces[id];
    if (!p) throw new Error(`No piece "${id}"`);
    if (this.squares[p.square] === id) this.squares[p.square] = null;
    this.squares[to] = id;
    this.update(id, { square: to, hasMoved: true });
  }

  /** Take a piece off the board and into its side's graveyard, without events. */
  detach(id: PieceId): Piece {
    const p = this.pieces[id];
    if (!p) throw new Error(`No piece "${id}"`);
    if (this.squares[p.square] === id) this.squares[p.square] = null;
    delete this.pieces[id];
    this.graveyard = { ...this.graveyard, [p.side]: [...this.graveyard[p.side], { id: p.id, type: p.type, side: p.side }] };
    this.irreversible = true;
    return p;
  }

  emit(event: GameEvent): void {
    this.events.push(event);
  }

  movePiece(id: PieceId, to: Square, abilityId?: AbilityId): void {
    const p = this.pieces[id];
    if (!p) throw new Error(`No piece "${id}"`);
    const from = p.square;
    this.place(id, to);
    if (p.type === 'pawn') this.irreversible = true;
    const ev: GameEvent = { type: 'moved', pieceId: id, from, to };
    if (abilityId) ev.ability = abilityId;
    this.emit(ev);
  }

  swap(id: PieceId, otherId: PieceId, abilityId: AbilityId): void {
    const a = this.pieces[id];
    const b = this.pieces[otherId];
    if (!a || !b) throw new Error('Swap needs two pieces');
    const sa = a.square;
    const sb = b.square;
    this.squares[sa] = otherId;
    this.squares[sb] = id;
    this.update(id, { square: sb, hasMoved: true });
    this.update(otherId, { square: sa, hasMoved: true });
    if (a.type === 'pawn' || b.type === 'pawn') this.irreversible = true;
    this.emit({ type: 'swapped', pieceId: id, otherId, from: sa, to: sb, abilityId });
  }

  push(id: PieceId, to: Square, by: PieceId, abilityId: AbilityId): void {
    const p = this.pieces[id];
    if (!p) throw new Error(`No piece "${id}"`);
    const from = p.square;
    this.place(id, to);
    if (p.type === 'pawn') this.irreversible = true;
    this.emit({ type: 'pushed', pieceId: id, by, from, to, abilityId });
  }

  capture(victimId: PieceId, by: PieceId): void {
    const victim = this.detach(victimId);
    this.recordCapture(victim, by);
  }

  /** Events, gold and queued on-captured effects for a victim already detached. */
  recordCapture(victim: Piece, by: PieceId): void {
    this.emit({ type: 'captured', pieceId: victim.id, pieceType: victim.type, side: victim.side, square: victim.square, by });
    this.payCaptureGold(victim, by);
    this.pending.push({ victim, attackerId: by, square: victim.square });
  }

  private payCaptureGold(victim: Piece, by: PieceId): void {
    const attacker = this.pieces[by];
    if (!attacker) return;
    const base = this.before.rules.captureGold[victim.type] ?? 0;
    const holders: HeldAbility[] = [];
    for (let sq = 0; sq < this.squares.length; sq++) {
      const id = this.squares[sq];
      const holder = id == null ? undefined : this.pieces[id];
      if (!holder || holder.side !== attacker.side) continue;
      for (const instance of effectiveAbilities(this.before, holder)) holders.push({ holder, instance, def: getAbility(instance.id) });
    }
    const byKey = new Map<string, { mult: number; bonus: number; holder: Piece; id: AbilityId }[]>();
    for (const h of holders) {
      const mod: GoldModifier | null | undefined = h.def.hooks.captureGold?.({
        before: this.before,
        holder: h.holder,
        attacker,
        victim,
        captureSquare: victim.square,
        landingSquare: attacker.square,
      });
      if (!mod) continue;
      const key = mod.stackKey ?? `${h.holder.id}:${h.def.id}`;
      const list = byKey.get(key) ?? [];
      list.push({ mult: mod.multiplier ?? 1, bonus: mod.bonus ?? 0, holder: h.holder, id: h.def.id });
      byKey.set(key, list);
    }
    let multiplier = 1;
    let bonus = 0;
    const sources: AbilityId[] = [];
    for (const list of byKey.values()) {
      // Non-stacking group: the strongest entry applies.
      const best = list.reduce((a, b) => (b.mult > a.mult || (b.mult === a.mult && b.bonus > a.bonus) ? b : a));
      multiplier *= best.mult;
      bonus += best.bonus;
      this.trigger(best.holder.id, best.id);
      sources.push(best.id);
    }
    const amount = Math.floor(base * multiplier) + bonus;
    if (amount > 0) this.gainGold(attacker.side, amount, victim.square, sources, 'capture');
  }

  destroy(id: PieceId, abilityId: AbilityId, by: PieceId | null): void {
    const p = this.detach(id);
    this.emit({ type: 'pieceDestroyed', pieceId: p.id, pieceType: p.type, side: p.side, square: p.square, abilityId, cause: 'ability', by });
  }

  /**
   * Terrain: any piece that moved onto a hazard square during this action is destroyed. Pieces
   * that appeared this action (spawns) are spared: they didn't move there. A king can't do this
   * voluntarily: losing your own king makes the move illegal.
   */
  applyHazards(): void {
    for (let sq = 0; sq < this.squares.length; sq++) {
      if (this.terrain[sq] !== 'hazard') continue;
      const id = this.squares[sq];
      const p = id == null ? undefined : this.pieces[id];
      const was = id == null ? undefined : this.before.pieces[id];
      if (!p || !was || was.square === sq) continue;
      this.detach(p.id);
      this.emit({ type: 'pieceDestroyed', pieceId: p.id, pieceType: p.type, side: p.side, square: sq, abilityId: null, cause: 'hazard', by: null });
    }
  }

  spawn(type: PieceType, side: Side, sq: Square, abilityId: AbilityId, opts: { hasMoved?: boolean } = {}): PieceId {
    if (!this.isFree(sq)) throw new Error(`Cannot spawn on occupied or blocked square ${sq}`);
    const id = `${side[0]}${this.nextPieceId}`;
    this.nextPieceId++;
    this.pieces[id] = { id, type, side, square: sq, hasMoved: opts.hasMoved ?? true, abilities: [] };
    this.squares[sq] = id;
    this.irreversible = true;
    this.emit({ type: 'pieceSpawned', pieceId: id, pieceType: type, side, square: sq, abilityId });
    return id;
  }

  gainGold(side: Side, amount: number, square: Square | null, sources: AbilityId[], reason: 'capture' | 'ability' | 'refund' = 'ability'): void {
    if (amount <= 0) return;
    this.gold = { ...this.gold, [side]: this.gold[side] + amount };
    this.emit({ type: 'goldEarned', side, amount, reason, square, sources });
  }

  loseGold(side: Side, amount: number, square: Square | null, sources: AbilityId[]): void {
    const lost = Math.min(amount, this.gold[side]);
    if (lost <= 0) return;
    this.gold = { ...this.gold, [side]: this.gold[side] - lost };
    this.emit({ type: 'goldLost', side, amount: lost, reason: 'ability', square, sources });
  }

  trigger(pieceId: PieceId, abilityId: AbilityId, square?: Square): void {
    const p = this.pieces[pieceId];
    this.emit({ type: 'abilityTriggered', pieceId, abilityId, square: square ?? (p ? p.square : -1) });
  }

  markUsed(pieceId: PieceId, abilityId: AbilityId): void {
    const p = this.pieces[pieceId];
    if (!p) return;
    if (isSideWide(this.before, p, abilityId)) {
      // Side-wide abilities are once per battle per piece: remember it on the piece.
      if (!p.spent?.includes(abilityId)) this.update(pieceId, { spent: [...(p.spent ?? []), abilityId] });
      return;
    }
    this.update(pieceId, { abilities: p.abilities.map((a) => (a.id === abilityId ? afterUse(a) : a)) });
  }

  setAbilities(pieceId: PieceId, abilities: AbilityInstance[]): void {
    this.update(pieceId, { abilities });
  }

  promote(pieceId: PieceId, to: PieceType): void {
    const p = this.pieces[pieceId];
    if (!p) return;
    this.update(pieceId, { type: to });
    this.emit({ type: 'promoted', pieceId, square: p.square, from: p.type, to });
    // Abilities that no longer fit the new piece are removed and refunded at half price.
    const kept: AbilityInstance[] = [];
    for (const inst of p.abilities) {
      const def = getAbility(inst.id);
      if (def.pieces.includes(to)) {
        kept.push(inst);
      } else {
        this.emit({ type: 'abilityRemoved', pieceId, abilityId: inst.id, reason: 'promotion' });
        this.gainGold(p.side, Math.floor(def.price / 2), p.square, [inst.id], 'refund');
      }
    }
    if (kept.length !== p.abilities.length) this.update(pieceId, { abilities: kept });
  }

  takeFromGraveyard(side: Side, match: (e: GraveyardEntry) => boolean): GraveyardEntry | null {
    const list = this.graveyard[side];
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i] as GraveyardEntry;
      if (match(e)) {
        this.graveyard = { ...this.graveyard, [side]: [...list.slice(0, i), ...list.slice(i + 1)] };
        return e;
      }
    }
    return null;
  }

  grantExtraMoves(pieceId: PieceId): void {
    this.extraMovesBy = pieceId;
    this.emit({ type: 'extraMove', side: this.mover, pieceId });
  }

  rewindOpponentTurn(pieceId: PieceId): void {
    this.rewindBy = pieceId;
  }

  /** Run queued on-captured effects (the non-moving side's reactions), in queue order. */
  flushCaptured(): void {
    while (this.pending.length > 0) {
      const entry = this.pending.shift() as PendingCaptured;
      for (const instance of effectiveAbilities(this.before, entry.victim)) {
        const hook = getAbility(instance.id).hooks.onCaptured;
        if (hook) hook({ fx: this, victim: entry.victim, instance, attackerId: entry.attackerId, square: entry.square });
      }
    }
  }
}

/** A copy of a state without its nested snapshots, for storing as a snapshot. */
function stripSnapshots(state: GameState): GameState {
  return { ...state, turnStart: null, previousTurnStart: null };
}

/** Cooldowns tick down when a side's turn begins. */
function tickCooldowns(pieces: Record<PieceId, Piece>, side: Side, before?: GameState): Record<PieceId, Piece> {
  // Fast exit: cooldowns only change through the moving side's own actions, so if the side about
  // to move had none running before this move, there is nothing to tick.
  if (before && !abilityIndex(before).all.some((h) => h.holder.side === side && h.instance.cooldown > 0)) return pieces;
  let out = pieces;
  for (const p of Object.values(pieces)) {
    if (p.side !== side || !p.abilities.some((a) => a.cooldown > 0)) continue;
    if (out === pieces) out = copyPieces(pieces);
    out[p.id] = { ...p, abilities: p.abilities.map((a) => (a.cooldown > 0 ? { ...a, cooldown: a.cooldown - 1 } : a)) };
  }
  return out;
}

/** Default resolution of a move: capture, displacement, promotion, capture riders. */
/**
 * Give the victim's abilities a chance to stop the capture (e.g. Iron Pawns knocking the pawn
 * back). Returns true if the capture was intercepted.
 */
function interceptCapture(d: Draft, victim: Piece, attackerId: PieceId): boolean {
  for (const instance of effectiveAbilities(d.before, victim)) {
    const def = getAbility(instance.id);
    const hook = def.hooks.interceptCapture;
    if (!hook || !isReady(instance, def)) continue;
    if (hook({ fx: d, victim, attackerId, instance })) {
      d.markUsed(victim.id, def.id);
      return true;
    }
  }
  return false;
}

function resolveDefault(d: Draft, move: Move): void {
  const mover = d.piece(move.pieceId);
  if (!mover) throw new Error(`No piece "${move.pieceId}"`);
  let victim = move.capture !== null ? d.pieceAt(move.capture) : null;
  if (victim && interceptCapture(d, victim, mover.id)) victim = null;
  if (victim) d.detach(victim.id);
  // An intercepting victim moves out of the way; if it somehow didn't, the attacker stays put.
  if (!victim && move.capture !== null && move.to === move.capture && d.pieceAt(move.to)) return;

  if (move.to !== move.from) {
    d.movePiece(mover.id, move.to, move.ability);
    const moved = d.events[d.events.length - 1];
    if (move.special && moved && moved.type === 'moved') moved.special = move.special;
  }
  if (victim) d.recordCapture(victim, mover.id);
  if (move.promotion) d.promote(mover.id, move.promotion);

  // Moving side's capture riders resolve before the victim's reactions.
  if (victim && move.riders) {
    for (const instance of effectiveAbilities(d.before, mover)) {
      if (!(instance.id in move.riders)) continue;
      if (!d.piece(mover.id)) break;
      getAbility(instance.id).hooks.afterCapture?.({
        fx: d,
        attackerId: mover.id,
        instance,
        move,
        choice: move.riders[instance.id] ?? null,
      });
    }
  }
}

/**
 * Apply a move with no legality check and no status bookkeeping: returns the next state and
 * the ordered events. Never mutates its input.
 */
export function resolveMove(state: GameState, move: Move, opts: { startTurn?: boolean } = {}): { state: GameState; events: GameEvent[] } {
  const mover = state.pieces[move.pieceId];
  if (!mover) throw new Error(`No piece "${move.pieceId}"`);
  const d = new Draft(state, mover.side);
  const def = move.ability ? getAbility(move.ability) : null;

  if (def) {
    d.trigger(mover.id, def.id);
    if (def.limit) d.markUsed(mover.id, def.id);
  }
  if (mover.type === 'pawn' && move.to !== move.from && move.target === undefined) d.irreversible = true;

  if (def?.hooks.resolve) def.hooks.resolve(d, move);
  else resolveDefault(d, move);
  d.flushCaptured();
  d.applyHazards();

  if (d.rewindBy !== null) return rewind(state, d);

  const side = mover.side;
  const turnStartOfMover = state.turnStart ?? state;
  let decree = state.decree;
  let keepTurn = false;
  if (d.extraMovesBy !== null) {
    decree = { side, stage: 'first' };
    keepTurn = true;
  } else if (decree && decree.side === side) {
    if (decree.stage === 'first') {
      decree = { side, stage: 'second' };
      keepTurn = true;
    } else {
      decree = null;
    }
  }

  let enPassant = null;
  if (move.special === 'doubleStep' && d.piece(mover.id)) {
    enPassant = { square: move.from + forward(side) * state.width, pawnSquare: move.to };
  }

  const turn = keepTurn ? side : otherSide(side);
  const next: GameState = {
    ...state,
    squares: d.squares,
    terrain: d.terrain,
    pieces: keepTurn ? d.pieces : tickCooldowns(d.pieces, turn, state),
    gold: d.gold,
    graveyard: d.graveyard,
    nextPieceId: d.nextPieceId,
    rng: d.rngState(),
    turn,
    ply: state.ply + 1,
    halfmoveClock: d.irreversible ? 0 : state.halfmoveClock + 1,
    enPassant,
    lastMover: { ...state.lastMover, [side]: mover.id },
    decree,
    turnStart: keepTurn ? turnStartOfMover : null,
    previousTurnStart: keepTurn ? state.previousTurnStart : stripSnapshots(turnStartOfMover),
  };
  const key = positionKey(next);
  next.positionHistory = d.irreversible ? [key] : [...state.positionHistory, key];
  // Turn-start effects (side-wide hooks) belong to the next turn, so legality checks skip them.
  if (keepTurn || opts.startTurn === false) return { state: next, events: d.events };
  const started = beginTurn(next);
  return { state: started.state, events: [...d.events, ...started.events] };
}

/** Full-move number of a state's current turn (1-based). */
export function fullMove(state: Pick<GameState, 'ply'>): number {
  return Math.floor(state.ply / 2) + 1;
}

/** Run the side-wide turn-start hooks (Reinforcements, Shrinking Board, boss powers) of the side now to move. */
export function beginTurn(state: GameState): { state: GameState; events: GameEvent[] } {
  const side = state.turn;
  const hooks = (state.sideAbilities?.[side] ?? []).map((id) => getAbility(id)).filter((def) => def.hooks.onTurnStart);
  if (hooks.length === 0) return { state, events: [] };
  return applyEffects(state, side, (fx) => {
    for (const def of hooks) def.hooks.onTurnStart!(fx, { side, turn: fullMove(state) });
  });
}

/** Time Warp: go back to the start of the opponent's last turn; the warping side then moves. */
function rewind(state: GameState, d: Draft): { state: GameState; events: GameEvent[] } {
  const snapshot = state.previousTurnStart;
  const pieceId = d.rewindBy as PieceId;
  if (!snapshot) throw new Error('Nothing to rewind');
  const side = d.mover;
  let pieces = snapshot.pieces;
  const holder = pieces[pieceId];
  const used = d.piece(pieceId)?.abilities;
  if (holder && used) pieces = { ...pieces, [pieceId]: { ...holder, abilities: used } };
  const next: GameState = {
    ...snapshot,
    pieces: tickCooldowns(pieces, side),
    turn: side,
    ply: state.ply + 1,
    decree: null,
    status: { kind: 'ongoing' },
    turnStart: null,
    previousTurnStart: null,
  };
  const key = positionKey(next);
  next.positionHistory = [...snapshot.positionHistory, key];
  return { state: next, events: [...d.events, { type: 'timeWarped', side, pieceId }] };
}

/**
 * Apply effects outside a move (e.g. Second Wind during status resolution). The turn, ply and
 * clocks are unchanged.
 */
export function applyEffects(state: GameState, side: Side, run: (fx: Effects) => void): { state: GameState; events: GameEvent[] } {
  const d = new Draft(state, side);
  run(d);
  d.flushCaptured();
  d.applyHazards();
  const next: GameState = {
    ...state,
    squares: d.squares,
    terrain: d.terrain,
    pieces: d.pieces,
    gold: d.gold,
    graveyard: d.graveyard,
    nextPieceId: d.nextPieceId,
    rng: d.rngState(),
  };
  const key = positionKey(next);
  next.positionHistory = d.irreversible ? [key] : [...state.positionHistory.slice(0, -1), key];
  return { state: next, events: d.events };
}

/** Pass the turn without a move (Royal Decree with no bonus move, or `endTurn`), running turn-start hooks. */
export function passTurn(state: GameState): { state: GameState; events: GameEvent[] } {
  const side = state.turn;
  const turn = otherSide(side);
  const turnStartOfMover = state.turnStart ?? state;
  const next: GameState = {
    ...state,
    pieces: tickCooldowns(state.pieces, turn),
    turn,
    decree: null,
    enPassant: null,
    turnStart: null,
    previousTurnStart: stripSnapshots(turnStartOfMover),
  };
  next.positionHistory = [...state.positionHistory, positionKey(next)];
  return beginTurn(next);
}
