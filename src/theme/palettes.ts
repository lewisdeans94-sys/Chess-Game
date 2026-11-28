/**
 * Colours for the pixel art: piece palettes per side, item materials and the three act themes.
 * Plain data; the UI turns it into SVG fills and CSS variables.
 */
import type { Side } from '../engine';

/** Colour per sprite letter (see sprites.ts), plus `s` for the shadow. */
export interface PiecePalette {
  E: string;
  R: string;
  H: string;
  B: string;
  S: string;
  D: string;
  s: string;
}

/** Cream for the player (white), slate for the enemy (black). The rim colour is set per act. */
export const PIECE_PALETTES: Record<Side, PiecePalette> = {
  white: { E: '#8a5d3c', R: '#fffbf2', H: '#ffffff', B: '#f4e2c4', S: '#d9b98f', D: '#b98e66', s: 'rgba(60, 30, 50, 0.38)' },
  black: { E: '#27324a', R: '#a8c0e6', H: '#dbe8ff', B: '#56698a', S: '#3f4f6c', D: '#2f3c55', s: 'rgba(20, 20, 50, 0.42)' },
};

/** Three tones (light, mid, dark) per material. */
export const MATERIALS = {
  iron: ['#e2e6ee', '#a3abbb', '#6c7590'],
  steel: ['#f2f7fd', '#b9c6da', '#7f8ca6'],
  wood: ['#dca263', '#a8693b', '#74432a'],
  leather: ['#c98450', '#93552f', '#62351f'],
  bronze: ['#f5bd72', '#c98439', '#8d5426'],
  gold: ['#ffe38c', '#f2b63c', '#b97a1e'],
  parchment: ['#fff6e0', '#ebd3a5', '#c4a372'],
  bone: ['#fdf7e8', '#dcd2b6', '#aa9e82'],
  cloth: ['#ef6a55', '#c23d34', '#8a2427'],
  feather: ['#ffffff', '#e4e9f3', '#b5bed3'],
  stone: ['#c9c3d6', '#948ca6', '#615a73'],
  pitch: ['#6c7590', '#454c63', '#2c3142'],
  scale: ['#9fe08a', '#5fae4e', '#33713a'],
  glass: ['#f4f8ff', '#cfdcf5', '#9fb2d8'],
} as const satisfies Record<string, readonly [string, string, string]>;

export type Material = keyof typeof MATERIALS;

export type ActNumber = 1 | 2 | 3;

export interface ActTheme {
  name: string;
  /** Sky gradient, top to bottom, dithered between neighbours. */
  sky: readonly string[];
  /** Light source in the sky: x as a fraction of the width, y in sky pixels, radius, colour. */
  glow: { x: number; y: number; r: number; color: string };
  /** Pool of light under the board. */
  pool: string;
  light: string;
  dark: string;
  blocked: string;
  hazard: string;
  hazardMark: string;
  /** Rim-light colour on the player's and the enemy's pieces. */
  rim: Record<Side, string>;
  /** Accent for panels and highlights in this act. */
  accent: string;
}

export const ACT_THEMES: Record<ActNumber, ActTheme> = {
  1: {
    name: 'Autumn dusk',
    sky: ['#f7b46c', '#f39a6f', '#e9797a', '#c95a72', '#8e3f60', '#6c2f50'],
    glow: { x: 0.8, y: 14, r: 10, color: '#ffd896' },
    pool: '#b0576a',
    light: '#f6e4c6',
    dark: '#e2b48b',
    blocked: '#4a3d5c',
    hazard: '#e7a3b8',
    hazardMark: '#9b2f5c',
    rim: { white: '#fff2cf', black: '#ffd9a8' },
    accent: '#ffb35c',
  },
  2: {
    name: 'Twilight',
    sky: ['#4d3b7a', '#45467e', '#3d5a7c', '#2e4a66', '#22344d', '#1d2a40'],
    glow: { x: 0.2, y: 16, r: 10, color: '#e9c27e' },
    pool: '#36507a',
    light: '#e9e2f0',
    dark: '#b4a3cc',
    blocked: '#3b3256',
    hazard: '#d99bc0',
    hazardMark: '#8a2d62',
    rim: { white: '#fff6e8', black: '#b4d4f0' },
    accent: '#c9a3ff',
  },
  3: {
    name: 'Night',
    sky: ['#0d1736', '#122047', '#182a56', '#14234a', '#0e1834', '#0d1730'],
    glow: { x: 0.85, y: 12, r: 9, color: '#d9a14e' },
    pool: '#6b5530',
    light: '#dfe5f1',
    dark: '#93a3c3',
    blocked: '#2a3150',
    hazard: '#d6a0bb',
    hazardMark: '#8a2d5a',
    rim: { white: '#ffe3a6', black: '#ffd28a' },
    accent: '#ffd28a',
  },
};

/** A side's piece palette with the act's rim light. */
export function piecePalette(side: Side, act: ActNumber): PiecePalette {
  return { ...PIECE_PALETTES[side], R: ACT_THEMES[act].rim[side] };
}

/** 4×4 ordered-dither thresholds (0..1) for pixel-art gradients. */
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
export function ditherThreshold(x: number, y: number): number {
  return (BAYER[y & 3]![x & 3]! + 0.5) / 16;
}

/**
 * A dithered vertical gradient as rows of colour indices into `ramp` (one entry per pixel), so the
 * UI can paint it at any whole-number scale.
 */
export function ditherGradient(width: number, height: number, ramp: readonly string[]): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) {
    const f = height === 1 ? 0 : (y / (height - 1)) * (ramp.length - 1);
    const i = Math.min(ramp.length - 2, Math.floor(f));
    const row: number[] = [];
    for (let x = 0; x < width; x++) row.push(f - i > ditherThreshold(x, y) ? i + 1 : i);
    rows.push(row);
  }
  return rows;
}

/** Pixels lit by a soft dithered disc (an ellipse fading to nothing at its edge). */
export function ditherDisc(cx: number, cy: number, rx: number, ry: number, strength = 1): [number, number][] {
  const out: [number, number][] = [];
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (d < 1 && (1 - d) * strength > ditherThreshold(x, y) + 0.15) out.push([x, y]);
    }
  }
  return out;
}
