import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, BALL, EDGE, H, landing, LEVELS, newGame, reshape, seeded, slide, THICK, WIN } from '../js/sim.js';

const FRAME = 1 / 60;

/** Plays a game with the player steering by `steer(g)`, which returns 0–1. */
function play(options, steer, frames = 60 * 60 * 10) {
  const g = newGame(options);
  const log = [];
  for (let i = 0; i < frames && g.phase !== 'over'; i++) log.push(...advance(g, FRAME, steer(g, i)));
  return { g, log };
}
const perfect = (g) => (g.phase === 'rally' && g.ball.vy > 0 ? landing(g, 1).x / g.w : null);

test('the ball never passes through a bat that is in its way, at any level or frame rate', () => {
  for (const level of Object.keys(LEVELS)) {
    for (const dt of [1 / 144, 1 / 60, 1 / 24]) {
      const g = newGame({ level, rng: seeded(7) });
      for (let i = 0; i < 400 / dt && g.phase !== 'over'; i++) {
        for (const e of advance(g, dt, perfect(g))) assert.ok(!(e.type === 'point' && e.side === 0), `${level} at ${dt}`);
      }
      assert.equal(g.score[0], 0);
    }
  }
});

test('the ball stays between the side walls', () => {
  const g = newGame({ rng: seeded(3), auto: true });
  for (let i = 0; i < 60 * 240; i++) {
    advance(g, FRAME);
    if (g.phase === 'rally') assert.ok(g.ball.x >= 0 && g.ball.x <= g.w);
  }
});

test('first to eleven wins, and nothing moves after that', () => {
  const { g, log } = play({ rng: seeded(1) }, () => 0);
  assert.equal(g.phase, 'over');
  assert.equal(Math.max(...g.score), WIN);
  assert.equal(log.at(-1).type, 'over');
  const before = JSON.stringify(g.ball);
  advance(g, 1, 0.5);
  assert.equal(JSON.stringify(g.ball), before);
});

test('whoever lost the point receives the next serve', () => {
  const { log, g } = play({ rng: seeded(5) }, () => 0, 60 * 40);
  assert.ok(log.some((e) => e.type === 'point'));
  const g2 = newGame({ rng: seeded(5) });
  let expect = null;
  for (let i = 0; i < 60 * 60 && g2.phase !== 'over'; i++) {
    for (const e of advance(g2, FRAME, 0)) {
      if (e.type === 'point') expect = e.side ? -1 : 1;
      if (e.type === 'serve' && expect !== null) assert.equal(Math.sign(g2.ball.vy), expect);
    }
  }
  assert.ok(g.score[0] + g.score[1] > 0);
});

test('the middle of the bat returns the ball straight, the tips send it wide to that side', () => {
  for (const [off, sign] of [[0, 0], [0.8, 1], [-0.8, -1]]) {
    const g = newGame({ rng: seeded(2) });
    g.phase = 'rally';
    Object.assign(g.ball, { x: g.w / 2, y: 70, vx: 0, vy: 50 });
    g.you.x = g.w / 2 - off * (g.you.w / 2 + BALL / 2);
    let hit = null;
    for (let i = 0; i < 120 && !hit; i++) hit = advance(g, FRAME).find((e) => e.type === 'hit');
    assert.ok(hit, 'the ball was returned');
    assert.equal(Math.sign(Math.round(g.ball.vx * 100)), sign);
    assert.ok(g.ball.vy < 0);
  }
});

test('a rally speeds up with each hit and then levels off', () => {
  const g = newGame({ rng: seeded(9), auto: true, level: 'hard' });
  let last = 0;
  let top = 0;
  for (let i = 0; i < 60 * 120; i++) {
    for (const e of advance(g, FRAME)) {
      if (e.type === 'serve') last = 0;
      if (e.type === 'hit') { const s = Math.abs(g.ball.vy); assert.ok(s >= last - 1e-9); last = s; top = Math.max(top, s); }
    }
  }
  const limit = (H - 2 * EDGE - THICK - BALL) / LEVELS.hard.fastest;
  assert.ok(top <= limit + 1e-9);
});

test('a bat cannot leave the court, however far the finger goes', () => {
  const g = newGame({ rng: seeded(4) });
  advance(g, FRAME, -3);
  assert.equal(g.you.x, g.you.w / 2);
  advance(g, FRAME, 9);
  assert.equal(g.you.x, g.w - g.you.w / 2);
});

test('turning the screen mid-rally keeps everything in the same relative place', () => {
  const g = newGame({ w: 140, rng: seeded(6), auto: true });
  for (let i = 0; i < 130; i++) advance(g, FRAME);
  const at = [g.ball.x / g.w, g.cpu.x / g.w, g.you.x / g.w];
  reshape(g, 62, 3);
  const now = [g.ball.x / g.w, g.cpu.x / g.w, g.you.x / g.w];
  at.forEach((v, i) => assert.ok(Math.abs(v - now[i]) < 1e-9));
  assert.ok(Math.abs(g.you.w - LEVELS.medium.bat * 62) < 1e-9);
});

test('while the game waits, only the bat moves', () => {
  const g = newGame({ rng: seeded(2) });
  for (let i = 0; i < 90; i++) advance(g, FRAME, 0.5);
  const ball = JSON.stringify(g.ball);
  slide(g, 0.3);
  assert.equal(g.you.x / g.w, 0.3);
  slide(g, -2);
  assert.equal(g.you.x, g.you.w / 2);
  assert.equal(JSON.stringify(g.ball), ball);
});

test('each level is harder than the one before, for someone who reacts late and is not quite accurate', () => {
  const share = (level) => {
    let won = 0;
    let all = 0;
    for (let n = 0; n < 12; n++) {
      const rng = seeded(n + 40);
      let aim = 0.5;
      let at = 0.5;
      let coming = false;
      let since = 0;
      const { g } = play({ level, rng: seeded(n) }, (now) => {
        const next = now.phase === 'rally' && now.ball.vy > 0;
        if (next && !coming) { since = 0; aim = null; }
        coming = next;
        since += FRAME;
        if (coming && aim === null && since > 0.34) aim = landing(now, 1).x / now.w + (rng() - 0.5) * 0.24;
        if (aim !== null) at += Math.max(-1.2 * FRAME, Math.min(1.2 * FRAME, aim - at));
        return at;
      });
      won += g.score[1];
      all += g.score[0] + g.score[1];
    }
    return won / all;
  };
  const [easy, medium, hard] = ['easy', 'medium', 'hard'].map(share);
  assert.ok(easy > 0.7 && easy > medium + 0.1 && medium > hard + 0.1, `${easy} ${medium} ${hard}`);
});

test('a game survives being saved and loaded in the middle of a rally', () => {
  const g = newGame({ rng: seeded(9) });
  for (let i = 0; i < 200; i++) advance(g, FRAME, 0.5);
  const copy = Object.assign(newGame({ rng: seeded(1) }), JSON.parse(JSON.stringify(g)));
  copy.rng = seeded(4);
  g.rng = seeded(4);
  for (let i = 0; i < 600; i++) assert.deepEqual(advance(copy, FRAME, 0.4), advance(g, FRAME, 0.4));
});
