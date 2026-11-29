/**
 * Builds the app icons from the game's own pixel art: the cream pawn sprite on the Act 1 dusk sky,
 * ringed by a gold "go again" arrow. Writes public/icons/*.png and public/favicon.svg.
 *
 *   npm run icons
 *
 * No dependencies: PNGs are encoded here with node:zlib. Run it again after changing the pawn
 * sprite or the Act 1 palette, and commit the results.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { ACT_THEMES, ditherDisc, ditherGradient, piecePalette } from '../src/theme/palettes.ts';
import { PIECE_SPRITES, SHADOW_ROW } from '../src/theme/sprites.ts';

type Grid = (string | null)[][];

const INK = '#2a1a14';
const GOLD = '#ffd35c';
const GOLD_DARK = '#c48a22';
const GOLD_LIGHT = '#fff2b8';
/** The icon's artwork is drawn on a 32×32 grid; bigger grids add sky round it (for maskable icons). */
const ART = 32;

function art(size: number): Grid {
  const off = (size - ART) / 2;
  const theme = ACT_THEMES[1];
  const sky = theme.sky;
  const grid: Grid = ditherGradient(size, size, sky).map((row) => row.map((i) => sky[i]!));
  const set = (x: number, y: number, c: string) => {
    const gx = Math.round(x + off);
    const gy = Math.round(y + off);
    if (gx >= 0 && gy >= 0 && gx < size && gy < size) grid[gy]![gx] = c;
  };
  // Warm glow behind the pawn, and dark hills along the bottom of the whole icon.
  for (const [x, y] of ditherDisc(16, 15, 11, 11, 0.9)) set(x, y, theme.glow.color);
  for (let x = 0; x < size; x++) {
    const top = Math.round(size - 5 - off * 0.3 + Math.sin(x * 0.45) * 1.2 + Math.sin(x * 1.3) * 0.6);
    for (let y = top; y < size; y++) grid[y]![x] = '#5a2444';
  }
  // The "again" ring: a two-pixel gold circle round the pawn, outlined in ink, lit from the top left.
  // It turns anticlockwise (back in time): a small notch at the upper right, where the ring ends in a
  // small arrowhead pointing up-left along the circle.
  const cx = 15.5;
  const cy = 15.5;
  const R = 12.5; // middle of the band
  const cut = (deg: number) => deg > 290 && deg < 314; // a small notch at the upper right
  for (let y = 0; y < ART; y++) {
    for (let x = 0; x < ART; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI + (dy < 0 ? 360 : 0);
      if (cut(deg)) continue;
      const lit = dx + dy < 0;
      if (d >= R - 1 && d < R) set(x, y, lit ? GOLD_LIGHT : GOLD);
      else if (d >= R && d < R + 1) set(x, y, lit ? GOLD : GOLD_DARK);
      else if ((d >= R - 2 && d < R - 1) || (d >= R + 1 && d < R + 2)) set(x, y, INK);
    }
  }
  // A small hand-drawn arrowhead on the ring's end, pointing up-left along the circle (anticlockwise).
  // Its open diagonal side faces the ring, so the band flows straight into it.
  const head = ['KKKKK', 'KLGGK', 'KLGK.', 'KLK..', 'KK...'];
  head.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch !== '.') set(22 + i, 5 + j, ch === 'K' ? INK : ch === 'L' ? GOLD_LIGHT : GOLD);
    }),
  );
  // The pawn, with its shadow, centred.
  const pal = piecePalette('white', 1);
  const px = 8;
  const py = 7;
  [...SHADOW_ROW].forEach((ch, i) => {
    if (ch === 's') set(px + i, py + 17, '#6c2f50');
  });
  PIECE_SPRITES.pawn.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch !== '.') set(px + i, py + j, pal[ch as keyof typeof pal]);
    }),
  );
  return grid;
}

// ---------------------------------------------------------------- PNG encoding
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)] as const;

/** Nearest-neighbour scale of a grid to a square PNG of `size` pixels (opaque). */
function png(grid: Grid, size: number): Buffer {
  const g = grid.length;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    const row = grid[Math.floor((y * g) / size)]!;
    for (let x = 0; x < size; x++) {
      const [r, gg, b] = hex(row[Math.floor((x * g) / size)] ?? '#000000');
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = gg;
      raw[o + 2] = b;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())]);
}

/** The grid as a crisp SVG (one path per colour, merged horizontal runs). */
function svg(grid: Grid): string {
  const g = grid.length;
  const byColor = new Map<string, string[]>();
  grid.forEach((row, y) => {
    let x = 0;
    while (x < g) {
      const c = row[x];
      let len = 1;
      while (x + len < g && row[x + len] === c) len++;
      if (c) byColor.set(c, [...(byColor.get(c) ?? []), `M${x} ${y}h${len}v1h${-len}z`]);
      x += len;
    }
  });
  const paths = [...byColor].map(([c, d]) => `<path fill="${c}" d="${d.join('')}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g} ${g}" shape-rendering="crispEdges">${paths}</svg>\n`;
}

mkdirSync('public/icons', { recursive: true });
const base = art(ART);
writeFileSync('public/favicon.svg', svg(base));
writeFileSync('public/icons/icon-192.png', png(base, 192));
writeFileSync('public/icons/icon-512.png', png(base, 512));
// iOS rounds the corners itself; a 2-pixel sky border keeps the ring clear of them (36 × 5 = 180).
writeFileSync('public/icons/apple-touch-icon.png', png(art(36), 180));
// Maskable: Android may crop to a circle covering 80% of the icon, so the art sits inside a wider sky.
writeFileSync('public/icons/maskable-512.png', png(art(42), 512));
console.log('Wrote public/favicon.svg and public/icons/{icon-192,icon-512,apple-touch-icon,maskable-512}.png');
