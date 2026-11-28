import { abilityIndex, isInCheck, kingsOf, legalChild, legalSuccessors, pieceAt, pseudoLegalMoves, Rng, seedRng, type GameState, type Move } from '../engine';
import { evaluate, PIECE_SCORE } from './evaluate';

/**
 * Minimax search (negamax form) with alpha-beta pruning, iterative deepening, a capture-only
 * quiescence search and a hard time limit. It runs on the same rules engine as play, so every
 * ability — and Royal Decree's double moves, Time Warp's rewinds, Second Wind's escapes — is
 * searched exactly as it would happen.
 *
 * Royal Decree means a side can move twice running, so the search never assumes sides
 * alternate: a child where the same side is still to move keeps the score's sign.
 */

export const MATE = 1_000_000;
/** Scores beyond this are forced mates. */
export const MATE_THRESHOLD = MATE - 10_000;

export interface SearchOptions {
  /** Deepest full-width iteration to attempt (plies). */
  maxDepth: number;
  /** Wall-clock budget in ms. Depth 1 always completes; deeper iterations stop when time runs out. Default 1000. */
  timeLimitMs?: number;
  /** Optional node budget (deterministic alternative to the time limit, handy in tests). */
  nodeLimit?: number;
  /** Chance (0–1) of a deliberate blunder: picking randomly among the top few moves. */
  blunderChance?: number;
  /** How many top moves a blunder chooses from: a random size in [min, max]. Default [3, 5]. */
  blunderPool?: [number, number];
  /** Extra capture-only plies searched at the leaves. Default 3. */
  quiescenceDepth?: number;
  /** Clock, for tests. Default Date.now. */
  now?: () => number;
}

export interface SearchResult {
  move: Move | null;
  /** Score of the chosen line for the side to move, in centipawns (± MATE for forced mates). */
  score: number;
  /** Deepest completed iteration. */
  depth: number;
  nodes: number;
  elapsedMs: number;
  timedOut: boolean;
  blundered: boolean;
}

class Abort extends Error {}

type Child = { move: Move; state: GameState };

function sameMove(a: Move, b: Move): boolean {
  return (
    a.pieceId === b.pieceId &&
    a.to === b.to &&
    a.capture === b.capture &&
    a.promotion === b.promotion &&
    a.ability === b.ability &&
    a.target === b.target &&
    JSON.stringify(a.riders ?? null) === JSON.stringify(b.riders ?? null)
  );
}

/** Captures (most valuable victim, least valuable attacker) first, then promotions, then the rest. */
function orderScore(state: GameState, m: Move): number {
  let score = 0;
  if (m.capture !== null) {
    const victim = pieceAt(state, m.capture);
    const attacker = state.pieces[m.pieceId];
    score += 10_000 + (victim ? PIECE_SCORE[victim.type] * 10 : 0) - (attacker ? PIECE_SCORE[attacker.type] : 0);
  }
  if (m.promotion) score += 8_000 + PIECE_SCORE[m.promotion];
  if (m.riders) score += 100; // capture riders usually add value
  return score;
}

function orderMoves(state: GameState, moves: Move[], first: Move | null, killers: readonly Move[]): Move[] {
  const scored = moves.map((m, i) => {
    let s: number;
    if (first && sameMove(m, first)) s = Infinity;
    else {
      s = orderScore(state, m);
      if (s === 0 && killers.some((k) => sameMove(k, m))) s = 5_000;
    }
    return { m, i, s };
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.map((x) => x.m);
}

function ordered(state: GameState, children: Child[], first?: Move | null): Child[] {
  const scored = children.map((c, i) => ({ c, i, s: first && sameMove(c.move, first) ? Infinity : orderScore(state, c.move) }));
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.map((x) => x.c);
}

/** Draws the search should treat as final: the fifty-move limit and any repetition inside the tree. */
function isDrawn(state: GameState): boolean {
  const limit = state.rules.fiftyMoveLimit;
  if (limit !== null && state.halfmoveClock >= limit) return true;
  const h = state.positionHistory;
  const last = h[h.length - 1];
  let count = 0;
  for (const k of h) if (k === last && ++count >= 2) return true;
  return false;
}

interface TTEntry {
  depth: number;
  score: number;
  flag: 'exact' | 'lower' | 'upper';
  move: Move | null;
}

/**
 * Transposition-table key: the engine's position key, plus the hidden state some abilities
 * read (Fortify's last movers, Necromancer's graveyard, Time Warp's snapshot) when any are in play.
 */
function ttKey(state: GameState): string {
  const key = state.positionHistory[state.positionHistory.length - 1] ?? '';
  if (!abilityIndex(state).any) return key;
  const snap = state.previousTurnStart;
  return `${key}#${state.lastMover.white}:${state.lastMover.black}:${state.graveyard.white.length}:${state.graveyard.black.length}:${
    snap ? snap.positionHistory[snap.positionHistory.length - 1] : '-'
  }:${state.turnStart ? 't' : ''}`;
}

/** Mate scores are stored relative to the node so they stay correct at any depth. */
function toTT(score: number, ply: number): number {
  if (score >= MATE_THRESHOLD) return score + ply;
  if (score <= -MATE_THRESHOLD) return score - ply;
  return score;
}

function fromTT(score: number, ply: number): number {
  if (score >= MATE_THRESHOLD) return score - ply;
  if (score <= -MATE_THRESHOLD) return score + ply;
  return score;
}

const TT_MAX_ENTRIES = 250_000;
/** Safety margin for delta pruning in quiescence (covers positional swings and capture riders). */
const DELTA_MARGIN = 200;

class Searcher {
  nodes = 0;
  private tt = new Map<string, TTEntry>();
  private killers: Move[][] = [];
  private checking = false;
  private deadline = Infinity;
  private nodeLimit = Infinity;

  constructor(
    private readonly now: () => number,
    private readonly qDepth: number,
  ) {}

  arm(deadline: number, nodeLimit: number): void {
    this.deadline = deadline;
    this.nodeLimit = nodeLimit;
    this.checking = true;
  }

  disarm(): void {
    this.checking = false;
  }

  private tick(): void {
    this.nodes++;
    if (this.checking && (this.nodes > this.nodeLimit || ((this.nodes & 127) === 0 && this.now() > this.deadline))) {
      throw new Abort();
    }
  }

  /** Score of a child position from the parent mover's point of view. */
  private child(parent: GameState, c: Child, depth: number, alpha: number, beta: number, ply: number): number {
    if (c.state.turn === parent.turn) return this.negamax(c.state, depth, alpha, beta, ply);
    return -this.negamax(c.state, depth, -beta, -alpha, ply);
  }

  private childQ(parent: GameState, c: Child, alpha: number, beta: number, ply: number, q: number): number {
    if (c.state.turn === parent.turn) return this.quiesce(c.state, alpha, beta, ply, q);
    return -this.quiesce(c.state, -beta, -alpha, ply, q);
  }

  private addKiller(ply: number, m: Move): void {
    const list = (this.killers[ply] ??= []);
    if (list.some((k) => sameMove(k, m))) return;
    list.unshift(m);
    if (list.length > 2) list.pop();
  }

  negamax(state: GameState, depth: number, alpha: number, beta: number, ply: number): number {
    this.tick();
    if (ply > 0 && isDrawn(state)) return 0;
    if (kingsOf(state, state.turn).length === 0) return -MATE + ply;
    if (depth <= 0) return this.quiesce(state, alpha, beta, ply, this.qDepth);

    const key = ttKey(state);
    const entry = this.tt.get(key);
    if (entry && entry.depth >= depth && ply > 0) {
      const s = fromTT(entry.score, ply);
      if (entry.flag === 'exact') return s;
      if (entry.flag === 'lower' && s >= beta) return s;
      if (entry.flag === 'upper' && s <= alpha) return s;
    }

    const alphaOrig = alpha;
    let best = -Infinity;
    let bestMove: Move | null = null;
    let anyLegal = false;
    // Legality is tested lazily: moves after a cutoff are never resolved.
    for (const m of orderMoves(state, pseudoLegalMoves(state, state.turn), entry?.move ?? null, this.killers[ply] ?? [])) {
      const next = legalChild(state, m);
      if (!next) continue;
      anyLegal = true;
      const score = this.child(state, { move: m, state: next }, depth - 1, alpha, beta, ply + 1);
      if (score > best) {
        best = score;
        bestMove = m;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (m.capture === null) this.addKiller(ply, m);
        break;
      }
    }
    if (!anyLegal) return isInCheck(state, state.turn) ? -MATE + ply : 0;

    if (this.tt.size > TT_MAX_ENTRIES) this.tt.clear();
    const flag = best <= alphaOrig ? 'upper' : best >= beta ? 'lower' : 'exact';
    this.tt.set(key, { depth, score: toTT(best, ply), flag, move: bestMove });
    return best;
  }

  /**
   * Capture-only search at the horizon. Only when in check are all moves generated (to tell
   * checkmate from a quiet position); otherwise the side may "stand pat" on the static score.
   */
  quiesce(state: GameState, alpha: number, beta: number, ply: number, q: number): number {
    this.tick();
    if (kingsOf(state, state.turn).length === 0) return -MATE + ply;
    const inCheck = isInCheck(state, state.turn);
    if (inCheck) {
      const evasions = legalSuccessors(state);
      if (evasions.length === 0) return -MATE + ply;
      if (q <= 0) return evaluate(state);
      let best = -Infinity;
      for (const c of ordered(state, evasions)) {
        const score = this.childQ(state, c, alpha, beta, ply + 1, q - 1);
        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
      return best;
    }
    const stand = evaluate(state);
    if (q <= 0 || stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    let best = stand;
    // Delta pruning: skip captures that couldn't lift the score to alpha even if they won the piece outright.
    // Below the first capture ply, also skip obviously losing trades (a bigger piece taking a smaller one).
    const firstPly = q === this.qDepth;
    const tactical = pseudoLegalMoves(state, state.turn).filter((m) => {
      if (m.promotion === 'queen') return true;
      if (m.capture === null) return false;
      const victim = pieceAt(state, m.capture);
      if (!victim) return true;
      if (stand + PIECE_SCORE[victim.type] + DELTA_MARGIN <= alpha) return false;
      const attacker = state.pieces[m.pieceId];
      return firstPly || !attacker || PIECE_SCORE[attacker.type] <= PIECE_SCORE[victim.type] + 50;
    });
    for (const m of orderMoves(state, tactical, null, [])) {
      const next = legalChild(state, m);
      if (!next) continue;
      const score = this.childQ(state, { move: m, state: next }, alpha, beta, ply + 1, q - 1);
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  /** Search every root move; returns them with scores, best first. */
  root(state: GameState, children: Child[], depth: number, first: Move | null, fullWindow: boolean): { child: Child; score: number }[] {
    let alpha = -Infinity;
    const scored: { child: Child; score: number }[] = [];
    for (const c of ordered(state, children, first)) {
      const score = this.child(state, c, depth - 1, fullWindow ? -Infinity : alpha, Infinity, 1);
      scored.push({ child: c, score });
      if (score > alpha) alpha = score;
    }
    // Stable: ties keep the search order (which puts the previous best first).
    return scored.map((s, i) => ({ s, i })).sort((a, b) => b.s.score - a.s.score || a.i - b.i).map((x) => x.s);
  }
}

/** A deterministic RNG for the AI's choices in this position (it never advances the game's own RNG). */
export function aiRng(state: GameState): Rng {
  const r = state.rng;
  return new Rng(seedRng(`ai:${r.a}:${r.b}:${r.c}:${r.d}:${state.ply}`));
}

/** Pick a move for the side to move. */
export function chooseMove(state: GameState, opts: SearchOptions): SearchResult {
  const now = opts.now ?? Date.now;
  const start = now();
  const timeLimit = opts.timeLimitMs ?? 1000;
  const searcher = new Searcher(now, opts.quiescenceDepth ?? 3);
  const children = legalSuccessors(state);
  const result: SearchResult = { move: null, score: 0, depth: 0, nodes: 0, elapsedMs: 0, timedOut: false, blundered: false };
  const finish = (): SearchResult => {
    result.nodes = searcher.nodes;
    result.elapsedMs = now() - start;
    return result;
  };
  if (children.length === 0) return finish();
  if (children.length === 1) {
    result.move = children[0]!.move;
    result.depth = 1;
    return finish();
  }

  let ranking: { child: Child; score: number }[] = [];
  for (let depth = 1; depth <= Math.max(1, opts.maxDepth); depth++) {
    if (depth > 1) searcher.arm(start + timeLimit, opts.nodeLimit ?? Infinity);
    try {
      ranking = searcher.root(state, children, depth, result.move, false);
    } catch (e) {
      if (!(e instanceof Abort)) throw e;
      result.timedOut = true;
      break;
    }
    const best = ranking[0]!;
    result.move = best.child.move;
    result.score = best.score;
    result.depth = depth;
    if (Math.abs(best.score) >= MATE_THRESHOLD) break; // forced mate found: deeper won't change the verdict
  }
  searcher.disarm();

  const rng = aiRng(state);
  if (opts.blunderChance && rng.chance(opts.blunderChance)) {
    // Rank honestly (full windows) at a shallow depth, then pick at random among the top few.
    const [lo, hi] = opts.blunderPool ?? [3, 5];
    let honest = ranking;
    searcher.arm(start + timeLimit, Infinity);
    try {
      honest = searcher.root(state, children, Math.min(2, result.depth), result.move, true);
    } catch (e) {
      if (!(e instanceof Abort)) throw e;
    }
    searcher.disarm();
    const pool = honest.slice(0, rng.int(Math.min(lo, hi), Math.max(lo, hi)));
    const pick = rng.pick(pool);
    if (result.move === null || !sameMove(pick.child.move, result.move)) {
      result.move = pick.child.move;
      result.score = pick.score;
      result.blundered = true;
    }
  }
  return finish();
}
