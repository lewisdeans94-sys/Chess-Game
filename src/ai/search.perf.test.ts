import { it } from 'vitest';

/**
 * Search benchmark. Skipped in the normal test run; run with `npm run bench`.
 * Prints nodes, time and nodes/second for a few positions at increasing depth.
 */
const enabled = Boolean((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BENCH);
import { fromFen } from '../engine';
import '../content';
import { chooseMove } from './search';

const positions: [string, string][] = [
  ['5x5 start', 'rnbqk/ppppp/5/PPPPP/RNBQK w'],
  ['6x6 mid', 'r1bqk1/pp1ppp/2n3/2P3/PP1PPP/RNBQK1 w'],
  ['8x8 start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w'],
  ['8x8 middlegame', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w'],
];
const abil: Record<string, string[]> = { a1: ['archer', 'mercenary'], c3: ['knightrider'], e2: ['amazon'], f3: ['phaseKnight'], g1: ['royalStep'], c4: ['ricochet', 'doubleStrike'], b2: ['bloodthirsty'], g5: ['shortHop'] };
it.skipIf(!enabled)('search benchmark', () => {
  for (const [name, fen] of positions) {
    for (const depth of [1, 2, 3, 4]) {
      const r = chooseMove(fromFen(fen), { maxDepth: depth, timeLimitMs: 60_000 });
      console.log(`${name} d${depth}: depth=${r.depth} nodes=${r.nodes} ms=${r.elapsedMs} nps=${Math.round(r.nodes / Math.max(1, r.elapsedMs) * 1000)}`);
      if (r.elapsedMs > 20_000) break;
    }
  }
  for (const depth of [2, 3, 4]) {
    const r = chooseMove(fromFen(positions[3]![1], { abilities: abil }), { maxDepth: depth, timeLimitMs: 60_000 });
    console.log(`8x8 middlegame+abilities d${depth}: depth=${r.depth} nodes=${r.nodes} ms=${r.elapsedMs}`);
  }
}, 300_000);
