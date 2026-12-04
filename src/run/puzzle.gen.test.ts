/**
 * Puzzle candidate generator (opt-in, like the bench), e.g. `ACT=2 MOVES=2 BUDGET=120 npm run puzzles > out.txt`.
 * Settings: ACT=1|2|3  MOVES=1|2  BUDGET=<seconds>  SEED=<text>  ABILITIES=1 (random movement abilities).
 * Prints one `PUZZLE {json}` line per forced mate with a unique winning first move (and no shorter mate),
 * with hints for picking (quiet first move, number of checks, whether the solution uses an ability).
 * Pick by hand, add to content/puzzles.ts, and `run/puzzle.test.ts` proves them.
 */
import { it } from 'vitest';
import type { PuzzleDef } from '../content';
import { isInCheck, legalMoves, makeMove, Rng, seedRng, squareName, type AbilityId, type GameState, type Move } from '../engine';
import { defenderReply, forcedMate, puzzleState, winningMoves } from './puzzle';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const ACT = Number(env.ACT ?? 1) as 1 | 2 | 3;
const MOVES = Number(env.MOVES ?? 1);
const BUDGET = Number(env.BUDGET ?? 60) * 1000;
const SEED = env.SEED ?? 'gen';
const SIZE = { 1: 5, 2: 6, 3: 8 }[ACT];

const ABILITY_FOR: Record<string, AbilityId[]> = {
  B: ['shortHop', 'ricochet'],
  R: ['steadyRook'],
  N: ['longKnight', 'knightrider'],
  Q: ['amazon'],
};

const name = (s: GameState, m: Move) => `${squareName(s, m.from)}${squareName(s, m.to)}${m.promotion ? m.promotion[0] : ''}`;

function randomPosition(rng: Rng): { fen: string; abilities: Record<string, AbilityId[]> } | null {
  const n = SIZE;
  const board: (string | null)[][] = Array.from({ length: n }, () => Array<string | null>(n).fill(null)); // [y][x]
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && board[y]![x] === null;
  const put = (c: string, x: number, y: number) => {
    board[y]![x] = c;
  };
  // Black king near an edge, usually its back rank.
  const kx = rng.int(0, n - 1);
  const ky = rng.chance(0.65) ? n - 1 : rng.chance(0.5) ? n - 2 : rng.int(Math.floor(n / 2), n - 1);
  put('k', kx, ky);
  // Shelter pawns in front of the king.
  for (const dx of [-1, 0, 1]) if (rng.chance(0.35) && ky - 1 >= 1 && free(kx + dx, ky - 1)) put('p', kx + dx, ky - 1);
  // A few more black pieces.
  const blackExtra = rng.int(0, ACT === 3 ? 3 : 2);
  for (let i = 0; i < blackExtra; i++) {
    const c = rng.pick(['r', 'b', 'n', 'p', 'p', 'q']);
    const x = rng.int(0, n - 1);
    const y = c === 'p' ? rng.int(1, n - 2) : rng.int(0, n - 1);
    if (free(x, y)) put(c, x, y);
  }
  // White king, low on the board, not next to the black king.
  for (let tries = 0; ; tries++) {
    if (tries > 30) return null;
    const x = rng.int(0, n - 1);
    const y = rng.int(0, Math.floor(n / 2));
    if (free(x, y) && (Math.abs(x - kx) > 1 || Math.abs(y - ky) > 1)) {
      put('K', x, y);
      break;
    }
  }
  const whiteCount = rng.int(2, ACT === 3 ? 4 : 3);
  const abilities: Record<string, AbilityId[]> = {};
  for (let i = 0; i < whiteCount; i++) {
    const c = rng.pick(['Q', 'R', 'R', 'B', 'B', 'N', 'N', 'P']);
    const x = rng.int(0, n - 1);
    const y = c === 'P' ? rng.int(1, n - 2) : rng.int(0, n - 1);
    if (!free(x, y)) continue;
    put(c, x, y);
    const options = ABILITY_FOR[c];
    if (options && env.ABILITIES && rng.chance(0.5)) abilities[`${'abcdefgh'[x]}${y + 1}`] = [rng.pick(options)];
  }
  const rows: string[] = [];
  for (let y = n - 1; y >= 0; y--) {
    let row = '';
    let run = 0;
    for (let x = 0; x < n; x++) {
      const c = board[y]![x];
      if (c === null) run++;
      else {
        if (run) row += run;
        run = 0;
        row += c;
      }
    }
    if (run) row += run;
    rows.push(row);
  }
  return { fen: `${rows.join('/')} w`, abilities };
}

it.skipIf(!env.GEN)('generates puzzle candidates', { timeout: BUDGET + 60_000 }, () => {
  const rng = new Rng(seedRng(SEED));
  const start = Date.now();
  let tried = 0;
  let found = 0;
  while (Date.now() - start < BUDGET) {
    tried++;
    const pos = randomPosition(rng);
    if (!pos) continue;
    const def: PuzzleDef = { id: 'gen', title: '', prompt: '', fen: pos.fen, abilities: pos.abilities, goal: { kind: 'mate', moves: MOVES }, solution: [] };
    let s: GameState;
    try {
      s = puzzleState(def);
    } catch {
      continue;
    }
    if (s.status.kind !== 'ongoing' || isInCheck(s, 'black') || isInCheck(s, 'white')) continue;
    const moves = legalMoves(s);
    if (moves.length < 4) continue;
    // Black needs a non-king piece, and must have moves of its own.
    if (Object.values(s.pieces).filter((p) => p.side === 'black').length < 2) continue;
    if (MOVES > 1 && forcedMate(s, MOVES - 1)) continue;
    const wins = winningMoves(s, MOVES);
    if (wins.length !== 1) continue;
    const first = wins[0]!;
    const after = makeMove(s, first).state;
    const checks = moves.filter((m) => isInCheck(makeMove(s, m).state, 'black')).length;
    const quiet = first.capture === null && !isInCheck(after, 'black');
    const usesAbility = Object.keys(pos.abilities).length > 0 && first.ability !== undefined && first.ability !== null;
    const solution = [name(s, first)];
    let cur = after;
    for (let k = 1; k < MOVES && cur.status.kind === 'ongoing'; k++) {
      const reply = defenderReply(cur, MOVES - k)!;
      cur = makeMove(cur, reply).state;
      const next = winningMoves(cur, MOVES - k)[0]!;
      solution.push(name(cur, next));
      cur = makeMove(cur, next).state;
    }
    found++;
    console.log(`PUZZLE ${JSON.stringify({ act: ACT, moves: MOVES, fen: pos.fen, abilities: pos.abilities, solution, checks, quiet, capture: first.capture !== null, usesAbility, ability: first.ability ?? null, legal: moves.length })}`);
  }
  console.log(`act ${ACT} mate-in-${MOVES}: tried ${tried}, found ${found} in ${Date.now() - start}ms`);
});
