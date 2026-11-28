import { getAbility, MAX_ABILITIES_PER_PIECE, newAbilityInstance } from './abilities';
import { positionKey } from './board';
import type { AbilityId, AbilityInstance, ActionResult, GameEvent, GameState, PieceId, PieceType } from './types';

/**
 * Attaching and removing abilities. The core rules work on a piece type plus its ability list, so
 * the run can apply them to army pieces between battles; the GameState wrappers apply them to a
 * piece in a battle. Paying for a purchase (and whether it costs the turn) is the run's job.
 */

/** Why this ability can't go on a piece of this type with these abilities, or null if it can. Accounts for Thrifty being consumed. */
export function loadoutProblem(type: PieceType, abilities: readonly AbilityInstance[], abilityId: AbilityId): string | null {
  const def = getAbility(abilityId);
  if (!def.pieces.includes(type)) return `${def.name} can't be given to a ${type}`;
  if (abilities.some((a) => a.id === abilityId)) return `This piece already has ${def.name}`;
  const kept = abilities.filter((a) => !getAbility(a.id).hooks.purchaseDiscount);
  if (kept.length >= MAX_ABILITIES_PER_PIECE) return `A piece holds at most ${MAX_ABILITIES_PER_PIECE} abilities`;
  return null;
}

/** Price of an ability for a piece holding these abilities, after discounts such as Thrifty. */
export function loadoutPrice(abilities: readonly AbilityInstance[], abilityId: AbilityId): number {
  const discount = abilities.reduce((sum, a) => sum + (getAbility(a.id).hooks.purchaseDiscount ?? 0), 0);
  return Math.max(0, getAbility(abilityId).price - discount);
}

/** The ability list after buying `abilityId`: discount abilities are consumed, the new one appended. */
export function withAbility(abilities: readonly AbilityInstance[], abilityId: AbilityId): { abilities: AbilityInstance[]; consumed: AbilityId[] } {
  const consumed: AbilityId[] = [];
  const kept = abilities.filter((a) => {
    if (!getAbility(a.id).hooks.purchaseDiscount) return true;
    consumed.push(a.id);
    return false;
  });
  return { abilities: [...kept, newAbilityInstance(abilityId)], consumed };
}

/** Refund for selling an ability: half its price, rounded down. */
export function sellValue(abilityId: AbilityId): number {
  return Math.floor(getAbility(abilityId).price / 2);
}

/** Why this ability can't go on this piece, or null if it can. */
export function attachProblem(state: GameState, pieceId: PieceId, abilityId: AbilityId): string | null {
  const piece = state.pieces[pieceId];
  if (!piece) return `No piece "${pieceId}"`;
  return loadoutProblem(piece.type, piece.abilities, abilityId);
}

/** What this ability costs for this piece, after discounts such as Thrifty. */
export function abilityPrice(state: GameState, pieceId: PieceId, abilityId: AbilityId): number {
  const piece = state.pieces[pieceId];
  return piece ? loadoutPrice(piece.abilities, abilityId) : getAbility(abilityId).price;
}

function withLoadout(state: GameState, pieceId: PieceId, abilities: AbilityInstance[]): GameState {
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
  const { abilities, consumed } = withAbility(piece.abilities, abilityId);
  const events: GameEvent[] = consumed.map((id) => ({ type: 'abilityRemoved', pieceId, abilityId: id, reason: 'consumed' }));
  return { ok: true, state: withLoadout(state, pieceId, abilities), events };
}

/** Remove an ability. With `refund`, its owner gets half the price back (rounded down). */
export function removeAbility(state: GameState, pieceId: PieceId, abilityId: AbilityId, opts: { refund?: boolean } = {}): ActionResult {
  const piece = state.pieces[pieceId];
  if (!piece) return { ok: false, reason: `No piece "${pieceId}"` };
  if (!piece.abilities.some((a) => a.id === abilityId)) return { ok: false, reason: 'The piece does not have that ability' };
  let next = withLoadout(state, pieceId, piece.abilities.filter((a) => a.id !== abilityId));
  const events: GameEvent[] = [{ type: 'abilityRemoved', pieceId, abilityId, reason: 'sold' }];
  if (opts.refund) {
    const amount = sellValue(abilityId);
    if (amount > 0) {
      next = { ...next, gold: { ...next.gold, [piece.side]: next.gold[piece.side] + amount } };
      events.push({ type: 'goldEarned', side: piece.side, amount, reason: 'refund', square: piece.square, sources: [abilityId] });
    }
  }
  return { ok: true, state: next, events };
}
