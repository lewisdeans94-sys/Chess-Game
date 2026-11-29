import { describe, expect, it } from 'vitest';
import { SOUNDS, soundForEvent, soundLength, type SoundId } from '.';

describe('sound recipes', () => {
  it('every sound is short, quiet and audible', () => {
    for (const [id, tones] of Object.entries(SOUNDS) as [SoundId, (typeof SOUNDS)[SoundId]][]) {
      expect(tones.length, id).toBeGreaterThan(0);
      expect(soundLength(id), id).toBeLessThanOrEqual(1);
      for (const t of tones) {
        expect(t.vol, id).toBeGreaterThan(0);
        expect(t.vol, id).toBeLessThanOrEqual(0.3);
        expect(t.freq, id).toBeGreaterThanOrEqual(40);
        expect(t.freq, id).toBeLessThanOrEqual(8000);
        expect(t.dur, id).toBeGreaterThan(0);
      }
    }
  });
});

describe('sounds for events', () => {
  it('maps board events to sounds', () => {
    expect(soundForEvent({ type: 'moved', pieceId: 'p1', from: 0, to: 5 })).toBe('move');
    expect(soundForEvent({ type: 'captured', pieceId: 'e1', pieceType: 'pawn', side: 'black', square: 5, by: 'p1' })).toBe('capture');
    expect(soundForEvent({ type: 'pieceDestroyed', pieceId: 'p2', pieceType: 'pawn', side: 'white', square: 5, abilityId: null, cause: 'hazard', by: null })).toBe('destroy');
    expect(soundForEvent({ type: 'promoted', pieceId: 'p1', square: 20, from: 'pawn', to: 'queen' })).toBe('promote');
    expect(soundForEvent({ type: 'check', side: 'black', kingIds: ['e1'] })).toBe('check');
  });

  it('rarer abilities get the brighter jingle', () => {
    expect(soundForEvent({ type: 'abilityTriggered', pieceId: 'p1', abilityId: 'bloodthirsty', square: 0 })).toBe('ability');
    expect(soundForEvent({ type: 'abilityTriggered', pieceId: 'p1', abilityId: 'archer', square: 0 })).toBe('abilityRare');
  });

  it('only the player hears their own gold, and the game-over jingle depends on who won', () => {
    expect(soundForEvent({ type: 'goldEarned', side: 'white', amount: 3, reason: 'capture', square: 1, sources: [] })).toBe('gold');
    expect(soundForEvent({ type: 'goldEarned', side: 'black', amount: 3, reason: 'capture', square: 1, sources: [] })).toBeNull();
    expect(soundForEvent({ type: 'gameOver', status: { kind: 'win', winner: 'white', reason: 'checkmate' } })).toBe('win');
    expect(soundForEvent({ type: 'gameOver', status: { kind: 'win', winner: 'black', reason: 'checkmate' } })).toBe('lose');
    expect(soundForEvent({ type: 'gameOver', status: { kind: 'draw', reason: 'stalemate' } })).toBe('draw');
  });
});
