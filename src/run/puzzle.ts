import { withContentRules, type PuzzleDef } from '../content';
import { createGame, fromFen, legalMoves, makeMove, squareName, type GameState, type Move } from '../engine';
import { dangerSquares } from './previews';

/**
 * Chess puzzles (tutorial steps and map puzzle nodes), pure. The player is white. Goals:
 *  - capture: make a capture with your move
 *  - safe:    after your move, none of your pieces (king aside) can be captured
 *  - mate:    deliver checkmate within `moves` of your moves, against the engine's best defence
 */

export type PuzzleStatus = 'ongoing' | 'solved' | 'failed';

/** A move in the from-to form puzzle solutions use ("b4b5q" for a promotion to a queen). */
export function moveName(state: GameState, move: Move): string {
  return `${squareName(state, move.from)}${squareName(state, move.to)}${move.promotion ? move.promotion[0] : ''}`;
}

/** The puzzle's starting position, with the game's capture-gold rules. */
export function puzzleState(def: PuzzleDef): GameState {
  const base = fromFen(def.fen, { abilities: def.abilities ?? {} });
  const rules = createGame(withContentRules({ width: base.width, height: base.height, pieces: [] })).rules;
  return { ...base, rules };
}

/**
 * After the player's move (`after` is the position right after it, black to move), is the puzzle
 * solved, failed, or still going? `playerMoves` counts the player's moves so far, this one included.
 * A mate puzzle fails as soon as the move lets the enemy escape a forced mate in the moves left.
 */
export function puzzleProgress(def: PuzzleDef, before: GameState, after: GameState, playerMoves: number): PuzzleStatus {
  const goal = def.goal;
  if (goal.kind === 'capture') return after.graveyard.black.length > before.graveyard.black.length ? 'solved' : 'failed';
  if (goal.kind === 'safe') return dangerSquares(after).size === 0 ? 'solved' : 'failed';
  if (after.status.kind === 'win' && after.status.winner === 'white') return 'solved';
  const left = goal.moves - playerMoves;
  if (after.status.kind !== 'ongoing' || left <= 0) return 'failed';
  const replies = legalMoves(after);
  return replies.every((r) => forcedMate(makeMove(after, r).state, left)) ? 'ongoing' : 'failed';
}

/** Can white force checkmate within `n` moves from here (white to move)? */
export function forcedMate(state: GameState, n: number): boolean {
  return winningMoves(state, n).length > 0;
}

/** White's moves that force checkmate within `n` moves (white to move). */
export function winningMoves(state: GameState, n: number): Move[] {
  if (n <= 0 || state.status.kind !== 'ongoing') return [];
  return legalMoves(state).filter((m) => {
    const after = makeMove(state, m).state;
    if (after.status.kind === 'win' && after.status.winner === 'white') return true;
    if (n === 1 || after.status.kind !== 'ongoing') return false;
    const replies = legalMoves(after);
    return replies.length > 0 && replies.every((r) => forcedMate(makeMove(after, r).state, n - 1));
  });
}

/**
 * The defender's reply when white has `movesLeft` moves to mate: the reply that holds out longest
 * (ties go to the first in move order, so a puzzle always plays out the same way).
 */
export function defenderReply(state: GameState, movesLeft: number): Move | null {
  let best: Move | null = null;
  let bestLength = -1;
  for (const reply of legalMoves(state)) {
    const after = makeMove(state, reply).state;
    let length = 1;
    while (length <= movesLeft && !forcedMate(after, length)) length++;
    if (length > bestLength) {
      best = reply;
      bestLength = length;
      if (length > movesLeft) break;
    }
  }
  return best;
}

/**
 * Does `line` (the player's moves in from-to form) solve the puzzle against the defender's replies?
 * Used by the run to check a reported solution.
 */
export function checkSolution(def: PuzzleDef, line: readonly string[]): boolean {
  let state = puzzleState(def);
  for (let i = 0; i < line.length; i++) {
    const move = legalMoves(state).find((m) => moveName(state, m) === line[i]);
    if (!move) return false;
    const after = makeMove(state, move).state;
    const status = puzzleProgress(def, state, after, i + 1);
    if (status !== 'ongoing') return status === 'solved' && i === line.length - 1;
    const reply = defenderReply(after, def.goal.kind === 'mate' ? def.goal.moves - i - 1 : 0);
    if (!reply) return false;
    state = makeMove(after, reply).state;
  }
  return false;
}
