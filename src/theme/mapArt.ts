/**
 * Pixel art for the act map: a dithered act sky, dotted paths, and round node badges with an icon
 * per node kind (the boss badge shows the boss's own piece). Pure: positions and states in, SVG
 * path data out, in map pixels.
 */
import type { BossId, NodeKind } from '../content';
import type { PieceType } from '../engine';
import { composePiece, gridToPaths, type Grid, type PixelPath } from './compose';
import { ACT_THEMES, ditherGradient, piecePalette, type ActNumber } from './palettes';

/** The piece that stands for each boss (map badge, Almanac). */
export const BOSS_PIECE: Record<BossId, PieceType> = { twinQueens: 'queen', necromancer: 'bishop', usurper: 'king' };

export const MAP_WIDTH = 104;
export const MAP_HEIGHT = 172;
const INK = '#1a1220';

/** Map-pixel centre of a node. */
export function mapNodePosition(floor: number, lane: number, floors: number): { x: number; y: number } {
  if (floor > floors) return { x: 16 + lane * 24, y: 20 };
  return { x: 16 + lane * 24, y: MAP_HEIGHT - 16 - (floor - 1) * 23 };
}

export function mapNodeRadius(kind: NodeKind): number {
  return kind === 'boss' ? 12 : 7;
}

const ICONS: Record<Exclude<NodeKind, 'boss'>, readonly string[]> = {
  skirmish: ['X.......X', '.X.....X.', '..X...X..', '...X.X...', '....X....', '...X.X...', '.XX...XX.', 'XX.....XX', 'X.......X'],
  elite: ['X.......X', 'XX.....XX', '.XXXXXXX.', '.X..X..X.', '.XXXXXXX.', '..XX.XX..', '..XXXXX..', '..X.X.X..', '.........'],
  merchant: ['..XXXXX..', '.X.....X.', 'X..XXX..X', 'X..X....X', 'X..XXX..X', 'X....X..X', 'X..XXX..X', '.X.....X.', '..XXXXX..'],
  mystery: ['..XXXXX..', '.XX...XX.', '.....XX..', '....XX...', '...XX....', '...XX....', '.........', '...XX....', '...XX....'],
  camp: ['....X....', '...XXX...', '..XX.XX..', '..X...X..', '.XX...XX.', '.X..X..X.', 'XX.XXX.XX', 'X..XXX..X', 'XXXXXXXXX'],
  treasure: ['.........', '.XXXXXXX.', 'X.......X', 'XXXXXXXXX', 'X...X...X', 'X..XXX..X', 'X...X...X', 'X.......X', 'XXXXXXXXX'],
  puzzle: ['XXX...XXX', 'XXX...XXX', 'XXX...XXX', '...XXX...', '...XXX...', '...XXX...', 'XXX...XXX', 'XXX...XXX', 'XXX...XXX'],
};

export const NODE_COLORS: Record<NodeKind, { fill: string; icon: string }> = {
  skirmish: { fill: '#4a3d5c', icon: '#f4e2c4' },
  elite: { fill: '#8a2427', icon: '#ffd9d0' },
  merchant: { fill: '#8d5426', icon: '#ffe38c' },
  mystery: { fill: '#5a3d8a', icon: '#e6d4ff' },
  camp: { fill: '#2f5a3a', icon: '#c9f08a' },
  treasure: { fill: '#74432a', icon: '#ffd35c' },
  puzzle: { fill: '#2e4a66', icon: '#cfe0ff' },
  boss: { fill: '#3a1830', icon: '#ffffff' },
};

export interface MapArtNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  visited: boolean;
  /** Not reachable and not visited: drawn dimmer. */
  dim: boolean;
}

export interface MapArtInput {
  act: ActNumber;
  nodes: MapArtNode[];
  /** Pairs of node ids. */
  edges: [string, string][];
  /** Edges on the route taken (drawn solid gold). */
  walked: Set<string>;
  /** Edges leading to reachable nodes (drawn bright). */
  open: Set<string>;
  /** The boss's piece, for its badge. */
  bossPiece: PieceType;
}

export const edgeKey = (a: string, b: string) => `${a}>${b}`;

function disc(grid: Grid, cx: number, cy: number, r: number, color: string) {
  for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) if (Math.hypot(x, y) <= r + 0.3) grid.set(`${cx + x},${cy + y}`, color);
}

/** A node badge into a grid: ink outline, ring (gold when visited), fill, icon. */
function badge(grid: Grid, n: MapArtNode, bossPiece: PieceType, act: ActNumber) {
  const r = mapNodeRadius(n.kind);
  const c = NODE_COLORS[n.kind];
  disc(grid, n.x, n.y, r + 1, INK);
  disc(grid, n.x, n.y, r, n.visited ? '#ffd35c' : INK);
  disc(grid, n.x, n.y, r - 1, c.fill);
  if (n.kind === 'boss') {
    for (const layer of composePiece(bossPiece, [], piecePalette('black', act), { shadow: false })) {
      for (const p of layer.paths) {
        for (const m of p.d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
          const [x0, y0, len] = [Number(m[1]), Number(m[2]), Number(m[3])];
          for (let i = 0; i < len; i++) grid.set(`${n.x - 9 + x0 + i},${n.y - 10 + y0}`, p.color);
        }
      }
    }
    return;
  }
  const icon = n.dim ? `${c.icon}88` : c.icon;
  ICONS[n.kind].forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === 'X') grid.set(`${n.x - 4 + i},${n.y - 4 + j}`, icon);
    }),
  );
}

/** The whole map picture: sky, hills, paths and badges. */
export function mapPixels(input: MapArtInput): PixelPath[] {
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  const grid: Grid = new Map();
  const sky = ACT_THEMES[input.act].sky;
  ditherGradient(W, H, sky).forEach((row, y) => row.forEach((i, x) => grid.set(`${x},${y}`, sky[i]!)));
  for (let x = 0; x < W; x++) {
    const top = Math.round(H - 8 + Math.sin(x * 0.3) * 2 + Math.sin(x * 0.9));
    for (let y = top; y < H; y++) grid.set(`${x},${y}`, '#2a1426');
  }
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  for (const [a, b] of input.edges) {
    const na = byId.get(a);
    const nb = byId.get(b);
    if (!na || !nb) continue;
    const key = edgeKey(a, b);
    const walked = input.walked.has(key);
    const open = input.open.has(key);
    const color = walked ? '#ffd35c' : open ? '#fff3c4' : '#f6e4c6';
    const ra = mapNodeRadius(na.kind) + 2;
    const rb = mapNodeRadius(nb.kind) + 2;
    const steps = Math.ceil(Math.hypot(nb.x - na.x, nb.y - na.y));
    for (let t = 0; t <= steps; t++) {
      const x = Math.round(na.x + ((nb.x - na.x) * t) / steps);
      const y = Math.round(na.y + ((nb.y - na.y) * t) / steps);
      if (Math.hypot(x - na.x, y - na.y) <= ra || Math.hypot(x - nb.x, y - nb.y) <= rb) continue;
      if (!walked && !open && t % 3 === 2) continue;
      if (!walked && !open && t % 3 === 1) continue;
      grid.set(`${x},${y}`, color);
    }
  }
  for (const n of input.nodes) badge(grid, n, input.bossPiece, input.act);
  return gridToPaths(grid, W, H);
}

/** A ring just outside a node, for the selected and reachable highlights. */
export function nodeRingPixels(x: number, y: number, r: number, color: string): PixelPath[] {
  const grid: Grid = new Map();
  for (let dy = -r - 3; dy <= r + 3; dy++) {
    for (let dx = -r - 3; dx <= r + 3; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > r + 1.6 && d <= r + 2.6) grid.set(`${x + dx},${y + dy}`, color);
    }
  }
  return gridToPaths(grid, MAP_WIDTH, MAP_HEIGHT);
}

/** One node badge on its own, centred in a 17×17 box (for the legend and cards). */
export function nodeBadgePixels(kind: Exclude<NodeKind, 'boss'>): PixelPath[] {
  const grid: Grid = new Map();
  badge(grid, { id: kind, kind, x: 8, y: 8, visited: false, dim: false }, 'pawn', 1);
  return gridToPaths(grid, 17, 17);
}
