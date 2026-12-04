import { describe, expect, it } from 'vitest';
import { PUZZLES, TUTORIAL, type PuzzleDef } from '../content';
import { legalMoves, makeMove } from '../engine';
import { defenderReply, forcedMate, moveName as name, puzzleProgress, puzzleState, winningMoves } from './puzzle';

/** Play a puzzle's solution against the defender; returns the final status. */
function playSolution(def: PuzzleDef): string {
  let s = puzzleState(def);
  let moves = 0;
  for (const step of def.solution) {
    const before = s;
    const m = legalMoves(s).find((x) => name(s, x) === step);
    if (!m) return `illegal ${step}`;
    s = makeMove(s, m).state;
    moves++;
    const status = puzzleProgress(def, before, s, moves);
    if (status !== 'ongoing') return status;
    const reply = defenderReply(s, def.goal.kind === 'mate' ? def.goal.moves - moves : 0);
    if (!reply) return 'no reply';
    s = makeMove(s, reply).state;
  }
  return 'ongoing';
}

describe('tutorial steps', () => {
  it('each solution solves its step', () => {
    for (const t of TUTORIAL) expect(playSolution(t), t.id).toBe('solved');
  });

  it('wrong moves fail: a quiet move for the capture step, a still-hanging bishop, a non-mating check', () => {
    const [cap, safe, mate] = TUTORIAL;
    const s1 = puzzleState(cap!);
    const quiet = legalMoves(s1).find((m) => m.capture === null)!;
    expect(puzzleProgress(cap!, s1, makeMove(s1, quiet).state, 1)).toBe('failed');
    const s2 = puzzleState(safe!);
    const hang = legalMoves(s2).find((m) => name(s2, m) === 'c3a5')!;
    expect(puzzleProgress(safe!, s2, makeMove(s2, hang).state, 1)).toBe('failed');
    const s3 = puzzleState(mate!);
    const notMate = legalMoves(s3).find((m) => name(s3, m) === 'a1b1')!;
    expect(puzzleProgress(mate!, s3, makeMove(s3, notMate).state, 1)).toBe('failed');
  });
});

describe('mate puzzles', () => {
  it('fail as soon as a move lets the king escape, and the defender holds out longest', () => {
    const def = PUZZLES.find((p) => p.id === 'a2-1')!;
    const s = puzzleState(def);
    const wrong = legalMoves(s).find((m) => name(s, m) !== def.solution[0] && name(s, m) !== 'b6f6')!;
    expect(puzzleProgress(def, s, makeMove(s, wrong).state, 1)).toBe('failed');
    const right = legalMoves(s).find((m) => name(s, m) === def.solution[0])!;
    const after = makeMove(s, right).state;
    expect(puzzleProgress(def, s, after, 1)).toBe('ongoing');
    const reply = defenderReply(after, 1)!;
    expect(forcedMate(makeMove(after, reply).state, 1)).toBe(true);
  });
});

describe('map puzzles', () => {
  it('every puzzle is a real forced mate in its number of moves, with exactly one winning first move', () => {
    for (const p of PUZZLES) {
      if (p.goal.kind !== 'mate') continue;
      const s = puzzleState(p);
      expect(s.status.kind, p.id).toBe('ongoing');
      expect(forcedMate(s, p.goal.moves), p.id).toBe(true);
      if (p.goal.moves > 1) expect(forcedMate(s, p.goal.moves - 1), `${p.id} has a shorter mate`).toBe(false);
      expect(winningMoves(s, p.goal.moves).map((m) => name(s, m)), p.id).toEqual([p.solution[0]]);
    }
  });

  it('every solution line solves its puzzle against the best defence', () => {
    for (const p of PUZZLES) expect(playSolution(p), p.id).toBe('solved');
  });

  it('there are puzzles for every act', () => {
    for (const act of [1, 2, 3] as const) expect(PUZZLES.filter((p) => p.act === act).length, `act ${act}`).toBeGreaterThanOrEqual(4);
  });
});
