import {
  ABILITIES,
  ACT_BOARD_SIZE,
  DEFAULT_ARMY,
  difficultyFor,
  ENEMY_ABILITY_COUNT,
  ENEMY_ARMY_SIZE,
  ENEMY_PIECE_WEIGHTS,
  RARITY_ORDER,
  withContentRules,
  type Act,
} from '../content';
import {
  createGame,
  isInCheck,
  legalMoves,
  pseudoLegalMoves,
  Rng,
  seedRng,
  toSquare,
  type AbilityId,
  type GameState,
  type PieceSetup,
  type PieceType,
  type Side,
} from '../engine';

/**
 * A single random skirmish (Phase 4). Phase 5's battle generation will build on this with
 * blocked/hazard squares, modifiers and the run's real army.
 */
export interface SkirmishConfig {
  act: Act;
  seed: string | number;
  /** The player's army (defaults to the design's starting army). */
  army?: readonly PieceType[];
  /** Give the player this many random abilities (handy for trying abilities out before the shop exists). */
  playerAbilities?: number;
  boss?: boolean;
}

export interface Skirmish {
  state: GameState;
  act: Act;
  boss: boolean;
  seed: string;
  /** The attempt that produced the chosen layout (fairness checks may reject layouts). */
  attempts: number;
  fairness: FairnessTier;
}

const MAX_ATTEMPTS = 400;
/** Attempts spent hoping for a 'full' layout before settling for 'noCapture'. */
const FULL_ATTEMPTS = 60;

function rollEnemyArmy(act: Act, rng: Rng): PieceType[] {
  const [lo, hi] = ENEMY_ARMY_SIZE[act];
  const size = rng.int(lo, hi);
  const weights = Object.entries(ENEMY_PIECE_WEIGHTS[act]).map(([type, weight]) => ({ value: type as PieceType, weight: weight ?? 0 }));
  const army: PieceType[] = ['king'];
  while (army.length < size) army.push(rng.weighted(weights));
  return army;
}

/** Back two ranks of a side, shuffled. */
function homeSquares(width: number, height: number, side: Side, rng: Rng): number[] {
  const ranks = side === 'white' ? [0, 1] : [height - 1, height - 2];
  const squares: number[] = [];
  for (const y of ranks) for (let x = 0; x < width; x++) squares.push(toSquare(width, x, y));
  return rng.shuffle(squares);
}

function place(army: readonly PieceType[], side: Side, squares: number[]): PieceSetup[] {
  if (army.length > squares.length) throw new Error(`Army of ${army.length} doesn't fit in ${squares.length} home squares`);
  return army.map((type, i) => ({ type, side, square: squares[i]! }));
}

function randomAbilities(
  pieces: PieceSetup[],
  count: number,
  maxRarity: (typeof RARITY_ORDER)[number] | null,
  rng: Rng,
): void {
  if (count <= 0 || maxRarity === null) return;
  const allowed = new Set(RARITY_ORDER.slice(0, RARITY_ORDER.indexOf(maxRarity) + 1));
  for (let n = 0; n < count; n++) {
    const piece = rng.pick(pieces);
    const held = (piece.abilities ?? []) as AbilityId[];
    if (held.length >= 2) continue;
    const options = ABILITIES.filter((a) => allowed.has(a.rarity) && a.pieces.includes(piece.type) && !held.includes(a.id));
    if (options.length === 0) continue;
    piece.abilities = [...held, rng.pick(options).id];
  }
}

/**
 * Fairness tiers for a starting layout, strictest first:
 *  - 'full':      no king in check, both sides can move, nobody can capture on move one, every piece can move
 *  - 'noCapture': as 'full' but some pieces may start boxed in (as in standard chess)
 *  - 'basic':     no king in check and both sides can move
 */
export type FairnessTier = 'full' | 'noCapture' | 'basic';

export function fairnessTier(state: GameState): FairnessTier | null {
  if (isInCheck(state, 'white') || isInCheck(state, 'black')) return null;
  const asBlack: GameState = { ...state, turn: 'black' };
  const whiteMoves = legalMoves(state);
  const blackMoves = legalMoves(asBlack);
  if (whiteMoves.length === 0 || blackMoves.length === 0) return null;
  const hasCapture = (s: GameState) => pseudoLegalMoves(s, s.turn).some((m) => m.capture !== null);
  if (hasCapture(state) || hasCapture(asBlack)) return 'basic';
  const mobile = new Set([...whiteMoves, ...blackMoves].map((m) => m.pieceId));
  return Object.keys(state.pieces).every((id) => mobile.has(id)) ? 'full' : 'noCapture';
}

const TIER_RANK: Record<FairnessTier, number> = { full: 2, noCapture: 1, basic: 0 };

/** True if the layout meets at least the basic tier (or `strict`: the no-capture tier). */
export function isFairStart(state: GameState, strict: boolean): boolean {
  const tier = fairnessTier(state);
  return tier !== null && (!strict || TIER_RANK[tier] >= TIER_RANK.noCapture);
}

export function createSkirmish(config: SkirmishConfig): Skirmish {
  const seed = String(config.seed);
  const rng = new Rng(seedRng(`skirmish:${seed}`));
  const size = ACT_BOARD_SIZE[config.act];
  const boss = config.boss ?? false;
  const difficulty = difficultyFor(config.act, boss);
  const army = config.army ?? DEFAULT_ARMY;
  const enemyArmy = rollEnemyArmy(config.act, rng);

  // Keep the best layout seen; stop early on a 'full' one. After FULL_ATTEMPTS, accept 'noCapture'.
  let best: { state: GameState; tier: FairnessTier; attempt: number } | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const white = place(army, 'white', homeSquares(size, size, 'white', rng));
    const black = place(enemyArmy, 'black', homeSquares(size, size, 'black', rng));
    randomAbilities(white, config.playerAbilities ?? 0, 'legendary', rng);
    randomAbilities(black, ENEMY_ABILITY_COUNT[config.act], difficulty.maxEnemyAbilityRarity, rng);
    const state = createGame(withContentRules({ width: size, height: size, pieces: [...white, ...black], seed: `battle:${seed}` }));
    const tier = fairnessTier(state);
    if (tier && (!best || TIER_RANK[tier] > TIER_RANK[best.tier])) best = { state, tier, attempt };
    if (best && (best.tier === 'full' || (best.tier === 'noCapture' && attempt >= FULL_ATTEMPTS))) break;
  }
  if (!best) throw new Error(`Could not generate a fair skirmish for seed "${seed}"`);
  return { state: best.state, act: config.act, boss, seed, attempts: best.attempt, fairness: best.tier };
}
