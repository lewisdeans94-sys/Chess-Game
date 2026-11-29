import type { GameState } from '../engine';
import type { AiDifficulty } from '../content';
import { aiRng, type SearchOptions } from './search';

/** Turn a difficulty preset into search options for this position (depth picked deterministically). */
export function searchOptionsFor(state: GameState, difficulty: AiDifficulty): SearchOptions {
  const rng = aiRng(state);
  rng.next(); // keep the depth roll independent of the blunder roll made inside chooseMove
  const maxDepth = rng.int(Math.min(difficulty.minDepth, difficulty.maxDepth), Math.max(difficulty.minDepth, difficulty.maxDepth));
  return { maxDepth, timeLimitMs: difficulty.timeLimitMs, blunderChance: difficulty.blunderChance };
}
