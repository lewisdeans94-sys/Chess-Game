/**
 * A pixel icon for every relic, drawn on the same grid as the pieces (an 18×18 box, bottom
 * aligned) with the same dark outline. Letters map to colours per icon; `.` is transparent.
 */
import type { RelicId } from '../content';
import { gridToPaths, type Grid, type PixelPath } from './compose';
import { MATERIALS } from './palettes';

export interface IconArt {
  rows: readonly string[];
  colors: Record<string, string>;
}

const K = '#2a1a14';
const gold = { G: MATERIALS.gold[0], g: MATERIALS.gold[1], d: MATERIALS.gold[2] };
const red = { R: MATERIALS.cloth[0], r: MATERIALS.cloth[1], c: MATERIALS.cloth[2] };

export const RELIC_ART: Record<RelicId, IconArt> = {
  // Interest cap +3: a treasure chest.
  warChest: {
    rows: ['..KKKKKKKKKK..', '.K1122222223K.', 'K112222222233K', 'KKKKKKgGKKKKKK', 'K1122KgGK2233K', 'K1122KKKK2233K', 'K112222222233K', 'K112222222233K', 'KggggggggggggK', 'KKKKKKKKKKKKKK'],
    colors: { K, 1: MATERIALS.wood[0], 2: MATERIALS.wood[1], 3: MATERIALS.wood[2], ...gold },
  },
  // Bishops pass through a friend: a mitre with a red cross.
  bishopsMitre: {
    rows: ['.....KK.....', '....K12K....', '...K1r22K...', '..K1rrr22K..', '..K11r222K..', '.K111r2223K.', '.K11112223K.', '.KggggggggK.', '.K11112223K.', '.KKKKKKKKKK.'],
    colors: { K, 1: MATERIALS.parchment[0], 2: MATERIALS.parchment[1], 3: MATERIALS.parchment[2], r: MATERIALS.cloth[1], g: MATERIALS.gold[1] },
  },
  // Pawns survive their first capture: an iron pawn.
  ironPawns: {
    rows: ['...KKKK...', '..K1122K..', '..K1223K..', '...K23K...', '.KKKKKKKK.', '..K1223K..', '..K1223K..', '.K112233K.', 'K11122333K', 'KKKKKKKKKK'],
    colors: { K, 1: MATERIALS.iron[0], 2: MATERIALS.iron[1], 3: MATERIALS.iron[2] },
  },
  // Always a Rare or better in the shop: a wax seal.
  merchantsSeal: {
    rows: ['...KKKKK...', '.KKrrrrrKK.', '.KrRrrrrcK.', 'KrRrGGGrrcK', 'KrrGrrrGrcK', 'KrrGrGrGrcK', 'KrrrGGGrrcK', '.KrrrrrrcK.', '.KKcccccKK.', '...KKKKK...'],
    colors: { K, ...red, G: MATERIALS.gold[0] },
  },
  // Cheaper rerolls: a die.
  rerollToken: {
    rows: ['.KKKKKKK.', 'K1111112K', 'K1K11112K', 'K1111112K', 'K111K112K', 'K1111112K', 'K11111K2K', 'K2222222K', '.KKKKKKK.'],
    colors: { K, 1: MATERIALS.bone[0], 2: MATERIALS.bone[2] },
  },
  // Knights earn more: a golden horseshoe.
  cavalryCharter: {
    rows: ['KKK.....KKK', 'KGgK...KGgK', 'KGgK...KGgK', 'KGgK...KGgK', 'KGgKK.KKGgK', '.KGgKKKGgK.', '.KKGGGGgKK.', '..KKKKKKK..'],
    colors: { K, ...gold },
  },
  // See the enemy's plan: a lantern.
  fogLantern: {
    rows: ['....KK....', '...K..K...', '..KKKKKK..', '..KffffK..', '.KfYYYYfK.', '.KfYWWYfK.', '.KfYWYYfK.', '.KfYYYYfK.', '..KffffK..', '..KKKKKK..'],
    colors: { K, f: MATERIALS.iron[2], Y: '#ffd35c', W: '#fff6c0' },
  },
  // An extra pawn each battle: two pawns.
  secondRank: {
    rows: ['..KK....KK..', '.K12K..K12K.', '.K12K..K12K.', '..KK....KK..', '.K12K..K12K.', 'K1122KK1122K', 'KKKKKKKKKKKK'],
    colors: { K, 1: '#fffbf2', 2: '#d9b98f' },
  },
  // Gold for blood: a drop of blood.
  bloodPrice: {
    rows: ['....K....', '...KrK...', '...KrK...', '..KrrrK..', '.KrRrrrK.', 'KrRRrrrcK', 'KrRrrrrcK', 'KrrrrrccK', '.KrrrccK.', '..KKKKK..'],
    colors: { K, ...red },
  },
  // The king captures like a knight: a jewelled crown.
  crownJewel: {
    rows: ['K....K....K', 'KK..KGK..KK', 'KGK.KGK.KGK', 'KGGKGGGKGGK', 'KGGGGXGGGgK', 'KGGGXXXGGgK', 'KGGGGXGGGgK', 'KgggggggggK', 'KKKKKKKKKKK'],
    colors: { K, ...gold, X: MATERIALS.cloth[1] },
  },
  // Every third ability free: an open book.
  fastLearner: {
    rows: ['.KKKK.KKKK.', 'K1111K1112K', 'K1KK1K1KK2K', 'K1111K1112K', 'K1KK1K1KK2K', 'K1111K1112K', 'KKKKKKKKKKK', 'KbbbbKbbbbK', '.KKKK.KKKK.'],
    colors: { K, 1: MATERIALS.parchment[0], 2: MATERIALS.parchment[1], b: '#a33a6a' },
  },
  // A lone king moves like a queen: a sword.
  lastStand: {
    rows: ['....K....', '...K1K...', '...K1K...', '...K1K...', '...K2K...', '...K2K...', '.KKKGKKK.', '.KgGGGgK.', '.KKKlKKK.', '...KlK...', '...KGK...', '...KKK...'],
    colors: { K, 1: MATERIALS.steel[0], 2: MATERIALS.steel[1], G: MATERIALS.gold[0], g: MATERIALS.gold[2], l: MATERIALS.leather[1] },
  },
};

/** Draw an icon centred and bottom-aligned (one pixel up) in an 18×18 box. */
export function iconArtPixels(art: IconArt): PixelPath[] {
  const grid: Grid = new Map();
  const w = art.rows[0]!.length;
  const x0 = Math.floor((18 - w) / 2);
  const y0 = 18 - art.rows.length - 1;
  art.rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      const color = art.colors[c];
      if (c !== '.' && color) grid.set(`${x0 + x},${y0 + y}`, color);
    }),
  );
  return gridToPaths(grid, 18, 18);
}

export function relicPixels(id: RelicId): PixelPath[] {
  return iconArtPixels(RELIC_ART[id]);
}
