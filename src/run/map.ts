import {
  ELITE_EXTRA_MODIFIERS,
  ELITE_FIRST_FLOOR,
  FLOORS_PER_ACT,
  MAP_LANES,
  MAP_PATHS,
  MAX_TREASURES,
  MIN_BATTLES_PER_ROUTE,
  MODIFIERS,
  MODIFIERS_PER_BATTLE,
  NODE_WEIGHTS,
  type Act,
  type ModifierId,
  type NodeKind,
} from '../content';
import type { Rng } from '../engine';

/**
 * The act map: floors 1..FLOORS_PER_ACT of nodes in up to MAP_LANES lanes, then the boss. Built as
 * the union of a few random upward walks (like Slay the Spire), so every node lies on a route and
 * no two paths cross. Plain data, generated from the run's RNG.
 */

export interface MapNode {
  id: string;
  /** 1..FLOORS_PER_ACT; the boss is on FLOORS_PER_ACT + 1. */
  floor: number;
  /** 0..MAP_LANES-1 (the boss sits in the middle, which may be fractional). */
  lane: number;
  kind: NodeKind;
  /** Ids of the nodes this one leads to. */
  next: string[];
  /** Enemy modifiers for battle nodes, rolled with the map so the map can show them. */
  modifiers: ModifierId[];
}

export interface ActMap {
  act: Act;
  nodes: MapNode[];
  /** The node the player is on (its encounter may still be in progress), or null before floor 1. */
  position: string | null;
  /** Nodes entered so far, in order. */
  visited: string[];
}

export const BOSS_NODE_ID = 'boss';

export interface MapOptions {
  /** Extra modifiers per battle from the difficulty tier. */
  extraModifiers?: number;
  /** Place puzzle nodes (needs puzzle content). */
  puzzles?: boolean;
}

const cellId = (floor: number, lane: number) => `${floor}-${lane}`;

/** Does a step a→b cross an existing step c→d between the same two floors? */
const crosses = (a: number, b: number, c: number, d: number) => (a < c && b > d) || (a > c && b < d);

export function isBattleNode(kind: NodeKind): boolean {
  return kind === 'skirmish' || kind === 'elite' || kind === 'boss';
}

export function generateActMap(act: Act, rng: Rng, options: MapOptions = {}): ActMap {
  // 1. Shape: random upward walks, each step moving at most one lane and never crossing another.
  const cells = new Set<string>();
  const steps: { floor: number; from: number; to: number }[] = [];
  const startLanes = rng.shuffle(Array.from({ length: MAP_LANES }, (_, i) => i));
  for (let p = 0; p < MAP_PATHS; p++) {
    // The first two walks start in different lanes, so floor 1 always offers a choice.
    let lane = p < 2 ? startLanes[p]! : rng.int(0, MAP_LANES - 1);
    for (let floor = 1; floor <= FLOORS_PER_ACT; floor++) {
      cells.add(cellId(floor, lane));
      if (floor === FLOORS_PER_ACT) break;
      const options = rng.shuffle([lane - 1, lane, lane + 1].filter((l) => l >= 0 && l < MAP_LANES));
      const here = steps.filter((s) => s.floor === floor);
      const next = options.find((to) => !here.some((s) => crosses(lane, to, s.from, s.to))) ?? lane;
      if (!here.some((s) => s.from === lane && s.to === next)) steps.push({ floor, from: lane, to: next });
      lane = next;
    }
  }
  const nodes: MapNode[] = [...cells]
    .map((id) => {
      const [floor, lane] = id.split('-').map(Number) as [number, number];
      return { id, floor, lane, kind: 'skirmish' as NodeKind, next: [] as string[], modifiers: [] as ModifierId[] };
    })
    .sort((a, b) => a.floor - b.floor || a.lane - b.lane);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const s of steps) byId.get(cellId(s.floor, s.from))!.next.push(cellId(s.floor + 1, s.to));
  for (const n of nodes) n.next.sort();
  const boss: MapNode = { id: BOSS_NODE_ID, floor: FLOORS_PER_ACT + 1, lane: (MAP_LANES - 1) / 2, kind: 'boss', next: [], modifiers: [] };
  for (const n of nodes) if (n.floor === FLOORS_PER_ACT) n.next = [BOSS_NODE_ID];
  const parents = (id: string) => nodes.filter((n) => n.next.includes(id));

  // 2. Kinds, under the placement rules; re-rolled until every route has enough battles.
  const assign = () => {
    let treasures = 0;
    for (const n of nodes) {
      if (n.floor === 1) {
        n.kind = 'skirmish';
        continue;
      }
      const afterMerchant = parents(n.id).some((p) => p.kind === 'merchant');
      if (n.floor === FLOORS_PER_ACT) {
        // A rest stop before the boss: a camp or a merchant (never two merchants in a row).
        n.kind = !afterMerchant && rng.chance(0.4) ? 'merchant' : 'camp';
        continue;
      }
      const weights = (Object.entries(NODE_WEIGHTS) as [Exclude<NodeKind, 'boss'>, number][])
        .filter(([kind, w]) => {
          if (w <= 0) return false;
          if (kind === 'elite' && n.floor < ELITE_FIRST_FLOOR) return false;
          if (kind === 'puzzle' && !options.puzzles) return false;
          if (kind === 'treasure' && treasures >= MAX_TREASURES) return false;
          if (kind === 'merchant' && afterMerchant) return false;
          return true;
        })
        .map(([value, weight]) => ({ value, weight }));
      n.kind = rng.weighted(weights);
      if (n.kind === 'treasure') treasures++;
    }
  };
  let ok = false;
  for (let tries = 0; tries < 40 && !ok; tries++) {
    assign();
    ok = routes({ act, nodes: [...nodes, boss], position: null, visited: [] }).every((r) => battlesOn(r, [...nodes, boss]) >= MIN_BATTLES_PER_ROUTE + 1);
  }
  if (!ok) {
    // Very unlikely: make every middle node a skirmish rather than ship a thin route.
    for (const n of nodes) if (n.floor > 1 && n.floor < FLOORS_PER_ACT && !isBattleNode(n.kind)) n.kind = 'skirmish';
  }

  // 3. Modifiers for battle nodes (Acts 2–3, plus elites and difficulty tiers).
  for (const n of nodes) {
    if (!isBattleNode(n.kind)) continue;
    const count = MODIFIERS_PER_BATTLE[act] + (options.extraModifiers ?? 0) + (n.kind === 'elite' ? ELITE_EXTRA_MODIFIERS : 0);
    n.modifiers = rng.shuffle(MODIFIERS.map((m) => m.id)).slice(0, Math.min(count, MODIFIERS.length));
  }
  return { act, nodes: [...nodes, boss], position: null, visited: [] };
}

export function nodeById(map: ActMap, id: string): MapNode | undefined {
  return map.nodes.find((n) => n.id === id);
}

/** Nodes the player may travel to next. */
export function reachableNodes(map: ActMap): MapNode[] {
  if (map.position === null) return map.nodes.filter((n) => n.floor === 1);
  const here = nodeById(map, map.position);
  return (here?.next ?? []).map((id) => nodeById(map, id)).filter((n): n is MapNode => !!n);
}

/** Every route from floor 1 to the boss, as lists of node ids. */
export function routes(map: ActMap): string[][] {
  const out: string[][] = [];
  const walk = (id: string, path: string[]) => {
    const n = nodeById(map, id);
    if (!n) return;
    const next = [...path, id];
    if (n.next.length === 0) out.push(next);
    for (const c of n.next) walk(c, next);
  };
  for (const start of map.nodes.filter((n) => n.floor === 1)) walk(start.id, []);
  return out;
}

function battlesOn(route: string[], nodes: MapNode[]): number {
  return route.filter((id) => {
    const n = nodes.find((m) => m.id === id);
    return n ? isBattleNode(n.kind) : false;
  }).length;
}
