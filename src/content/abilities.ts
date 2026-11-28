import {
  distance,
  fileOf,
  firstPieceInDirection,
  forward,
  inBounds,
  isOwnHalf,
  isPassable,
  isSafeSquare,
  leapMoves,
  MOVEMENT,
  neighbours,
  pieceAt,
  rankOf,
  slideMoves,
  strandsPawn,
  toSquare,
  type AbilityDef,
  type AbilityHooks,
  type AbilityLimit,
  type PieceType,
  type ProposedMove,
  type Rarity,
  type Square,
} from '../engine';
import { RARITIES } from './rarities';

/**
 * The 36 abilities from the design doc, as data plus hooks. Interpretations of ambiguous
 * wording are recorded in docs/DECISIONS.md (Phase 2 section).
 */

const ANY: readonly PieceType[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const NON_KING: readonly PieceType[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const KING_DIRS = [...ORTHOGONAL, ...DIAGONAL] as const;
const KNIGHT = MOVEMENT.knight.leaps;
const LONG_KNIGHT = [
  [3, 1],
  [3, -1],
  [-3, 1],
  [-3, -1],
  [1, 3],
  [1, -3],
  [-1, 3],
  [-1, -3],
] as const;

const ONCE_PER_BATTLE: AbilityLimit = { kind: 'oncePerBattle' };

function ability(
  id: string,
  name: string,
  rarity: Rarity,
  pieces: readonly PieceType[],
  description: string,
  hooks: AbilityHooks,
  limit?: AbilityLimit,
): AbilityDef {
  const def: AbilityDef = { id, name, rarity, price: RARITIES[rarity].price, pieces, description, hooks };
  if (limit) def.limit = limit;
  return def;
}

/** Square offset by (dx, dy), or null if off the board. */
function offset(state: { width: number; height: number }, sq: Square, dx: number, dy: number): Square | null {
  const x = fileOf(state, sq) + dx;
  const y = rankOf(state, sq) + dy;
  return inBounds(state, x, y) ? toSquare(state.width, x, y) : null;
}

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

const COMMON: AbilityDef[] = [
  ability('bloodthirsty', 'Bloodthirsty', 'common', ['pawn'], 'Can also capture sideways (1 square left or right).', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, [[1, 0], [-1, 0]], 'captureOnly'),
  }),

  ability('promotionFastTrack', 'Promotion Fast-track', 'common', ['pawn'], 'Promotes one rank earlier.', {
    pawn: { promotionRankOffset: 1 },
  }),

  ability('shieldPawn', 'Shield Pawn', 'common', ['pawn'], "Can't be captured by pawns.", {
    vetoCapture: ({ holder, victim, attacker }) => holder.id === victim.id && attacker.type === 'pawn',
  }),

  ability('sprinter', 'Sprinter', 'common', ['pawn'], 'May always move 2 squares forward, not just on its first move.', {
    pawn: { alwaysDoubleStep: true },
  }),

  ability('retreat', 'Retreat', 'common', ['pawn'], 'May move 1 square backward (no capture).', {
    extraMoves: ({ state, piece, forAttack }) => (forAttack ? [] : leapMoves(state, piece, [[0, -forward(piece.side)]], 'moveOnly')),
  }),

  ability('sidestep', 'Sidestep', 'common', ['pawn'], 'May move 1 square sideways (no capture).', {
    extraMoves: ({ state, piece, forAttack }) => (forAttack ? [] : leapMoves(state, piece, [[1, 0], [-1, 0]], 'moveOnly')),
  }),

  ability('shortHop', 'Short Hop', 'common', ['bishop'], 'Can also move 1 square orthogonally.', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, ORTHOGONAL),
  }),

  ability('steadyRook', 'Steady Rook', 'common', ['rook'], 'Can also move 1 square diagonally.', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, DIAGONAL),
  }),

  ability('scavenger', 'Scavenger', 'common', ANY, '+1g whenever an adjacent friendly piece captures.', {
    captureGold: ({ before, holder, attacker, landingSquare }) =>
      holder.id !== attacker.id && distance(before, holder.square, landingSquare) === 1 ? { bonus: 1 } : null,
  }),

  ability('bountyHunter', 'Bounty Hunter', 'common', ANY, "+2g when capturing the enemy's highest-value piece on the board.", {
    captureGold: ({ before, holder, attacker, victim }) => {
      if (holder.id !== attacker.id || victim.type === 'king') return null;
      const value = (t: PieceType) => before.rules.captureGold[t];
      let best = 0;
      for (const p of Object.values(before.pieces)) {
        if (p.side === victim.side && p.type !== 'king') best = Math.max(best, value(p.type));
      }
      return value(victim.type) >= best ? { bonus: 2 } : null;
    },
  }),

  ability('packTactics', 'Pack Tactics', 'common', ['pawn'], '+1g per capture while adjacent to a friendly pawn.', {
    captureGold: ({ before, holder, attacker, landingSquare }) => {
      if (holder.id !== attacker.id) return null;
      const buddy = neighbours(before, landingSquare).some((sq) => {
        const p = pieceAt(before, sq);
        return p !== null && p.id !== attacker.id && p.side === attacker.side && p.type === 'pawn';
      });
      return buddy ? { bonus: 1 } : null;
    },
  }),

  ability('thrifty', 'Thrifty', 'common', ANY, "This piece's next ability costs 2g less. Consumed on use.", {
    purchaseDiscount: 2,
  }),
];

// ---------------------------------------------------------------------------
// Uncommon
// ---------------------------------------------------------------------------

const UNCOMMON: AbilityDef[] = [
  ability('mercenary', 'Mercenary', 'uncommon', ANY, 'Earns double gold from its captures.', {
    captureGold: ({ holder, attacker }) => (holder.id === attacker.id ? { multiplier: 2 } : null),
  }),

  ability('phaseKnight', 'Phase Knight', 'uncommon', ['knight'], "Can leap onto a friendly piece's square and swap places with it.", {
    extraMoves: ({ state, piece, forAttack }) => {
      if (forAttack) return [];
      const out: ProposedMove[] = [];
      for (const [dx, dy] of KNIGHT) {
        const sq = offset(state, piece.square, dx, dy);
        if (sq === null) continue;
        const other = pieceAt(state, sq);
        if (!other || other.side !== piece.side) continue;
        if (strandsPawn(state, piece, sq) || strandsPawn(state, other, piece.square)) continue;
        out.push({ to: sq, capture: null, target: sq });
      }
      return out;
    },
    resolve: (fx, move) => {
      const other = move.target !== undefined ? fx.pieceAt(move.target) : null;
      if (other) fx.swap(move.pieceId, other.id, 'phaseKnight');
    },
  }),

  ability('longKnight', 'Long Knight', 'uncommon', ['knight'], 'Can also leap in a 3-1 pattern.', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, LONG_KNIGHT),
  }),

  ability('ricochet', 'Ricochet', 'uncommon', ['bishop'], 'Can bounce off a board edge once per move.', {
    extraMoves: ({ state, piece }) => {
      const out: ProposedMove[] = [];
      for (const [startDx, startDy] of DIAGONAL) {
        let dx: number = startDx;
        let dy: number = startDy;
        let x = fileOf(state, piece.square);
        let y = rankOf(state, piece.square);
        let steps = 0;
        let bounced = false;
        for (;;) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inBounds(state, nx, ny)) {
            if (bounced || steps === 0) break;
            const outX = nx < 0 || nx >= state.width;
            const outY = ny < 0 || ny >= state.height;
            if (outX && outY) break; // a corner would send it straight back
            if (outX) dx = -dx;
            else dy = -dy;
            bounced = true;
            continue;
          }
          const sq = toSquare(state.width, nx, ny);
          if (!isPassable(state, sq)) break;
          const occupant = pieceAt(state, sq);
          if (occupant) {
            if (bounced && occupant.side !== piece.side) out.push({ to: sq, capture: sq });
            break;
          }
          if (bounced) out.push({ to: sq, capture: null });
          x = nx;
          y = ny;
          steps++;
        }
      }
      return out;
    },
  }),

  ability('batteringRam', 'Battering Ram', 'uncommon', ['rook'], 'Instead of moving, push an adjacent enemy 1 square away (only into an empty square).', {
    extraMoves: ({ state, piece, forAttack }) => {
      if (forAttack) return [];
      const out: ProposedMove[] = [];
      for (const [dx, dy] of KING_DIRS) {
        const victimSq = offset(state, piece.square, dx, dy);
        if (victimSq === null) continue;
        const victim = pieceAt(state, victimSq);
        if (!victim || victim.side === piece.side) continue;
        const dest = offset(state, victimSq, dx, dy);
        if (dest === null || !isPassable(state, dest) || pieceAt(state, dest) || strandsPawn(state, victim, dest)) continue;
        if (victim.type === 'king' && state.terrain[dest] === 'hazard') continue; // no instant wins by shoving a king into a hazard
        out.push({ to: piece.square, capture: null, target: victimSq });
      }
      return out;
    },
    resolve: (fx, move) => {
      const rook = fx.piece(move.pieceId);
      const victim = move.target !== undefined ? fx.pieceAt(move.target) : null;
      if (!rook || !victim || move.target === undefined) return;
      const dx = fileOf(fx, move.target) - fileOf(fx, rook.square);
      const dy = rankOf(fx, move.target) - rankOf(fx, rook.square);
      const dest = offset(fx, move.target, dx, dy);
      if (dest !== null && fx.isFree(dest)) fx.push(victim.id, dest, rook.id, 'batteringRam');
    },
  }),

  ability('guardian', 'Guardian', 'uncommon', ANY, "Adjacent friendly pieces can't be captured by pawns.", {
    vetoCapture: ({ state, holder, victim, attacker }) =>
      attacker.type === 'pawn' && holder.side === victim.side && holder.id !== victim.id && distance(state, holder.square, victim.square) === 1,
  }),

  ability('lootMagnet', 'Loot Magnet', 'uncommon', ANY, 'Friendly captures within 2 squares of this piece earn +50% gold (rounded down).', {
    captureGold: ({ before, holder, captureSquare }) =>
      distance(before, holder.square, captureSquare) <= 2 ? { multiplier: 1.5, stackKey: 'lootMagnet' } : null,
  }),

  ability(
    'swap',
    'Swap',
    'uncommon',
    NON_KING,
    'Once per battle, trade places with any friendly piece.',
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack) return [];
        const out: ProposedMove[] = [];
        for (const other of Object.values(state.pieces)) {
          if (other.side !== piece.side || other.id === piece.id) continue;
          if (strandsPawn(state, piece, other.square) || strandsPawn(state, other, piece.square)) continue;
          out.push({ to: other.square, capture: null, target: other.square });
        }
        return out.sort((a, b) => a.to - b.to);
      },
      resolve: (fx, move) => {
        const other = move.target !== undefined ? fx.pieceAt(move.target) : null;
        if (other) fx.swap(move.pieceId, other.id, 'swap');
      },
    },
    ONCE_PER_BATTLE,
  ),

  ability('vengeance', 'Vengeance', 'uncommon', ANY, 'When this piece is captured, gain gold equal to its value.', {
    onCaptured: ({ fx, victim, square }) => {
      const amount = fx.before.rules.captureGold[victim.type];
      if (amount <= 0) return;
      fx.trigger(victim.id, 'vengeance', square);
      fx.gainGold(victim.side, amount, square, ['vengeance']);
    },
  }),

  ability(
    'royalStep',
    'Royal Step',
    'uncommon',
    ['king'],
    "Once per battle, move 2 squares in any direction (can't pass through check).",
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack) return [];
        const out: ProposedMove[] = [];
        for (const [dx, dy] of KING_DIRS) {
          const mid = offset(state, piece.square, dx, dy);
          const dest = offset(state, piece.square, 2 * dx, 2 * dy);
          if (mid === null || dest === null) continue;
          if (!isPassable(state, mid) || !isPassable(state, dest) || pieceAt(state, mid) || pieceAt(state, dest)) continue;
          out.push({ to: dest, capture: null });
        }
        return out;
      },
      isLegal: ({ before, move, piece }) => {
        const dx = (fileOf(before, move.to) - fileOf(before, move.from)) / 2;
        const dy = (rankOf(before, move.to) - rankOf(before, move.from)) / 2;
        const mid = offset(before, move.from, dx, dy);
        return mid !== null && isSafeSquare(before, piece.id, mid);
      },
    },
    ONCE_PER_BATTLE,
  ),
];

// ---------------------------------------------------------------------------
// Rare
// ---------------------------------------------------------------------------

const RARE: AbilityDef[] = [
  ability('martyr', 'Martyr', 'rare', NON_KING, 'When captured, the capturing piece is also destroyed.', {
    onCaptured: ({ fx, victim, attackerId, square }) => {
      if (!fx.piece(attackerId)) return;
      fx.trigger(victim.id, 'martyr', square);
      fx.destroy(attackerId, 'martyr', victim.id);
    },
  }),

  ability('doubleStrike', 'Double Strike', 'rare', ANY, 'After a capture, may move 1 more square (no capture).', {
    riderOptional: true,
    riderOptions: ({ state, piece, move }) => {
      const asType = { type: move.promotion ?? piece.type, side: piece.side };
      return neighbours(state, move.to).filter((sq) => {
        if (!isPassable(state, sq) || strandsPawn(state, asType, sq)) return false;
        const occupant = pieceAt(state, sq);
        return !occupant || sq === move.from || sq === move.capture;
      });
    },
    afterCapture: ({ fx, attackerId, choice }) => {
      if (choice === null || !fx.piece(attackerId) || !fx.isFree(choice)) return;
      fx.trigger(attackerId, 'doubleStrike');
      fx.movePiece(attackerId, choice, 'doubleStrike');
    },
  }),

  ability(
    'archer',
    'Archer',
    'rare',
    ['rook', 'bishop'],
    'Capture along its line without moving. 3-turn cooldown.',
    {
      extraMoves: ({ state, piece }) => {
        const dirs = piece.type === 'bishop' ? DIAGONAL : ORTHOGONAL;
        const out: ProposedMove[] = [];
        for (const [dx, dy] of dirs) {
          const target = firstPieceInDirection(state, piece.square, dx, dy);
          if (target && target.side !== piece.side) out.push({ to: piece.square, capture: target.square });
        }
        return out;
      },
    },
    { kind: 'cooldown', turns: 3 },
  ),

  ability(
    'necromancer',
    'Necromancer',
    'rare',
    ANY,
    'Once per battle, revive your last captured pawn on an empty back-rank square.',
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack || !state.graveyard[piece.side].some((e) => e.type === 'pawn')) return [];
        const backRank = piece.side === 'white' ? 0 : state.height - 1;
        const out: ProposedMove[] = [];
        for (let x = 0; x < state.width; x++) {
          const sq = toSquare(state.width, x, backRank);
          if (isPassable(state, sq) && !pieceAt(state, sq)) out.push({ to: piece.square, capture: null, target: sq });
        }
        return out;
      },
      resolve: (fx, move) => {
        if (move.target === undefined || !fx.isFree(move.target)) return;
        const entry = fx.takeFromGraveyard(fx.mover, (e) => e.type === 'pawn');
        if (entry) fx.spawn('pawn', fx.mover, move.target, 'necromancer', { hasMoved: false });
      },
    },
    ONCE_PER_BATTLE,
  ),

  ability('fortify', 'Fortify', 'rare', NON_KING, "Can't be captured if it didn't move on your previous turn.", {
    vetoCapture: ({ state, holder, victim }) => holder.id === victim.id && state.lastMover[victim.side] !== victim.id,
  }),

  ability('knightrider', 'Knightrider', 'rare', ['knight'], 'Can repeat its leap in the same direction while squares are empty.', {
    extraMoves: ({ state, piece }) => slideMoves(state, piece, KNIGHT),
  }),

  ability(
    'teleport',
    'Teleport',
    'rare',
    NON_KING,
    'Once per battle, move to any empty square on your half of the board.',
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack) return [];
        const out: ProposedMove[] = [];
        for (let sq = 0; sq < state.squares.length; sq++) {
          if (sq === piece.square || pieceAt(state, sq) || !isPassable(state, sq)) continue;
          if (!isOwnHalf(state, piece.side, sq) || strandsPawn(state, piece, sq)) continue;
          out.push({ to: sq, capture: null });
        }
        return out;
      },
    },
    ONCE_PER_BATTLE,
  ),
];

// ---------------------------------------------------------------------------
// Epic
// ---------------------------------------------------------------------------

const EPIC: AbilityDef[] = [
  ability('amazon', 'Amazon', 'epic', ['queen'], 'Also moves like a knight.', {
    extraMoves: ({ state, piece }) => leapMoves(state, piece, KNIGHT),
  }),

  ability('chainLightning', 'Chain Lightning', 'epic', ANY, 'When it captures, also destroys 1 adjacent enemy pawn (your choice).', {
    riderOptions: ({ state, piece, move }) =>
      neighbours(state, move.to).filter((sq) => {
        if (sq === move.capture) return false;
        const p = pieceAt(state, sq);
        return p !== null && p.side !== piece.side && p.type === 'pawn';
      }),
    afterCapture: ({ fx, attackerId, choice }) => {
      if (choice === null) return;
      const target = fx.pieceAt(choice);
      const attacker = fx.piece(attackerId);
      if (!target || !attacker || target.side === attacker.side || target.type !== 'pawn') return;
      fx.trigger(attackerId, 'chainLightning');
      fx.destroy(target.id, 'chainLightning', attackerId);
    },
  }),

  ability(
    'timeWarp',
    'Time Warp',
    'epic',
    ANY,
    "Once per battle, undo the opponent's last move.",
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack || state.turnStart !== null) return [];
        const snapshot = state.previousTurnStart;
        if (!snapshot || snapshot.turn === piece.side) return [];
        return [{ to: piece.square, capture: null }];
      },
      resolve: (fx, move) => fx.rewindOpponentTurn(move.pieceId),
    },
    ONCE_PER_BATTLE,
  ),

  ability('goldenTouch', 'Golden Touch', 'epic', ANY, 'Earns double gold; lose 10g if this piece is captured.', {
    captureGold: ({ holder, attacker }) => (holder.id === attacker.id ? { multiplier: 2 } : null),
    onCaptured: ({ fx, victim, square }) => {
      fx.trigger(victim.id, 'goldenTouch', square);
      fx.loseGold(victim.side, 10, square, ['goldenTouch']);
    },
  }),
];

// ---------------------------------------------------------------------------
// Legendary
// ---------------------------------------------------------------------------

const LEGENDARY: AbilityDef[] = [
  ability(
    'secondWind',
    'Second Wind',
    'legendary',
    ['king'],
    'Survives one checkmate or capture per run; the king moves to a random safe square.',
    {
      onCheckmated: (fx, king) => {
        const safe: Square[] = [];
        for (let sq = 0; sq < fx.before.squares.length; sq++) {
          if (fx.isFree(sq) && fx.terrainAt(sq) !== 'hazard' && isSafeSquare(fx.before, king.id, sq)) safe.push(sq);
        }
        if (safe.length === 0) return false;
        fx.trigger(king.id, 'secondWind');
        fx.movePiece(king.id, fx.rng.pick(safe), 'secondWind');
        return true;
      },
    },
    { kind: 'oncePerRun' },
  ),

  ability('hydra', 'Hydra', 'legendary', NON_KING, 'When captured, splits into 2 pawns on adjacent empty squares.', {
    onCaptured: ({ fx, victim, square }) => {
      const spots = neighbours(fx, square)
        .filter((sq) => fx.isFree(sq) && fx.terrainAt(sq) !== 'hazard' && !strandsPawn(fx, { type: 'pawn', side: victim.side }, sq))
        .slice(0, 2);
      if (spots.length === 0) return;
      fx.trigger(victim.id, 'hydra', square);
      for (const sq of spots) fx.spawn('pawn', victim.side, sq, 'hydra');
    },
  }),

  ability(
    'royalDecree',
    'Royal Decree',
    'legendary',
    ANY,
    "Once per battle, take two moves in one turn (the second can't give checkmate).",
    {
      extraMoves: ({ state, piece, forAttack }) => {
        if (forAttack || state.decree !== null || state.turnStart !== null) return [];
        return [{ to: piece.square, capture: null }];
      },
      resolve: (fx, move) => fx.grantExtraMoves(move.pieceId),
    },
    ONCE_PER_BATTLE,
  ),
];

export const ABILITIES: readonly AbilityDef[] = [...COMMON, ...UNCOMMON, ...RARE, ...EPIC, ...LEGENDARY];

export const ABILITY_BY_ID: Readonly<Record<string, AbilityDef>> = Object.fromEntries(ABILITIES.map((a) => [a.id, a]));
