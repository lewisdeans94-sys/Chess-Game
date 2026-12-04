import {
  ABILITIES,
  ABILITY_BY_ID,
  ACT_BOARD_SIZE,
  BOSS_BY_ACT,
  BOSS_EXTRA_PIECES,
  MODIFIER_BY_ID,
  RELIC_BY_ID,
  USURPER_COPIES,
  difficultyFor,
  ENEMY_ABILITY_COUNT,
  ENEMY_ARMY_SIZE,
  ENEMY_PIECE_WEIGHTS,
  RARITY_ORDER,
  TERRAIN_PAIRS,
  withContentRules,
  type Act,
  type BossDef,
  type ModifierId,
  type RelicId,
} from '../content';
import {
  advance,
  createGame,
  isInCheck,
  PIECE_VALUE,
  legalMoves,
  pseudoLegalMoves,
  Rng,
  seedRng,
  toSquare,
  type AbilityId,
  type AbilityInstance,
  type GameState,
  type PieceSetup,
  type PieceType,
  type Rarity,
  type Side,
  type Terrain,
} from '../engine';
import { isOpenLayout } from './mobility';

/**
 * Battle generation (design: Randomised skirmishes). The board size is fixed per act; the layout
 * is not: each side is placed at random within its back two ranks, and mirrored blocked and hazard
 * squares may appear between them. Layouts must start fair.
 */

export interface PlayerPieceSpec {
  type: PieceType;
  /** Explicit battle id (the run uses `p<uid>` so survivors can be matched back to the army). */
  id?: string;
  abilities?: AbilityInstance[];
}

export interface BattleSpec {
  act: Act;
  boss: boolean;
  seed: string;
  player: PlayerPieceSpec[];
  /** Place blocked/hazard squares (default true). */
  terrain?: boolean;
  /** Gold the player starts the battle with. */
  gold?: number;
  /** The player's relics (board relics become side-wide abilities; Second Rank adds a pawn). */
  relics?: readonly RelicId[];
  /** Enemy modifiers for this battle. */
  modifiers?: readonly ModifierId[];
  /** Extra enemy pieces (difficulty tiers). */
  extraEnemyPieces?: number;
}

/** Id prefix for pieces that exist for one battle only (Second Rank's pawn): they never join the army. */
export const TEMPORARY_PIECE_PREFIX = 'x';

/** The player's strongest ability (highest rarity, then price; first in army order on ties). */
export function strongestAbility(player: readonly PlayerPieceSpec[]): AbilityId | null {
  const order = RARITY_ORDER;
  let best: { id: AbilityId; rank: number; price: number } | null = null;
  for (const p of player) {
    for (const a of p.abilities ?? []) {
      const def = ABILITY_BY_ID[a.id];
      if (!def) continue;
      const rank = order.indexOf(def.rarity);
      if (!best || rank > best.rank || (rank === best.rank && def.price > best.price)) best = { id: def.id, rank, price: def.price };
    }
  }
  return best?.id ?? null;
}

/** Add an ability to a set-up piece if it fits, has room, and isn't already held. */
function addAbility(piece: PieceSetup, id: AbilityId): boolean {
  const def = ABILITY_BY_ID[id];
  const held = (piece.abilities ?? []).map((a) => (typeof a === 'string' ? a : a.id));
  if (!def || !def.pieces.includes(piece.type) || held.includes(id) || held.length >= 2) return false;
  piece.abilities = [...(piece.abilities ?? []), id];
  return true;
}

/** Battle-setup effects of modifiers and the boss on the enemy army. */
function applyEnemySetup(black: PieceSetup[], modifiers: readonly ModifierId[], boss: BossDef | null, usurped: AbilityId | null, rng: Rng): void {
  for (const id of modifiers) {
    const setup = MODIFIER_BY_ID[id].setup;
    if (setup === 'berserkers') {
      for (const piece of black) {
        const commons = ABILITIES.filter((a) => a.rarity === 'common' && a.pieces.includes(piece.type));
        if (commons.length) addAbility(piece, rng.pick(commons).id);
      }
    } else if (setup === 'eliteGuard') {
      const king = black.find((p) => p.type === 'king');
      if (king) addAbility(king, 'secondWind');
    }
  }
  if (boss?.usurps && usurped) {
    const byValue = [...black].sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type]);
    let copies = 0;
    for (const piece of byValue) {
      if (copies >= USURPER_COPIES) break;
      if (addAbility(piece, usurped)) copies++;
    }
  }
}

/**
 * Fairness tiers for a starting layout, strictest first:
 *  - 'full':      no king in check, no mate in one, both sides can move, nobody can capture on move one, every piece can move
 *  - 'noCapture': as 'full' but some pieces may start boxed in (as in standard chess)
 *  - 'basic':     no king in check, no mate in one, both sides can move
 */
export type FairnessTier = 'full' | 'noCapture' | 'basic';

export interface GeneratedBattle {
  state: GameState;
  fairness: FairnessTier;
  attempts: number;
}

const MAX_ATTEMPTS = 400;
/** Extra attempts without terrain, used only if no open layout with terrain was found. */
const FALLBACK_ATTEMPTS = 200;
/** Attempts spent hoping for a 'full' layout before settling for 'noCapture'. */
const FULL_ATTEMPTS = 60;
const TIER_RANK: Record<FairnessTier, number> = { full: 2, noCapture: 1, basic: 0 };

export function rollEnemyArmy(act: Act, boss: boolean, rng: Rng): PieceType[] {
  const [lo, hi] = ENEMY_ARMY_SIZE[act];
  const size = boss ? hi + BOSS_EXTRA_PIECES : rng.int(lo, hi);
  const weights = Object.entries(ENEMY_PIECE_WEIGHTS[act]).map(([type, weight]) => ({ value: type as PieceType, weight: weight ?? 0 }));
  const army: PieceType[] = ['king'];
  while (army.length < size) army.push(rng.weighted(weights));
  return army;
}

/**
 * Home squares for an army: pawns go to the front home rank first (where they can move and
 * shield), everything else is shuffled into the remaining squares.
 */
function placeArmy(types: PieceType[], width: number, height: number, side: Side, rng: Rng): number[] {
  const front = side === 'white' ? 1 : height - 2;
  const back = side === 'white' ? 0 : height - 1;
  const frontSquares = rng.shuffle(Array.from({ length: width }, (_, x) => toSquare(width, x, front)));
  const backSquares = rng.shuffle(Array.from({ length: width }, (_, x) => toSquare(width, x, back)));
  if (types.length > width * 2) throw new Error(`Army of ${types.length} doesn't fit in ${width * 2} home squares`);
  const squares: number[] = new Array<number>(types.length);
  const order = types.map((t, i) => ({ t, i }));
  // Pawns claim front squares first, but only with some probability so layouts stay varied.
  const pawns = rng.shuffle(order.filter((o) => o.t === 'pawn'));
  const others = rng.shuffle(order.filter((o) => o.t !== 'pawn'));
  const pool = [...frontSquares, ...backSquares];
  const taken = new Set<number>();
  for (const o of pawns) {
    const preferFront = rng.chance(0.8);
    const choices = (preferFront ? frontSquares : pool).filter((s) => !taken.has(s));
    const sq = (choices.length ? choices : pool.filter((s) => !taken.has(s)))[0]!;
    taken.add(sq);
    squares[o.i] = sq;
  }
  const rest = rng.shuffle(pool.filter((s) => !taken.has(s)));
  others.forEach((o, k) => {
    squares[o.i] = rest[k]!;
  });
  return squares;
}

function giveEnemyAbilities(pieces: PieceSetup[], count: number, maxRarity: Rarity | null, rng: Rng): void {
  if (count <= 0 || maxRarity === null) return;
  const allowed = new Set(RARITY_ORDER.slice(0, RARITY_ORDER.indexOf(maxRarity) + 1));
  for (let n = 0; n < count; n++) {
    const piece = rng.pick(pieces);
    const held = (piece.abilities ?? []).map((a) => (typeof a === 'string' ? a : a.id));
    if (held.length >= 2) continue;
    const options = ABILITIES.filter((a) => allowed.has(a.rarity) && a.pieces.includes(piece.type) && !held.includes(a.id));
    if (options.length === 0) continue;
    piece.abilities = [...(piece.abilities ?? []), rng.pick(options).id];
  }
}

/** Mirrored blocked/hazard squares in the ranks between the two home zones. */
function rollTerrain(act: Act, size: number, rng: Rng): Record<string, Terrain> {
  const terrain: Record<string, Terrain> = {};
  const middle: number[] = [];
  for (let y = 2; y < size - 2; y++) for (let x = 0; x < size; x++) middle.push(toSquare(size, x, y));
  const total = size * size;
  // One representative per mirrored pair (sq and total-1-sq), including the centre square on odd boards.
  const reps = rng.shuffle(middle.filter((sq) => sq <= total - 1 - sq));
  const counts = TERRAIN_PAIRS[act];
  const place = (kind: Terrain, n: number) => {
    for (let i = 0; i < n && reps.length > 0; i++) {
      const sq = reps.pop()!;
      terrain[String(sq)] = kind;
      terrain[String(total - 1 - sq)] = kind;
    }
  };
  place('blocked', rng.int(counts.blocked[0], counts.blocked[1]));
  place('hazard', rng.int(counts.hazard[0], counts.hazard[1]));
  return terrain;
}

/** Can the side to move deliver mate right now? */
export function hasMateInOne(state: GameState): boolean {
  for (const m of legalMoves(state)) {
    const next = advance(state, m).state;
    if (next.turn === state.turn || !isInCheck(next, next.turn)) continue;
    if (legalMoves({ ...next, status: { kind: 'ongoing' } }).length === 0) return true;
  }
  return false;
}

export function fairnessTier(state: GameState): FairnessTier | null {
  if (isInCheck(state, 'white') || isInCheck(state, 'black')) return null;
  const asBlack: GameState = { ...state, turn: 'black' };
  const whiteMoves = legalMoves(state);
  const blackMoves = legalMoves(asBlack);
  if (whiteMoves.length === 0 || blackMoves.length === 0) return null;
  // No immediate forced loss: neither side can mate on its first move.
  if (hasMateInOne(state) || hasMateInOne(asBlack)) return null;
  const hasCapture = (s: GameState) => pseudoLegalMoves(s, s.turn).some((m) => m.capture !== null);
  if (hasCapture(state) || hasCapture(asBlack)) return 'basic';
  const mobile = new Set([...whiteMoves, ...blackMoves].map((m) => m.pieceId));
  return Object.keys(state.pieces).every((id) => mobile.has(id)) ? 'full' : 'noCapture';
}

export function isFairStart(state: GameState, strict: boolean): boolean {
  const tier = fairnessTier(state);
  return tier !== null && (!strict || TIER_RANK[tier] >= TIER_RANK.noCapture);
}

export function generateBattle(spec: BattleSpec): GeneratedBattle {
  const rng = new Rng(seedRng(`battle:${spec.seed}`));
  const size = ACT_BOARD_SIZE[spec.act];
  const difficulty = difficultyFor(spec.act, spec.boss);
  const boss = spec.boss ? BOSS_BY_ACT[spec.act] : null;
  const enemyArmy = boss?.army ? [...boss.army] : rollEnemyArmy(spec.act, spec.boss, rng);
  // Difficulty tiers add pieces (pawns for the fixed Twin Queens army), within the enemy's home squares.
  for (let i = 0; i < (spec.extraEnemyPieces ?? 0) && enemyArmy.length < size * 2; i++) {
    enemyArmy.push(boss?.army ? 'pawn' : rng.weighted(Object.entries(ENEMY_PIECE_WEIGHTS[spec.act]).map(([type, weight]) => ({ value: type as PieceType, weight: weight ?? 0 }))));
  }
  const relics = spec.relics ?? [];
  const modifiers = spec.boss ? [] : (spec.modifiers ?? []);
  const usurped = boss?.usurps ? strongestAbility(spec.player) : null;

  // Second Rank: one extra pawn for this battle only (if there's room at home).
  const player: PlayerPieceSpec[] = [...spec.player];
  if (relics.includes('secondRank') && player.length < size * 2) player.push({ type: 'pawn', id: `${TEMPORARY_PIECE_PREFIX}1` });
  const playerTypes = player.map((p) => p.type);

  const sideAbilities = { white: [] as AbilityId[], black: [] as AbilityId[] };
  for (const id of relics) {
    const ability = RELIC_BY_ID[id].sideAbility;
    if (ability) sideAbilities.white.push(ability);
  }
  for (const id of modifiers) {
    const sa = MODIFIER_BY_ID[id].sideAbility;
    if (sa) sideAbilities[sa.side].push(sa.id);
  }
  if (boss?.sideAbility) sideAbilities.black.push(boss.sideAbility);

  let best: { state: GameState; tier: FairnessTier; attempt: number } | null = null;
  // Terrain may never trap a piece (see mobility.ts). If no open layout turns up, fall back to a
  // board without terrain, which is always open.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS + FALLBACK_ATTEMPTS; attempt++) {
    const useTerrain = spec.terrain !== false && attempt <= MAX_ATTEMPTS;
    const whiteSquares = placeArmy(playerTypes, size, size, 'white', rng);
    const blackSquares = placeArmy(enemyArmy, size, size, 'black', rng);
    const white: PieceSetup[] = player.map((p, i) => {
      const setup: PieceSetup = { type: p.type, side: 'white', square: whiteSquares[i]! };
      if (p.id) setup.id = p.id;
      if (p.abilities?.length) setup.abilities = p.abilities;
      return setup;
    });
    const black: PieceSetup[] = enemyArmy.map((type, i) => ({ type, side: 'black', square: blackSquares[i]! }));
    giveEnemyAbilities(black, ENEMY_ABILITY_COUNT[spec.act], difficulty.maxEnemyAbilityRarity, rng);
    applyEnemySetup(black, modifiers, boss, usurped, rng);
    const terrain = useTerrain ? rollTerrain(spec.act, size, rng) : {};
    const state = createGame(
      withContentRules({
        width: size,
        height: size,
        pieces: [...white, ...black],
        terrain,
        seed: `game:${spec.seed}`,
        gold: { white: spec.gold ?? 0 },
        sideAbilities,
      }),
    );
    if (useTerrain && !isOpenLayout(state)) continue;
    const tier = fairnessTier(state);
    if (tier && (!best || TIER_RANK[tier] > TIER_RANK[best.tier])) best = { state, tier, attempt };
    if (best && (best.tier === 'full' || (best.tier === 'noCapture' && attempt >= FULL_ATTEMPTS))) break;
  }
  if (!best) throw new Error(`Could not generate a fair battle for seed "${spec.seed}"`);
  return { state: best.state, fairness: best.tier, attempts: best.attempt };
}
