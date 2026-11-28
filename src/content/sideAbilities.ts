import {
  distance,
  fileOf,
  forward,
  inBounds,
  isPassable,
  leapMoves,
  MOVEMENT,
  pieceAt,
  rankOf,
  slideMoves,
  toSquare,
  type AbilityDef,
  type AbilityHooks,
  type AbilityLimit,
  type Effects,
  type InterceptContext,
  type PieceType,
  type ProposedMove,
  type Square,
} from '../engine';

/**
 * Side-wide abilities: the engine-facing half of relics, enemy modifiers and boss powers. They sit
 * in GameState.sideAbilities and apply to every piece of that side whose type is listed in
 * `pieces` (an empty list means the ability only has turn-start effects). They are never sold in
 * the shop: these are not part of ABILITIES.
 */

const ANY: readonly PieceType[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const DIAGONAL = MOVEMENT.bishop.slides;
const KNIGHT = MOVEMENT.knight.leaps;
const QUEEN = MOVEMENT.queen.slides;

function side(id: string, name: string, pieces: readonly PieceType[], description: string, hooks: AbilityHooks, limit?: AbilityLimit): AbilityDef {
  const def: AbilityDef = { id, name, rarity: 'legendary', price: 0, pieces, description, hooks };
  if (limit) def.limit = limit;
  return def;
}

/** Knock a pawn one square back toward its own side instead of letting it be captured. */
function knockBack(id: string) {
  return ({ fx, victim, attackerId }: InterceptContext): boolean => {
    const x = fileOf(fx, victim.square);
    const y = rankOf(fx, victim.square) - forward(victim.side);
    if (!inBounds(fx, x, y)) return false;
    const back = toSquare(fx.width, x, y);
    if (!fx.isFree(back)) return false;
    fx.trigger(victim.id, id);
    fx.push(victim.id, back, attackerId, id);
    return true;
  };
}

/** The outer ring closes; pieces standing on it are pushed to the nearest free inner square (destroyed if none). */
function shrink(fx: Effects): void {
  const { width: w, height: h } = fx;
  const onRing = (sq: Square) => {
    const x = fileOf(fx, sq);
    const y = rankOf(fx, sq);
    return x === 0 || y === 0 || x === w - 1 || y === h - 1;
  };
  const ring: Square[] = [];
  for (let sq = 0; sq < w * h; sq++) if (onRing(sq)) ring.push(sq);
  for (const side of ['white', 'black'] as const) {
    for (const p of fx.piecesOf(side)) {
      if (!onRing(p.square)) continue;
      const x = fileOf(fx, p.square);
      const y = rankOf(fx, p.square);
      const dx = x === 0 ? 1 : x === w - 1 ? -1 : 0;
      const dy = y === 0 ? 1 : y === h - 1 ? -1 : 0;
      const inward = toSquare(w, x + dx, y + dy);
      // Inward if that square is free and safe; otherwise the nearest free inner square, avoiding hazards when possible.
      const safe = (sq: Square) => !onRing(sq) && fx.isFree(sq) && fx.terrainAt(sq) !== 'hazard';
      let dest: Square | null = safe(inward) ? inward : null;
      for (const allowHazard of [false, true]) {
        if (dest !== null) break;
        let best = Infinity;
        for (let sq = 0; sq < w * h; sq++) {
          if (onRing(sq) || !fx.isFree(sq) || (!allowHazard && fx.terrainAt(sq) === 'hazard')) continue;
          const d = distance(fx, sq, p.square);
          if (d < best) {
            best = d;
            dest = sq;
          }
        }
      }
      if (dest === null) fx.destroy(p.id, 'mod.shrinkingBoard', null);
      else fx.push(p.id, dest, p.id, 'mod.shrinkingBoard');
    }
  }
  fx.setTerrain(ring, 'blocked', 'mod.shrinkingBoard');
}

/** Free squares on a side's back rank, then its second rank. */
function homeSquares(fx: Effects, side: 'white' | 'black'): Square[] {
  const ranks = side === 'white' ? [0, 1] : [fx.height - 1, fx.height - 2];
  for (const y of ranks) {
    const free: Square[] = [];
    for (let x = 0; x < fx.width; x++) {
      const sq = toSquare(fx.width, x, y);
      if (fx.isFree(sq) && fx.terrainAt(sq) !== 'hazard') free.push(sq);
    }
    if (free.length > 0) return free;
  }
  return [];
}

export const SIDE_ABILITIES: readonly AbilityDef[] = [
  // ---------------------------------------------------------------- relics
  side('relic.bishopsMitre', "Bishop's Mitre", ['bishop'], 'Your bishops can pass through one friendly piece per move.', {
    extraMoves: ({ state, piece }) => {
      const out: ProposedMove[] = [];
      for (const [dx, dy] of DIAGONAL) {
        let x = fileOf(state, piece.square) + dx;
        let y = rankOf(state, piece.square) + dy;
        let passed = false;
        while (inBounds(state, x, y)) {
          const sq = toSquare(state.width, x, y);
          if (!isPassable(state, sq)) break;
          const occupant = pieceAt(state, sq);
          if (occupant) {
            if (occupant.side !== piece.side) {
              if (passed) out.push({ to: sq, capture: sq });
              break;
            }
            if (passed) break;
            passed = true;
          } else if (passed) {
            out.push({ to: sq, capture: null });
          }
          x += dx;
          y += dy;
        }
      }
      return out;
    },
  }),

  side(
    'relic.ironPawns',
    'Iron Pawns',
    ['pawn'],
    'Your pawns survive their first capture each battle, knocked back 1 square instead.',
    { interceptCapture: knockBack('relic.ironPawns') },
    { kind: 'oncePerBattle' },
  ),

  side('relic.cavalryCharter', 'Cavalry Charter', ['knight'], 'Knights earn +1g per capture.', {
    captureGold: ({ holder, attacker }) => (holder.id === attacker.id ? { bonus: 1 } : null),
  }),

  side('relic.bloodPrice', 'Blood Price', ANY, 'Captures earn +1g, but losing a piece costs 2g.', {
    captureGold: ({ holder, attacker }) => (holder.id === attacker.id ? { bonus: 1 } : null),
    onCaptured: ({ fx, victim, square }) => fx.loseGold(victim.side, 2, square, ['relic.bloodPrice']),
  }),

  side('relic.crownJewel', 'Crown Jewel', ['king'], 'Your king can also capture like a knight.', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, KNIGHT, 'captureOnly'),
  }),

  side('relic.lastStand', 'Last Stand', ['king'], 'When your king is your only piece left, it moves like a queen.', {
    extraMoves: ({ state, piece }) => {
      const alone = Object.values(state.pieces).every((p) => p.side !== piece.side || p.id === piece.id);
      return alone ? slideMoves(state, piece, QUEEN) : [];
    },
  }),

  // ---------------------------------------------------------------- enemy modifiers
  side(
    'mod.armoured',
    'Armoured',
    ['pawn'],
    'Enemy pawns take two captures to remove (the first knocks them back 1 square).',
    { interceptCapture: knockBack('mod.armoured') },
    { kind: 'oncePerBattle' },
  ),

  side('mod.taxman', 'Taxman', ANY, 'You earn 50% less capture gold this battle.', {
    captureGold: () => ({ multiplier: 0.5, stackKey: 'taxman' }),
  }),

  side('mod.reinforcements', 'Reinforcements', [], 'A new enemy pawn spawns on their back rank every 5 turns.', {
    onTurnStart: (fx, { side, turn }) => {
      if (turn % 5 !== 0) return;
      const free = homeSquares(fx, side).filter((sq) => rankOf(fx, sq) === (side === 'white' ? 0 : fx.height - 1));
      if (free.length === 0) return;
      fx.spawn('pawn', side, fx.rng.pick(free), 'mod.reinforcements', { hasMoved: false });
    },
  }),

  side('mod.shrinkingBoard', 'Shrinking Board', [], 'The outer ring becomes impassable after turn 10; pieces on it are pushed inward.', {
    onTurnStart: (fx, { turn }) => {
      if (turn === 11) shrink(fx);
    },
  }),

  // ---------------------------------------------------------------- boss powers
  side('boss.necromancer', 'The Necromancer', [], 'Revives one captured piece every 4 turns.', {
    onTurnStart: (fx, { side, turn }) => {
      if (turn % 4 !== 0) return;
      const free = homeSquares(fx, side);
      if (free.length === 0) return;
      const entry = fx.takeFromGraveyard(side, (e) => e.type !== 'king');
      if (!entry) return;
      fx.trigger(fx.piecesOf(side).find((p) => p.type === 'king')?.id ?? '', 'boss.necromancer');
      fx.spawn(entry.type, side, fx.rng.pick(free), 'boss.necromancer', { hasMoved: entry.type !== 'pawn' });
    },
  }),
];

export const SIDE_ABILITY_BY_ID: Readonly<Record<string, AbilityDef>> = Object.fromEntries(SIDE_ABILITIES.map((a) => [a.id, a]));
