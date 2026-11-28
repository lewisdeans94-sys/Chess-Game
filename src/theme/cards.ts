/**
 * Card art: a chunky pixel frame in the rarity's material, a name plate along the top, an art
 * window with the act's dithered sky, and a rarity gem on the bottom edge. One card pixel is the
 * same size as one sprite pixel, so pieces and items drawn in the window match the frame.
 */
import { RARITIES } from '../content';
import type { Rarity } from '../engine';
import { gridToPaths, type Grid, type PixelPath } from './compose';
import { ACT_THEMES, ditherDisc, ditherGradient, type ActNumber } from './palettes';

export type CardKind = Rarity | 'relic' | 'recruit';

export const CARD_WIDTH = 36;
export const CARD_HEIGHT = 56;
/** Inside of the art window, in card pixels. */
export const CARD_ART = { x: 5, y: 10, w: 26, h: 20 } as const;
/** Where an 18×18 piece or item box sits in the art window. */
export const CARD_ART_BOX = { x: CARD_ART.x + (CARD_ART.w - 18) / 2, y: CARD_ART.y + CARD_ART.h - 19 } as const;

/** Frame materials (light, mid, dark): iron, bronze, steel, amethyst, gold; teal for relics, wood for recruits. */
export const CARD_FRAMES: Record<CardKind, readonly [string, string, string]> = {
  common: ['#e2e6ee', '#a3abbb', '#6c7590'],
  uncommon: ['#f5bd72', '#c98439', '#8d5426'],
  rare: ['#cfe0ff', '#7fa6e6', '#46659e'],
  epic: ['#dcc2ff', '#a77ae6', '#6a429f'],
  legendary: ['#ffe38c', '#f2b63c', '#b97a1e'],
  relic: ['#9fe3d2', '#4fae9a', '#2b6f63'],
  recruit: ['#dca263', '#a8693b', '#74432a'],
};

/** Text colour that reads on each name plate. */
export const CARD_PLATE_TEXT: Record<CardKind, string> = {
  common: '#1a1220',
  uncommon: '#1a1220',
  rare: '#10182c',
  epic: '#ffffff',
  legendary: '#1a1220',
  relic: '#0e2723',
  recruit: '#ffffff',
};

export const CARD_INK = '#1a1220';
export const CARD_FACE = '#2a2135';

export function cardGlow(kind: CardKind): string {
  return kind === 'relic' || kind === 'recruit' ? CARD_FRAMES[kind][0] : RARITIES[kind].glow;
}

function darken(hex: string, f: number): string {
  return `#${hex
    .slice(1)
    .match(/../g)!
    .map((h) => Math.round(parseInt(h, 16) * f).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The card's frame, plate, art backdrop and gem as SVG paths in card pixels (36×56). */
export function cardPixels(kind: CardKind, act: ActNumber): PixelPath[] {
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const [L, M, D] = CARD_FRAMES[kind];
  const grid: Grid = new Map();
  const put = (x: number, y: number, c: string) => grid.set(`${x},${y}`, c);
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, c);
  };
  const clear = (x: number, y: number) => grid.delete(`${x},${y}`);

  // Face, outline with clipped corners, bevel (light top/left, dark bottom/right), inner ink line.
  rect(1, 1, W - 2, H - 2, CARD_FACE);
  rect(1, 0, W - 2, 1, CARD_INK);
  rect(1, H - 1, W - 2, 1, CARD_INK);
  rect(0, 1, 1, H - 2, CARD_INK);
  rect(W - 1, 1, 1, H - 2, CARD_INK);
  rect(1, 1, W - 2, 1, L);
  rect(1, 1, 1, H - 2, L);
  rect(1, H - 2, W - 2, 1, D);
  rect(W - 2, 1, 1, H - 2, D);
  rect(2, 2, W - 4, 1, M);
  rect(2, 2, 1, H - 4, M);
  rect(2, H - 3, W - 4, 1, M);
  rect(W - 3, 2, 1, H - 4, M);
  rect(3, 3, W - 6, 1, CARD_INK);
  rect(3, 3, 1, H - 6, CARD_INK);
  rect(3, H - 4, W - 6, 1, CARD_INK);
  rect(W - 4, 3, 1, H - 6, CARD_INK);
  for (const [x, y] of [
    [1, 1],
    [W - 2, 1],
    [1, H - 2],
    [W - 2, H - 2],
  ] as const)
    put(x, y, CARD_INK);

  // Name plate forming the top edge (rows 0..7).
  for (let y = 0; y < 8; y++) for (let x = 0; x < W; x++) clear(x, y);
  rect(1, 0, W - 2, 8, CARD_INK);
  rect(0, 1, 1, 6, CARD_INK);
  rect(W - 1, 1, 1, 6, CARD_INK);
  rect(1, 1, W - 2, 6, M);
  rect(1, 1, W - 2, 1, L);
  rect(1, 1, 1, 6, L);
  rect(1, 6, W - 2, 1, D);
  rect(W - 2, 1, 1, 6, D);
  put(1, 1, CARD_INK);
  put(W - 2, 1, CARD_INK);
  rect(2, 7, W - 4, 1, CARD_INK);

  // Art window: ink border, dithered act sky, a soft glow in the card's colour, a floor.
  const theme = ACT_THEMES[act];
  const { x: ax, y: ay, w: aw, h: ah } = CARD_ART;
  rect(ax - 1, ay - 1, aw + 2, ah + 2, CARD_INK);
  const sky = theme.sky.slice(0, 5);
  ditherGradient(aw, ah, sky).forEach((row, j) => row.forEach((i, k) => put(ax + k, ay + j, sky[i]!)));
  for (const [x, y] of ditherDisc(aw / 2, ah / 2 + 2, 9, 8, 0.6)) if (x >= 0 && x < aw && y >= 0 && y < ah) put(ax + x, ay + y, cardGlow(kind));
  rect(ax, ay + ah - 3, aw, 3, sky[sky.length - 1]!);
  rect(ax, ay + ah - 3, aw, 1, sky[sky.length - 2]!);

  // Dotted divider under the fits line.
  for (let x = 8; x < W - 8; x += 2) put(x, 35, '#3a2f48');

  // Gem on the bottom edge.
  const g = cardGlow(kind);
  const gem = ['.KKKKK.', 'KHHGGdK', 'KHGGGdK', '.KGGdK.', '..KdK..', '...K...'];
  gem.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '.') return;
      put(14 + x, H - 7 + y, c === 'K' ? CARD_INK : c === 'H' ? '#ffffff' : c === 'd' ? darken(g, 0.62) : g);
    }),
  );
  return gridToPaths(grid, W, H);
}

/** Simple art for non-ability cards, drawn from letter grids into an 18×18 box. */
const ICONS = {
  // A relic: an amulet on a chain with a teal stone.
  relic: {
    rows: ['....K....K....', '.....K..K.....', '......KK......', '.....KggK.....', '....KgGGgK....', '...KgTTTTgK...', '...KgTWTTgK...', '...KgTTTSgK...', '...KgTTSSgK...', '....KgSSgK....', '.....KggK.....', '......KK......'],
    colors: { K: CARD_INK, g: '#b97a1e', G: '#ffe38c', T: '#4fae9a', W: '#c8f5e9', S: '#2b6f63' } as Record<string, string>,
  },
  // Gold: a stack of coins.
  gold: {
    rows: ['....KKKKKK....', '...KGGGGGgK...', '...KGHGGGgK...', '...KKKKKKKK...', '..KGGGGGGGgK..', '..KGHGGGGGgK..', '..KKKKKKKKKK..', '.KGGGGGGGGGgK.', '.KGHGGGGGGGgK.', '.KggggggggggK.', '..KKKKKKKKKK..'],
    colors: { K: '#3a2010', G: '#ffd35c', H: '#fff2b8', g: '#b97a1e' } as Record<string, string>,
  },
} as const;

export type CardIcon = keyof typeof ICONS;

export function iconPixels(icon: CardIcon): PixelPath[] {
  const { rows, colors } = ICONS[icon];
  const grid: Grid = new Map();
  const w = rows[0]!.length;
  const x0 = Math.floor((18 - w) / 2);
  const y0 = 18 - rows.length - 1;
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '.' && colors[c]) grid.set(`${x0 + x},${y0 + y}`, colors[c]);
    }),
  );
  return gridToPaths(grid, 18, 18);
}
