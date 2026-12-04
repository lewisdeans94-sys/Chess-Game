import {
  ABILITIES,
  ARMY_CAP,
  BATTLE_WIN_GOLD,
  BOSS_WIN_GOLD,
  CAMP_DRILL_RARITY,
  CAMP_TRAIN_TYPES,
  ELITE_BONUS_GOLD,
  ELITE_EXTRA_PIECES,
  ELITE_RELIC_CHOICES,
  MERCHANT_ABILITY_SLOTS,
  MERCHANT_RELIC_CHANCE,
  REWARD_ABILITY_ODDS,
  SKIRMISH_REWARD_CHOICES,
  TREASURE_GOLD,
  EVENTS,
  DEFAULT_ARMY,
  INTEREST_CAP,
  INTEREST_STEP,
  RARITIES,
  RARITY_ORDER,
  RECRUIT_PRICES,
  RECRUIT_WEIGHTS,
  REROLL_COST,
  REWARD_GOLD,
  SHOP_ABILITY_SLOTS,
  BOSS_BY_ACT,
  BOSS_RELIC_CHOICES,
  FAST_LEARNER_EVERY,
  RELIC_BY_ID,
  RELICS,
  REROLL_TOKEN_COST,
  REWARD_RELIC_CHANCE,
  SHOP_RELIC_CHANCE,
  SHOP_RELIC_PRICE,
  WAR_CHEST_INTEREST_CAP,
  ARMY_BY_ID,
  DIFFICULTY_TIERS,
  EMBERS,
  PUZZLE_BY_ID,
  PUZZLE_GOLD,
  PUZZLE_TRIES,
  PUZZLES,
  type Act,
  type ArmyId,
  type BossId,
  type ModifierId,
  type NodeKind,
  type RelicId,
} from '../content';
import {
  endTurn,
  getAbility,
  grantAbility,
  isInCheck,
  loadoutPrice,
  loadoutProblem,
  piecesInBoardOrder,
  removeAbility,
  resetForBattle,
  Rng,
  seedRng,
  sellValue,
  withAbility,
  type AbilityId,
  type AbilityInstance,
  type GameEvent,
  type GameState,
  type PieceId,
  type PieceType,
  type RngState,
} from '../engine';
import { generateBattle, TEMPORARY_PIECE_PREFIX, type FairnessTier } from './battle';
import { applyEventChoice, eventChoiceProblem } from './events';
import { generateActMap, nodeById, reachableNodes, type ActMap, type MapNode } from './map';
import { checkSolution } from './puzzle';

/**
 * The run: three acts, each a branching map of nodes (battles, elites, merchants, camps, mysteries,
 * treasure) ending in a boss. Surviving pieces, their abilities and gold carry from node to node. Everything here is pure: each function takes a RunState and returns
 * a new one (or a reason it can't), so the whole run is plain JSON that can be saved after every
 * move and resumed exactly.
 */

export const RUN_VERSION = 5;

export type RecruitType = Exclude<PieceType, 'king'>;

export interface ArmyPiece {
  uid: number;
  type: PieceType;
  abilities: AbilityInstance[];
}

export interface ShopState {
  abilities: { abilityId: AbilityId; sold: boolean }[];
  recruit: { type: RecruitType; sold: boolean } | null;
  /** Sometimes stocked (10% per battle): a relic at a fixed price. */
  relic: { id: RelicId; sold: boolean } | null;
  /** The first reroll each battle is free. */
  freeReroll: boolean;
}

export type RewardOption =
  | { kind: 'gold'; amount: number }
  | { kind: 'recruit'; type: RecruitType }
  | { kind: 'relic'; id: RelicId }
  /** A free ability: the player picks which piece learns it. */
  | { kind: 'ability'; abilityId: AbilityId };

/** A puzzle node in progress. */
export interface ActivePuzzle {
  id: string;
  /** Failed tries so far (PUZZLE_TRIES ends it). */
  tries: number;
}

/** A mystery event in progress: its choice's outcome is shown before moving on. */
export interface ActiveEvent {
  id: string;
  /** Set once a choice is made: what happened, in plain words. */
  outcome: string | null;
}

export interface BattleRecord {
  state: GameState;
  act: Act;
  /** The map node this battle belongs to (null for battles from older saves). */
  node: string | null;
  boss: boolean;
  elite: boolean;
  seed: string;
  fairness: FairnessTier;
  startGold: number;
  /** Gold spent in the shop during this battle (for stats). */
  spent: number;
  /** Enemy modifiers in play (never on bosses). */
  modifiers: ModifierId[];
  bossId: BossId | null;
  /** Fog Lantern used this battle. */
  lanternUsed: boolean;
}

export interface BattleSummary {
  outcome: 'win' | 'draw' | 'loss';
  act: Act;
  boss: boolean;
  goldFromBattle: number;
  winGold: number;
  /** Extra gold for beating an elite. */
  bonusGold: number;
  interest: number;
  enemiesCaptured: number;
  piecesLost: number;
}

export interface EmberBreakdown {
  battles: number;
  bosses: number;
  captures: number;
  victory: number;
  /** Tier multiplier applied to the sum (rounded down). */
  multiplier: number;
  total: number;
}

export interface RunStats {
  battlesWon: number;
  bossesBeaten: number;
  enemiesCaptured: number;
  piecesLost: number;
  goldEarned: number;
  movesPlayed: number;
  puzzlesSolved: number;
}

/**
 * map: choosing the next node · battle · reward: choosing a reward (after a battle or at a treasure) ·
 * merchant: the free shop · camp: the rest stop · event: a mystery · puzzle: a puzzle node ·
 * won / lost: the run is over.
 */
export type RunPhase = 'map' | 'battle' | 'reward' | 'merchant' | 'camp' | 'event' | 'puzzle' | 'won' | 'lost';

export interface RunState {
  version: typeof RUN_VERSION;
  seed: string;
  rng: RngState;
  act: Act;
  /** This act's map and where the player is on it. */
  map: ActMap;
  /** Increments when a drawn boss battle is refought, so the rematch gets a fresh layout. */
  attempt: number;
  phase: RunPhase;
  /** Gold between battles. During a battle the battle state's white gold is authoritative (see runGold). */
  gold: number;
  army: ArmyPiece[];
  /** Recruits bought mid-battle; they join at the next battle. */
  pending: ArmyPiece[];
  nextUid: number;
  battle: BattleRecord | null;
  shop: ShopState;
  reward: RewardOption[] | null;
  /** What the current reward is for (shown on the reward screen). */
  rewardFrom: NodeKind | null;
  event: ActiveEvent | null;
  puzzle: ActivePuzzle | null;
  /** Puzzles already met this run (not offered again while others remain). */
  puzzlesSeen: string[];
  interestCap: number;
  lastBattle: BattleSummary | null;
  stats: RunStats;
  relics: RelicId[];
  /** Abilities bought this run (Fast Learner makes every 3rd free). */
  abilitiesBought: number;
  /** Unique id, so a finished run's Embers are only ever awarded once. */
  id: string;
  /** Meta-progression difficulty tier (0 = base). */
  tier: number;
  armyId: ArmyId;
  /** Abilities the shop may offer (the profile's unlocked pool when the run began). */
  abilityPool: AbilityId[];
  startingRelic: RelicId | null;
  /** Set when the run ends (won or lost): the Embers it earned. */
  embers: EmberBreakdown | null;
}

export type RunResult = { ok: true; run: RunState; events: GameEvent[] } | { ok: false; reason: string };

const fail = (reason: string): RunResult => ({ ok: false, reason });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Run an RNG-consuming step and store the advanced RNG state back. */
function withRng<T>(run: RunState, f: (rng: Rng) => T): { value: T; rng: RngState } {
  const rng = new Rng(run.rng);
  const value = f(rng);
  return { value, rng: rng.state };
}

export function isBossBattle(run: Pick<RunState, 'battle'>): boolean {
  return run.battle?.boss ?? false;
}

/** Where the player is, e.g. "Act 1 · Floor 3 of 6", "Act 2 · Boss" or "Act 1 · Start". */
export function stageLabel(run: Pick<RunState, 'act' | 'map'>): string {
  const here = run.map.position ? nodeById(run.map, run.map.position) : null;
  if (!here) return `Act ${run.act} · Start`;
  if (here.kind === 'boss') return `Act ${run.act} · Boss`;
  return `Act ${run.act} · Floor ${here.floor} of ${run.map.nodes.reduce((m, n) => (n.kind === 'boss' ? m : Math.max(m, n.floor)), 0)}`;
}

/** The player's current gold, wherever it lives right now. */
export function runGold(run: RunState): number {
  return run.phase === 'battle' && run.battle ? run.battle.state.gold.white : run.gold;
}

function setGold(run: RunState, gold: number): RunState {
  if (run.phase === 'battle' && run.battle) {
    const state = { ...run.battle.state, gold: { ...run.battle.state.gold, white: gold } };
    return { ...run, battle: { ...run.battle, state } };
  }
  return { ...run, gold };
}

export function armyCap(run: Pick<RunState, 'act'>): number {
  return ARMY_CAP[run.act];
}

export function pieceIdFor(uid: number): PieceId {
  return `p${uid}`;
}

function uidOf(pieceId: PieceId): number | null {
  const m = /^p(\d+)$/.exec(pieceId);
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------
// Shop and rewards
// ---------------------------------------------------------------------------

export interface ShopRollOptions {
  /** Ability slots (the in-battle shop has 4, a merchant 6). */
  slots?: number;
  /** Chance a relic is stocked. */
  relicChance?: number;
}

export function rollShop(
  armyTypes: ReadonlySet<PieceType>,
  rng: Rng,
  relics: readonly RelicId[] = [],
  keepRelic?: ShopState['relic'],
  pool?: readonly AbilityId[],
  opts: ShopRollOptions = {},
): ShopState {
  const allowed = pool ? new Set(pool) : null;
  const fits = (a: (typeof ABILITIES)[number]) => (!allowed || allowed.has(a.id)) && a.pieces.some((t) => armyTypes.has(t));
  const chosen = new Set<AbilityId>();
  const rarityWeights = RARITY_ORDER.map((r) => ({ value: r, weight: RARITIES[r].shopOdds }));
  for (let i = 0; i < (opts.slots ?? SHOP_ABILITY_SLOTS); i++) {
    const rarity = rng.weighted(rarityWeights);
    let pool = ABILITIES.filter((a) => a.rarity === rarity && fits(a) && !chosen.has(a.id));
    if (pool.length === 0) pool = ABILITIES.filter((a) => fits(a) && !chosen.has(a.id));
    if (pool.length === 0) break;
    chosen.add(rng.pick(pool).id);
  }
  // Merchant's Seal: at least one Rare or better.
  const rareOrBetter = (id: AbilityId) => RARITY_ORDER.indexOf(getAbility(id).rarity) >= RARITY_ORDER.indexOf('rare');
  if (relics.includes('merchantsSeal') && ![...chosen].some(rareOrBetter)) {
    const pool = ABILITIES.filter((a) => fits(a) && !chosen.has(a.id) && rareOrBetter(a.id));
    if (pool.length > 0) {
      const list = [...chosen];
      list[list.length - 1] = rng.pick(pool).id;
      chosen.clear();
      for (const id of list) chosen.add(id);
    }
  }
  let relic: ShopState['relic'] = keepRelic ?? null;
  if (keepRelic === undefined) {
    const unowned = RELICS.filter((r) => !relics.includes(r.id));
    relic = unowned.length > 0 && rng.chance(opts.relicChance ?? SHOP_RELIC_CHANCE) ? { id: rng.pick(unowned).id, sold: false } : null;
  }
  return {
    abilities: [...chosen].map((abilityId) => ({ abilityId, sold: false })),
    recruit: { type: rollRecruit(rng), sold: false },
    relic,
    freeReroll: true,
  };
}

function rollRecruit(rng: Rng): RecruitType {
  return rng.weighted(Object.entries(RECRUIT_WEIGHTS).map(([type, weight]) => ({ value: type as RecruitType, weight })));
}

function armyTypes(run: RunState): Set<PieceType> {
  const types = new Set<PieceType>([...run.army, ...run.pending].map((p) => p.type));
  if (run.battle) for (const p of piecesInBoardOrder(run.battle.state, 'white')) types.add(p.type);
  return types;
}

/** A random ability, rolled by the reward odds, that at least one army piece could learn now. */
function rollRewardAbility(run: RunState, rng: Rng, exclude: readonly AbilityId[]): AbilityId | null {
  const learnable = (id: AbilityId) => run.army.some((p) => loadoutProblem(p.type, p.abilities, id) === null);
  const pool = run.abilityPool.filter((id) => !exclude.includes(id) && learnable(id));
  if (pool.length === 0) return null;
  const rarities = RARITY_ORDER.filter((r) => pool.some((id) => getAbility(id).rarity === r));
  const rarity = rng.weighted(rarities.map((r) => ({ value: r, weight: REWARD_ABILITY_ODDS[r] })));
  return rng.pick(pool.filter((id) => getAbility(id).rarity === rarity));
}

function relicChoices(run: RunState, rng: Rng, count: number, fallbackGold: number): RewardOption[] {
  const unowned = RELICS.filter((r) => !run.relics.includes(r.id)).map((r) => r.id);
  const options: RewardOption[] = rng.shuffle(unowned).slice(0, count).map((id) => ({ kind: 'relic', id }));
  if (options.length < count) options.push({ kind: 'gold', amount: fallbackGold });
  return options;
}

/**
 * Rewards by node. Bosses and elites offer relics. A skirmish offers three choices: a free ability
 * (rolled with better odds than the shop), a recruit or a second ability, and gold or sometimes a
 * relic. With no shop between battles any more, these rewards carry the run between merchants.
 */
function rollRewards(run: RunState, rng: Rng, act: Act, kind: NodeKind): RewardOption[] {
  const gold = REWARD_GOLD[act];
  if (kind === 'boss') return relicChoices(run, rng, BOSS_RELIC_CHOICES, gold * 2);
  if (kind === 'elite') return relicChoices(run, rng, ELITE_RELIC_CHOICES, gold);
  const options: RewardOption[] = [];
  const taken: AbilityId[] = [];
  const addAbility = () => {
    const id = rollRewardAbility(run, rng, taken);
    if (!id) return false;
    taken.push(id);
    options.push({ kind: 'ability', abilityId: id });
    return true;
  };
  addAbility();
  if (run.army.length + run.pending.length < armyCap(run)) options.push({ kind: 'recruit', type: rollRecruit(rng) });
  else addAbility();
  const unowned = RELICS.filter((r) => !run.relics.includes(r.id));
  if (unowned.length > 0 && rng.chance(REWARD_RELIC_CHANCE)) options.push({ kind: 'relic', id: rng.pick(unowned).id });
  else options.push({ kind: 'gold', amount: gold });
  while (options.length < SKIRMISH_REWARD_CHOICES && addAbility());
  return options.slice(0, SKIRMISH_REWARD_CHOICES);
}

/** Gain a relic: run rules update at once; a board relic also joins the battle in progress. */
export function acquireRelic(run: RunState, id: RelicId): RunState {
  if (run.relics.includes(id)) return run;
  let next: RunState = { ...run, relics: [...run.relics, id] };
  if (id === 'warChest') next = { ...next, interestCap: Math.max(next.interestCap, WAR_CHEST_INTEREST_CAP) };
  const ability = RELIC_BY_ID[id].sideAbility;
  if (ability && next.phase === 'battle' && next.battle) {
    const state = next.battle.state;
    const sideAbilities = { ...state.sideAbilities, white: [...state.sideAbilities.white, ability] };
    next = { ...next, battle: { ...next.battle, state: { ...state, sideAbilities } } };
  }
  return next;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export interface NewRunOptions {
  seed: string;
  /** Unique run id (defaults to one derived from the seed). */
  id?: string;
  armyId?: ArmyId;
  /** Explicit army (overrides `armyId`; used by tests). */
  army?: readonly PieceType[];
  startingRelic?: RelicId | null;
  tier?: number;
  /** The shop pool (defaults to every ability). */
  abilityPool?: readonly AbilityId[];
}

/** The act map for an act and difficulty tier. */
function mapFor(act: Act, tier: number, rng: Rng): ActMap {
  return generateActMap(act, rng, { extraModifiers: DIFFICULTY_TIERS[tier]?.extraModifiers ?? 0, puzzles: true });
}

export function newRun(opts: NewRunOptions): RunState {
  const armyId: ArmyId = opts.armyId ?? 'standard';
  const types = opts.army ?? ARMY_BY_ID[armyId]?.pieces ?? DEFAULT_ARMY;
  const tier = Math.max(0, Math.min(DIFFICULTY_TIERS.length - 1, opts.tier ?? 0));
  const army = types.map((type, i) => ({ uid: i + 1, type, abilities: [] }));
  const rng = new Rng(seedRng(`run:${opts.seed}`));
  const map = mapFor(1, tier, rng);
  const base: RunState = {
    version: RUN_VERSION,
    seed: opts.seed,
    rng: rng.state,
    act: 1,
    map,
    attempt: 0,
    phase: 'map',
    gold: 0,
    army,
    pending: [],
    nextUid: army.length + 1,
    battle: null,
    shop: { abilities: [], recruit: null, relic: null, freeReroll: true },
    reward: null,
    rewardFrom: null,
    event: null,
    puzzle: null,
    puzzlesSeen: [],
    interestCap: INTEREST_CAP,
    lastBattle: null,
    stats: { battlesWon: 0, bossesBeaten: 0, enemiesCaptured: 0, piecesLost: 0, goldEarned: 0, movesPlayed: 0, puzzlesSolved: 0 },
    relics: [],
    abilitiesBought: 0,
    id: opts.id ?? `run:${opts.seed}`,
    tier,
    armyId,
    abilityPool: [...(opts.abilityPool ?? ABILITIES.map((a) => a.id))],
    startingRelic: opts.startingRelic ?? null,
    embers: null,
  };
  return opts.startingRelic ? acquireRelic(base, opts.startingRelic) : base;
}

/** Nodes the player can travel to now (empty unless on the map screen). */
export function travelOptions(run: RunState): MapNode[] {
  return run.phase === 'map' ? reachableNodes(run.map) : [];
}

/**
 * Travel to a node on the map and enter it: a battle starts, a merchant opens, a camp or a mystery
 * waits for a choice, a treasure offers its reward.
 */
export function travel(run: RunState, nodeId: string): RunResult {
  if (run.phase !== 'map') return fail('Finish what you are doing first');
  const node = reachableNodes(run.map).find((n) => n.id === nodeId);
  if (!node) return fail("You can't reach that from here");
  const moved: RunState = { ...run, map: { ...run.map, position: node.id, visited: [...run.map.visited, node.id] }, lastBattle: null };
  switch (node.kind) {
    case 'skirmish':
    case 'elite':
    case 'boss':
      return { ok: true, run: startBattle(moved, node), events: [] };
    case 'merchant': {
      const { value: shop, rng } = withRng(moved, (r) =>
        rollShop(new Set(moved.army.map((p) => p.type)), r, moved.relics, undefined, moved.abilityPool, { slots: MERCHANT_ABILITY_SLOTS, relicChance: MERCHANT_RELIC_CHANCE }),
      );
      return { ok: true, run: { ...moved, rng, phase: 'merchant', shop }, events: [] };
    }
    case 'camp':
      return { ok: true, run: { ...moved, phase: 'camp' }, events: [] };
    case 'mystery': {
      const { value: id, rng } = withRng(moved, (r) => r.pick(EVENTS).id);
      return { ok: true, run: { ...moved, rng, phase: 'event', event: { id, outcome: null } }, events: [] };
    }
    case 'treasure': {
      const { value: reward, rng } = withRng(moved, (r) => {
        const unowned = RELICS.filter((x) => !moved.relics.includes(x.id));
        const gold: RewardOption = { kind: 'gold', amount: TREASURE_GOLD[moved.act] };
        return unowned.length > 0 ? [{ kind: 'relic', id: r.pick(unowned).id } as RewardOption, gold] : [gold];
      });
      return { ok: true, run: { ...moved, rng, phase: 'reward', reward, rewardFrom: 'treasure' }, events: [] };
    }
    case 'puzzle': {
      const { value: id, rng } = withRng(moved, (r) => {
        const forAct = PUZZLES.filter((p) => p.act === moved.act);
        const fresh = forAct.filter((p) => !moved.puzzlesSeen.includes(p.id));
        return r.pick(fresh.length > 0 ? fresh : forAct).id;
      });
      return { ok: true, run: { ...moved, rng, phase: 'puzzle', puzzle: { id, tries: 0 }, puzzlesSeen: [...moved.puzzlesSeen, id] }, events: [] };
    }
  }
}

/** Start the battle for a map node and restock the in-battle shop. */
export function startBattle(run: RunState, node: MapNode | null = run.map.position ? (nodeById(run.map, run.map.position) ?? null) : null): RunState {
  const boss = node?.kind === 'boss';
  const elite = node?.kind === 'elite';
  const seed = `${run.seed}:a${run.act}:n${node?.id ?? 'x'}:t${run.attempt}`;
  const player = run.army.map((p) => ({ type: p.type, id: pieceIdFor(p.uid), abilities: resetForBattle(p.abilities) }));
  const modifiers = boss ? [] : [...(node?.modifiers ?? [])];
  const { value: shop, rng } = withRng(run, (r) => rollShop(new Set(run.army.map((p) => p.type)), r, run.relics, undefined, run.abilityPool));
  const generated = generateBattle({
    act: run.act,
    boss,
    seed,
    player,
    gold: run.gold,
    relics: run.relics,
    modifiers,
    extraEnemyPieces: (DIFFICULTY_TIERS[run.tier]?.extraEnemyPieces ?? 0) + (elite ? ELITE_EXTRA_PIECES : 0),
  });
  return {
    ...run,
    rng,
    phase: 'battle',
    battle: {
      state: generated.state,
      act: run.act,
      node: node?.id ?? null,
      boss,
      elite,
      seed,
      fairness: generated.fairness,
      startGold: run.gold,
      spent: 0,
      modifiers,
      bossId: boss ? BOSS_BY_ACT[run.act].id : null,
      lanternUsed: false,
    },
    shop,
    reward: null,
    rewardFrom: null,
  };
}

/** Store the battle's latest state (after each move), so the run can be saved and resumed mid-battle. */
export function updateBattle(run: RunState, state: GameState): RunState {
  if (!run.battle) return run;
  return { ...run, battle: { ...run.battle, state } };
}

/**
 * Close a finished battle. Win: survivors (and spawned pieces, then recruits) carry over, battle-win
 * gold and interest are paid, and the reward screen follows (or the run is won after the Act 3 boss).
 * Draw: interest is paid and the same battle is refought with a fresh layout after a visit to camp.
 * Loss: the run ends.
 */
export function finishBattle(run: RunState): RunResult {
  if (run.phase !== 'battle' || !run.battle) return fail('No battle in progress');
  const { state, boss, act, startGold, spent } = run.battle;
  const status = state.status;
  if (status.kind === 'ongoing') return fail('The battle is not over');

  const enemiesCaptured = state.graveyard.black.length;
  const piecesLost = state.graveyard.white.length;
  const goldFromBattle = state.gold.white;
  const outcome: BattleSummary['outcome'] = status.kind === 'draw' ? 'draw' : status.winner === 'white' ? 'win' : 'loss';
  const stats: RunStats = {
    ...run.stats,
    enemiesCaptured: run.stats.enemiesCaptured + enemiesCaptured,
    piecesLost: run.stats.piecesLost + piecesLost,
    movesPlayed: run.stats.movesPlayed + Math.ceil(state.ply / 2),
  };

  if (outcome === 'loss') {
    const lastBattle: BattleSummary = { outcome, act, boss, goldFromBattle, winGold: 0, bonusGold: 0, interest: 0, enemiesCaptured, piecesLost };
    const ended: RunState = { ...run, phase: 'lost', gold: goldFromBattle, lastBattle, stats, battle: null };
    return { ok: true, run: { ...ended, embers: embersFor(ended, false) }, events: [] };
  }

  // Survivors: original army pieces keep their uid (type may have changed by promotion); pieces that
  // appeared during the battle (Hydra pawns, revived pawns) join as new army pieces.
  const nextAct: Act = outcome === 'win' && boss && act < 3 ? ((act + 1) as Act) : act;
  const cap = ARMY_CAP[nextAct];
  let nextUid = run.nextUid;
  const originals: ArmyPiece[] = [];
  const spawned: ArmyPiece[] = [];
  for (const p of piecesInBoardOrder(state, 'white')) {
    if (p.id.startsWith(TEMPORARY_PIECE_PREFIX)) continue; // Second Rank's pawn is for one battle only
    const uid = uidOf(p.id);
    if (uid !== null && run.army.some((a) => a.uid === uid)) originals.push({ uid, type: p.type, abilities: p.abilities });
    else spawned.push({ uid: nextUid++, type: p.type, abilities: p.abilities });
  }
  originals.sort((a, b) => a.uid - b.uid);
  const army = [...originals, ...run.pending, ...spawned].slice(0, Math.max(cap, originals.length));

  const elite = run.battle.elite;
  const winGold = outcome === 'win' ? (boss ? BOSS_WIN_GOLD : BATTLE_WIN_GOLD) : 0;
  const bonusGold = outcome === 'win' && elite ? ELITE_BONUS_GOLD[act] : 0;
  const interest = Math.min(run.interestCap, Math.floor((goldFromBattle + winGold + bonusGold) / INTEREST_STEP));
  const gold = goldFromBattle + winGold + bonusGold + interest;
  const lastBattle: BattleSummary = { outcome, act, boss, goldFromBattle, winGold, bonusGold, interest, enemiesCaptured, piecesLost };
  stats.goldEarned += goldFromBattle - startGold + spent + winGold + bonusGold + interest;

  let next: RunState = { ...run, army, pending: [], nextUid, gold, battle: null, lastBattle, stats };
  if (outcome === 'draw') {
    // A drawn boss must be fought again (fresh layout); any other drawn node simply counts as passed.
    if (!boss) return { ok: true, run: { ...next, phase: 'map' }, events: [] };
    // Step back off the boss node so it can be entered again.
    const visited = next.map.visited.slice(0, -1);
    const position = visited[visited.length - 1] ?? null;
    return { ok: true, run: { ...next, phase: 'map', attempt: run.attempt + 1, map: { ...next.map, position, visited } }, events: [] };
  }

  next.stats = { ...next.stats, battlesWon: next.stats.battlesWon + 1, bossesBeaten: next.stats.bossesBeaten + (boss ? 1 : 0) };
  if (boss && act === 3) {
    const won: RunState = { ...next, phase: 'won' };
    return { ok: true, run: { ...won, embers: embersFor(won, true) }, events: [] };
  }
  const kind: NodeKind = boss ? 'boss' : elite ? 'elite' : 'skirmish';
  const { value: reward, rng } = withRng(next, (r) => rollRewards(next, r, act, kind));
  next = { ...next, rng, phase: 'reward', reward, rewardFrom: kind, attempt: 0 };
  if (boss) {
    // On to the next act: its map is drawn now, and shown once the boss reward is chosen.
    const r = new Rng(next.rng);
    next = { ...next, act: nextAct, map: mapFor(nextAct, next.tier, r), rng: r.state };
  }
  return { ok: true, run: next, events: [] };
}

/**
 * Take reward `index`. A free ability needs `target`: the army uid of the piece that learns it.
 * Afterwards the map is shown (the next act's map after a boss).
 */
export function chooseReward(run: RunState, index: number, target?: number): RunResult {
  if (run.phase !== 'reward' || !run.reward) return fail('No reward to choose');
  const option = run.reward[index];
  if (!option) return fail('No such reward');
  let next: RunState = { ...run, phase: 'map', reward: null, rewardFrom: null };
  if (option.kind === 'gold') {
    next = { ...next, gold: run.gold + option.amount, stats: { ...run.stats, goldEarned: run.stats.goldEarned + option.amount } };
  } else if (option.kind === 'relic') {
    next = acquireRelic(next, option.id);
  } else if (option.kind === 'ability') {
    const piece = run.army.find((p) => p.uid === target);
    if (!piece) return fail('Choose which piece learns it');
    const problem = loadoutProblem(piece.type, piece.abilities, option.abilityId);
    if (problem) return fail(problem);
    const { abilities } = withAbility(piece.abilities, option.abilityId);
    next = { ...next, army: run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities } : p)) };
  } else {
    if (run.army.length >= armyCap(run)) return fail('Your army is full');
    next = { ...next, army: [...run.army, { uid: run.nextUid, type: option.type, abilities: [] }], nextUid: run.nextUid + 1 };
  }
  return { ok: true, run: next, events: [] };
}

/** Pass on the reward and go back to the map. */
export function skipReward(run: RunState): RunResult {
  if (run.phase !== 'reward' || !run.reward) return fail('No reward to choose');
  return { ok: true, run: { ...run, phase: 'map', reward: null, rewardFrom: null }, events: [] };
}

/** Embers a finished run earns: battles, bosses, captures and victory, scaled by the tier. */
export function embersFor(run: Pick<RunState, 'stats' | 'tier'>, won: boolean): EmberBreakdown {
  const battles = run.stats.battlesWon * EMBERS.perBattleWon;
  const bosses = run.stats.bossesBeaten * EMBERS.perBossBeaten;
  const captures = Math.floor(run.stats.enemiesCaptured / EMBERS.capturesPerEmber);
  const victory = won ? EMBERS.forWinningTheRun : 0;
  const multiplier = DIFFICULTY_TIERS[run.tier]?.emberMultiplier ?? 1;
  const total = Math.max(EMBERS.minimum, Math.floor((battles + bosses + captures + victory) * multiplier));
  return { battles, bosses, captures, victory, multiplier, total };
}

// ---------------------------------------------------------------------------
// Merchant, camp and mystery nodes
// ---------------------------------------------------------------------------

/** Leave the merchant, skip the camp or give up on a puzzle, and go back to the map. */
export function leaveNode(run: RunState): RunResult {
  if (run.phase !== 'merchant' && run.phase !== 'camp' && run.phase !== 'puzzle') return fail('Nothing to leave');
  return { ok: true, run: { ...run, phase: 'map', puzzle: null }, events: [] };
}

/**
 * Solve the current puzzle with `line`, the player's moves in from-to form. The run replays the
 * line against the same defence to check it, then pays the puzzle's gold and offers a reward.
 */
export function solvePuzzle(run: RunState, line: readonly string[]): RunResult {
  if (run.phase !== 'puzzle' || !run.puzzle) return fail('No puzzle here');
  const def = PUZZLE_BY_ID[run.puzzle.id];
  if (!def) return fail('Unknown puzzle');
  if (!checkSolution(def, line)) return fail("That doesn't solve it");
  const gold = PUZZLE_GOLD[run.act];
  const stats = { ...run.stats, goldEarned: run.stats.goldEarned + gold, puzzlesSolved: run.stats.puzzlesSolved + 1 };
  const solved: RunState = { ...run, gold: run.gold + gold, stats, puzzle: null };
  const { value: reward, rng } = withRng(solved, (r) => rollRewards(solved, r, run.act, 'puzzle'));
  return { ok: true, run: { ...solved, rng, phase: 'reward', reward, rewardFrom: 'puzzle' }, events: [] };
}

/** A failed try at the current puzzle. After the last try the puzzle is lost and the map returns. */
export function failPuzzle(run: RunState): RunResult {
  if (run.phase !== 'puzzle' || !run.puzzle) return fail('No puzzle here');
  const tries = run.puzzle.tries + 1;
  if (tries >= PUZZLE_TRIES) return { ok: true, run: { ...run, phase: 'map', puzzle: null }, events: [] };
  return { ok: true, run: { ...run, puzzle: { ...run.puzzle, tries } }, events: [] };
}

export type CampChoice = { kind: 'recruit' } | { kind: 'drill'; uid: number } | { kind: 'train'; uid: number; type: (typeof CAMP_TRAIN_TYPES)[number] };

/** Why a camp choice is unavailable, or null. */
export function campProblem(run: RunState, choice: CampChoice): string | null {
  if (run.phase !== 'camp') return 'You are not at a camp';
  if (choice.kind === 'recruit') return run.army.length >= armyCap(run) ? 'Your army is full' : null;
  const piece = run.army.find((p) => p.uid === choice.uid);
  if (!piece) return 'Choose one of your pieces';
  if (choice.kind === 'train') return piece.type === 'pawn' ? null : 'Only a pawn can be trained';
  const options = run.abilityPool.filter((id) => getAbility(id).rarity === CAMP_DRILL_RARITY && loadoutProblem(piece.type, piece.abilities, id) === null);
  return options.length === 0 ? 'That piece has nothing left to learn here' : null;
}

/**
 * The camp's one choice: recruit a free pawn, drill a piece (it learns a random common ability it
 * can hold), or train a pawn into a knight or bishop (pawn-only abilities fall off, half refunded,
 * as with promotion).
 */
export function campAction(run: RunState, choice: CampChoice): RunResult {
  const problem = campProblem(run, choice);
  if (problem) return fail(problem);
  if (choice.kind === 'recruit') {
    return { ok: true, run: { ...run, phase: 'map', army: [...run.army, { uid: run.nextUid, type: 'pawn', abilities: [] }], nextUid: run.nextUid + 1 }, events: [] };
  }
  const piece = run.army.find((p) => p.uid === choice.uid)!;
  if (choice.kind === 'drill') {
    const options = run.abilityPool.filter((id) => getAbility(id).rarity === CAMP_DRILL_RARITY && loadoutProblem(piece.type, piece.abilities, id) === null);
    const { value: id, rng } = withRng(run, (r) => r.pick(options));
    const { abilities } = withAbility(piece.abilities, id);
    return { ok: true, run: { ...run, rng, phase: 'map', army: run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities } : p)) }, events: [] };
  }
  const kept = piece.abilities.filter((a) => getAbility(a.id).pieces.includes(choice.type));
  const refund = piece.abilities.filter((a) => !kept.includes(a)).reduce((sum, a) => sum + sellValue(a.id), 0);
  return {
    ok: true,
    run: { ...run, phase: 'map', gold: run.gold + refund, army: run.army.map((p) => (p.uid === piece.uid ? { ...p, type: choice.type, abilities: kept } : p)) },
    events: [],
  };
}

/** Make a choice in the current mystery event. The outcome is shown until finishEvent. */
export function chooseEvent(run: RunState, index: number): RunResult {
  if (run.phase !== 'event' || !run.event) return fail('No event here');
  if (run.event.outcome !== null) return fail('You already chose');
  const problem = eventChoiceProblem(run, run.event.id, index);
  if (problem) return fail(problem);
  const r = new Rng(run.rng);
  const { run: after, outcome } = applyEventChoice(run, run.event.id, index, r);
  return { ok: true, run: { ...after, rng: r.state, event: { id: run.event.id, outcome } }, events: [] };
}

export function finishEvent(run: RunState): RunResult {
  if (run.phase !== 'event' || !run.event || run.event.outcome === null) return fail('Choose first');
  return { ok: true, run: { ...run, phase: 'map', event: null }, events: [] };
}

// ---------------------------------------------------------------------------
// Shop actions
// ---------------------------------------------------------------------------

/**
 * Why buying is unavailable right now, or null. At a merchant the shop is free to use; during a
 * battle you can buy only on your own turn, not while in check (passing would leave the king en
 * prise) and not in the middle of a Royal Decree. Browsing is always allowed.
 */
export function buyBlocker(run: RunState): string | null {
  if (run.phase === 'merchant') return null;
  if (run.phase !== 'battle' || !run.battle) return 'The shop is closed';
  const s = run.battle.state;
  if (s.status.kind !== 'ongoing') return 'The battle is over';
  if (s.turn !== 'white') return 'Wait for your turn';
  if (isInCheck(s, 'white')) return "You can't shop while in check";
  if (s.decree?.side === 'white') return 'Finish your Royal Decree moves first';
  return null;
}

/** Spend gold mid-battle: the purchase ends the player's turn. */
function chargeInBattle(run: RunState, state: GameState, price: number, events: GameEvent[]): RunResult {
  const paid: GameState = { ...state, gold: { ...state.gold, white: state.gold.white - price } };
  const ended = endTurn(paid);
  if (!ended.ok) return fail(ended.reason);
  const battle = run.battle!;
  return { ok: true, run: { ...run, battle: { ...battle, state: ended.state, spent: battle.spent + price } }, events: [...events, ...ended.events] };
}

/** Buy shop slot `slot` for a piece: a battle piece id during a battle, an army uid in camp. */
export function buyAbility(run: RunState, slot: number, target: PieceId | number): RunResult {
  const blocker = buyBlocker(run);
  if (blocker) return fail(blocker);
  const offer = run.shop.abilities[slot];
  if (!offer || offer.sold) return fail('That item is sold out');
  const shop: ShopState = { ...run.shop, abilities: run.shop.abilities.map((o, i) => (i === slot ? { ...o, sold: true } : o)) };
  const gold = runGold(run);

  if (run.phase === 'battle') {
    const state = run.battle!.state;
    const pieceId = typeof target === 'number' ? pieceIdFor(target) : target;
    const piece = state.pieces[pieceId];
    if (!piece || piece.side !== 'white') return fail('Choose one of your pieces');
    const problem = loadoutProblem(piece.type, piece.abilities, offer.abilityId);
    if (problem) return fail(problem);
    const price = abilityCost(run, piece.abilities, offer.abilityId);
    if (gold < price) return fail(`You need ${price}g`);
    const granted = grantAbility(state, pieceId, offer.abilityId);
    if (!granted.ok) return fail(granted.reason);
    return chargeInBattle({ ...run, shop, abilitiesBought: run.abilitiesBought + 1 }, granted.state, price, granted.events);
  }

  const uid = typeof target === 'number' ? target : uidOf(target);
  const piece = run.army.find((p) => p.uid === uid);
  if (!piece) return fail('Choose one of your pieces');
  const problem = loadoutProblem(piece.type, piece.abilities, offer.abilityId);
  if (problem) return fail(problem);
  const price = abilityCost(run, piece.abilities, offer.abilityId);
  if (gold < price) return fail(`You need ${price}g`);
  const { abilities } = withAbility(piece.abilities, offer.abilityId);
  const army = run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities } : p));
  return { ok: true, run: { ...run, shop, army, gold: gold - price, abilitiesBought: run.abilitiesBought + 1 }, events: [] };
}

export function buyRecruit(run: RunState): RunResult {
  const blocker = buyBlocker(run);
  if (blocker) return fail(blocker);
  const offer = run.shop.recruit;
  if (!offer || offer.sold) return fail('That item is sold out');
  if (run.army.length + run.pending.length >= armyCap(run)) return fail(`Your army is full (${armyCap(run)} pieces this act)`);
  const price = RECRUIT_PRICES[offer.type];
  const gold = runGold(run);
  if (gold < price) return fail(`You need ${price}g`);
  const recruit: ArmyPiece = { uid: run.nextUid, type: offer.type, abilities: [] };
  const base: RunState = { ...run, shop: { ...run.shop, recruit: { ...offer, sold: true } }, nextUid: run.nextUid + 1 };
  if (run.phase === 'battle') return chargeInBattle({ ...base, pending: [...run.pending, recruit] }, run.battle!.state, price, []);
  return { ok: true, run: { ...base, army: [...run.army, recruit], gold: gold - price }, events: [] };
}

/** New stock. The first reroll each visit is free; browsing and rerolling never cost the turn. */
export function rerollShop(run: RunState): RunResult {
  if (run.phase !== 'battle' && run.phase !== 'merchant') return fail('The shop is closed');
  const cost = rerollCost(run);
  const gold = runGold(run);
  if (gold < cost) return fail(`Rerolling costs ${cost}g`);
  // A stocked relic stays: the relic roll happens once per visit.
  const slots = run.phase === 'merchant' ? MERCHANT_ABILITY_SLOTS : SHOP_ABILITY_SLOTS;
  const { value: shop, rng } = withRng(run, (r) => rollShop(armyTypes(run), r, run.relics, run.shop.relic, run.abilityPool, { slots }));
  const charged = setGold({ ...run, rng, shop: { ...shop, freeReroll: false } }, gold - cost);
  if (run.phase === 'battle' && charged.battle) charged.battle = { ...charged.battle, spent: charged.battle.spent + cost };
  return { ok: true, run: charged, events: [] };
}

/** What rerolling costs right now (free once per battle; Reroll Token makes later ones cheaper). */
export function rerollCost(run: RunState): number {
  if (run.shop.freeReroll) return 0;
  return run.relics.includes('rerollToken') ? REROLL_TOKEN_COST : REROLL_COST;
}

/** True if the next ability bought is free thanks to Fast Learner. */
export function nextAbilityFree(run: Pick<RunState, 'relics' | 'abilitiesBought'>): boolean {
  return run.relics.includes('fastLearner') && (run.abilitiesBought + 1) % FAST_LEARNER_EVERY === 0;
}

/** Price of an ability for a piece with these abilities, after Thrifty and Fast Learner. */
export function abilityCost(run: Pick<RunState, 'relics' | 'abilitiesBought'>, abilities: readonly AbilityInstance[], abilityId: AbilityId): number {
  return nextAbilityFree(run) ? 0 : loadoutPrice(abilities, abilityId);
}

/** Buy the shop's relic, if one is stocked. Mid-battle this ends the turn, like any purchase. */
export function buyRelic(run: RunState): RunResult {
  const blocker = buyBlocker(run);
  if (blocker) return fail(blocker);
  const offer = run.shop.relic;
  if (!offer || offer.sold) return fail('No relic for sale');
  if (run.relics.includes(offer.id)) return fail('You already have that relic');
  const gold = runGold(run);
  if (gold < SHOP_RELIC_PRICE) return fail(`You need ${SHOP_RELIC_PRICE}g`);
  const base = acquireRelic({ ...run, shop: { ...run.shop, relic: { ...offer, sold: true } } }, offer.id);
  if (run.phase === 'battle') return chargeInBattle(base, base.battle!.state, SHOP_RELIC_PRICE, []);
  return { ok: true, run: { ...base, gold: gold - SHOP_RELIC_PRICE }, events: [] };
}

/**
 * Fog Lantern: mark it used for this battle. The battle UI then asks the AI what it would play if
 * it were its turn now and shows that move. Only on your own turn.
 */
export function lightLantern(run: RunState): RunResult {
  if (!run.relics.includes('fogLantern')) return fail("You don't have the Fog Lantern");
  if (run.phase !== 'battle' || !run.battle) return fail('Only during a battle');
  if (run.battle.lanternUsed) return fail('Already used this battle');
  const s = run.battle.state;
  if (s.status.kind !== 'ongoing' || s.turn !== 'white') return fail('Use it on your turn');
  return { ok: true, run: { ...run, battle: { ...run.battle, lanternUsed: true } }, events: [] };
}

/** Sell an ability for half its price. Selling doesn't cost the turn. */
export function sellAbility(run: RunState, target: PieceId | number, abilityId: AbilityId): RunResult {
  if (run.phase === 'battle' && run.battle) {
    const pieceId = typeof target === 'number' ? pieceIdFor(target) : target;
    const piece = run.battle.state.pieces[pieceId];
    if (!piece || piece.side !== 'white') return fail('Choose one of your pieces');
    const res = removeAbility(run.battle.state, pieceId, abilityId, { refund: true });
    if (!res.ok) return fail(res.reason);
    return { ok: true, run: { ...run, battle: { ...run.battle, state: res.state } }, events: res.events };
  }
  if (run.phase !== 'merchant' && run.phase !== 'map') return fail('You can sell during a battle, on the map or at a merchant');
  const uid = typeof target === 'number' ? target : uidOf(target);
  const piece = run.army.find((p) => p.uid === uid);
  if (!piece || !piece.abilities.some((a) => a.id === abilityId)) return fail('The piece does not have that ability');
  const army = run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities: p.abilities.filter((a) => a.id !== abilityId) } : p));
  return { ok: true, run: { ...run, army, gold: run.gold + sellValue(abilityId) }, events: [] };
}

/** Price of a shop item for display (abilities show their base price; Thrifty applies at checkout). */
export function shopPrice(item: { abilityId: AbilityId } | { type: RecruitType }): number {
  return 'abilityId' in item ? getAbility(item.abilityId).price : RECRUIT_PRICES[item.type];
}

/** Light validation for loading a saved run. */
export function isRunState(value: unknown): value is RunState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<RunState>;
  return v.version === RUN_VERSION && typeof v.seed === 'string' && Array.isArray(v.army) && typeof v.phase === 'string';
}

/** A version 4 run (the act map, before puzzle nodes). */
type RunV4 = Omit<RunState, 'version' | 'puzzle' | 'puzzlesSeen' | 'phase' | 'stats'> & {
  version: 4;
  phase: Exclude<RunPhase, 'puzzle'>;
  stats: Omit<RunStats, 'puzzlesSolved'>;
};

/** A version 3 run (the linear "3 battles then the boss" acts, before the map). */
type RunV3 = Omit<RunV4, 'version' | 'map' | 'rewardFrom' | 'event' | 'battle' | 'phase' | 'lastBattle'> & {
  version: 3;
  battleIndex: number;
  phase: 'battle' | 'reward' | 'camp' | 'won' | 'lost';
  battle: (Omit<BattleRecord, 'node' | 'elite'> & { index: number }) | null;
  lastBattle: Omit<BattleSummary, 'bonusGold'> | null;
};

/**
 * Bring an older save up to date (or return null if it can't be read). Version 1 saves (Phase 5)
 * predate relics, modifiers and side-wide abilities; version 3 saves predate the act map: they get
 * a fresh map for their act, starting from floor 1 (a battle in progress finishes first). Version 4
 * saves predate puzzle nodes: their map simply has none until the next act.
 */
export function migrateRun(value: unknown): RunState | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown> & { version?: number };
  if (v.version === RUN_VERSION) return isRunState(v) ? v : null;
  if (v.version === 4 && typeof v.seed === 'string' && Array.isArray(v.army)) {
    const old = v as unknown as RunV4;
    const run: RunState = { ...old, version: RUN_VERSION, puzzle: null, puzzlesSeen: [], stats: { ...old.stats, puzzlesSolved: 0 } };
    return isRunState(run) ? run : null;
  }
  if (v.version === 3 && typeof v.seed === 'string' && Array.isArray(v.army)) {
    const old = v as unknown as RunV3;
    const { battleIndex: _index, ...rest } = old;
    const map = mapFor(old.act, old.tier ?? 0, new Rng(seedRng(`migrate:${old.seed}:${old.act}`)));
    const battle: BattleRecord | null = old.battle
      ? (() => {
          const { index: _i, ...b } = old.battle;
          return { ...b, node: null, elite: false };
        })()
      : null;
    const v4: RunV4 = {
      ...rest,
      version: 4,
      map,
      phase: old.phase === 'camp' ? 'map' : old.phase,
      battle,
      rewardFrom: old.phase === 'reward' ? (old.battle?.boss ? 'boss' : 'skirmish') : null,
      event: null,
      lastBattle: old.lastBattle ? { ...old.lastBattle, bonusGold: 0 } : null,
    };
    return migrateRun(v4);
  }
  if (v.version === 2 && typeof v.seed === 'string' && Array.isArray(v.army)) {
    const old = v as unknown as Omit<RunState, 'version' | 'id' | 'tier' | 'armyId' | 'abilityPool' | 'startingRelic' | 'embers'>;
    return migrateRun({
      ...old,
      version: 3,
      id: `legacy:${old.seed}`,
      tier: 0,
      armyId: 'standard',
      abilityPool: ABILITIES.map((a) => a.id),
      startingRelic: null,
      embers: null,
    });
  }
  if (v.version !== 1 || typeof v.seed !== 'string' || !Array.isArray(v.army)) return null;
  const old = v as unknown as Omit<RunState, 'version' | 'relics' | 'abilitiesBought'> & { shop: Omit<ShopState, 'relic'> };
  const battle = old.battle
    ? {
        ...old.battle,
        modifiers: [],
        bossId: old.battle.boss ? BOSS_BY_ACT[old.battle.act].id : null,
        lanternUsed: false,
        state: { ...old.battle.state, sideAbilities: old.battle.state.sideAbilities ?? { white: [], black: [] } },
      }
    : null;
  return migrateRun({ ...old, version: 2, relics: [], abilitiesBought: 0, shop: { ...old.shop, relic: null }, battle });
}
