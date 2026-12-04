import { RECRUIT_PRICES, RELIC_BY_ID, SHOP_RELIC_PRICE } from '../../content';
import { getAbility, loadoutProblem, sellValue, type AbilityId, type AbilityInstance, type PieceType } from '../../engine';
import type { ShopState } from '../../run/run';
import type { ActNumber } from '../../theme';
import { AbilityCard, Card } from '../cards/Card';
import { Paths, PieceLayers, pieceLayers, PixelItem, relicPaths } from '../PixelArt';

const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

export interface ShopTarget {
  label: string;
  type: PieceType;
  abilities: AbilityInstance[];
}

export interface ShopPanelProps {
  shop: ShopState;
  gold: number;
  mode: 'battle' | 'merchant';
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
  /** Act palette for the card art. */
  act?: ActNumber;
}

/** A pixel buy button with the price on a coin; red text when you can't afford it. */
function BuyButton({ price, gold, disabled, label, onClick, free }: { price: number; gold: number; disabled: boolean; label: string; onClick(): void; free?: boolean }) {
  const poor = gold < price;
  return (
    <button type="button" className={`pxbtn${poor ? ' poor' : ''}`} disabled={disabled} onClick={onClick} aria-label={`${label} for ${price} gold`}>
      {free ? 'Take · free' : `Buy · ${price}g`}
    </button>
  );
}

export function ShopPanel({ shop, gold, mode, blocker, target, armyCount, armyCap, onBuy, onRecruit, onReroll, onSell, onBuyRelic, rerollCost, priceFor, message, hideTitle, act = 1 }: ShopPanelProps) {
  const size = mode === 'battle' ? 'sm' : 'md';
  // With a piece selected, only show abilities that can go on that type of piece (keeping slot numbers).
  const fitting = shop.abilities
    .map((offer, slot) => ({ offer, slot }))
    .filter(({ offer }) => !target || getAbility(offer.abilityId).pieces.includes(target.type));
  const relic = shop.relic ? RELIC_BY_ID[shop.relic.id] : null;
  const recruitPrice = shop.recruit ? RECRUIT_PRICES[shop.recruit.type] : 0;
  return (
    <section className={`shop shop-${mode}`} aria-label="Shop">
      <div className="row spread">
        {hideTitle ? <span /> : <h3>Shop</h3>}
        <button type="button" className="pxbtn alt" onClick={onReroll} disabled={gold < rerollCost} aria-label={`Reroll the shop for ${rerollCost} gold`}>
          Reroll · {rerollCost === 0 ? 'free' : `${rerollCost}g`}
        </button>
      </div>
      <p className="muted small shop-note">
        {mode === 'battle' ? 'Buying anything ends your turn. Browsing is free.' : 'No turn cost at the merchant.'}{' '}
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

      {target && fitting.length === 0 && <p className="muted small">Nothing in stock fits {target.label}. Reroll, or select another piece.</p>}
      <div className="card-row shop-cards">
        {fitting.map(({ offer, slot }) => {
          const def = getAbility(offer.abilityId);
          const price = target ? priceFor(target.abilities, def.id) : def.price;
          const problem = offer.sold ? 'Sold' : !target ? 'Choose a piece' : loadoutProblem(target.type, target.abilities, def.id);
          const note = offer.sold
            ? ''
            : problem?.startsWith('This piece already')
              ? 'Already has it'
              : problem?.startsWith('A piece holds')
                ? 'No free slot'
                : problem === 'Choose a piece'
                  ? 'Choose a piece first'
                  : gold < price
                    ? 'Not enough gold'
                    : '';
          return (
            <AbilityCard
              key={offer.abilityId}
              abilityId={def.id}
              act={act}
              size={size}
              {...(target ? { on: target.type } : {})}
              sold={offer.sold}
              footer={
                !offer.sold && (
                  <>
                    <BuyButton price={price} gold={gold} free={price === 0 && !!target} label={`Buy ${def.name}`} disabled={!!problem || !!blocker || gold < price} onClick={() => onBuy(slot)} />
                    <span className="card-note">{note}</span>
                  </>
                )
              }
            />
          );
        })}
        {shop.recruit && (
          <Card
            kind="recruit"
            name="Recruit"
            fits="Joins your army"
            description={`A ${PIECE_LABEL[shop.recruit.type].toLowerCase()} joins at the next battle. Army ${armyCount} / ${armyCap}.`}
            art={<PieceLayers layers={pieceLayers(shop.recruit.type, 'white', [], act)} />}
            act={act}
            size={size}
            sold={shop.recruit.sold}
            footer={
              !shop.recruit.sold && (
                <>
                  <BuyButton price={recruitPrice} gold={gold} label={`Recruit a ${PIECE_LABEL[shop.recruit.type].toLowerCase()}`} disabled={!!blocker || gold < recruitPrice || armyCount >= armyCap} onClick={onRecruit} />
                  <span className="card-note">{armyCount >= armyCap ? 'Army full' : ''}</span>
                </>
              )
            }
          />
        )}
        {shop.relic && relic && (
          <Card
            kind="relic"
            name={relic.name}
            fits="Relic · whole run"
            description={relic.description}
            art={<Paths paths={relicPaths(shop.relic.id)} />}
            act={act}
            size={size}
            sold={shop.relic.sold}
            footer={!shop.relic.sold && <BuyButton price={SHOP_RELIC_PRICE} gold={gold} label={`Buy ${relic.name}`} disabled={!!blocker || gold < SHOP_RELIC_PRICE} onClick={onBuyRelic} />}
          />
        )}
      </div>

      {target && target.abilities.length > 0 && (
        <div className="sell">
          <div className="muted small">Sell from {target.label} (half price back):</div>
          <div className="sell-list">
            {target.abilities.map((a) => (
              <div key={a.id} className="sell-row">
                <PixelItem abilityId={a.id} act={act} className="sell-icon" />
                <span>{getAbility(a.id).name}</span>
                <button type="button" className="pxbtn alt" onClick={() => onSell(a.id)} aria-label={`Sell ${getAbility(a.id).name} for ${sellValue(a.id)} gold`}>
                  +{sellValue(a.id)}g
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
