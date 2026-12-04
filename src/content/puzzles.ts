import type { AbilityId } from '../engine';
import type { Act } from './difficulty';

/** Chess puzzles: the tutorial's three steps and the puzzles found on map nodes. The player is white. */

export type PuzzleGoal = { kind: 'capture' } | { kind: 'safe' } | { kind: 'mate'; moves: number };

export interface PuzzleDef {
  id: string;
  title: string;
  /** What to do, in one line. */
  prompt: string;
  /** FEN-style position (see engine/fen.ts), white to move. */
  fen: string;
  /** Abilities on pieces, by square name (e.g. { b1: ['longKnight'] }). */
  abilities?: Record<string, AbilityId[]>;
  goal: PuzzleGoal;
  /** One solution, as a list of white moves in from-to form (for tests and the hint). */
  solution: string[];
  /** Which act's maps it appears on (its board size). */
  act?: Act;
}

/** Tries allowed on a puzzle node before it's lost. */
export const PUZZLE_TRIES = 3;
/** Gold for solving a puzzle node, by act. */
export const PUZZLE_GOLD: Record<Act, number> = { 1: 6, 2: 9, 3: 12 };

export const TUTORIAL: readonly PuzzleDef[] = [
  {
    id: 'tutorial-capture',
    title: 'Captures pay gold',
    prompt: 'Tap your knight, then tap the enemy pawn to capture it.',
    fen: '4k/5/1p3/5/K1N2 w',
    goal: { kind: 'capture' },
    solution: ['c1b3'],
  },
  {
    id: 'tutorial-safe',
    title: 'Watch the red corners',
    prompt: 'A red corner means the enemy could capture that piece next turn. Move your bishop somewhere safe.',
    fen: '3k1/5/r1B2/5/4K w',
    goal: { kind: 'safe' },
    solution: ['c3b2'],
  },
  {
    id: 'tutorial-mate',
    title: 'Checkmate wins the battle',
    prompt: 'Trap the enemy king: give check where it has no escape. Your king covers the squares in front of it.',
    fen: '3k1/5/3K1/5/Q4 w',
    goal: { kind: 'mate', moves: 1 },
    solution: ['a1a5'],
  },
];

/** A map puzzle: checkmate in as many moves as its solution has. */
function puzzle(id: string, title: string, act: Act, fen: string, solution: string[], abilities?: Record<string, AbilityId[]>): PuzzleDef {
  const moves = solution.length;
  const prompt =
    (moves === 1 ? 'Checkmate in 1 move.' : `Checkmate in ${moves} moves. The enemy defends as well as it can.`) +
    (abilities ? ' One of your pieces has an ability: hold or right-click it to see what it does.' : '');
  return { id, title, prompt, fen, goal: { kind: 'mate', moves }, solution, act, ...(abilities ? { abilities } : {}) };
}

/**
 * Map puzzles, found by the engine (a random-position search keeping only forced mates with exactly
 * one winning first move and no shorter mate) and picked by hand for quiet first moves and variety.
 * `run/puzzle.test.ts` proves each one.
 */
export const PUZZLES: readonly PuzzleDef[] = [
  puzzle('a1-1', 'Two queens', 1, '4Q/5/3k1/K2p1/2Q2 w', ['c1c3']),
  puzzle('a1-2', 'The knight finishes', 1, '1Q3/3k1/5/3K1/N1n1R w', ['a1c2']),
  puzzle('a1-3', 'Back rank', 1, '3k1/1Q2p/5/5/R3K w', ['a1a5']),
  puzzle('a1-4', 'Escort the pawn', 1, '4k/1P1p1/5/4K/5 w', ['e2d3', 'b4b5q']),
  puzzle('a1-5', 'Box the king', 1, '1k3/5/K1Q2/n4/5 w', ['c3d4', 'd4b4']),
  puzzle('a1-6', 'Double step', 1, '4k/5/3K1/pP3/5 w', ['b2b4', 'b4b5q']),
  puzzle('a1-7', "Amazon's leap", 1, '5/2k2/2p2/K4/Q4 w', ['a1c2', 'c2c3'], { a1: ['amazon'] }),
  puzzle('a1-8', 'Long leap', 1, '2k2/1p1N1/1Q3/5/K4 w', ['d4c1', 'b3b4'], { d4: ['longKnight'] }),
  puzzle('a2-1', 'The king steps up', 2, '1R4/3p1k/6/4K1/6/6 w', ['e3d4', 'b6f6']),
  puzzle('a2-2', "Queen's detour", 2, '4k1/5n/5K/6/5Q/6 w', ['f2c5', 'c5e5']),
  puzzle('a2-3', 'Clear the way', 2, '2B1k1/4p1/2R3/6/2K3/6 w', ['c6e4', 'c4c6']),
  puzzle('a2-4', 'Pawn push', 2, 'k5/2Q3/4p1/1P4/2K3/6 w', ['b3b4', 'c5a5']),
  puzzle('a2-5', 'Swing the rook', 2, '3k2/1p4/1K3N/6/2R3/6 w', ['c2e2', 'e2e6']),
  puzzle('a2-6', 'Knight in a crown', 2, '1k4/1p4/4QK/6/6/6 w', ['e4c3', 'c3c4'], { e4: ['amazon'] }),
  puzzle('a2-7', 'Bank shot', 2, '2k3/3p2/3K2/4B1/B5/6 w', ['a2d3', 'd4d5'], { a2: ['ricochet'], e3: ['ricochet'] }),
  puzzle('a3-1', 'Quiet queen', 3, '2k5/7Q/8/3R4/3K2n1/8/8/8 w', ['h7e7', 'd5d8']),
  puzzle('a3-2', 'Crowning blow', 3, 'k4n2/2P4B/8/1K6/8/8/8/8 w', ['b5a6', 'c7c8q']),
  puzzle('a3-3', 'Knight cover', 3, '1k6/p2Q4/8/8/8/3N4/1K6/8 w', ['d3c5', 'd7b7']),
  puzzle('a3-4', 'Diagonal cage', 3, '1k6/p7/8/7K/2B5/2R5/8/8 w', ['c4a6', 'c3c8']),
  puzzle('a3-5', 'Rook on the seventh', 3, '3k4/4p3/8/4Q3/K7/8/1R6/8 w', ['b2b7', 'e5h8']),
  puzzle('a3-6', 'Diagonal step', 3, '6k1/6p1/5R2/8/8/6PQ/6K1/8 w', ['f6e7', 'h3h7'], { f6: ['steadyRook'] }),
  puzzle('a3-7', 'The long way round', 3, '2N1k3/3pp3/4p3/8/1N6/2N5/2n2Q2/6K1 w', ['b4e5', 'f2f7'], { b4: ['longKnight'] }),
];

export const PUZZLE_BY_ID: Readonly<Record<string, PuzzleDef>> = Object.fromEntries([...TUTORIAL, ...PUZZLES].map((p) => [p.id, p]));
