/**
 * Every ability shows on its piece as a small pixel item or an engraving, drawn in the piece's own
 * style: the piece's outline colour, light from the top left, at most a few tones of one or two
 * materials, and a single gem pixel (X) in the rarity colour for uncommon and better.
 *
 * Slots (art is drawn for the left side; the right side mirrors it):
 *   hand      ≤ 6×8, in front of the piece at hip height (`y` = top row)
 *   back      behind the piece; only what sticks out past the outline shows
 *   base      ≤ 7×5, in front, standing on the plinth (bottom-aligned)
 *   engraving 3×2 symbol carved into the lower body, for abilities that aren't objects
 *
 * Letters: K outline · 1/2/3 primary material (light, mid, dark) · a/b/c secondary material ·
 * X rarity gem · any other letter is looked up in `mats`.
 */
import type { AbilityId } from '../engine';
import { MATERIALS, type Material } from './palettes';

export type ItemSlot = 'hand' | 'back' | 'base' | 'engraving';

export interface ItemArt {
  slot: ItemSlot;
  /** Top row for hand and back items. */
  y?: number;
  /** Pixels hidden behind (back) or overlapping (hand/base) the body's outline. */
  tuck?: number;
  mats: Record<string, string>;
  art: readonly string[];
}

const m3 = (m: Material) => ({ 1: MATERIALS[m][0], 2: MATERIALS[m][1], 3: MATERIALS[m][2] });
const m2 = (m: Material) => ({ a: MATERIALS[m][0], b: MATERIALS[m][1], c: MATERIALS[m][2] });

const engraving = (art: readonly string[]): ItemArt => ({ slot: 'engraving', mats: {}, art });

export const ITEM_ART: Record<AbilityId, ItemArt> = {
  // ---------------------------------------------------------------- common
  bloodthirsty: { slot: 'hand', y: 5, mats: { ...m3('iron'), ...m2('leather') }, art: ['..K..', '.K1K.', '.K1K.', '.K2K.', 'KaabK', '.KcK.', '..K..'] },
  shieldPawn: { slot: 'hand', y: 7, mats: { ...m3('iron'), ...m2('cloth') }, art: ['KKKKKK', 'K1aabK', 'K1a2bK', 'K1abbK', '.K1bK.', '..KK..'] },
  sprinter: { slot: 'base', mats: m3('feather'), art: ['K.....', '1KK...', 'K11KK.', '.K122K', '..KKKK'] },
  scavenger: { slot: 'hand', y: 9, mats: { ...m3('iron'), ...m2('gold') }, art: ['.KaK.', 'KKbKK', 'K112K', 'K123K', '.KKK.'] },
  bountyHunter: { slot: 'hand', y: 7, mats: m3('leather'), art: ['.KKKK.', 'K1KK2K', 'K1..2K', 'K2KK3K', '.KK3K.', '..K3K.', '...KK.'] },
  packTactics: { slot: 'hand', y: 9, mats: { ...m3('bone'), ...m2('bronze') }, art: ['KK....', 'K1KKKK', 'K1a22K', '.KKa3K', '...KKK'] },
  thrifty: { slot: 'hand', y: 9, mats: { ...m3('parchment'), ...m2('cloth') }, art: ['.KKK.', 'K1K2K', 'K1a2K', 'K122K', 'KKKKK'] },
  promotionFastTrack: engraving(['.X.', 'XXX']),
  retreat: engraving(['XXX', '.X.']),
  sidestep: engraving(['X.X', 'X.X']),
  shortHop: engraving(['XXX', 'X.X']),
  steadyRook: engraving(['X.X', '.X.']),

  // ---------------------------------------------------------------- uncommon
  mercenary: { slot: 'hand', y: 9, mats: { ...m3('leather'), ...m2('bronze') }, art: ['.KKK.', '.KXK.', 'K112K', 'K1a3K', 'K223K', '.KKK.'] },
  batteringRam: { slot: 'hand', y: 9, mats: { ...m3('bronze'), ...m2('wood') }, art: ['.KK...', 'K12KKK', 'K1Xaab', 'K23bbc', '.KKKKK'] },
  guardian: {
    slot: 'back',
    y: 0,
    tuck: 2,
    mats: { ...m3('wood'), ...m2('cloth') },
    art: ['....K.', 'KKKK1K', 'KaaX1K', 'Kabb2K', 'KKKK2K', '...K2K', '...K2K', '...K3K', '....K.'],
  },
  lootMagnet: { slot: 'hand', y: 8, mats: { ...m3('steel'), ...m2('cloth') }, art: ['.KKK.', 'KaXcK', 'KaKcK', 'KaKcK', 'K1K3K', 'KK.KK'] },
  vengeance: { slot: 'hand', y: 4, mats: { ...m3('wood'), a: MATERIALS.gold[0], b: MATERIALS.gold[1], c: MATERIALS.cloth[1] }, art: ['..K..', '.KaK.', 'KabcK', 'KKXKK', '.K2K.', '.K2K.', '.K3K.', '..K..'] },
  longKnight: { slot: 'hand', y: 9, mats: m3('iron'), art: ['.KKK.', 'K1X3K', 'K1K3K', 'K1K3K', 'KK.KK'] },
  royalStep: { slot: 'base', mats: { ...m3('gold'), ...m2('cloth') }, art: ['KKKKKK', 'Ka1XaK', 'KbbbcK', 'KKKKKK'] },
  phaseKnight: engraving(['XX.', '.XX']),
  ricochet: engraving(['.X.', 'X.X']),
  swap: engraving(['.XX', 'XX.']),

  // ---------------------------------------------------------------- rare
  archer: {
    slot: 'back',
    y: 0,
    tuck: 2,
    mats: { ...m3('leather'), ...m2('cloth'), f: MATERIALS.feather[0] },
    art: ['K.K...', 'fKaK..', 'KfKaK.', '.KKKKK', '.K112K', '.K1X3K', '.K123K', '.K123K', '.K123K', '..KKK.'],
  },
  necromancer: {
    slot: 'back',
    y: 0,
    tuck: 2,
    mats: { ...m3('bone'), ...m2('wood') },
    art: ['.KKK.', 'K112K', 'KK2KK', 'K123K', '.KXK.', '.KbK.', '.KbK.', '.KbK.', '.KbK.', '.KbK.', '.KcK.'],
  },
  knightrider: {
    slot: 'back',
    y: 0,
    tuck: 2,
    mats: { ...m3('steel'), ...m2('cloth'), w: MATERIALS.wood[1] },
    art: ['..K...', '.K1K..', 'KaK2K.', 'KXaKK.', 'KaKwK.', '.KKwK.', '..KwK.', '..KwK.', '..KwK.'],
  },
  doubleStrike: { slot: 'back', y: 1, tuck: 3, mats: { ...m3('steel'), ...m2('leather') }, art: ['K....K', '1K..K1', 'K1KK1K', '.KXaK.', 'KaKKaK', 'KK..KK'] },
  martyr: { slot: 'hand', y: 8, mats: { ...m3('pitch'), a: MATERIALS.gold[0] }, art: ['...Ka.', '..KK..', '.KKKK.', 'K1122K', 'K12X3K', 'K2233K', '.KKKK.'] },
  fortify: { slot: 'base', mats: m3('stone'), art: ['KKKKK', 'K1K2K', 'KKXKK', 'K2K3K', 'KKKKK'] },
  teleport: { slot: 'hand', y: 9, mats: m3('glass'), art: ['.KKK.', 'K1XXK', 'KX2XK', 'KXX3K', '.KKK.'] },

  // ---------------------------------------------------------------- epic
  amazon: { slot: 'back', y: 0, tuck: 2, mats: { ...m3('steel'), ...m2('wood') }, art: ['..K..', '.K1K.', 'K112K', '.KXK.', '.KbK.', '.KbK.', '.KbK.', '.KbK.', '.KcK.'] },
  chainLightning: { slot: 'hand', y: 6, mats: m3('gold'), art: ['..KKK', '.K12K', 'K12K.', 'KK1XK', '.K2K.', 'K2K..', 'KK...'] },
  timeWarp: { slot: 'hand', y: 8, mats: { ...m3('wood'), ...m2('feather') }, art: ['KKKKK', 'K112K', '.KaK.', '..K..', '.KXK.', 'K123K', 'KKKKK'] },
  goldenTouch: { slot: 'hand', y: 8, mats: m3('gold'), art: ['KKKKK', 'K112K', 'K1X2K', '.K2K.', '.K2K.', 'K123K', 'KKKKK'] },

  // ---------------------------------------------------------------- legendary
  secondWind: { slot: 'back', y: 1, tuck: 3, mats: { ...m3('feather'), ...m2('gold') }, art: ['KK.....', 'K1KK...', 'K112KK.', '.K1122K', 'K11223K', '.K1X23K', '..KK33K', '....KKK'] },
  hydra: { slot: 'back', y: 0, tuck: 2, mats: m3('scale'), art: ['.KKK..', 'K1X1K.', 'K112KK', '.KK12K', '...K2K', '...K3K', '...K3K', '....K.'] },
  royalDecree: { slot: 'hand', y: 8, mats: { ...m3('parchment'), ...m2('gold') }, art: ['KKKKK', 'K112K', 'K1K2K', 'K122K', 'KKXKK', '.KaK.', '..K..'] },
};

/** Size limits per slot (width, height), checked by the tests. */
export const SLOT_LIMITS: Record<ItemSlot, [number, number]> = {
  hand: [6, 8],
  back: [7, 11],
  base: [7, 5],
  engraving: [3, 2],
};
