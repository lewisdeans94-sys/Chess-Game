/**
 * Builds a piece picture from its sprite and the items of its abilities, as layers of SVG path
 * data in square-local pixel coordinates (an 18×18 square, the sprite at x = 1). Pure: the same
 * inputs always give the same layers, so the UI can memoise them.
 */
import { ABILITY_BY_ID, RARITIES } from '../content';
import type { AbilityId, PieceType } from '../engine';
import { ITEM_ART, type ItemArt, type ItemSlot } from './items';
import type { PiecePalette } from './palettes';
import { bodySpan, PIECE_SPRITES, SHADOW_ROW, SPRITE_HEIGHT, SPRITE_WIDTH, SQUARE_PIXELS } from './sprites';

export interface PixelPath {
  color: string;
  /** SVG path data: one rectangle per horizontal run of same-coloured pixels. */
  d: string;
}

export interface PixelLayer {
  /** 'body', or the ability id of an item. */
  key: string;
  abilityId: AbilityId | null;
  paths: PixelPath[];
}

export interface Placement {
  abilityId: AbilityId;
  slot: ItemSlot;
  /** 0 = left (the item as drawn), 1 = right (mirrored). */
  side: 0 | 1;
}

/** Where each ability's item goes. A second item wanting the same side as an earlier one takes the other. */
export function placeItems(abilityIds: readonly AbilityId[]): Placement[] {
  const region = (slot: ItemSlot) => (slot === 'back' ? 'back' : slot === 'engraving' ? 'engraving' : 'front');
  const out: Placement[] = [];
  for (const abilityId of abilityIds) {
    const art = ITEM_ART[abilityId];
    if (!art) continue;
    let side: 0 | 1 = art.slot === 'back' ? 1 : 0;
    if (out.some((p) => region(p.slot) === region(art.slot) && p.side === side)) side = side === 0 ? 1 : 0;
    out.push({ abilityId, slot: art.slot, side });
  }
  return out;
}

/** Pixel grid of one layer, keyed by "x,y". */
export type Grid = Map<string, string>;

/** A pixel grid as one SVG path per colour, merging horizontal runs. */
export function gridToPaths(grid: Grid, width: number, height: number): PixelPath[] {
  const byColor = new Map<string, string[]>();
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const color = grid.get(`${x},${y}`);
      if (!color) {
        x++;
        continue;
      }
      let len = 1;
      while (x + len < width && grid.get(`${x + len},${y}`) === color) len++;
      const list = byColor.get(color) ?? [];
      list.push(`M${x} ${y}h${len}v1h${-len}z`);
      byColor.set(color, list);
      x += len;
    }
  }
  return [...byColor.entries()].map(([color, parts]) => ({ color, d: parts.join('') }));
}

const toPaths = (grid: Grid) => gridToPaths(grid, SQUARE_PIXELS, SQUARE_PIXELS);

/** The sprite sits one pixel in from the square's left edge. */
const ORIGIN_X = 1;

function put(grid: Grid, x: number, y: number, color: string) {
  const sx = x + ORIGIN_X;
  if (sx < 0 || sx >= SQUARE_PIXELS || y < 0 || y >= SQUARE_PIXELS) return;
  grid.set(`${sx},${y}`, color);
}

function itemColor(art: ItemArt, ch: string, side: 0 | 1, palette: PiecePalette, gem: string | null): string | undefined {
  if (ch === 'K') return palette.E;
  if (art.slot === 'engraving') return gem ?? palette.D;
  if (ch === 'X') return gem ?? art.mats['2'] ?? palette.D;
  // Light comes from the top left, so a mirrored (right-hand) copy swaps its light and dark tones.
  const swapped = side === 1 ? ({ 1: '3', 3: '1', a: 'c', c: 'a' } as Record<string, string>)[ch] : undefined;
  return (swapped && art.mats[swapped]) ?? art.mats[ch];
}

function drawItem(type: PieceType, placement: Placement, engravings: number, palette: PiecePalette): Grid {
  const grid: Grid = new Map();
  const art = ITEM_ART[placement.abilityId]!;
  const def = ABILITY_BY_ID[placement.abilityId];
  const gem = def && def.rarity !== 'common' ? RARITIES[def.rarity].glow : null;
  const w = art.art[0]!.length;
  const h = art.art.length;
  const { side } = placement;
  let x0: number;
  let y0: number;
  if (art.slot === 'engraving') {
    const [lo, hi] = bodySpan(type, 12, 13);
    const cx = Math.floor((lo + hi) / 2);
    y0 = 12;
    x0 = engravings === 1 ? cx - 1 : side === 0 ? cx - 3 : cx + 1;
  } else {
    y0 = art.slot === 'base' ? SPRITE_HEIGHT - h : (art.y ?? 8);
    const [lo, hi] = bodySpan(type, y0, y0 + h - 1);
    const tuck = art.tuck ?? (art.slot === 'base' ? 2 : 3);
    x0 = side === 0 ? Math.max(-1, lo - w + tuck) : Math.min(SPRITE_WIDTH + 1 - w, hi - tuck + 1);
  }
  for (let y = 0; y < h; y++) {
    const row = art.art[y]!;
    for (let x = 0; x < w; x++) {
      const ch = row[side === 0 ? x : w - 1 - x]!;
      if (ch === '.') continue;
      const color = itemColor(art, ch, side, palette, gem);
      if (color) put(grid, x0 + x, y0 + y, color);
    }
  }
  return grid;
}

function drawBody(type: PieceType, palette: PiecePalette, shadow: boolean): Grid {
  const grid: Grid = new Map();
  if (shadow) for (let x = 0; x < SPRITE_WIDTH; x++) if (SHADOW_ROW[x] === 's') put(grid, x, SPRITE_HEIGHT, palette.s);
  PIECE_SPRITES[type].forEach((row, y) => {
    for (let x = 0; x < SPRITE_WIDTH; x++) {
      const ch = row[x] as keyof PiecePalette | '.';
      if (ch !== '.') put(grid, x, y, palette[ch]);
    }
  });
  return grid;
}

/**
 * A piece and its ability items as ordered layers: back items, then the body (with its shadow),
 * then hand and base items and engravings. Abilities without art are skipped.
 */
export function composePiece(type: PieceType, abilityIds: readonly AbilityId[], palette: PiecePalette, options: { shadow?: boolean } = {}): PixelLayer[] {
  const placements = placeItems(abilityIds);
  const engravings = placements.filter((p) => p.slot === 'engraving').length;
  const layer = (p: Placement): PixelLayer => ({ key: p.abilityId, abilityId: p.abilityId, paths: toPaths(drawItem(type, p, engravings, palette)) });
  return [
    ...placements.filter((p) => p.slot === 'back').map(layer),
    { key: 'body', abilityId: null, paths: toPaths(drawBody(type, palette, options.shadow ?? true)) },
    ...placements.filter((p) => p.slot !== 'back').map(layer),
  ];
}

/** Just one item on its own (for cards and lists), centred in an 18×18 box. */
export function composeItem(abilityId: AbilityId, palette: PiecePalette): PixelPath[] {
  const art = ITEM_ART[abilityId];
  if (!art) return [];
  const def = ABILITY_BY_ID[abilityId];
  const gem = def && def.rarity !== 'common' ? RARITIES[def.rarity].glow : null;
  const grid: Grid = new Map();
  const scale = art.slot === 'engraving' ? 3 : 1;
  const w = art.art[0]!.length * scale;
  const h = art.art.length * scale;
  const x0 = Math.floor((SQUARE_PIXELS - w) / 2) - ORIGIN_X;
  const y0 = Math.floor((SQUARE_PIXELS - h) / 2);
  art.art.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === '.') continue;
      const color = itemColor(art, ch, 0, palette, gem);
      if (!color) continue;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(grid, x0 + x * scale + dx, y0 + y * scale + dy, color);
    }
  });
  return toPaths(grid);
}
