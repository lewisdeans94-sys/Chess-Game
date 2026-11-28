import { getAbility, MAX_ABILITIES_PER_PIECE, newAbilityInstance } from './abilities';
import { positionKey } from './board';
import type { AbilityId, ActionResult, GameEvent, GameState, PieceId } from './types';

/**
 * Attaching and removing abilities. These change a piece's loadout only; paying for a purchase
 * (and whether it costs the turn mid-battle) is the shop's job in the run layer.
 */

/** Why this ability can't go on this piece, or null if it can. Accounts for Thrifty being consumed. */
export function attachProblem(state: GameState, pieceId: PieceId, abilityId: AbilityId): string | null {
  const piece = state.pieces[pieceId];
  if (!piece) return `No piece "${pieceId}"`;
  const def = getAbility(abilityId);
  if (!def.pieces.includes(piece.type)) return `${def.name} can't be given to a ${piece.type}`;
  if (piece.abilities.some((a) => a.id === abilityId)) return `This piece already has ${def.name}`;
  const kept = piece.abilities.filter((a) => !getAbility(a.id).hooks.purchaseDiscount);
  if (kept.length >= MAX_ABILITIES_PER_PIECE) return `A piece holds at most ${MAX_ABILITIES_PER_PIECE} abilities`;
  return null;
}

/** What this ability costs for this piece, after discounts such as Thrifty. */
export function abilityPrice(state: GameState, pieceId: PieceId, abilityId: AbilityId): number {
  const piece = state.pieces[pieceId];
  const def = getAbility(abilityId);
  if (!piece) return def.price;
  const discount = piece.abilities.reduce((sum, a) => sum + (getAbility(a.id).hooks.purchaseDiscount ?? 0), 0);
  return Math.max(0, def.price - discount);
}

function withLoadout(state: GameState, pieceId: PieceId, abilities: GameState['pieces'][string]['abilities']): GameState {
  const piece = state.pieces[pieceId];
  if (!piece) throw new Error(`No piece "${pieceId}"`);
  const next: GameState = { ...state, pieces: { ...state.pieces, [pieceId]: { ...piece, abilities } } };
  next.positionHistory = [positionKey(next)];
  return next;
}

/** Attach an ability to a piece, consuming any purchase-discount abilities it held. */
export function grantAbility(state: GameState, pieceId: PieceId, abilityId: AbilityId): ActionResult {
  const problem = attachProblem(state, pieceId, abilityId);
  if (problem) return { ok: false, reason: problem };
  const piece = state.pieces[pieceId]!;
  const events: GameEvent[] = [];
  const kept = piece.abilities.filter((a) => {
    if (!getAbility(a.id).hooks.purchaseDiscount) return true;
    events.push({ type: 'abilityRemoved', pieceId, abilityId: a.id, reason: 'consumed' });
    return false;
  });
  return { ok: true, state: withLoadout(state, pieceId, [...kept, newAbilityInstance(abilityId)]), events };
}

/** Remove an ability. With `refund`, its owner gets half the price back (rounded down). */
export function removeAbility(state: GameState, pieceId: PieceId, abilityId: AbilityId, opts: { refund?: boolean } = {}): ActionResult {
  const piece = state.pieces[pieceId];
  if (!piece) return { ok: false, reason: `No piece "${pieceId}"` };
  if (!piece.abilities.some((a) => a.id === abilityId)) return { ok: false, reason: 'The piece does not have that ability' };
  let next = withLoadout(state, pieceId, piece.abilities.filter((a) => a.id !== abilityId));
  const events: GameEvent[] = [{ type: 'abilityRemoved', pieceId, abilityId, reason: 'sold' }];
  if (opts.refund) {
    const amount = Math.floor(getAbility(abilityId).price / 2);
    if (amount > 0) {
      next = { ...next, gold: { ...next.gold, [piece.side]: next.gold[piece.side] + amount } };
      events.push({ type: 'goldEarned', side: piece.side, amount, reason: 'refund', square: piece.square, sources: [abilityId] });
    }
  }
  return { ok: true, state: next, events };
}
