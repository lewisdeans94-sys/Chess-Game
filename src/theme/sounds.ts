/**
 * Chiptune sound effects as data: each sound is a few short tones (square, triangle, sawtooth or
 * noise) that the UI synthesises with WebAudio, so there are no audio files to ship. Pure: the
 * mapping from engine events to sounds is tested here, and the UI only plays what it's told.
 */
import { ABILITY_BY_ID } from '../content';
import type { GameEvent, Side } from '../engine';

export type Wave = 'square' | 'triangle' | 'sawtooth' | 'noise';

export interface Tone {
  wave: Wave;
  /** Start frequency in Hz (for noise: the filter frequency). */
  freq: number;
  /** End frequency for a slide. */
  to?: number;
  /** Start time in seconds from the sound's start. */
  at: number;
  /** Length in seconds. */
  dur: number;
  /** Peak gain, 0..1 (kept low: these stack). */
  vol: number;
}

export type SoundId =
  | 'move'
  | 'capture'
  | 'destroy'
  | 'spawn'
  | 'whoosh'
  | 'ability'
  | 'abilityRare'
  | 'gold'
  | 'goldLost'
  | 'promote'
  | 'check'
  | 'warp'
  | 'win'
  | 'lose'
  | 'draw'
  | 'coin'
  | 'select';

const notes = (wave: Wave, freqs: readonly number[], step: number, dur: number, vol: number): Tone[] =>
  freqs.map((freq, i) => ({ wave, freq, at: i * step, dur, vol }));

export const SOUNDS: Record<SoundId, readonly Tone[]> = {
  move: [
    { wave: 'triangle', freq: 260, to: 200, at: 0, dur: 0.07, vol: 0.22 },
    { wave: 'noise', freq: 2400, at: 0, dur: 0.03, vol: 0.08 },
  ],
  capture: [
    { wave: 'noise', freq: 1400, at: 0, dur: 0.14, vol: 0.22 },
    { wave: 'square', freq: 200, to: 90, at: 0, dur: 0.12, vol: 0.12 },
  ],
  destroy: [
    { wave: 'noise', freq: 600, at: 0, dur: 0.22, vol: 0.25 },
    { wave: 'triangle', freq: 140, to: 50, at: 0, dur: 0.24, vol: 0.25 },
  ],
  spawn: [{ wave: 'triangle', freq: 392, to: 784, at: 0, dur: 0.18, vol: 0.18 }],
  whoosh: [
    { wave: 'noise', freq: 900, at: 0, dur: 0.16, vol: 0.12 },
    { wave: 'triangle', freq: 300, to: 520, at: 0, dur: 0.14, vol: 0.14 },
  ],
  ability: notes('square', [660, 880, 1320], 0.05, 0.08, 0.08),
  abilityRare: notes('square', [660, 880, 1320, 1760], 0.05, 0.09, 0.08),
  gold: notes('square', [988, 1319], 0.06, 0.08, 0.07),
  goldLost: [{ wave: 'square', freq: 440, to: 300, at: 0, dur: 0.16, vol: 0.08 }],
  promote: notes('triangle', [523, 659, 784, 1047], 0.07, 0.12, 0.2),
  check: notes('square', [880, 660, 880], 0.08, 0.07, 0.08),
  warp: [{ wave: 'sawtooth', freq: 900, to: 180, at: 0, dur: 0.45, vol: 0.08 }],
  win: [...notes('square', [523, 659, 784], 0.11, 0.1, 0.09), { wave: 'square', freq: 1047, at: 0.33, dur: 0.4, vol: 0.09 }],
  lose: [...notes('triangle', [392, 349, 311], 0.16, 0.14, 0.22), { wave: 'triangle', freq: 262, at: 0.48, dur: 0.5, vol: 0.22 }],
  draw: notes('triangle', [440, 440], 0.16, 0.12, 0.18),
  coin: notes('square', [988, 1319], 0.06, 0.08, 0.07),
  select: [{ wave: 'triangle', freq: 620, at: 0, dur: 0.035, vol: 0.1 }],
};

/** Total length of a sound in seconds. */
export function soundLength(id: SoundId): number {
  return Math.max(...SOUNDS[id].map((t) => t.at + t.dur));
}

/** The sound for an engine event, from the player's point of view (gold sounds only for the player). */
export function soundForEvent(e: GameEvent, player: Side = 'white'): SoundId | null {
  switch (e.type) {
    case 'moved':
      return 'move';
    case 'captured':
      return 'capture';
    case 'pieceDestroyed':
      return 'destroy';
    case 'pieceSpawned':
      return 'spawn';
    case 'swapped':
    case 'pushed':
      return 'whoosh';
    case 'abilityTriggered': {
      const rarity = ABILITY_BY_ID[e.abilityId]?.rarity ?? 'common';
      return rarity === 'common' || rarity === 'uncommon' ? 'ability' : 'abilityRare';
    }
    case 'extraMove':
      return 'abilityRare';
    case 'goldEarned':
      return e.side === player ? 'gold' : null;
    case 'goldLost':
      return e.side === player ? 'goldLost' : null;
    case 'promoted':
      return 'promote';
    case 'check':
      return 'check';
    case 'timeWarped':
      return 'warp';
    case 'gameOver':
      return e.status.kind === 'draw' ? 'draw' : e.status.kind === 'win' && e.status.winner === player ? 'win' : 'lose';
    default:
      return null;
  }
}
