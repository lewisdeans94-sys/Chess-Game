import { RARITIES, RELIC_BY_ID, type RelicId } from '../../content';
import { getAbility, type PieceType } from '../../engine';
import type { ArmyPiece } from '../../run/run';
import type { ActNumber } from '../../theme';
import { PixelPiece, PixelRelic } from '../PixelArt';

export const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

/** The run's relics as chips; tapping one shows what it does. */
export function RelicBar({ relics }: { relics: readonly RelicId[] }) {
  if (relics.length === 0) return null;
  return (
    <details className="relics">
      <summary className="chips" aria-label="Your relics">
        {relics.map((id) => (
          <span key={id} className="chip relic">
            <PixelRelic id={id} className="chip-icon" />
            {RELIC_BY_ID[id].name}
          </span>
        ))}
      </summary>
      <ul className="info-list">
        {relics.map((id) => (
          <li key={id}>
            <strong>{RELIC_BY_ID[id].name}:</strong> {RELIC_BY_ID[id].description}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function GoldChip({ gold }: { gold: number }) {
  return (
    <div className="hud-gold" aria-label="Your gold">
      <span className="coin" aria-hidden />
      {gold}g
    </div>
  );
}

/**
 * The army as tappable tiles (pixel piece, name, abilities). `eligible` greys out pieces that can't
 * be picked for the current choice.
 */
export function ArmyList({
  army,
  act,
  selected,
  onSelect,
  eligible,
  title,
}: {
  army: readonly ArmyPiece[];
  act: ActNumber;
  selected: number | null;
  onSelect?(uid: number | null): void;
  eligible?: (p: ArmyPiece) => boolean;
  title?: string;
}) {
  return (
    <section className="army" aria-label="Your army">
      {title && <h3>{title}</h3>}
      <div className="army-grid">
        {army.map((p) => {
          const ok = eligible ? eligible(p) : true;
          return (
            <button
              type="button"
              key={p.uid}
              className={`army-piece${p.uid === selected ? ' on' : ''}${onSelect ? '' : ' static'}`}
              onClick={() => onSelect?.(p.uid === selected ? null : p.uid)}
              aria-pressed={p.uid === selected}
              disabled={!onSelect || !ok}
            >
              <PixelPiece type={p.type} abilities={p.abilities.map((a) => a.id)} act={act} className="army-sprite" />
              <strong>{PIECE_LABEL[p.type]}</strong>
              <span className="army-abilities">
                {p.abilities.length === 0
                  ? 'No abilities'
                  : p.abilities.map((a) => {
                      const def = getAbility(a.id);
                      return (
                        <span key={a.id} className="ability-chip" style={{ borderColor: RARITIES[def.rarity].glow }}>
                          {def.name}
                        </span>
                      );
                    })}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
