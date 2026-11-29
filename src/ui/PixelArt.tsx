import type { AbilityId, PieceType, Side } from '../engine';
import type { RelicId } from '../content';
import { composeItem, composePiece, piecePalette, relicPixels, SQUARE_PIXELS, type ActNumber, type PixelLayer, type PixelPath } from '../theme';

const pieceCache = new Map<string, PixelLayer[]>();
const itemCache = new Map<string, PixelPath[]>();
const relicCache = new Map<RelicId, PixelPath[]>();

export function relicPaths(id: RelicId): PixelPath[] {
  let paths = relicCache.get(id);
  if (!paths) {
    paths = relicPixels(id);
    relicCache.set(id, paths);
  }
  return paths;
}

/** Layers for a piece with its items, memoised (the combinations are few). */
export function pieceLayers(type: PieceType, side: Side, abilities: readonly AbilityId[], act: ActNumber, shadow = true): PixelLayer[] {
  const key = `${type}|${side}|${act}|${shadow ? 1 : 0}|${abilities.join(',')}`;
  let layers = pieceCache.get(key);
  if (!layers) {
    layers = composePiece(type, abilities, piecePalette(side, act), { shadow });
    pieceCache.set(key, layers);
  }
  return layers;
}

export function itemPaths(abilityId: AbilityId, act: ActNumber): PixelPath[] {
  const key = `${abilityId}|${act}`;
  let paths = itemCache.get(key);
  if (!paths) {
    paths = composeItem(abilityId, piecePalette('white', act));
    itemCache.set(key, paths);
  }
  return paths;
}

export function Paths({ paths }: { paths: readonly PixelPath[] }) {
  return (
    <>
      {paths.map((p) => (
        <path key={p.color} d={p.d} fill={p.color} />
      ))}
    </>
  );
}

/**
 * Piece layers in square-local pixel units (an 18×18 box). `dim` lists abilities that are spent or
 * recharging; their items are drawn faded.
 */
export function PieceLayers({ layers, dim }: { layers: readonly PixelLayer[]; dim?: ReadonlySet<AbilityId> }) {
  return (
    <>
      {layers.map((l) => (
        <g key={l.key} opacity={l.abilityId && dim?.has(l.abilityId) ? 0.4 : undefined}>
          <Paths paths={l.paths} />
        </g>
      ))}
    </>
  );
}

/** A standalone pixel piece (promotion choices, rewards, army lists). */
export function PixelPiece({
  type,
  side = 'white',
  abilities = [],
  act = 1,
  className,
  title,
}: {
  type: PieceType;
  side?: Side;
  abilities?: readonly AbilityId[];
  act?: ActNumber;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${SQUARE_PIXELS} ${SQUARE_PIXELS}`}
      className={`pixel-art${className ? ` ${className}` : ''}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <PieceLayers layers={pieceLayers(type, side, abilities, act)} />
    </svg>
  );
}

/** A standalone ability item (cards, lists). */
export function PixelItem({ abilityId, act = 1, className }: { abilityId: AbilityId; act?: ActNumber; className?: string }) {
  return (
    <svg viewBox={`0 0 ${SQUARE_PIXELS} ${SQUARE_PIXELS}`} className={`pixel-art${className ? ` ${className}` : ''}`} shapeRendering="crispEdges" aria-hidden="true">
      <Paths paths={itemPaths(abilityId, act)} />
    </svg>
  );
}

/** A standalone relic icon (chips, lists). */
export function PixelRelic({ id, className }: { id: RelicId; className?: string }) {
  return (
    <svg viewBox={`0 0 ${SQUARE_PIXELS} ${SQUARE_PIXELS}`} className={`pixel-art${className ? ` ${className}` : ''}`} shapeRendering="crispEdges" aria-hidden="true">
      <Paths paths={relicPaths(id)} />
    </svg>
  );
}
