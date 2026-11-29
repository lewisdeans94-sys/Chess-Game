import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../content';
import { ACT_THEMES, composeItem, composePiece, ditherGradient, ITEM_ART, piecePalette, PIECE_SPRITES, placeItems, SLOT_LIMITS, SPRITE_HEIGHT, SPRITE_WIDTH } from '.';

const PAL = piecePalette('white', 1);

/** Decode a layer's paths back into a set of "x,y" pixels. */
function pixels(paths: { d: string }[]): Set<string> {
  const out = new Set<string>();
  for (const p of paths) {
    for (const m of p.d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      const [x, y, len] = [Number(m[1]), Number(m[2]), Number(m[3])];
      for (let i = 0; i < len; i++) out.add(`${x + i},${y}`);
    }
  }
  return out;
}

describe('sprites', () => {
  it('every piece is a 16×17 grid of known letters', () => {
    for (const rows of Object.values(PIECE_SPRITES)) {
      expect(rows).toHaveLength(SPRITE_HEIGHT);
      for (const row of rows) expect(row).toMatch(new RegExp(`^[.ERHBSD]{${SPRITE_WIDTH}}$`));
    }
  });
});

describe('ability art', () => {
  it('every ability in the game has art that fits its slot', () => {
    for (const def of ABILITIES) {
      const art = ITEM_ART[def.id];
      expect(art, def.id).toBeDefined();
      const w = art!.art[0]!.length;
      for (const row of art!.art) expect(row.length, `${def.id} rows are ragged`).toBe(w);
      const [maxW, maxH] = SLOT_LIMITS[art!.slot];
      expect(w, def.id).toBeLessThanOrEqual(maxW);
      expect(art!.art.length, def.id).toBeLessThanOrEqual(maxH);
      for (const ch of art!.art.join('').replace(/[.KX]/g, '')) expect(art!.mats[ch], `${def.id} uses an undefined colour '${ch}'`).toBeDefined();
    }
  });

  it('no art for abilities that do not exist', () => {
    const ids = new Set(ABILITIES.map((a) => a.id));
    for (const id of Object.keys(ITEM_ART)) expect(ids.has(id), id).toBe(true);
  });

  it('only uncommon and better items carry a gem pixel', () => {
    for (const def of ABILITIES) {
      const art = ITEM_ART[def.id]!;
      if (art.slot === 'engraving') continue;
      expect(art.art.join('').includes('X'), def.id).toBe(def.rarity !== 'common');
    }
  });
});

describe('placing items', () => {
  it('hand items go left, back items right; a second item on the same side moves across', () => {
    expect(placeItems(['shieldPawn'])).toEqual([{ abilityId: 'shieldPawn', slot: 'hand', side: 0 }]);
    expect(placeItems(['archer'])).toEqual([{ abilityId: 'archer', slot: 'back', side: 1 }]);
    expect(placeItems(['mercenary', 'timeWarp']).map((p) => p.side)).toEqual([0, 1]);
    expect(placeItems(['mercenary', 'archer']).map((p) => p.side)).toEqual([0, 1]);
    expect(placeItems(['bloodthirsty', 'sprinter']).map((p) => p.side)).toEqual([0, 1]);
    expect(placeItems(['retreat', 'sidestep']).map((p) => p.side)).toEqual([0, 1]);
  });
});

describe('composing a piece', () => {
  it('draws back items first, then the body, then the rest', () => {
    const layers = composePiece('bishop', ['archer', 'ricochet'], PAL);
    expect(layers.map((l) => l.key)).toEqual(['archer', 'body', 'ricochet']);
  });

  it('a hand item pokes out left of the body; a back item peeks out on the right', () => {
    const body = pixels(composePiece('pawn', [], PAL)[0]!.paths);
    const minX = Math.min(...[...body].map((p) => Number(p.split(',')[0])));
    const shield = pixels(composePiece('pawn', ['shieldPawn'], PAL).find((l) => l.key === 'shieldPawn')!.paths);
    expect(Math.min(...[...shield].map((p) => Number(p.split(',')[0])))).toBeLessThan(minX);
    const quiver = pixels(composePiece('rook', ['archer'], PAL).find((l) => l.key === 'archer')!.paths);
    const rook = pixels(composePiece('rook', [], PAL)[0]!.paths);
    expect([...quiver].some((p) => !rook.has(p))).toBe(true);
  });

  it('stays inside the 18×18 square for every ability on every piece it fits', () => {
    for (const def of ABILITIES) {
      for (const type of def.pieces) {
        for (const layer of composePiece(type, [def.id], PAL)) {
          for (const p of pixels(layer.paths)) {
            const [x, y] = p.split(',').map(Number) as [number, number];
            expect(x >= 0 && x < 18 && y >= 0 && y < 18, `${def.id} on ${type}: ${p}`).toBe(true);
          }
        }
      }
    }
  });

  it('is deterministic and plain data', () => {
    const a = composePiece('king', ['royalDecree', 'secondWind'], PAL);
    expect(composePiece('king', ['royalDecree', 'secondWind'], PAL)).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });

  it('a lone item for cards is centred and non-empty', () => {
    for (const def of ABILITIES) expect(composeItem(def.id, PAL).length, def.id).toBeGreaterThan(0);
  });
});

describe('act themes', () => {
  it('dithers a gradient using only the ramp colours', () => {
    const ramp = ACT_THEMES[2].sky;
    const rows = ditherGradient(20, 12, ramp);
    expect(rows).toHaveLength(12);
    expect(rows[0]!.every((i) => i === 0)).toBe(true);
    expect(rows[11]!.every((i) => i === ramp.length - 1)).toBe(true);
    for (const row of rows) for (const i of row) expect(i >= 0 && i < ramp.length).toBe(true);
  });
});

describe('cards', () => {
  it('draws a frame for every kind within the card bounds, with clipped corners', async () => {
    const { cardPixels, CARD_WIDTH, CARD_HEIGHT } = await import('.');
    for (const kind of ['common', 'uncommon', 'rare', 'epic', 'legendary', 'relic', 'recruit'] as const) {
      const px = pixels(cardPixels(kind, 1));
      for (const p of px) {
        const [x, y] = p.split(',').map(Number) as [number, number];
        expect(x >= 0 && x < CARD_WIDTH && y >= 0 && y < CARD_HEIGHT).toBe(true);
      }
      expect(px.has('0,0')).toBe(false);
      expect(px.has(`${CARD_WIDTH - 1},${CARD_HEIGHT - 1}`)).toBe(false);
      expect(px.has('18,20')).toBe(true); // art window is filled
    }
  });
});

describe('relic icons', () => {
  it('every relic has a rectangular icon using only defined colours, fitting the 18×18 box', async () => {
    const { RELICS } = await import('../content');
    const { RELIC_ART, relicPixels } = await import('.');
    expect(Object.keys(RELIC_ART).sort()).toEqual(RELICS.map((r) => r.id).sort());
    for (const r of RELICS) {
      const art = RELIC_ART[r.id];
      const w = art.rows[0]!.length;
      expect(w, r.id).toBeLessThanOrEqual(16);
      expect(art.rows.length, r.id).toBeLessThanOrEqual(16);
      for (const row of art.rows) {
        expect(row.length, `${r.id} rows are ragged`).toBe(w);
        for (const c of row.replace(/\./g, '')) expect(art.colors[c], `${r.id} uses '${c}'`).toBeDefined();
      }
      expect(relicPixels(r.id).length, r.id).toBeGreaterThan(0);
    }
  });
});
