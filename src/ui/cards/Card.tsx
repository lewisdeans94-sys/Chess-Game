import type { CSSProperties, ReactNode } from 'react';
import { getAbility, type AbilityDef, type AbilityId, type PieceType } from '../../engine';
import { CARD_ART_BOX, CARD_HEIGHT, CARD_PLATE_TEXT, CARD_WIDTH, cardGlow, cardPixels, type ActNumber, type CardKind, type PixelPath } from '../../theme';
import { itemPaths, Paths, PieceLayers, pieceLayers } from '../PixelArt';

export type CardSize = 'sm' | 'md';
/** Screen pixels per card pixel (whole numbers keep the frame crisp). */
const UNIT: Record<CardSize, number> = { sm: 4, md: 5 };

const frameCache = new Map<string, PixelPath[]>();
function framePaths(kind: CardKind, act: ActNumber): PixelPath[] {
  const key = `${kind}|${act}`;
  let paths = frameCache.get(key);
  if (!paths) {
    paths = cardPixels(kind, act);
    frameCache.set(key, paths);
  }
  return paths;
}

export interface CardProps {
  kind: CardKind;
  name: string;
  /** Small caps line under the art ("Pawn", "Any piece", "Relic · whole run"). */
  fits: string;
  description: ReactNode;
  /** Tag on the art, e.g. "Once per battle". */
  limit?: string | undefined;
  /** Pixel art for the window, in an 18×18 box (SVG content). */
  art: ReactNode;
  act: ActNumber;
  size?: CardSize;
  sold?: boolean;
  /** Lifted and outlined in the card's glow (hover/selected). */
  lift?: boolean;
  /** Content under the card (price / buy button). */
  footer?: ReactNode;
  className?: string;
}

export function Card({ kind, name, fits, description, limit, art, act, size = 'md', sold, lift, footer, className }: CardProps) {
  const style = { '--u': `${UNIT[size]}px`, '--glow': cardGlow(kind), '--plate-text': CARD_PLATE_TEXT[kind] } as CSSProperties;
  const long = typeof description === 'string' && description.length > 64;
  return (
    <div className={`card-slot${className ? ` ${className}` : ''}`} style={style}>
      <div className={`pcard${sold ? ' sold' : ''}${lift ? ' lift' : ''}`} role="group" aria-label={`${name}: ${typeof description === 'string' ? description : ''}`}>
        <svg className="pcard-frame" viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`} shapeRendering="crispEdges" aria-hidden="true">
          <Paths paths={framePaths(kind, act)} />
          <g transform={`translate(${CARD_ART_BOX.x} ${CARD_ART_BOX.y})`}>{art}</g>
        </svg>
        <div className="pcard-name">{name}</div>
        {limit && <div className="pcard-limit">{limit}</div>}
        <div className="pcard-fits">{fits}</div>
        <div className={`pcard-desc${long ? ' long' : ''}`}>
          <span>{description}</span>
        </div>
        {sold && <div className="pcard-stamp">SOLD</div>}
      </div>
      {footer}
    </div>
  );
}

const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

export function fitsText(pieces: readonly PieceType[]): string {
  if (pieces.length === 6) return 'Any piece';
  if (pieces.length === 5 && !pieces.includes('king')) return 'Any but the king';
  return pieces.map((p) => PIECE_LABEL[p]).join(' · ');
}

export function limitText(def: AbilityDef): string | undefined {
  switch (def.limit?.kind) {
    case 'oncePerBattle':
      return 'Once per battle';
    case 'oncePerRun':
      return 'Once per run';
    case 'cooldown':
      return `Cooldown ${def.limit.turns}`;
    default:
      return undefined;
  }
}

/** Which piece to show an ability on: the given one if it fits, else a pawn for "any piece", else the first it fits. */
function showOn(def: AbilityDef, on?: PieceType): PieceType {
  if (on && def.pieces.includes(on)) return on;
  if (def.pieces.includes('pawn')) return 'pawn';
  return def.pieces[0] ?? 'pawn';
}

export interface AbilityCardProps {
  abilityId: AbilityId;
  act: ActNumber;
  size?: CardSize;
  /** Show the ability on this piece type when it fits (e.g. the piece you're buying for). */
  on?: PieceType;
  sold?: boolean;
  lift?: boolean;
  footer?: ReactNode;
  /** Show the item on its own instead of on a piece. */
  itemOnly?: boolean;
}

export function AbilityCard({ abilityId, act, size, on, sold, lift, footer, itemOnly }: AbilityCardProps) {
  const def = getAbility(abilityId);
  const type = showOn(def, on);
  const art = itemOnly ? (
    <Paths paths={itemPaths(abilityId, act)} />
  ) : (
    <PieceLayers layers={pieceLayers(type, 'white', [abilityId], act)} />
  );
  return (
    <Card
      kind={def.rarity}
      name={def.name}
      fits={fitsText(def.pieces)}
      description={def.description}
      limit={limitText(def)}
      art={art}
      act={act}
      {...(size ? { size } : {})}
      {...(sold ? { sold } : {})}
      {...(lift ? { lift } : {})}
      {...(footer ? { footer } : {})}
    />
  );
}
