/** Test helpers for runs (only imported by tests). */
import type { NodeKind } from '../content';
import { loadoutProblem, type GameState, type GameStatus } from '../engine';
import { eventChoiceProblem } from './events';
import { isBattleNode } from './map';
import { chooseEvent, chooseReward, finishBattle, finishEvent, leaveNode, travel, travelOptions, type RunResult, type RunState } from './run';

export function ok(res: RunResult): RunState {
  if (!res.ok) throw new Error(res.reason);
  return res.run;
}

export const WIN: GameStatus = { kind: 'win', winner: 'white', reason: 'checkmate' };
export const LOSS: GameStatus = { kind: 'win', winner: 'black', reason: 'checkmate' };
export const DRAW: GameStatus = { kind: 'draw', reason: 'stalemate' };

/** Edit the current battle state (e.g. to stage an outcome). */
export function editBattle(run: RunState, edit: (s: GameState) => GameState): RunState {
  return { ...run, battle: { ...run.battle!, state: edit(run.battle!.state) } };
}

/** End the current battle with `status` (and optionally set the player's gold first). */
export function end(run: RunState, status: GameStatus, gold?: number): RunState {
  return ok(finishBattle(editBattle(run, (s) => ({ ...s, status, gold: { ...s.gold, white: gold ?? s.gold.white } }))));
}

/** Take reward `index`; a free ability goes to the first piece that can learn it. */
export function takeReward(run: RunState, index = 0): RunState {
  const option = run.reward![index]!;
  if (option.kind !== 'ability') return ok(chooseReward(run, index));
  const piece = run.army.find((p) => loadoutProblem(p.type, p.abilities, option.abilityId) === null)!;
  return ok(chooseReward(run, index, piece.uid));
}

/**
 * One step outside battle, with the simplest choice: travel (preferring battle nodes), leave a
 * merchant, camp or puzzle, take a mystery's first available choice, take the first reward.
 */
export function step(run: RunState): RunState {
  switch (run.phase) {
    case 'map': {
      const options = travelOptions(run);
      const pick = options.find((n) => isBattleNode(n.kind)) ?? options[0]!;
      return ok(travel(run, pick.id));
    }
    case 'merchant':
    case 'camp':
    case 'puzzle':
      return ok(leaveNode(run));
    case 'event': {
      if (run.event!.outcome !== null) return ok(finishEvent(run));
      const choices = [0, 1, 2, 3].filter((i) => eventChoiceProblem(run, run.event!.id, i) === null);
      return ok(chooseEvent(run, choices[0]!));
    }
    case 'reward':
      return takeReward(run);
    default:
      throw new Error(`Can't step from ${run.phase}`);
  }
}

/** Advance to the next battle. */
export function toBattle(run: RunState): RunState {
  let r = run;
  for (let guard = 0; r.phase !== 'battle'; guard++) {
    if (guard > 60) throw new Error('No battle reached');
    r = step(r);
  }
  return r;
}

/** Turn the first floor-1 node into `kind` and travel there (the map is plain data). */
export function atNode(run: RunState, kind: NodeKind): RunState {
  const first = travelOptions(run)[0]!;
  const nodes = run.map.nodes.map((n) => (n.id === first.id ? { ...n, kind, modifiers: isBattleNode(kind) ? n.modifiers : [] } : n));
  return ok(travel({ ...run, map: { ...run.map, nodes } }, first.id));
}
