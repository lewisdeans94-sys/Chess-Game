import {
  ABILITIES,
  ARMY_CAP,
  BATTLE_WIN_GOLD,
  BATTLES_PER_ACT,
  BOSS_WIN_GOLD,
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
  type Act,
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
import { generateBattle, type FairnessTier } from './battle';

/**
 * The run: three acts of battles, each ending in a boss. Surviving pieces, their abilities and gold
 * carry from battle to battle. Everything here is pure: each function takes a RunState and returns
 * a new one (or a reason it can't), so the whole run is plain JSON that can be saved after every
 * move and resumed exactly.
 */

export const RUN_VERSION = 1;

export type RecruitType = Exclude<PieceType, 'king'>;

export interface ArmyPiece {
  uid: number;
  type: PieceType;
  abilities: AbilityInstance[];
}

export interface ShopState {
  abilities: { abilityId: AbilityId; sold: boolean }[];
  recruit: { type: RecruitType; sold: boolean } | null;
  /** The first reroll each battle is free. */
  freeReroll: boolean;
}

export type RewardOption = { kind: 'gold'; amount: number } | { kind: 'recruit'; type: RecruitType };

export interface BattleRecord {
  state: GameState;
  act: Act;
  /** 0-based; equals BATTLES_PER_ACT for the boss. */
  index: number;
  boss: boolean;
  seed: string;
  fairness: FairnessTier;
  startGold: number;
  /** Gold spent in the shop during this battle (for stats). */
  spent: number;
}

export interface BattleSummary {
  outcome: 'win' | 'draw' | 'loss';
  act: Act;
  boss: boolean;
  goldFromBattle: number;
  winGold: number;
  interest: number;
  enemiesCaptured: number;
  piecesLost: number;
}

export interface RunStats {
  battlesWon: number;
  bossesBeaten: number;
  enemiesCaptured: number;
  piecesLost: number;
  goldEarned: number;
  movesPlayed: number;
}

export type RunPhase = 'battle' | 'reward' | 'camp' | 'won' | 'lost';

export interface RunState {
  version: typeof RUN_VERSION;
  seed: string;
  rng: RngState;
  act: Act;
  /** Battle within the act: 0..BATTLES_PER_ACT-1, then BATTLES_PER_ACT is the boss. */
  battleIndex: number;
  /** Increments when a drawn battle is refought, so the rematch gets a fresh layout. */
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
  interestCap: number;
  lastBattle: BattleSummary | null;
  stats: RunStats;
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

export function isBossBattle(run: Pick<RunState, 'battleIndex'>): boolean {
  return run.battleIndex === BATTLES_PER_ACT;
}

export function stageLabel(run: Pick<RunState, 'act' | 'battleIndex'>): string {
  return isBossBattle(run) ? `Act ${run.act} · Boss` : `Act ${run.act} · Battle ${run.battleIndex + 1} of ${BATTLES_PER_ACT}`;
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

export function rollShop(armyTypes: ReadonlySet<PieceType>, rng: Rng): ShopState {
  const fits = (a: (typeof ABILITIES)[number]) => a.pieces.some((t) => armyTypes.has(t));
  const chosen = new Set<AbilityId>();
  const rarityWeights = RARITY_ORDER.map((r) => ({ value: r, weight: RARITIES[r].shopOdds }));
  for (let i = 0; i < SHOP_ABILITY_SLOTS; i++) {
    const rarity = rng.weighted(rarityWeights);
    let pool = ABILITIES.filter((a) => a.rarity === rarity && fits(a) && !chosen.has(a.id));
    if (pool.length === 0) pool = ABILITIES.filter((a) => fits(a) && !chosen.has(a.id));
    if (pool.length === 0) break;
    chosen.add(rng.pick(pool).id);
  }
  return {
    abilities: [...chosen].map((abilityId) => ({ abilityId, sold: false })),
    recruit: { type: rollRecruit(rng), sold: false },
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

function rollRewards(run: RunState, rng: Rng, act: Act, boss: boolean): RewardOption[] {
  const options: RewardOption[] = [{ kind: 'gold', amount: REWARD_GOLD[act] * (boss ? 2 : 1) }];
  if (run.army.length + run.pending.length < armyCap(run)) options.push({ kind: 'recruit', type: rollRecruit(rng) });
  return options;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export function newRun(opts: { seed: string; army?: readonly PieceType[] }): RunState {
  const types = opts.army ?? DEFAULT_ARMY;
  const army = types.map((type, i) => ({ uid: i + 1, type, abilities: [] }));
  const base: RunState = {
    version: RUN_VERSION,
    seed: opts.seed,
    rng: seedRng(`run:${opts.seed}`),
    act: 1,
    battleIndex: 0,
    attempt: 0,
    phase: 'camp',
    gold: 0,
    army,
    pending: [],
    nextUid: army.length + 1,
    battle: null,
    shop: { abilities: [], recruit: null, freeReroll: true },
    reward: null,
    interestCap: INTEREST_CAP,
    lastBattle: null,
    stats: { battlesWon: 0, bossesBeaten: 0, enemiesCaptured: 0, piecesLost: 0, goldEarned: 0, movesPlayed: 0 },
  };
  return startBattle(base);
}

/** Generate the next battle from the current act/index and army, and restock the shop. */
export function startBattle(run: RunState): RunState {
  const boss = isBossBattle(run);
  const seed = `${run.seed}:a${run.act}:b${run.battleIndex}:t${run.attempt}`;
  const player = run.army.map((p) => ({ type: p.type, id: pieceIdFor(p.uid), abilities: resetForBattle(p.abilities) }));
  const generated = generateBattle({ act: run.act, boss, seed, player, gold: run.gold });
  const { value: shop, rng } = withRng(run, (r) => rollShop(new Set(run.army.map((p) => p.type)), r));
  return {
    ...run,
    rng,
    phase: 'battle',
    battle: { state: generated.state, act: run.act, index: run.battleIndex, boss, seed, fairness: generated.fairness, startGold: run.gold, spent: 0 },
    shop,
    reward: null,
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
    const lastBattle: BattleSummary = { outcome, act, boss, goldFromBattle, winGold: 0, interest: 0, enemiesCaptured, piecesLost };
    return { ok: true, run: { ...run, phase: 'lost', gold: goldFromBattle, lastBattle, stats, battle: null }, events: [] };
  }

  // Survivors: original army pieces keep their uid (type may have changed by promotion); pieces that
  // appeared during the battle (Hydra pawns, revived pawns) join as new army pieces.
  const nextAct: Act = outcome === 'win' && boss && act < 3 ? ((act + 1) as Act) : act;
  const cap = ARMY_CAP[nextAct];
  let nextUid = run.nextUid;
  const originals: ArmyPiece[] = [];
  const spawned: ArmyPiece[] = [];
  for (const p of piecesInBoardOrder(state, 'white')) {
    const uid = uidOf(p.id);
    if (uid !== null && run.army.some((a) => a.uid === uid)) originals.push({ uid, type: p.type, abilities: p.abilities });
    else spawned.push({ uid: nextUid++, type: p.type, abilities: p.abilities });
  }
  originals.sort((a, b) => a.uid - b.uid);
  const army = [...originals, ...run.pending, ...spawned].slice(0, Math.max(cap, originals.length));

  const winGold = outcome === 'win' ? (boss ? BOSS_WIN_GOLD : BATTLE_WIN_GOLD) : 0;
  const interest = Math.min(run.interestCap, Math.floor((goldFromBattle + winGold) / INTEREST_STEP));
  const gold = goldFromBattle + winGold + interest;
  const lastBattle: BattleSummary = { outcome, act, boss, goldFromBattle, winGold, interest, enemiesCaptured, piecesLost };
  stats.goldEarned += goldFromBattle - startGold + spent + winGold + interest;

  let next: RunState = { ...run, army, pending: [], nextUid, gold, battle: null, lastBattle, stats };
  if (outcome === 'draw') return { ok: true, run: { ...next, phase: 'camp', attempt: run.attempt + 1 }, events: [] };

  next.stats = { ...next.stats, battlesWon: next.stats.battlesWon + 1, bossesBeaten: next.stats.bossesBeaten + (boss ? 1 : 0) };
  if (boss && act === 3) return { ok: true, run: { ...next, phase: 'won' }, events: [] };
  next = boss ? { ...next, act: nextAct, battleIndex: 0, attempt: 0 } : { ...next, battleIndex: run.battleIndex + 1, attempt: 0 };
  const { value: reward, rng } = withRng(next, (r) => rollRewards(next, r, act, boss));
  return { ok: true, run: { ...next, rng, phase: 'reward', reward }, events: [] };
}

export function chooseReward(run: RunState, index: number): RunResult {
  if (run.phase !== 'reward' || !run.reward) return fail('No reward to choose');
  const option = run.reward[index];
  if (!option) return fail('No such reward');
  let next: RunState = { ...run, phase: 'camp', reward: null };
  if (option.kind === 'gold') {
    next = { ...next, gold: run.gold + option.amount, stats: { ...run.stats, goldEarned: run.stats.goldEarned + option.amount } };
  } else {
    if (run.army.length >= armyCap(run)) return fail('Your army is full');
    next = { ...next, army: [...run.army, { uid: run.nextUid, type: option.type, abilities: [] }], nextUid: run.nextUid + 1 };
  }
  return { ok: true, run: next, events: [] };
}

/** Leave camp for the next battle. */
export function continueRun(run: RunState): RunResult {
  if (run.phase !== 'camp') return fail('Not in camp');
  return { ok: true, run: startBattle(run), events: [] };
}

// ---------------------------------------------------------------------------
// Shop actions
// ---------------------------------------------------------------------------

/**
 * Why buying is unavailable right now, or null. Between battles the shop is free to use; during a
 * battle you can buy only on your own turn, not while in check (passing would leave the king en
 * prise) and not in the middle of a Royal Decree. Browsing is always allowed.
 */
export function buyBlocker(run: RunState): string | null {
  if (run.phase === 'camp') return null;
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
    const price = loadoutPrice(piece.abilities, offer.abilityId);
    if (gold < price) return fail(`You need ${price}g`);
    const granted = grantAbility(state, pieceId, offer.abilityId);
    if (!granted.ok) return fail(granted.reason);
    const res = chargeInBattle({ ...run, shop }, granted.state, price, granted.events);
    return res;
  }

  const uid = typeof target === 'number' ? target : uidOf(target);
  const piece = run.army.find((p) => p.uid === uid);
  if (!piece) return fail('Choose one of your pieces');
  const problem = loadoutProblem(piece.type, piece.abilities, offer.abilityId);
  if (problem) return fail(problem);
  const price = loadoutPrice(piece.abilities, offer.abilityId);
  if (gold < price) return fail(`You need ${price}g`);
  const { abilities } = withAbility(piece.abilities, offer.abilityId);
  const army = run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities } : p));
  return { ok: true, run: { ...run, shop, army, gold: gold - price }, events: [] };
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

/** New stock. The first reroll each battle is free; browsing and rerolling never cost the turn. */
export function rerollShop(run: RunState): RunResult {
  if (run.phase !== 'battle' && run.phase !== 'camp') return fail('The shop is closed');
  const cost = run.shop.freeReroll ? 0 : REROLL_COST;
  const gold = runGold(run);
  if (gold < cost) return fail(`Rerolling costs ${cost}g`);
  const { value: shop, rng } = withRng(run, (r) => rollShop(armyTypes(run), r));
  const charged = setGold({ ...run, rng, shop: { ...shop, freeReroll: false } }, gold - cost);
  if (run.phase === 'battle' && charged.battle) charged.battle = { ...charged.battle, spent: charged.battle.spent + cost };
  return { ok: true, run: charged, events: [] };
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
  if (run.phase !== 'camp') return fail('You can only sell in camp or during a battle');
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
