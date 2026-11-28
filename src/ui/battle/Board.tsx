import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { RARITIES } from '../../content';
import { getAbility, isReady, type GameState, type PieceType, type Square } from '../../engine';
import type { Effect } from './useBattle';
import type { View, ViewPiece } from './view';

/** Filled chess glyphs; U+FE0E asks for text (not emoji) presentation, which matters on iOS. */
const GLYPH: Record<PieceType, string> = {
  king: '♚︎',
  queen: '♛︎',
  rook: '♜︎',
  bishop: '♝︎',
  knight: '♞︎',
  pawn: '♟︎',
};

const LONG_PRESS_MS = 450;

/** A single piece picture outside the board (promotion choices, rewards). */
export function PieceIcon({ type, side = 'white', className }: { type: PieceType; side?: 'white' | 'black'; className?: string }) {
  return (
    <svg viewBox="0 0 1 1" className={`piece-icon piece-${side}${className ? ` ${className}` : ''}`} aria-hidden="true">
      <text x={0.5} y={0.56} textAnchor="middle" dominantBaseline="central" className="glyph">
        {GLYPH[type]}
      </text>
    </svg>
  );
}

export interface BoardProps {
  game: GameState;
  view: View;
  selected: string | null;
  highlights: { dest: Set<Square>; capture: Set<Square>; ask: Set<Square>; check: Set<Square>; viaAbility: Set<Square> };
  lastMove: { from: Square; to: Square } | null;
  effects: Effect[];
  onTap(sq: Square): void;
  onInfo(sq: Square): void;
  /** Fog of War: squares whose enemy pieces the player can't see. */
  fogged?: Set<Square>;
  /** Fog Lantern: the enemy's planned move. */
  plan?: { from: Square; to: Square } | null;
}

export function Board({ game, view, selected, highlights, lastMove, effects, onTap, onInfo, fogged, plan }: BoardProps) {
  const { width: w, height: h } = game;
  const svgRef = useRef<SVGSVGElement>(null);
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
        {blocked && <path d={`M${x + 0.2} ${y + 0.2}L${x + 0.8} ${y + 0.8}M${x + 0.8} ${y + 0.2}L${x + 0.2} ${y + 0.8}`} className="sq-blocked-mark" />}
        {hazard && (
          <>
            <rect x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} rx={0.18} className="sq-hazard" />
            <text x={x + 0.5} y={y + 0.62} textAnchor="middle" className="sq-hazard-mark">
              !
            </text>
          </>
        )}
        {lastMove && (lastMove.from === sq || lastMove.to === sq) && <rect x={x} y={y} width={1} height={1} className="sq-last" />}
        {inFog && <rect x={x} y={y} width={1} height={1} className="sq-fog" />}
        {plan && (plan.from === sq || plan.to === sq) && <rect x={x + 0.04} y={y + 0.04} width={0.92} height={0.92} rx={0.1} className="sq-plan" />}
        {highlights.check.has(sq) && <rect x={x} y={y} width={1} height={1} className="sq-check" />}
        {selected && view[selected]?.square === sq && <rect x={x} y={y} width={1} height={1} className="sq-selected" />}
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
  for (let x = 0; x < w; x++) coords.push(<text key={`f${x}`} x={x + 0.94} y={h - 0.06} className="coord" textAnchor="end">{'abcdefghijklmnopqrstuvwxyz'[x]}</text>);
  for (let y = 0; y < h; y++) coords.push(<text key={`r${y}`} x={0.05} y={y + 0.2} className="coord">{h - y}</text>);

  const pieces = Object.values(view)
    .filter((p) => !(p.side === 'black' && fogged?.has(p.square)))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => <PieceGlyph key={p.id} piece={p} at={pos(p.square)} />);

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={`0 0 ${w} ${h}`}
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
      <g className="effects" pointerEvents="none">
        {effects.map((fx) => (
          <EffectMark key={fx.id} effect={fx} at={fx.square === null ? null : pos(fx.square)} w={w} h={h} />
        ))}
      </g>
    </svg>
  );
}

function PieceGlyph({ piece, at }: { piece: ViewPiece; at: { x: number; y: number } }) {
  const cls = ['piece', `piece-${piece.side}`, piece.leaving ? 'leaving' : '', piece.arriving ? 'arriving' : ''].join(' ');
  return (
    <g className={cls} style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
      <g className="piece-body">
        <text x={0.5} y={0.56} textAnchor="middle" dominantBaseline="central" className="glyph">
          {GLYPH[piece.type]}
        </text>
        {piece.abilities.map((a, i) => {
          const def = getAbility(a.id);
          return (
            <circle
              key={a.id}
              cx={0.84 - i * 0.2}
              cy={0.16}
              r={0.085}
              className={isReady(a, def) ? 'badge' : 'badge badge-spent'}
              style={{ fill: RARITIES[def.rarity].glow }}
            />
          );
        })}
      </g>
    </g>
  );
}

function EffectMark({ effect, at, w, h }: { effect: Effect; at: { x: number; y: number } | null; w: number; h: number }) {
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
      return <circle cx={cx} cy={cy} r={0.45} className="fx-ring" style={{ stroke: effect.color }} />;
    case 'burst':
      return <circle cx={cx} cy={cy} r={0.3} className="fx-burst" style={{ fill: effect.color }} />;
    default:
      return null;
  }
}
