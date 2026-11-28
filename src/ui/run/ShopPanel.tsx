import { RARITIES, RECRUIT_PRICES, RELIC_BY_ID, SHOP_RELIC_PRICE } from '../../content';
import { getAbility, loadoutProblem, sellValue, type AbilityId, type AbilityInstance, type PieceType } from '../../engine';
import type { ShopState } from '../../run/run';

const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

export interface ShopTarget {
  label: string;
  type: PieceType;
  abilities: AbilityInstance[];
}

export interface ShopPanelProps {
  shop: ShopState;
  gold: number;
  mode: 'battle' | 'camp';
  /** Why buying is unavailable now (browsing still works). */
  blocker: string | null;
  /** The piece purchases go to (selected on the board in battle, in the army list in camp). */
  target: ShopTarget | null;
  armyCount: number;
  armyCap: number;
  onBuy(slot: number): void;
  onRecruit(): void;
  onReroll(): void;
  onSell(abilityId: AbilityId): void;
  onBuyRelic(): void;
  /** What a reroll costs right now (Reroll Token aware). */
  rerollCost: number;
  /** Price of an ability for the target (Thrifty and Fast Learner aware). */
  priceFor(abilities: readonly AbilityInstance[], abilityId: AbilityId): number;
  message?: string;
  /** Hide the "Shop" heading (when the panel sits inside its own collapsible header). */
  hideTitle?: boolean;
}

function piecesText(pieces: readonly PieceType[]): string {
  if (pieces.length === 6) return 'Any piece';
  if (pieces.length === 5 && !pieces.includes('king')) return 'Any piece but the king';
  return pieces.map((p) => PIECE_LABEL[p]).join(' or ');
}

export function ShopPanel({ shop, gold, mode, blocker, target, armyCount, armyCap, onBuy, onRecruit, onReroll, onSell, onBuyRelic, rerollCost, priceFor, message, hideTitle }: ShopPanelProps) {
  // With a piece selected, only show abilities that can go on that type of piece (keeping slot numbers).
  const fitting = shop.abilities
    .map((offer, slot) => ({ offer, slot }))
    .filter(({ offer }) => !target || getAbility(offer.abilityId).pieces.includes(target.type));
  return (
    <section className="shop" aria-label="Shop">
      <div className="row spread">
        {hideTitle ? <span /> : <h3>Shop</h3>}
        <button type="button" onClick={onReroll} disabled={gold < rerollCost} aria-label={`Reroll the shop for ${rerollCost} gold`}>
          Reroll {rerollCost === 0 ? '(free)' : `${rerollCost}g`}
        </button>
      </div>
      <p className="muted small shop-note">
        {mode === 'battle' ? 'Buying anything ends your turn. Browsing is free.' : 'Free to use between battles.'}{' '}
        {target ? (
          <>
            Buying for: <strong>{target.label}</strong>
          </>
        ) : mode === 'battle' ? (
          'Select one of your pieces on the board to buy for it.'
        ) : (
          'Choose a piece in your army to buy for it.'
        )}
      </p>
      {blocker && <p className="shop-blocker">{blocker}</p>}
      {message && <p className="shop-message" role="status">{message}</p>}

      {target && fitting.length === 0 && (
        <p className="muted small">Nothing in stock fits {target.label}. Reroll, or select another piece.</p>
      )}
      <div className="shop-grid">
        {fitting.map(({ offer, slot }) => {
          const def = getAbility(offer.abilityId);
          const price = target ? priceFor(target.abilities, def.id) : def.price;
          const problem = offer.sold ? 'Sold' : !target ? 'Choose a piece' : loadoutProblem(target.type, target.abilities, def.id);
          const disabled = !!problem || !!blocker || gold < price;
          return (
            <article key={offer.abilityId} className={`card${offer.sold ? ' sold' : ''}`} style={{ borderColor: RARITIES[def.rarity].glow }}>
              <header className="row spread">
                <strong>{def.name}</strong>
                <span className="price">{price === 0 && target ? <span className="free-tag">Free</span> : `${price}g`}</span>
              </header>
              <div className="muted small">
                {def.rarity} · {piecesText(def.pieces)}
              </div>
              <p className="card-desc">{def.description}</p>
              <button type="button" disabled={disabled} onClick={() => onBuy(slot)} title={problem ?? undefined}>
                {offer.sold ? 'Sold' : problem?.startsWith('This piece already') ? 'Already has it' : problem?.startsWith('A piece holds') ? 'No free slot' : 'Buy'}
              </button>
            </article>
          );
        })}
        {shop.relic && (
          <article className={`card relic-card${shop.relic.sold ? ' sold' : ''}`}>
            <header className="row spread">
              <strong>Relic: {RELIC_BY_ID[shop.relic.id].name}</strong>
              <span className="price">{SHOP_RELIC_PRICE}g</span>
            </header>
            <p className="card-desc">{RELIC_BY_ID[shop.relic.id].description}</p>
            <button type="button" disabled={shop.relic.sold || !!blocker || gold < SHOP_RELIC_PRICE} onClick={onBuyRelic}>
              {shop.relic.sold ? 'Sold' : 'Buy relic'}
            </button>
          </article>
        )}
        {shop.recruit && (
          <article className={`card recruit${shop.recruit.sold ? ' sold' : ''}`}>
            <header className="row spread">
              <strong>Recruit: {PIECE_LABEL[shop.recruit.type]}</strong>
              <span className="price">{RECRUIT_PRICES[shop.recruit.type]}g</span>
            </header>
            <div className="muted small">
              Joins at the next battle · army {armyCount}/{armyCap}
            </div>
            <button
              type="button"
              disabled={shop.recruit.sold || !!blocker || gold < RECRUIT_PRICES[shop.recruit.type] || armyCount >= armyCap}
              onClick={onRecruit}
            >
              {shop.recruit.sold ? 'Sold' : armyCount >= armyCap ? 'Army full' : 'Recruit'}
            </button>
          </article>
        )}
      </div>

      {target && target.abilities.length > 0 && (
        <div className="sell">
          <div className="muted small">Sell from {target.label} (half price):</div>
          <div className="row wrap">
            {target.abilities.map((a) => (
              <button type="button" key={a.id} className="ghost" onClick={() => onSell(a.id)}>
                Sell {getAbility(a.id).name} +{sellValue(a.id)}g
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
