import { describe, expect, it } from 'vitest';
import { ABILITY_BY_ID, ACT_BOARD_SIZE, ELITE_BONUS_GOLD, ELITE_EXTRA_PIECES, MERCHANT_ABILITY_SLOTS, PUZZLE_BY_ID, PUZZLE_GOLD, PUZZLE_TRIES, REWARD_GOLD, TREASURE_GOLD } from '../content';
import { isInCheck, kingsOf } from '../engine';
import { isBattleNode, nodeById } from './map';
import {
  buyAbility,
  buyBlocker,
  buyRecruit,
  campAction,
  campProblem,
  chooseEvent,
  chooseReward,
  failPuzzle,
  finishBattle,
  finishEvent,
  isRunState,
  leaveNode,
  migrateRun,
  newRun,
  rerollShop,
  runGold,
  sellAbility,
  skipReward,
  solvePuzzle,
  stageLabel,
  travel,
  travelOptions,
  type RunState,
} from './run';
import { atNode, DRAW, editBattle, end, LOSS, ok, step, takeReward, toBattle, WIN } from './testing';

/** Remove a piece from the battle as if it had been captured. */
function lose(s: RunState['battle'] extends infer B ? (B extends { state: infer S } ? S : never) : never, id: string) {
  const p = s.pieces[id]!;
  const pieces = { ...s.pieces };
  delete pieces[id];
  const squares = s.squares.slice();
  squares[p.square] = null;
  return { ...s, pieces, squares, graveyard: { ...s.graveyard, [p.side]: [...s.graveyard[p.side], { id, type: p.type, side: p.side }] } };
}

describe('starting a run', () => {
  const run = newRun({ seed: 'start' });

  it('opens on the Act 1 map with the starting army, choosing among floor-1 battles', () => {
    expect(run.phase).toBe('map');
    expect(stageLabel(run)).toBe('Act 1 · Start');
    expect(run.army.map((p) => p.type)).toEqual(['king', 'rook', 'bishop', 'knight', 'pawn', 'pawn', 'pawn']);
    expect(travelOptions(run).length).toBeGreaterThanOrEqual(2);
    expect(travelOptions(run).every((n) => n.floor === 1 && n.kind === 'skirmish')).toBe(true);
    expect(runGold(run)).toBe(0);
  });

  it('travelling to a battle node starts the battle on the act board, with a 4-slot shop', () => {
    const battle = ok(travel(run, travelOptions(run)[0]!.id));
    expect(battle.phase).toBe('battle');
    expect(stageLabel(battle)).toBe('Act 1 · Floor 1 of 6');
    expect(battle.battle!.state.width).toBe(5);
    expect(battle.battle!.node).toBe(travelOptions(run)[0]!.id);
    const ids = Object.values(battle.battle!.state.pieces).filter((p) => p.side === 'white').map((p) => p.id).sort();
    expect(ids).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    expect(battle.shop.abilities).toHaveLength(4);
    expect(battle.shop.recruit).not.toBeNull();
  });

  it("can only travel to reachable nodes, and only from the map", () => {
    const far = run.map.nodes.find((n) => n.floor === 3)!;
    expect(travel(run, far.id).ok).toBe(false);
    const battle = ok(travel(run, travelOptions(run)[0]!.id));
    expect(travel(battle, travelOptions(run)[1]!.id).ok).toBe(false);
  });

  it('is deterministic for a seed and round-trips through JSON', () => {
    expect(newRun({ seed: 'start' })).toEqual(run);
    const copy = JSON.parse(JSON.stringify(run)) as unknown;
    expect(isRunState(copy)).toBe(true);
    expect(copy).toEqual(run);
    expect(isRunState({ version: 99 })).toBe(false);
  });
});

describe('finishing battles', () => {
  it('a win carries survivors, pays win gold and interest, and offers three rewards incl. a free ability', () => {
    let run = toBattle(newRun({ seed: 'win' }));
    run = editBattle(run, (s) => lose(lose(s, 'p5'), Object.values(s.pieces).find((p) => p.side === 'black' && p.type !== 'king')!.id));
    run = end(run, WIN, 7);
    expect(run.phase).toBe('reward');
    expect(run.rewardFrom).toBe('skirmish');
    expect(run.army.map((p) => p.uid)).toEqual([1, 2, 3, 4, 6, 7]);
    expect(run.gold).toBe(7 + 5 + 2); // battle gold + win gold + floor(12/5)
    expect(run.lastBattle).toMatchObject({ outcome: 'win', winGold: 5, bonusGold: 0, interest: 2, enemiesCaptured: 1, piecesLost: 1 });
    expect(run.reward).toHaveLength(3);
    expect(run.reward![0]!.kind).toBe('ability');
    expect(run.stats.battlesWon).toBe(1);
  });

  it('caps interest at +5g', () => {
    expect(end(toBattle(newRun({ seed: 'rich' })), WIN, 60).lastBattle!.interest).toBe(5);
  });

  it('keeps promotions and abilities (per-battle uses reset next battle, per-run kept)', () => {
    let run = toBattle(newRun({ seed: 'promo' }));
    run = editBattle(run, (s) => ({
      ...s,
      pieces: {
        ...s.pieces,
        p5: { ...s.pieces.p5!, type: 'queen', abilities: [{ id: 'swap', cooldown: 0, usedThisBattle: true, usedThisRun: false }] },
        p1: { ...s.pieces.p1!, abilities: [{ id: 'secondWind', cooldown: 0, usedThisBattle: false, usedThisRun: true }] },
      },
    }));
    run = toBattle(ok(skipReward(end(run, WIN))));
    const next = run.battle!.state;
    expect(next.pieces.p5).toMatchObject({ type: 'queen' });
    expect(next.pieces.p5!.abilities[0]).toMatchObject({ id: 'swap', usedThisBattle: false });
    expect(next.pieces.p1!.abilities[0]).toMatchObject({ id: 'secondWind', usedThisRun: true });
  });

  it('pieces that appeared during the battle join the army', () => {
    let run = toBattle(newRun({ seed: 'spawn' }));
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

  it('a drawn battle counts as passed: no win gold, no reward, back to the map', () => {
    const run = toBattle(newRun({ seed: 'draw' }));
    const drawn = end(run, DRAW, 4);
    expect(drawn.phase).toBe('map');
    expect(drawn.gold).toBe(4);
    expect(drawn.map.position).toBe(run.battle!.node);
    expect(travelOptions(drawn).every((n) => n.floor === 2)).toBe(true);
  });

  it('a drawn boss must be refought on a new layout', () => {
    let run = atNode(newRun({ seed: 'boss-draw' }), 'boss');
    const first = run.battle!.seed;
    run = end(run, DRAW);
    expect(run.phase).toBe('map');
    expect(run.map.visited).toEqual([]);
    expect(run.map.position).toBeNull();
    expect(run.attempt).toBe(1);
    const again = atNode(run, 'boss');
    expect(again.battle!.seed).not.toBe(first);
  });

  it('a loss ends the run', () => {
    const run = end(toBattle(newRun({ seed: 'loss' })), LOSS);
    expect(run.phase).toBe('lost');
    expect(finishBattle(run).ok).toBe(false);
  });

  it("can't finish a battle that is still going", () => {
    expect(finishBattle(toBattle(newRun({ seed: 'going' })))).toEqual({ ok: false, reason: 'The battle is not over' });
  });
});

describe('a whole run', () => {
  it('climbs three act maps, each ending in its boss on a growing board, and is won after the Act 3 boss', () => {
    let run = newRun({ seed: 'full' });
    const bosses: string[] = [];
    let battles = 0;
    for (let guard = 0; run.phase !== 'won' && guard < 200; guard++) {
      if (run.phase === 'battle') {
        battles++;
        if (run.battle!.boss) bosses.push(`${stageLabel(run)} (${run.battle!.state.width}×${run.battle!.state.height})`);
        run = end(run, WIN);
      } else run = step(run);
    }
    expect(run.phase).toBe('won');
    expect(bosses).toEqual([`Act 1 · Boss (${ACT_BOARD_SIZE[1]}×${ACT_BOARD_SIZE[1]})`, 'Act 2 · Boss (6×6)', 'Act 3 · Boss (8×8)']);
    expect(battles).toBeGreaterThanOrEqual(9);
    expect(battles).toBeLessThanOrEqual(21);
    expect(run.stats).toMatchObject({ battlesWon: battles, bossesBeaten: 3 });
  });

  it('a boss win pays 8g, offers 3 relics, and the next act’s map follows', () => {
    let run = atNode(newRun({ seed: 'boss' }), 'boss');
    expect(run.battle!.bossId).toBe('twinQueens');
    run = end(run, WIN);
    expect(run.lastBattle!.winGold).toBe(8);
    expect(run.reward!.map((r) => r.kind)).toEqual(['relic', 'relic', 'relic']);
    expect(run.rewardFrom).toBe('boss');
    expect(run.act).toBe(2);
    const chosen = ok(chooseReward(run, 1));
    expect(chosen.relics).toHaveLength(1);
    expect(chosen.phase).toBe('map');
    expect(stageLabel(chosen)).toBe('Act 2 · Start');
    expect(chosen.map.act).toBe(2);
  });
});

describe('elites', () => {
  it('field two more enemy pieces, pay bonus gold, and offer a choice of relics', () => {
    const plain = atNode(newRun({ seed: 'elite' }), 'skirmish');
    const elite = atNode(newRun({ seed: 'elite' }), 'elite');
    const enemies = (r: RunState) => Object.values(r.battle!.state.pieces).filter((p) => p.side === 'black').length;
    expect(elite.battle!.elite).toBe(true);
    expect(enemies(elite)).toBeGreaterThanOrEqual(ELITE_EXTRA_PIECES + 4);
    expect(enemies(plain)).toBeLessThanOrEqual(6);
    const won = end(elite, WIN, 0);
    expect(won.lastBattle!.bonusGold).toBe(ELITE_BONUS_GOLD[1]);
    expect(won.reward!.every((r) => r.kind === 'relic')).toBe(true);
    expect(won.rewardFrom).toBe('elite');
  });
});

describe('rewards', () => {
  const run = end(toBattle(newRun({ seed: 'rewards' })), WIN, 0);

  it('a free ability goes to the piece you choose', () => {
    const option = run.reward![0]!;
    if (option.kind !== 'ability') throw new Error('expected an ability reward');
    expect(chooseReward(run, 0).ok).toBe(false); // no piece chosen
    const after = takeReward(run, 0);
    expect(after.army.some((p) => p.abilities.some((a) => a.id === option.abilityId))).toBe(true);
    expect(after.phase).toBe('map');
  });

  it('gold rewards are bigger now that the shop moved to merchants', () => {
    const gold = run.reward!.findIndex((r) => r.kind === 'gold');
    if (gold >= 0) expect(ok(chooseReward(run, gold)).gold).toBe(run.gold + REWARD_GOLD[1]);
    expect(REWARD_GOLD[1]).toBe(6);
  });

  it('a recruit joins at once; a full army refuses it', () => {
    const recruit = run.reward!.findIndex((r) => r.kind === 'recruit');
    expect(recruit).toBeGreaterThanOrEqual(0);
    expect(ok(chooseReward(run, recruit)).army).toHaveLength(run.army.length + 1);
    const full = { ...run, army: Array.from({ length: 8 }, (_, i) => ({ uid: i + 1, type: 'pawn' as const, abilities: [] })) };
    expect(chooseReward(full, recruit).ok).toBe(false);
  });

  it('can be skipped, going back to the map with nothing gained', () => {
    const skipped = ok(skipReward(run));
    expect(skipped.phase).toBe('map');
    expect(skipped.reward).toBeNull();
    expect(skipped.gold).toBe(run.gold);
    expect(skipReward(skipped).ok).toBe(false);
  });
});

describe('merchant (the free shop, never costs a turn)', () => {
  const shop = atNode({ ...newRun({ seed: 'merchant' }), gold: 40 }, 'merchant');
  const fitting = (run: RunState) => {
    for (let index = 0; index < run.shop.abilities.length; index++) {
      const abilityId = run.shop.abilities[index]!.abilityId;
      const piece = run.army.find((p) => ABILITY_BY_ID[abilityId]!.pieces.includes(p.type) && p.abilities.length === 0);
      if (piece) return { index, uid: piece.uid, abilityId };
    }
    throw new Error('no fitting slot');
  };

  it('opens with six abilities and a recruit', () => {
    expect(shop.phase).toBe('merchant');
    expect(shop.shop.abilities).toHaveLength(MERCHANT_ABILITY_SLOTS);
    expect(shop.shop.recruit).not.toBeNull();
    expect(buyBlocker(shop)).toBeNull();
  });

  it('buys an ability and a recruit for gold', () => {
    const slot = fitting(shop);
    const after = ok(buyAbility(shop, slot.index, slot.uid));
    expect(after.army.find((p) => p.uid === slot.uid)!.abilities.map((a) => a.id)).toContain(slot.abilityId);
    expect(after.gold).toBe(40 - ABILITY_BY_ID[slot.abilityId]!.price);
    expect(buyAbility(after, slot.index, slot.uid)).toEqual({ ok: false, reason: 'That item is sold out' });
    expect(ok(buyRecruit(shop)).army).toHaveLength(shop.army.length + 1);
  });

  it('rerolls (first free, then 2g), sells, and is left for the map', () => {
    const once = ok(rerollShop(shop));
    expect(once.gold).toBe(40);
    expect(once.shop.abilities).toHaveLength(MERCHANT_ABILITY_SLOTS);
    expect(ok(rerollShop(once)).gold).toBe(38);
    const slot = fitting(shop);
    const bought = ok(buyAbility(shop, slot.index, slot.uid));
    const sold = ok(sellAbility(bought, slot.uid, slot.abilityId));
    expect(sold.gold).toBe(bought.gold + Math.floor(ABILITY_BY_ID[slot.abilityId]!.price / 2));
    const left = ok(leaveNode(shop));
    expect(left.phase).toBe('map');
    expect(buyBlocker(left)).toBe('The shop is closed');
  });
});

describe('camp', () => {
  const camp = atNode(newRun({ seed: 'camp' }), 'camp');

  it('recruits a free pawn', () => {
    const after = ok(campAction(camp, { kind: 'recruit' }));
    expect(after.army.at(-1)).toMatchObject({ type: 'pawn' });
    expect(after.phase).toBe('map');
  });

  it('drills a piece in a random common ability it can hold', () => {
    const after = ok(campAction(camp, { kind: 'drill', uid: 2 }));
    const learned = after.army.find((p) => p.uid === 2)!.abilities;
    expect(learned).toHaveLength(1);
    expect(ABILITY_BY_ID[learned[0]!.id]!.rarity).toBe('common');
  });

  it('trains a pawn into a knight or bishop; pawn-only abilities fall off for half their price', () => {
    const withSprinter = { ...camp, army: camp.army.map((p) => (p.uid === 5 ? { ...p, abilities: [{ id: 'sprinter', cooldown: 0, usedThisBattle: false, usedThisRun: false }] } : p)) };
    const after = ok(campAction(withSprinter, { kind: 'train', uid: 5, type: 'knight' }));
    expect(after.army.find((p) => p.uid === 5)).toMatchObject({ type: 'knight', abilities: [] });
    expect(after.gold).toBe(camp.gold + Math.floor(ABILITY_BY_ID.sprinter!.price / 2));
    expect(campProblem(camp, { kind: 'train', uid: 2, type: 'bishop' })).toBe('Only a pawn can be trained');
  });

  it('can be skipped', () => {
    expect(ok(leaveNode(camp)).phase).toBe('map');
  });
});

describe('mystery events', () => {
  it('a choice applies its effects and shows the outcome until you move on', () => {
    let run = atNode(newRun({ seed: 'mystery' }), 'mystery');
    run = { ...run, gold: 20, event: { id: 'library', outcome: null } };
    const sold = ok(chooseEvent(run, 1));
    expect(sold.gold).toBe(27);
    expect(sold.event!.outcome).toBe('You gain 7g.');
    expect(chooseEvent(sold, 0).ok).toBe(false);
    expect(ok(finishEvent(sold)).phase).toBe('map');
    const read = ok(chooseEvent(run, 0));
    expect(read.army.some((p) => p.abilities.length === 1)).toBe(true);
    expect(read.event!.outcome).toMatch(/learned/);
  });

  it('choices you can’t afford are refused', () => {
    const run = { ...atNode(newRun({ seed: 'mystery2' }), 'mystery'), gold: 2, event: { id: 'oracle', outcome: null } };
    expect(chooseEvent(run, 0)).toEqual({ ok: false, reason: 'You need 10g' });
    expect(chooseEvent(run, 1).ok).toBe(true);
  });
});

describe('treasure', () => {
  it('offers a relic or a pile of gold', () => {
    const run = atNode(newRun({ seed: 'treasure' }), 'treasure');
    expect(run.phase).toBe('reward');
    expect(run.rewardFrom).toBe('treasure');
    expect(run.reward!.map((r) => r.kind)).toEqual(['relic', 'gold']);
    expect(run.reward![1]).toEqual({ kind: 'gold', amount: TREASURE_GOLD[1] });
  });
});

describe('puzzle nodes', () => {
  it('give a puzzle of the act, and solving it pays gold and offers a reward', () => {
    const run = atNode(newRun({ seed: 'puzzle' }), 'puzzle');
    expect(run.phase).toBe('puzzle');
    const def = PUZZLE_BY_ID[run.puzzle!.id]!;
    expect(def.act).toBe(1);
    expect(run.puzzlesSeen).toEqual([def.id]);
    const solved = ok(solvePuzzle(run, def.solution));
    expect(solved.phase).toBe('reward');
    expect(solved.rewardFrom).toBe('puzzle');
    expect(solved.gold).toBe(run.gold + PUZZLE_GOLD[1]);
    expect(solved.stats.puzzlesSolved).toBe(1);
    expect(solved.reward!.length).toBeGreaterThan(0);
    expect(takeReward(solved).phase).toBe('map');
  });

  it('a wrong line is refused, and the last failed try sends you back to the map with nothing', () => {
    let run = atNode(newRun({ seed: 'puzzle-fail' }), 'puzzle');
    expect(solvePuzzle(run, ['a1a2']).ok).toBe(false);
    for (let i = 1; i < PUZZLE_TRIES; i++) {
      run = ok(failPuzzle(run));
      expect(run.phase).toBe('puzzle');
      expect(run.puzzle!.tries).toBe(i);
    }
    const lost = ok(failPuzzle(run));
    expect(lost.phase).toBe('map');
    expect(lost.puzzle).toBeNull();
    expect(lost.gold).toBe(run.gold);
  });

  it('can be left (given up) for the map', () => {
    const run = atNode(newRun({ seed: 'puzzle-leave' }), 'puzzle');
    const left = ok(leaveNode(run));
    expect(left.phase).toBe('map');
    expect(left.puzzle).toBeNull();
  });

  it('appear on generated maps', () => {
    const kinds = Array.from({ length: 12 }, (_, i) => newRun({ seed: `pz${i}` })).flatMap((r) => r.map.nodes.map((n) => n.kind));
    expect(kinds).toContain('puzzle');
  });
});

describe('the map along the way', () => {
  it('records the route and offers only the next floor', () => {
    let run = newRun({ seed: 'route' });
    run = toBattle(run);
    const first = run.map.position!;
    run = ok(skipReward(end(run, WIN)));
    expect(run.map.visited).toEqual([first]);
    expect(travelOptions(run).map((n) => n.id)).toEqual(nodeById(run.map, first)!.next);
    expect(travelOptions(run).every((n) => n.floor === 2)).toBe(true);
    expect(travelOptions(run).some((n) => isBattleNode(n.kind) || n.kind !== 'boss')).toBe(true);
  });
});

describe('shop during a battle (buying costs the turn)', () => {
  const rich = (run: RunState) => editBattle(run, (s) => ({ ...s, gold: { ...s.gold, white: 50 } }));
  const slotIn = (run: RunState) => {
    for (let index = 0; index < run.shop.abilities.length; index++) {
      const abilityId = run.shop.abilities[index]!.abilityId;
      const piece = run.army.find((p) => ABILITY_BY_ID[abilityId]!.pieces.includes(p.type) && p.abilities.length === 0);
      if (piece) return { index, uid: piece.uid, abilityId };
    }
    throw new Error('no fitting slot');
  };

  it('buying an ability ends your turn', () => {
    const run = rich(toBattle(newRun({ seed: 'midbattle' })));
    const { index, uid, abilityId } = slotIn(run);
    const after = ok(buyAbility(run, index, `p${uid}`));
    const s = after.battle!.state;
    expect(s.turn).toBe('black');
    expect(s.pieces[`p${uid}`]!.abilities.map((a) => a.id)).toContain(abilityId);
    expect(runGold(after)).toBe(50 - ABILITY_BY_ID[abilityId]!.price);
    expect(buyBlocker(after)).toBe('Wait for your turn');
  });

  it('a recruit bought mid-battle joins at the next battle', () => {
    const run = rich(toBattle(newRun({ seed: 'recruit-mid' })));
    const after = ok(buyRecruit(run));
    expect(after.pending).toHaveLength(1);
    expect(after.battle!.state.turn).toBe('black');
    expect(Object.values(after.battle!.state.pieces).filter((p) => p.side === 'white')).toHaveLength(7);
    const won = end(after, WIN);
    expect(won.army).toHaveLength(8);
    expect(won.pending).toEqual([]);
  });

  it("isn't allowed while in check", () => {
    let run = rich(toBattle(newRun({ seed: 'check' })));
    run = editBattle(run, (s) => {
      const king = kingsOf(s, 'white')[0]!;
      const squares = s.squares.slice();
      const pieces = { ...s.pieces };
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
    const run = rich(toBattle(newRun({ seed: 'free-actions' })));
    const rerolled = ok(rerollShop(run));
    expect(rerolled.battle!.state.turn).toBe('white');
    const { index, uid, abilityId } = slotIn(rerolled);
    const bought = ok(buyAbility(rerolled, index, `p${uid}`));
    const sold = ok(sellAbility(bought, `p${uid}`, abilityId));
    expect(sold.battle!.state.turn).toBe('black');
    expect(runGold(sold)).toBe(runGold(bought) + Math.floor(ABILITY_BY_ID[abilityId]!.price / 2));
  });
});

describe('saves from before puzzles', () => {
  it('a version 4 run carries on, with no puzzle in progress', () => {
    const current = toBattle(newRun({ seed: 'v4' }));
    const { puzzle: _p, puzzlesSeen: _s, ...rest } = current;
    const { puzzlesSolved: _n, ...stats } = current.stats;
    const migrated = migrateRun(JSON.parse(JSON.stringify({ ...rest, stats, version: 4 })))!;
    expect(migrated.version).toBe(5);
    expect(migrated.phase).toBe('battle');
    expect(migrated.puzzlesSeen).toEqual([]);
    expect(migrated.stats.puzzlesSolved).toBe(0);
    expect(end(migrated, WIN).phase).toBe('reward');
  });
});

describe('saves from before the map', () => {
  it('a version 3 run in camp continues on a fresh map of its act', () => {
    const current = newRun({ seed: 'v3' });
    const { map: _map, rewardFrom: _rf, event: _ev, ...rest } = current;
    const v3 = { ...rest, version: 3, battleIndex: 2, phase: 'camp', act: 2 };
    const migrated = migrateRun(JSON.parse(JSON.stringify(v3)))!;
    expect(migrated.version).toBe(5);
    expect(migrated.puzzle).toBeNull();
    expect(migrated.stats.puzzlesSolved).toBe(0);
    expect(migrated.phase).toBe('map');
    expect(migrated.map.act).toBe(2);
    expect(migrated.map.position).toBeNull();
    expect('battleIndex' in migrated).toBe(false);
  });

  it('a version 3 run mid-battle finishes that battle, then goes to the map', () => {
    const inBattle = toBattle(newRun({ seed: 'v3b' }));
    const { map: _map, rewardFrom: _rf, event: _ev, ...rest } = inBattle;
    const { node: _n, elite: _e, ...battle } = inBattle.battle!;
    const v3 = { ...rest, version: 3, battleIndex: 0, battle: { ...battle, index: 0 } };
    const migrated = migrateRun(JSON.parse(JSON.stringify(v3)))!;
    expect(migrated.phase).toBe('battle');
    const won = end(migrated, WIN);
    expect(won.phase).toBe('reward');
    expect(takeReward(won).phase).toBe('map');
  });
});
