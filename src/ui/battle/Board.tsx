import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { getAbility, isReady, type GameState, type PieceType, type Square } from '../../engine';
import { ACT_THEMES, SQUARE_PIXELS, type ActNumber } from '../../theme';
import { itemPaths, Paths, PieceLayers, pieceLayers, PixelPiece } from '../PixelArt';
import type { Effect } from './useBattle';
import type { View, ViewPiece } from './view';

/** One sprite pixel as a fraction of a board square. */
const PX = 1 / SQUARE_PIXELS;

const LONG_PRESS_MS = 450;

/** A single piece picture outside the board (promotion choices, rewards). */
export function PieceIcon({ type, side = 'white', className, act = 1 }: { type: PieceType; side?: 'white' | 'black'; className?: string; act?: ActNumber }) {
  return <PixelPiece type={type} side={side} act={act} className={`piece-icon${className ? ` ${className}` : ''}`} />;
}

/**
 * Pixel art only looks right at whole-number scales, so the board's square size is snapped to a
 * multiple of the sprite size in device pixels (the board shrinks a little rather than blur).
 */
function useSnappedSize(ref: React.RefObject<SVGSVGElement | null>, squares: number): number | null {
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const measure = () => {
      const avail = Math.min(parent.clientWidth, parent.clientHeight || parent.clientWidth);
      if (avail <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      const scale = Math.max(1, Math.floor((avail * dpr) / (squares * SQUARE_PIXELS)));
      setSize((scale * squares * SQUARE_PIXELS) / dpr);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [ref, squares]);
  return size;
}

export interface BoardProps {
  game: GameState;
  view: View;
  selected: string | null;
  highlights: { dest: Set<Square>; capture: Set<Square>; ask: Set<Square>; check: Set<Square>; viaAbility: Set<Square>; gold?: Map<Square, number> };
  /** The player's pieces the enemy could capture next move (danger marks). */
  danger?: Set<Square>;
  lastMove: { from: Square; to: Square } | null;
  effects: Effect[];
  onTap(sq: Square): void;
  onInfo(sq: Square): void;
  /** Fog of War: squares whose enemy pieces the player can't see. */
  fogged?: Set<Square>;
  /** Fog Lantern: the enemy's planned move. */
  plan?: { from: Square; to: Square } | null;
  /** Act palette for squares and piece lighting. */
  act?: ActNumber;
}

export function Board({ game, view, selected, highlights, lastMove, effects, onTap, onInfo, fogged, plan, danger, act = 1 }: BoardProps) {
  const { width: w, height: h } = game;
  const svgRef = useRef<SVGSVGElement>(null);
  const snapped = useSnappedSize(svgRef, Math.max(w, h));
  const theme = ACT_THEMES[act];
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; fired: boolean; sq: Square | null }>({ timer: null, fired: false, sq: null });

  /** Screen (x, y) of a square's top-left corner, white at the bottom. */
  const pos = (sq: Square) => ({ x: sq % w, y: h - 1 - Math.floor(sq / w) });

  const squareFromEvent = (e: { clientX: number; clientY: number }): Square | null => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * w);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * h);
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    return (h - 1 - y) * w + x;
  };

  const clearPress = () => {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const sq = squareFromEvent(e);
    press.current = { timer: null, fired: false, sq };
    if (sq === null) return;
    press.current.timer = setTimeout(() => {
      press.current.fired = true;
      onInfo(sq);
    }, LONG_PRESS_MS);
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    clearPress();
    const sq = squareFromEvent(e);
    if (!press.current.fired && sq !== null && sq === press.current.sq) onTap(sq);
  };

  const squares = [];
  for (let sq = 0; sq < w * h; sq++) {
    const { x, y } = pos(sq);
    const dark = (x + y) % 2 === 1;
    const blocked = game.terrain[sq] === 'blocked';
    const hazard = game.terrain[sq] === 'hazard';
    const occupantId = game.squares[sq];
    const inFog = fogged?.has(sq) ?? false;
    const rawOccupant = occupantId ? game.pieces[occupantId] : undefined;
    const occupant = rawOccupant && !(inFog && rawOccupant.side === 'black') ? rawOccupant : undefined;
    const label = `${'abcdefghijklmnopqrstuvwxyz'[sq % w]}${Math.floor(sq / w) + 1}${occupant ? `, ${occupant.side === 'white' ? 'your' : 'enemy'} ${occupant.type}` : ''}${blocked ? ', blocked' : hazard ? ', hazard' : ''}`;
    squares.push(
      <g key={sq} aria-label={label} role="gridcell">
        <rect x={x} y={y} width={1} height={1} className={blocked ? 'sq sq-blocked' : dark ? 'sq sq-dark' : 'sq sq-light'} />
        {blocked && (
          <g transform={`translate(${x} ${y}) scale(${PX})`} shapeRendering="crispEdges" className="sq-blocked-art">
            <path d="M0 0h18v1h-18zM0 0h1v18h-1z" className="px-hi" />
            <path d="M0 17h18v1h-18zM17 0h1v18h-1z" className="px-lo" />
            <path d="M3 5h5v1h-5zM10 5h5v1h-5zM6 9h6v1h-6zM2 13h5v1h-5zM10 13h6v1h-6z" className="px-lo" />
          </g>
        )}
        {hazard && (
          <g transform={`translate(${x} ${y}) scale(${PX})`} shapeRendering="crispEdges">
            <path d="M3 2h12v1h1v12h-1v1h-12v-1h-1v-12h1z" className="sq-hazard" />
            <path d="M8 5h2v6h-2zM8 12h2v2h-2z" className="sq-hazard-mark" />
          </g>
        )}
        {lastMove && (lastMove.from === sq || lastMove.to === sq) && <rect x={x} y={y} width={1} height={1} className="sq-last" />}
        {inFog && <rect x={x} y={y} width={1} height={1} className="sq-fog" />}
        {plan && (plan.from === sq || plan.to === sq) && <rect x={x + 0.04} y={y + 0.04} width={0.92} height={0.92} rx={0.1} className="sq-plan" />}
        {highlights.check.has(sq) && <rect x={x} y={y} width={1} height={1} className="sq-check" />}
        {selected && view[selected]?.square === sq && <rect x={x} y={y} width={1} height={1} className="sq-selected" />}
        {danger?.has(sq) && (
          <g transform={`translate(${x} ${y}) scale(${PX})`} shapeRendering="crispEdges" aria-hidden="true">
            <path d="M0 0h7v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1z" className="sq-danger-edge" />
            <path d="M0 0h6v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1z" className="sq-danger" />
          </g>
        )}
        {highlights.ask.has(sq) && <rect x={x + 0.06} y={y + 0.06} width={0.88} height={0.88} rx={0.12} className="sq-ask" />}
        {highlights.dest.has(sq) &&
          (highlights.capture.has(sq) && !inFog ? (
            <circle cx={x + 0.5} cy={y + 0.5} r={0.42} className={highlights.viaAbility.has(sq) ? 'sq-capture sq-via-ability' : 'sq-capture'} />
          ) : highlights.viaAbility.has(sq) ? (
            <circle cx={x + 0.5} cy={y + 0.5} r={0.16} className="sq-dest sq-via-ability" />
          ) : (
            <circle cx={x + 0.5} cy={y + 0.5} r={0.14} className="sq-dest" />
          ))}
      </g>,
    );
  }

  const coords = [];
  // Coordinates take the opposite square colour, like a printed board.
  const coordClass = (x: number, y: number) => `coord ${(x + y) % 2 === 1 ? 'coord-on-dark' : 'coord-on-light'}`;
  for (let x = 0; x < w; x++)
    coords.push(
      <text key={`f${x}`} x={x + 0.95} y={h - 0.05} className={coordClass(x, h - 1)} textAnchor="end">
        {'abcdefghijklmnopqrstuvwxyz'[x]}
      </text>,
    );
  for (let y = 0; y < h; y++)
    coords.push(
      <text key={`r${y}`} x={0.05} y={y + 0.19} className={coordClass(0, y)}>
        {h - y}
      </text>,
    );

  const pieces = Object.values(view)
    .filter((p) => !(p.side === 'black' && fogged?.has(p.square)))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => <PixelPieceOnBoard key={p.id} piece={p} at={pos(p.square)} act={act} />);

  const style = {
    '--sq-light': theme.light,
    '--sq-dark': theme.dark,
    '--sq-blocked': theme.blocked,
    '--sq-hazard': theme.hazard,
    '--sq-hazard-mark': theme.hazardMark,
    ...(snapped ? { width: `${snapped}px`, height: `${snapped}px` } : {}),
  } as CSSProperties;

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={`0 0 ${w} ${h}`}
      style={style}
      role="grid"
      aria-label="Battle board"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={clearPress}
      onPointerCancel={clearPress}
      onContextMenu={(e) => {
        e.preventDefault();
        const sq = squareFromEvent(e);
        if (sq !== null) onInfo(sq);
      }}
    >
      {squares}
      {coords}
      <g className="pieces">{pieces}</g>
      {highlights.gold && highlights.gold.size > 0 && (
        <g className="gold-tags" pointerEvents="none" aria-hidden="true">
          {[...highlights.gold].map(([sq, g]) => {
            const { x, y } = pos(sq);
            return (
              <text key={sq} x={x + 0.96} y={y + 0.2} textAnchor="end" className="gold-tag">
                +{g}g
              </text>
            );
          })}
        </g>
      )}
      <g className="effects" pointerEvents="none">
        {effects.map((fx) => (
          <EffectMark key={fx.id} effect={fx} at={fx.square === null ? null : pos(fx.square)} w={w} h={h} act={act} />
        ))}
      </g>
    </svg>
  );
}

function PixelPieceOnBoard({ piece, at, act }: { piece: ViewPiece; at: { x: number; y: number }; act: ActNumber }) {
  const cls = ['piece', `piece-${piece.side}`, piece.leaving ? 'leaving' : '', piece.arriving ? 'arriving' : ''].join(' ');
  const layers = pieceLayers(piece.type, piece.side, piece.abilities.map((a) => a.id), act);
  const dim = new Set(piece.abilities.filter((a) => !isReady(a, getAbility(a.id))).map((a) => a.id));
  return (
    <g className={cls} style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
      <g className="piece-body">
        <g transform={`scale(${PX})`} shapeRendering="crispEdges">
          <PieceLayers layers={layers} dim={dim} />
        </g>
      </g>
    </g>
  );
}

/** Directions for capture shards, in sprite pixels. */
const SHARDS = [
  [-7, -9],
  [6, -10],
  [10, -2],
  [-10, -1],
  [-6, 7],
  [7, 8],
  [0, -12],
  [1, 10],
] as const;

function EffectMark({ effect, at, w, h, act }: { effect: Effect; at: { x: number; y: number } | null; w: number; h: number; act: ActNumber }) {
  if (effect.kind === 'flash' || !at) return <rect x={0} y={0} width={w} height={h} className="fx-flash" style={{ fill: effect.color }} />;
  const cx = at.x + 0.5;
  const cy = at.y + 0.5;
  switch (effect.kind) {
    case 'float':
      return (
        <text x={cx} y={cy} textAnchor="middle" className="fx-float" style={{ fill: effect.color }}>
          {effect.text}
        </text>
      );
    case 'ring':
      return (
        <g transform={`translate(${at.x} ${at.y}) scale(${PX})`} shapeRendering="crispEdges">
          <path d="M1 1h16v16h-16zM3 3v12h12v-12z" fillRule="evenodd" className="fx-ring" style={{ fill: effect.color }} />
        </g>
      );
    case 'burst':
      return <circle cx={cx} cy={cy} r={0.3} className="fx-burst" style={{ fill: effect.color }} />;
    case 'shards':
      return (
        <g transform={`translate(${at.x} ${at.y}) scale(${PX})`} shapeRendering="crispEdges">
          {SHARDS.map(([dx, dy], i) => (
            <rect key={i} x={8} y={8} width={2} height={2} className="fx-shard" style={{ fill: effect.color, '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties} />
          ))}
        </g>
      );
    case 'item':
      return effect.abilityId ? (
        <g transform={`translate(${at.x} ${at.y - 0.35})`}>
          <g className="fx-item">
            <g transform={`scale(${PX})`} shapeRendering="crispEdges">
              <Paths paths={itemPaths(effect.abilityId, act)} />
            </g>
          </g>
        </g>
      ) : null;
    default:
      return null;
  }
}
