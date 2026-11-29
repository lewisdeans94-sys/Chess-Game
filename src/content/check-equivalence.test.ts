import { describe, expect, it } from 'vitest';
import {
  anyAttacked,
  fromFen,
  isInCheck,
  kingsOf,
  legalMoves,
  makeMove,
  otherSide,
  piecesInBoardOrder,
  registeredAbilities,
  Rng,
  seedRng,
  type AbilityInstance,
  type GameState,
  type Side,
} from '../engine';
import './index';

/** The original definition: some enemy pseudo-legal move captures a king. */
function referenceInCheck(state: GameState, side: Side): boolean {
  const kings = kingsOf(state, side);
  return kings.length > 0 && anyAttacked(state, new Set(kings.map((k) => k.square)), otherSide(side));
}

function withRandomAbilities(state: GameState, rng: Rng): GameState {
  const defs = registeredAbilities();
  const pieces = { ...state.pieces };
  for (const p of piecesInBoardOrder(state)) {
    const fits = defs.filter((d) => d.pieces.includes(p.type));
    const abilities: AbilityInstance[] = [];
    for (let i = 0; i < 2; i++) {
      if (!rng.chance(0.45)) continue;
      const def = rng.pick(fits);
      if (!abilities.some((a) => a.id === def.id)) abilities.push({ id: def.id, cooldown: 0, usedThisBattle: false, usedThisRun: false });
    }
    pieces[p.id] = { ...p, abilities };
  }
  return { ...state, pieces };
}

const STARTS = ['rnbqk/ppppp/5/PPPPP/RNBQK w', 'rnbqkr/pppppp/6/6/PPPPPP/RNBQKR w', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w'];

describe('fast check detection', () => {
  it('agrees with the generate-every-move definition in random games with random abilities', () => {
    let positions = 0;
    for (let seed = 1; seed <= 18; seed++) {
      const rng = new Rng(seedRng(`equiv-${seed}`));
      let state = withRandomAbilities(fromFen(STARTS[seed % STARTS.length]!, { seed }), rng);
      for (let ply = 0; ply < 40 && state.status.kind === 'ongoing'; ply++) {
        for (const side of ['white', 'black'] as const) {
          expect(isInCheck(state, side), `seed ${seed} ply ${ply} ${side}`).toBe(referenceInCheck(state, side));
          positions++;
        }
        const moves = legalMoves(state);
        if (moves.length === 0) break;
        state = makeMove(state, rng.pick(moves)).state;
      }
    }
    expect(positions).toBeGreaterThan(500);
  }, 60_000);
});
