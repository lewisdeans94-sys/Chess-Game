/** Material data in SI units. Strengths are typical textbook values; see NOTES.md for what is approximated. */

export const Mat = { Concrete: 0, Brick: 1, Timber: 2, Steel: 3, Glass: 4 } as const;
export type Mat = (typeof Mat)[keyof typeof Mat];

export interface MatDef { name: string; density: number; friction: number; restitution: number }
export const MATS: MatDef[] = [
  { name: 'Concrete', density: 2400, friction: 0.7, restitution: 0.05 },
  { name: 'Brick', density: 1900, friction: 0.7, restitution: 0.05 },
  { name: 'Timber', density: 550, friction: 0.55, restitution: 0.15 },
  { name: 'Steel', density: 7850, friction: 0.45, restitution: 0.12 },
  { name: 'Glass', density: 2500, friction: 0.4, restitution: 0.05 },
];

/** How two touching pieces are held together. Pressures in pascals. */
export interface Joint {
  /** Young's modulus. */
  E: number;
  /** Tensile, shear (cohesion) and compressive strength. */
  ft: number; fs: number; fc: number;
  /** Extra shear strength per unit of compression (friction in the crack). */
  mu: number;
  /** 1 snaps at once when overloaded; lower values give way over several steps (ductile). */
  brittle: number;
}
const MPa = 1e6, GPa = 1e9;
export const JOINTS = {
  /** Reinforced concrete: tension is carried by about 1% of steel bars. */
  rc: { E: 30 * GPa, ft: 5.5 * MPa, fs: 5 * MPa, fc: 38 * MPa, mu: 0.6, brittle: 0.35 },
  mortar: { E: 6 * GPa, ft: 0.45 * MPa, fs: 0.6 * MPa, fc: 12 * MPa, mu: 0.65, brittle: 1 },
  bearing: { E: 8 * GPa, ft: 0.35 * MPa, fs: 0.5 * MPa, fc: 12 * MPa, mu: 0.65, brittle: 1 },
  timber: { E: 11 * GPa, ft: 26 * MPa, fs: 5 * MPa, fc: 24 * MPa, mu: 0.4, brittle: 0.6 },
  nailed: { E: 6 * GPa, ft: 4 * MPa, fs: 4 * MPa, fc: 16 * MPa, mu: 0.4, brittle: 0.5 },
  steel: { E: 200 * GPa, ft: 330 * MPa, fs: 200 * MPa, fc: 330 * MPa, mu: 0, brittle: 0.12 },
  bolted: { E: 120 * GPa, ft: 170 * MPa, fs: 120 * MPa, fc: 300 * MPa, mu: 0.2, brittle: 0.4 },
  frame: { E: 3 * GPa, ft: 0.5 * MPa, fs: 0.5 * MPa, fc: 8 * MPa, mu: 0.3, brittle: 1 },
} satisfies Record<string, Joint>;
export type JointName = keyof typeof JOINTS;

/** Default joint between two pieces of different members. */
export function jointBetween(a: Mat, b: Mat): JointName {
  if (a === Mat.Glass || b === Mat.Glass) return 'frame';
  if (a === b) return a === Mat.Concrete ? 'rc' : a === Mat.Brick ? 'mortar' : a === Mat.Timber ? 'nailed' : 'bolted';
  if (a === Mat.Steel || b === Mat.Steel) return a === Mat.Timber || b === Mat.Timber ? 'nailed' : 'rc';
  if (a === Mat.Timber || b === Mat.Timber) return 'nailed';
  return 'bearing';
}
export const within = (m: Mat): JointName => (['rc', 'mortar', 'timber', 'steel', 'frame'] as const)[m];
