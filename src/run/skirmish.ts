import { ABILITIES, DEFAULT_ARMY, type Act } from '../content';
import { newAbilityInstance, Rng, seedRng, type GameState, type PieceType } from '../engine';
import { generateBattle, type FairnessTier, type PlayerPieceSpec } from './battle';

export { fairnessTier, isFairStart, type FairnessTier } from './battle';

/** A single random skirmish (the menu's quick play), built on the run's battle generator. */
export interface SkirmishConfig {
  act: Act;
  seed: string | number;
  /** The player's army (defaults to the design's starting army). */
  army?: readonly PieceType[];
  /** Give the player this many random abilities (handy for trying abilities out). */
  playerAbilities?: number;
  boss?: boolean;
  /** Blocked/hazard squares (default true). */
  terrain?: boolean;
}

export interface Skirmish {
  state: GameState;
  act: Act;
  boss: boolean;
  seed: string;
  attempts: number;
  fairness: FairnessTier;
}

function randomLoadout(types: readonly PieceType[], count: number, rng: Rng): PlayerPieceSpec[] {
  const pieces: PlayerPieceSpec[] = types.map((type) => ({ type, abilities: [] }));
  for (let n = 0; n < count; n++) {
    const piece = rng.pick(pieces);
    const held = piece.abilities!.map((a) => a.id);
    if (held.length >= 2) continue;
    const options = ABILITIES.filter((a) => a.pieces.includes(piece.type) && !held.includes(a.id));
    if (options.length) piece.abilities!.push(newAbilityInstance(rng.pick(options).id));
  }
  return pieces;
}

export function createSkirmish(config: SkirmishConfig): Skirmish {
  const seed = String(config.seed);
  const boss = config.boss ?? false;
  const rng = new Rng(seedRng(`skirmish:${seed}`));
  const player = randomLoadout(config.army ?? DEFAULT_ARMY, config.playerAbilities ?? 0, rng);
  const battle = generateBattle({ act: config.act, boss, seed: `skirmish:${seed}`, player, terrain: config.terrain ?? true });
  return { state: battle.state, act: config.act, boss, seed, attempts: battle.attempts, fairness: battle.fairness };
}
