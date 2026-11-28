import { describe, expect, it } from 'vitest';
import { ABILITY_BY_ID, ACT_BOARD_SIZE } from '../content';
import { isInCheck, kingsOf, type GameState, type GameStatus } from '../engine';
import {
  buyAbility,
  buyBlocker,
  buyRecruit,
  chooseReward,
  continueRun,
  finishBattle,
  isRunState,
  newRun,
  rerollShop,
  runGold,
  sellAbility,
  skipReward,
  stageLabel,
  type RunResult,
  type RunState,
} from './run';

function ok(res: RunResult): RunState {
  if (!res.ok) throw new Error(res.reason);
  return res.run;
}

/** Edit the current battle state (e.g. to stage an outcome). */
function editBattle(run: RunState, edit: (s: GameState) => GameState): RunState {
  return { ...run, battle: { ...run.battle!, state: edit(run.battle!.state) } };
}

/** Remove a piece from the battle as if it had been captured. */
function lose(s: GameState, id: string): GameState {
  const p = s.pieces[id]!;
  const pieces = { ...s.pieces };
  delete pieces[id];
  const squares = s.squares.slice();
  squares[p.square] = null;
  return { ...s, pieces, squares, graveyard: { ...s.graveyard, [p.side]: [...s.graveyard[p.side], { id, type: p.type, side: p.side }] } };
}

const WIN: GameStatus = { kind: 'win', winner: 'white', reason: 'checkmate' };
const LOSS: GameStatus = { kind: 'win', winner: 'black', reason: 'checkmate' };
const DRAW: GameStatus = { kind: 'draw', reason: 'stalemate' };

function end(run: RunState, status: GameStatus, gold?: number): RunState {
  return ok(finishBattle(editBattle(run, (s) => ({ ...s, status, gold: { ...s.gold, white: gold ?? s.gold.white } }))));
}

describe('starting a run', () => {
  const run = newRun({ seed: 'start' });

  it('opens straight into the first battle of Act 1 with the starting army', () => {
    expect(run.phase).toBe('battle');
    expect(stageLabel(run)).toBe('Act 1 · Battle 1 of 3');
    expect(run.army.map((p) => p.type)).toEqual(['king', 'rook', 'bishop', 'knight', 'pawn', 'pawn', 'pawn']);
    const ids = Object.values(run.battle!.state.pieces).filter((p) => p.side === 'white').map((p) => p.id).sort();
    expect(ids).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    expect(run.battle!.state.width).toBe(5);
    expect(runGold(run)).toBe(0);
  });

  it('stocks the shop with 4 abilities that fit the army, plus a recruit, with a free reroll', () => {
    expect(run.shop.abilities).toHaveLength(4);
    const types = new Set(run.army.map((p) => p.type));
    for (const o of run.shop.abilities) expect(ABILITY_BY_ID[o.abilityId]!.pieces.some((t) => types.has(t))).toBe(true);
    expect(new Set(run.shop.abilities.map((o) => o.abilityId)).size).toBe(4);
    expect(run.shop.recruit).not.toBeNull();
    expect(run.shop.freeReroll).toBe(true);
  });

  it('is deterministic for a seed', () => {
    expect(newRun({ seed: 'start' })).toEqual(run);
  });

  it('round-trips through JSON', () => {
    const copy = JSON.parse(JSON.stringify(run)) as unknown;
    expect(isRunState(copy)).toBe(true);
    expect(copy).toEqual(run);
    expect(isRunState({ version: 99 })).toBe(false);
  });
});

describe('finishing battles', () => {
  it('a win carries survivors, pays win gold and interest, and offers a reward', () => {
    let run = newRun({ seed: 'win' });
    run = editBattle(run, (s) => lose(lose(s, 'p5'), Object.values(s.pieces).find((p) => p.side === 'black' && p.type !== 'king')!.id));
    run = end(run, WIN, 7);
    expect(run.phase).toBe('reward');
    expect(run.army.map((p) => p.uid)).toEqual([1, 2, 3, 4, 6, 7]);
    expect(run.gold).toBe(7 + 5 + 2); // battle gold + win gold + floor(12/5)
    expect(run.lastBattle).toMatchObject({ outcome: 'win', winGold: 5, interest: 2, enemiesCaptured: 1, piecesLost: 1 });
    expect(run.battleIndex).toBe(1);
    expect(run.reward!.map((r) => r.kind)).toEqual(['gold', 'recruit']);
    expect(run.stats.battlesWon).toBe(1);
  });

  it('caps interest at +5g', () => {
    expect(end(newRun({ seed: 'rich' }), WIN, 60).lastBattle!.interest).toBe(5);
  });

  it('keeps promotions and abilities (with per-battle uses reset next battle, per-run kept)', () => {
    let run = newRun({ seed: 'promo' });
    run = editBattle(run, (s) => ({
      ...s,
      pieces: {
        ...s.pieces,
        p5: { ...s.pieces.p5!, type: 'queen', abilities: [{ id: 'swap', cooldown: 0, usedThisBattle: true, usedThisRun: false }] },
        p1: { ...s.pieces.p1!, abilities: [{ id: 'secondWind', cooldown: 0, usedThisBattle: false, usedThisRun: true }] },
      },
    }));
    run = ok(continueRun(ok(chooseReward(end(run, WIN), 0))));
    const next = run.battle!.state;
    expect(next.pieces.p5).toMatchObject({ type: 'queen' });
    expect(next.pieces.p5!.abilities[0]).toMatchObject({ id: 'swap', usedThisBattle: false });
    expect(next.pieces.p1!.abilities[0]).toMatchObject({ id: 'secondWind', usedThisRun: true });
  });

  it('pieces that appeared during the battle join the army', () => {
    let run = newRun({ seed: 'spawn' });
    run = editBattle(run, (s) => {
      const sq = s.squares.findIndex((x, i) => x === null && s.terrain[i] === 'normal');
      const squares = s.squares.slice();
      squares[sq] = 'w99';
      return { ...s, squares, pieces: { ...s.pieces, w99: { id: 'w99', type: 'pawn', side: 'white', square: sq, hasMoved: true, abilities: [] } } };
    });
    run = end(run, WIN);
    expect(run.army).toHaveLength(8);
    expect(run.army.at(-1)).toMatchObject({ uid: 8, type: 'pawn' });
  });

  it('a draw sends you to camp to refight the same battle on a new layout', () => {
    const run = newRun({ seed: 'draw' });
    const drawn = end(run, DRAW, 4);
    expect(drawn.phase).toBe('camp');
    expect(drawn.battleIndex).toBe(0);
    expect(drawn.gold).toBe(4); // no win gold; interest on 4g is 0
    const rematch = ok(continueRun(drawn));
    expect(rematch.battle!.seed).not.toBe(run.battle!.seed);
    expect(stageLabel(rematch)).toBe('Act 1 · Battle 1 of 3');
  });

  it('a loss ends the run', () => {
    const run = end(newRun({ seed: 'loss' }), LOSS);
    expect(run.phase).toBe('lost');
    expect(finishBattle(run).ok).toBe(false);
  });

  it("can't finish a battle that is still going", () => {
    expect(finishBattle(newRun({ seed: 'going' }))).toEqual({ ok: false, reason: 'The battle is not over' });
  });
});

describe('a whole run', () => {
  it('goes through three acts of three battles and a boss, growing the board, and is won after the Act 3 boss', () => {
    let run = newRun({ seed: 'full' });
    const stages: string[] = [];
    let guard = 0;
    while (run.phase !== 'won' && guard++ < 40) {
      if (run.phase === 'battle') {
        stages.push(`${stageLabel(run)} (${run.battle!.state.width}×${run.battle!.state.height})`);
        run = end(run, WIN);
      } else if (run.phase === 'reward') run = ok(chooseReward(run, 0));
      else if (run.phase === 'camp') run = ok(continueRun(run));
    }
    expect(run.phase).toBe('won');
    expect(stages).toHaveLength(12);
    expect(stages[3]).toBe(`Act 1 · Boss (${ACT_BOARD_SIZE[1]}×${ACT_BOARD_SIZE[1]})`);
    expect(stages[4]).toBe('Act 2 · Battle 1 of 3 (6×6)');
    expect(stages[11]).toBe('Act 3 · Boss (8×8)');
    expect(run.stats).toMatchObject({ battlesWon: 12, bossesBeaten: 3 });
  });

  it('a boss win pays 8g and offers a choice of 3 relics', () => {
    let run = newRun({ seed: 'boss' });
    for (let i = 0; i < 3; i++) run = ok(continueRun(ok(chooseReward(end(run, WIN), 0))));
    expect(stageLabel(run)).toBe('Act 1 · Boss');
    expect(run.battle!.bossId).toBe('twinQueens');
    run = end(run, WIN);
    expect(run.lastBattle!.winGold).toBe(8);
    expect(run.reward!.map((r) => r.kind)).toEqual(['relic', 'relic', 'relic']);
    expect(run.act).toBe(2);
    const chosen = ok(chooseReward(run, 1));
    expect(chosen.relics).toHaveLength(1);
  });
});

describe('rewards', () => {
  it('gold or a free recruit', () => {
    const run = end(newRun({ seed: 'rewards' }), WIN, 0);
    const gold = ok(chooseReward(run, 0));
    expect(gold.gold).toBe(run.gold + 4);
    const recruit = ok(chooseReward(run, 1));
    expect(recruit.army).toHaveLength(run.army.length + 1);
    expect(recruit.phase).toBe('camp');
    expect(chooseReward(recruit, 0).ok).toBe(false);
  });

  it('can be skipped, going to camp with nothing gained', () => {
    const run = end(newRun({ seed: 'rewards' }), WIN, 0);
    const skipped = ok(skipReward(run));
    expect(skipped.phase).toBe('camp');
    expect(skipped.reward).toBeNull();
    expect(skipped.gold).toBe(run.gold);
    expect(skipped.army).toEqual(run.army);
    expect(skipReward(skipped).ok).toBe(false);
  });
});

describe('shop in camp (free, never costs a turn)', () => {
  const camp = ok(chooseReward(end(newRun({ seed: 'camp' }), WIN, 40), 0)); // plenty of gold
  const slotFor = (run: RunState, type: string) =>
    run.shop.abilities.findIndex((o) => ABILITY_BY_ID[o.abilityId]!.pieces.includes(type as never) && !o.sold);

  it('buys an ability for an army piece', () => {
    const slot = run0Slot(camp);
    const { uid, abilityId } = slot;
    const after = ok(buyAbility(camp, slot.index, uid));
    expect(after.army.find((p) => p.uid === uid)!.abilities.map((a) => a.id)).toContain(abilityId);
    expect(after.gold).toBe(camp.gold - ABILITY_BY_ID[abilityId]!.price);
    expect(after.shop.abilities[slot.index]!.sold).toBe(true);
    expect(buyAbility(after, slot.index, uid)).toEqual({ ok: false, reason: 'That item is sold out' });
  });

  it("refuses pieces the ability doesn't fit, and purchases you can't afford", () => {
    const broke = { ...camp, gold: 0 };
    const slot = run0Slot(camp);
    expect(buyAbility(broke, slot.index, slot.uid).ok).toBe(false);
    const pawnOnly = slotFor(camp, 'pawn');
    if (pawnOnly >= 0 && !ABILITY_BY_ID[camp.shop.abilities[pawnOnly]!.abilityId]!.pieces.includes('king')) {
      expect(buyAbility(camp, pawnOnly, 1).ok).toBe(false); // uid 1 is the king
    }
  });

  it('buys a recruit, which joins the army', () => {
    const after = ok(buyRecruit(camp));
    expect(after.army).toHaveLength(camp.army.length + 1);
    expect(after.gold).toBeLessThan(camp.gold);
  });

  it('respects the army cap', () => {
    const full = { ...camp, army: Array.from({ length: 8 }, (_, i) => ({ uid: i + 1, type: 'pawn' as const, abilities: [] })) };
    expect(buyRecruit(full).ok).toBe(false);
  });

  it('rerolls: the first is free, then 2g', () => {
    const once = ok(rerollShop(camp));
    expect(once.gold).toBe(camp.gold);
    expect(once.shop.freeReroll).toBe(false);
    const twice = ok(rerollShop(once));
    expect(twice.gold).toBe(camp.gold - 2);
    expect(rerollShop({ ...once, gold: 1 }).ok).toBe(false);
  });

  it('sells an ability for half its price', () => {
    const slot = run0Slot(camp);
    const bought = ok(buyAbility(camp, slot.index, slot.uid));
    const sold = ok(sellAbility(bought, slot.uid, slot.abilityId));
    expect(sold.gold).toBe(bought.gold + Math.floor(ABILITY_BY_ID[slot.abilityId]!.price / 2));
    expect(sold.army.find((p) => p.uid === slot.uid)!.abilities).toEqual([]);
  });
});

/** The first shop slot and an army piece it fits. */
function run0Slot(run: RunState): { index: number; uid: number; abilityId: string } {
  for (let index = 0; index < run.shop.abilities.length; index++) {
    const abilityId = run.shop.abilities[index]!.abilityId;
    const piece = run.army.find((p) => ABILITY_BY_ID[abilityId]!.pieces.includes(p.type) && p.abilities.length === 0);
    if (piece) return { index, uid: piece.uid, abilityId };
  }
  throw new Error('no fitting slot');
}

describe('shop during a battle (buying costs the turn)', () => {
  const rich = (run: RunState) => editBattle(run, (s) => ({ ...s, gold: { ...s.gold, white: 50 } }));

  it('buying an ability ends your turn', () => {
    const run = rich(newRun({ seed: 'midbattle' }));
    const { index, uid, abilityId } = run0Slot(run);
    const res = buyAbility(run, index, `p${uid}`);
    const after = ok(res);
    const s = after.battle!.state;
    expect(s.turn).toBe('black');
    expect(s.pieces[`p${uid}`]!.abilities.map((a) => a.id)).toContain(abilityId);
    expect(runGold(after)).toBe(50 - ABILITY_BY_ID[abilityId]!.price);
    expect(buyBlocker(after)).toBe('Wait for your turn');
  });

  it('a recruit bought mid-battle joins at the next battle', () => {
    const run = rich(newRun({ seed: 'recruit-mid' }));
    const after = ok(buyRecruit(run));
    expect(after.pending).toHaveLength(1);
    expect(after.battle!.state.turn).toBe('black');
    expect(Object.values(after.battle!.state.pieces).filter((p) => p.side === 'white')).toHaveLength(7);
    const won = end(after, WIN);
    expect(won.army).toHaveLength(8);
    expect(won.pending).toEqual([]);
  });

  it("isn't allowed while in check", () => {
    let run = rich(newRun({ seed: 'check' }));
    // Stage a check: put a black rook next to the white king's file with a clear line.
    run = editBattle(run, (s) => {
      const king = kingsOf(s, 'white')[0]!;
      const squares = s.squares.slice();
      const pieces = { ...s.pieces };
      // Clear the king's rank and drop a black rook at the far end.
      const y = Math.floor(king.square / s.width);
      for (let x = 0; x < s.width; x++) {
        const sq = y * s.width + x;
        if (sq !== king.square && squares[sq]) {
          delete pieces[squares[sq]!];
          squares[sq] = null;
        }
      }
      const rookSq = y * s.width + (king.square % s.width === 0 ? s.width - 1 : 0);
      squares[rookSq] = 'bx';
      pieces.bx = { id: 'bx', type: 'rook', side: 'black', square: rookSq, hasMoved: true, abilities: [] };
      return { ...s, squares, pieces, terrain: s.terrain.map(() => 'normal') };
    });
    expect(isInCheck(run.battle!.state, 'white')).toBe(true);
    expect(buyBlocker(run)).toBe("You can't shop while in check");
    expect(buyRecruit(run).ok).toBe(false);
  });

  it('rerolling and selling never cost the turn', () => {
    const run = rich(newRun({ seed: 'free-actions' }));
    const rerolled = ok(rerollShop(run));
    expect(rerolled.battle!.state.turn).toBe('white');
    const { index, uid, abilityId } = run0Slot(rerolled);
    const bought = ok(buyAbility(rerolled, index, `p${uid}`));
    // After buying it's black's turn; selling is still allowed and doesn't pass anything.
    const sold = ok(sellAbility(bought, `p${uid}`, abilityId));
    expect(sold.battle!.state.turn).toBe('black');
    expect(runGold(sold)).toBe(runGold(bought) + Math.floor(ABILITY_BY_ID[abilityId]!.price / 2));
  });
});
