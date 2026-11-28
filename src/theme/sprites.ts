/**
 * Pixel-art piece sprites: 16 pixels wide, 17 tall (14 body rows + 3 shared base rows), plus a
 * shadow row below. One string per row, one character per pixel:
 *   . transparent · E edge (outline) · R rim light · H highlight · B body · S shade · D deep
 * Light comes from the top left: rim on the left edges, shade on the right.
 */
import type { PieceType } from '../engine';

export const SPRITE_WIDTH = 16;
/** Rows including the base (the shadow sits on the row below). */
export const SPRITE_HEIGHT = 17;
/** A board square in sprite pixels: the sprite plus a one-pixel margin each side and the shadow row. */
export const SQUARE_PIXELS = 18;

const BODIES: Record<PieceType, readonly string[]> = {
  pawn: [
    '......EEEE......',
    '.....ERRBBE.....',
    '....ERHBBSSE....',
    '....ERBBBSSE....',
    '....ERBBBBSE....',
    '.....EBBBSE.....',
    '...EEEEEEEEEE...',
    '...ERRBBBBSSE...',
    '...EEERBBSEEE...',
    '.....ERBBSE.....',
    '....ERBBBSSE....',
    '....ERBBBSSE....',
    '...ERBBBBBSSE...',
    '..ERBBBBBBBSSE..',
  ],
  knight: [
    '.........EE.....',
    '........ERBE....',
    '.......ERBBSEE..',
    '.....EERBBBBSE..',
    '....ERRBBEBBSSE.',
    '...ERBBBBBBBBSE.',
    '..ERBBBBBBBBBSE.',
    '.ERBBBDBBBBBBSE.',
    '.EBBBBEEBBBBBSE.',
    '..EEEE.EBBBBBSE.',
    '......ERBBBBSSE.',
    '.....ERBBBBBSSE.',
    '....ERBBBBBBSSE.',
    '..ERBBBBBBBBBSE.',
  ],
  bishop: [
    '.......EE.......',
    '......EHRE......',
    '.......EE.......',
    '......ERBE......',
    '.....ERBBSE.....',
    '....ERBBDSSE....',
    '....ERBDBSSE....',
    '....ERDBBSSE....',
    '.....ERBBSE.....',
    '...EEEEEEEEEE...',
    '...ERRBBBBSSE...',
    '...EEERBBSEEE...',
    '...ERBBBBBSSE...',
    '..ERBBBBBBBSSE..',
  ],
  rook: [
    '..EEE.EEEE.EEE..',
    '..ERE.ERBE.EBE..',
    '..ERBEEBBEEBSE..',
    '..ERBBBBBBBBSE..',
    '..EERBBBBBBSEE..',
    '...ERBBBBBSSE...',
    '...ERBDBBBSSE...',
    '...ERBDBBBSSE...',
    '...ERBBBBBSSE...',
    '...ERBBBBBSSE...',
    '...ERBBBBBSSE...',
    '..EERBBBBBSSEE..',
    '..ERRBBBBBBSSE..',
    '..ESSSSSSSSSSE..',
  ],
  queen: [
    '...E...EE...E...',
    '..EHE.EHHE.EHE..',
    '..ERE.ERBE.EBE..',
    '..ERBBBBBBBBSE..',
    '..EDDHDDDDHDDE..',
    '...EERBBBBSEE...',
    '.....ERBBSE.....',
    '....ERBBBSSE....',
    '...EEEEEEEEEE...',
    '...ERRBBBBSSE...',
    '...EEERBBSEEE...',
    '....ERBBBBSE....',
    '...ERBBBBBSSE...',
    '..ERBBBBBBBSSE..',
  ],
  king: [
    '......EEEE......',
    '....EEERBEEE....',
    '....EHRRBBSE....',
    '....EEERBEEE....',
    '......ERSE......',
    '...EEEEEEEEEE...',
    '...ERRBBBBSSE...',
    '...EDHDDDDHDE...',
    '...EERBBBBSEE...',
    '.....ERBBSE.....',
    '....ERBBBSSE....',
    '...EEEEEEEEEE...',
    '...ERBBBBBSSE...',
    '..ERBBBBBBBSSE..',
  ],
};

/** The plinth every piece stands on. */
const BASE = ['.ERRBBBBBBBBBSS.', '.EDDDDDDDDDDDDE.', '..EEEEEEEEEEEE..'];

/** Soft shadow under the plinth (row 17). */
export const SHADOW_ROW = '...ssssssssss...';

const withBase = (rows: readonly string[]) => [...rows, ...BASE];
export const PIECE_SPRITES: Record<PieceType, readonly string[]> = {
  pawn: withBase(BODIES.pawn),
  knight: withBase(BODIES.knight),
  bishop: withBase(BODIES.bishop),
  rook: withBase(BODIES.rook),
  queen: withBase(BODIES.queen),
  king: withBase(BODIES.king),
};

/** Leftmost and rightmost non-transparent pixel of a sprite over rows y0..y1 (clamped). */
export function bodySpan(type: PieceType, y0: number, y1: number): [number, number] {
  const rows = PIECE_SPRITES[type];
  let lo = SPRITE_WIDTH;
  let hi = -1;
  for (let y = Math.max(0, y0); y <= Math.min(SPRITE_HEIGHT - 1, y1); y++) {
    const row = rows[y]!;
    for (let x = 0; x < SPRITE_WIDTH; x++) {
      if (row[x] !== '.') {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
  }
  return [lo, hi];
}
