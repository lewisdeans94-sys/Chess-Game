import { describe, expect, it } from 'vitest';
import {
  computeStatus,
  createGame,
  fromFen,
  grantAbility,
  legalMoves,
  perft,
  registeredAbilities,
  removeAbility,
  resetForBattle,
  type GameState,
} from '../engine';
import { ABILITIES, RARITIES, RARITY_ORDER, SIDE_ABILITIES, withContentRules } from './index';
import { idAt, play, playAll, pos } from './testing';

describe('ability content', () => {
  it('has the 36 abilities from the design, with the right count per rarity', () => {
    expect(ABILITIES).toHaveLength(36);
    for (const rarity of RARITY_ORDER) {
      expect(ABILITIES.filter((a) => a.rarity === rarity)).toHaveLength(RARITIES[rarity].count);
    }
    expect(new Set(ABILITIES.map((a) => a.id)).size).toBe(36);
  });

  it('prices every ability from its rarity', () => {
    for (const a of ABILITIES) expect(a.price).toBe(RARITIES[a.rarity].price);
  });

  it('registers with the engine on import (shop abilities plus side-wide ones)', () => {
    expect(registeredAbilities().map((a) => a.id).sort()).toEqual([...ABILITIES, ...SIDE_ABILITIES].map((a) => a.id).sort());
  });

  it('keeps side-wide abilities (relics, modifiers, bosses) out of the shop pool', () => {
    const shopIds = new Set(ABILITIES.map((a) => a.id));
    for (const s of SIDE_ABILITIES) expect(shopIds.has(s.id)).toBe(false);
  });

  it('shop odds add up to 100%', () => {
    expect(RARITY_ORDER.reduce((sum, r) => sum + RARITIES[r].shopOdds, 0)).toBe(100);
  });

  it('every ability has a description and at least one piece type', () => {
    for (const a of ABILITIES) {
      expect(a.description.length).toBeGreaterThan(10);
      expect(a.pieces.length).toBeGreaterThan(0);
    }
  });
});

describe('loadouts', () => {
  const s = pos('4k/5/5/P4/R3K w');

  it('attaches abilities only to piece types they fit', () => {
    expect(grantAbility(s, idAt(s, 'a2'), 'sprinter').ok).toBe(true);
    expect(grantAbility(s, idAt(s, 'a1'), 'sprinter')).toEqual({ ok: false, reason: "Sprinter can't be given to a rook" });
    expect(grantAbility(s, idAt(s, 'e1'), 'swap').ok).toBe(false); // any non-king
    expect(grantAbility(s, idAt(s, 'e1'), 'royalStep').ok).toBe(true);
  });

  it('allows at most two abilities per piece, without duplicates', () => {
    const rook = idAt(s, 'a1');
    const one = grantAbility(s, rook, 'mercenary');
    if (!one.ok) throw new Error(one.reason);
    expect(grantAbility(one.state, rook, 'mercenary').ok).toBe(false);
    const two = grantAbility(one.state, rook, 'archer');
    if (!two.ok) throw new Error(two.reason);
    expect(grantAbility(two.state, rook, 'guardian')).toEqual({ ok: false, reason: 'A piece holds at most 2 abilities' });
    expect(() => pos('4k/5/5/5/R3K w', { a1: ['mercenary', 'archer', 'guardian'] })).toThrow();
  });

  it('selling refunds half the price, rounded down', () => {
    const p = pos('4k/5/5/5/R3K w', { a1: ['mercenary'] });
    const res = removeAbility(p, idAt(p, 'a1'), 'mercenary', { refund: true });
    expect(res.ok && res.state.gold.white).toBe(2);
    expect(res.ok && res.state.pieces[idAt(p, 'a1')]!.abilities).toEqual([]);
  });

  it('promotion keeps abilities that still fit and refunds pawn-only ones', () => {
    const p = pos('k4/2P2/5/5/4K w', { c4: ['sprinter', 'mercenary'] });
    const res = play(p, 'c4c5q');
    expect(res.state.pieces[idAt(p, 'c4')]!.abilities.map((a) => a.id)).toEqual(['mercenary']);
    expect(res.state.gold.white).toBe(1);
  });
});

describe('battle resets and persistence', () => {
  it('resets cooldowns and once-per-battle flags but keeps once-per-run flags', () => {
    const reset = resetForBattle([
      { id: 'archer', cooldown: 2, usedThisBattle: false, usedThisRun: false },
      { id: 'swap', cooldown: 0, usedThisBattle: true, usedThisRun: false },
      { id: 'secondWind', cooldown: 0, usedThisBattle: false, usedThisRun: true },
    ]);
    expect(reset.map((a) => [a.cooldown, a.usedThisBattle, a.usedThisRun])).toEqual([
      [0, false, false],
      [0, false, false],
      [0, false, true],
    ]);
  });

  it('a state with abilities, gold and Time Warp snapshots survives a JSON round trip', () => {
    let s: GameState = pos('3rk/5/5/5/K2B1 w', { d1: ['timeWarp'], e5: ['royalStep'] });
    s = playAll(s, ['d1e2', 'd5a5']);
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    expect(copy).toEqual(s);
    expect(play(copy, 'e2e2', { ability: 'timeWarp' })).toEqual(play(s, 'e2e2', { ability: 'timeWarp' }));
  });

  it('content rules use the design capture-gold table', () => {
    const g = createGame(withContentRules({ width: 5, height: 5, pieces: [{ type: 'king', side: 'white', square: 'a1' }, { type: 'king', side: 'black', square: 'e5' }] }));
    expect(g.rules.captureGold).toEqual({ pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 });
  });
});

describe('effect ordering', () => {
  it("resolves the moving side's effects first, then the victim's", () => {
    // White rook (Double Strike) takes a Martyr pawn and steps to d4; then the Martyr destroys it on d4.
    const s = pos('4k/4p/2p2/5/2R1K w', { c1: ['doubleStrike'], c3: ['martyr'] });
    const res = play(s, 'c1c3', { riders: { doubleStrike: 'd4' } });
    const types = res.events.map((e) => (e.type === 'abilityTriggered' ? `trigger:${e.abilityId}` : e.type));
    expect(types).toEqual(['moved', 'captured', 'goldEarned', 'trigger:doubleStrike', 'moved', 'trigger:martyr', 'pieceDestroyed']);
    expect(res.events.at(-1)).toMatchObject({ type: 'pieceDestroyed', square: 18 }); // destroyed on d4
  });
});

describe('engine rules with abilities in play', () => {
  it('bare kings are not a draw while abilities are on the board', () => {
    expect(fromFen('4k/5/5/5/K4 w').status.kind).toBe('draw');
    const s = pos('4k/5/5/5/K4 w', { a1: ['royalStep'] });
    expect(computeStatus(s).kind).toBe('ongoing');
  });

  it('perft is unchanged when content is loaded but no piece has abilities', () => {
    const s = fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
    expect(perft(s, 3)).toBe(2812);
  });

  it('ability moves are part of the legal move list for both sides', () => {
    const s = pos('4k/5/5/5/K3B b', { e5: ['royalStep'] });
    expect(legalMoves(s).some((m) => m.ability === 'royalStep')).toBe(true);
  });
});
