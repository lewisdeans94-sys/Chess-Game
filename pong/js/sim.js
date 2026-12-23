// The rules of the game. Pure: no drawing, no browser APIs, and all randomness comes from `rng`.
//
// The court is turned a quarter from the 1972 original, because the player's finger moves left and right:
// the player's bat slides along the bottom, the computer's along the top. Units: the court is 100 tall
// and `w` wide, y grows downwards, and a bat's `x` is its middle.

export const H = 100;
export const EDGE = 6.5; // from a bat's middle to the end of the court
export const THICK = 2.2; // how thick a bat is
export const BALL = 2.8; // how wide the ball is
export const WIN = 11;
export const STEEPEST = (48 * Math.PI) / 180;

// `first` and `fastest` are the seconds the ball takes from bat to bat at the start of a rally and at its
// quickest; each hit multiplies the time by `gain`. `bat` and `cpuSpeed` are in court widths (a second), and
// `cpuError` in half bats. They were set by playing simulated people of three skills through the finger tracking:
// a beginner always wins on easy, wins about half the time on medium, and never on hard.
export const LEVELS = {
  easy: { bat: 0.22, first: 1.75, fastest: 0.85, gain: 0.93, cpuSpeed: 0.5, cpuError: 0.85 },
  medium: { bat: 0.18, first: 1.45, fastest: 0.62, gain: 0.92, cpuSpeed: 0.85, cpuError: 0.62 },
  hard: { bat: 0.15, first: 1.2, fastest: 0.5, gain: 0.91, cpuSpeed: 1.3, cpuError: 0.48 },
};

const STEP = 1 / 240;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A new game. `auto` makes both sides play well, for the opening screen. `score` is [computer, player]. */
export function newGame({ w = 133, level = 'medium', rng = Math.random, auto = false, score = [0, 0] } = {}) {
  const g = {
    w, level, rng, auto,
    phase: 'serve', // serve → rally → point → serve … → over
    wait: 1,
    toward: -1, // who the next serve goes to: -1 up to the computer, 1 down to the player
    hits: 0,
    score: [...score],
    winner: null,
    ball: { x: w / 2, y: H / 2, vx: 0, vy: 0 },
    cpu: { x: w / 2, v: 0, w: 0 },
    you: { x: w / 2, v: 0, w: 0 },
    plans: [null, null],
    spare: 0,
  };
  g.cpu.w = g.you.w = batWidth(g);
  return g;
}

const batWidth = (g) => LEVELS[g.level].bat * g.w;

export function setLevel(g, level) {
  g.level = level;
  g.cpu.w = g.you.w = batWidth(g);
}

/** Fit a running game to a court of another shape. */
export function reshape(g, w) {
  const k = w / g.w;
  g.ball.x *= k;
  g.cpu.x *= k;
  g.you.x *= k;
  for (const plan of g.plans) if (plan) plan.x *= k;
  g.w = w;
  g.cpu.w = g.you.w = batWidth(g);
}

const within = (g, target) => clamp(target * g.w, g.you.w / 2, g.w - g.you.w / 2);

/** Move only the player's bat, while the game itself is waiting. `target` is as for `advance`. */
export function slide(g, target) {
  g.you.x = within(g, target);
  g.you.v = 0;
}

/**
 * Move the game on by `dt` seconds. `target` is where the player wants the middle of the bat, from 0 (left)
 * to 1 (right), or null to leave it. Returns what happened: place (the ball is back on the spot), serve,
 * hit, wall, point, over.
 */
export function advance(g, dt, target = null) {
  const events = [];
  const from = g.you.x;
  const to = target === null || g.auto ? from : within(g, target);
  const steps = Math.max(1, Math.floor((g.spare + dt) / STEP));
  g.spare = Math.max(0, g.spare + dt - steps * STEP);
  for (let i = 1; i <= steps; i++) {
    if (!g.auto) {
      const x = from + ((to - from) * i) / steps;
      g.you.v = (x - g.you.x) / STEP;
      g.you.x = x;
    }
    tick(g, events);
  }
  return events;
}

function tick(g, events) {
  if (g.phase === 'over') return;
  moveComputer(g, g.cpu, 0);
  if (g.auto) moveComputer(g, g.you, 1);
  if (g.phase !== 'rally') {
    g.wait -= STEP;
    if (g.phase === 'point') glide(g);
    if (g.wait > 0) return;
    if (g.phase === 'point') place(g, events);
    else serve(g, events);
    return;
  }
  const b = g.ball;
  const r = BALL / 2;
  const before = b.y;
  glide(g);
  if (b.x < r) { b.x = 2 * r - b.x; b.vx = Math.abs(b.vx); events.push({ type: 'wall', x: 0, y: b.y / H }); }
  if (b.x > g.w - r) { b.x = 2 * (g.w - r) - b.x; b.vx = -Math.abs(b.vx); events.push({ type: 'wall', x: 1, y: b.y / H }); }
  if (b.vy < 0) meet(g, g.cpu, 0, before, events);
  else meet(g, g.you, 1, before, events);
  if (b.y < -r * 2 || b.y > H + r * 2) score(g, b.y < 0 ? 1 : 0, events);
}

function glide(g) {
  g.ball.x += g.ball.vx * STEP;
  g.ball.y += g.ball.vy * STEP;
}

/** Does the ball meet this bat now? A bat that slides under the ball at the last moment still counts. */
function meet(g, bat, side, before, events) {
  const b = g.ball;
  const r = BALL / 2;
  const middle = side ? H - EDGE : EDGE;
  const depth = side ? b.y + r - (middle - THICK / 2) : middle + THICK / 2 - (b.y - r);
  if (depth < 0) return;
  if (side ? b.y > middle + THICK / 2 : b.y < middle - THICK / 2) return; // already past the back of it
  const off = (b.x - bat.x) / (bat.w / 2 + r);
  if (Math.abs(off) > 1.04) return; // a hair of forgiveness at the tips
  g.hits++;
  // Where the ball lands on the bat sets its angle, as in the original; a moving bat drags it a little.
  const drag = clamp((bat.v / g.w) * 0.12, -0.18, 0.18);
  const angle = clamp(off + drag, -1, 1) * STEEPEST;
  const speed = paceAfter(g, g.hits);
  b.vy = side ? -speed : speed;
  b.vx = Math.tan(angle) * speed;
  b.y = side ? middle - THICK / 2 - r : middle + THICK / 2 + r;
  events.push({ type: 'hit', side, x: b.x / g.w, y: b.y / H, off, hits: g.hits });
  g.plans[1 - side] = plan(g, 1 - side);
  g.plans[side] = null;
}

/** The ball's speed towards the ends, which only depends on how long the rally is. */
const paceAfter = (g, hits) => (H - 2 * EDGE - THICK - BALL) / paceSeconds(g, hits);

function paceSeconds(g, hits) {
  const { first, fastest, gain } = LEVELS[g.level];
  return Math.max(fastest, first * gain ** hits);
}

function place(g, events) {
  g.phase = 'serve';
  g.wait = 0.75;
  g.hits = 0;
  Object.assign(g.ball, { x: g.w * (0.35 + g.rng() * 0.3), y: H / 2, vx: 0, vy: 0 });
  events.push({ type: 'place', x: g.ball.x / g.w, y: 0.5 });
}

function serve(g, events) {
  g.phase = 'rally';
  const speed = paceAfter(g, 0) * 0.82;
  g.ball.vy = g.toward * speed;
  g.ball.vx = Math.tan((g.rng() * 2 - 1) * STEEPEST * 0.6) * speed;
  const side = g.toward > 0 ? 1 : 0;
  g.plans[side] = plan(g, side);
  events.push({ type: 'serve', x: g.ball.x / g.w, y: 0.5 });
}

function score(g, side, events) {
  g.score[side]++;
  g.plans = [null, null];
  events.push({ type: 'point', side, x: clamp(g.ball.x / g.w, 0, 1), score: [...g.score] });
  if (g.score[side] >= WIN) {
    g.phase = 'over';
    g.winner = side;
    events.push({ type: 'over', side });
    return;
  }
  g.toward = side ? -1 : 1; // whoever lost the point receives
  g.phase = 'point';
  g.wait = 0.85;
}

/** Where the ball will cross this side's bat, bounces included. */
export function landing(g, side) {
  const b = g.ball;
  const r = BALL / 2;
  const face = side ? H - EDGE - THICK / 2 - r : EDGE + THICK / 2 + r;
  const seconds = (face - b.y) / b.vy;
  const span = g.w - BALL;
  const u = (((b.x - r + b.vx * seconds) % (2 * span)) + 2 * span) % (2 * span);
  return { x: r + (u > span ? 2 * span - u : u), seconds };
}

function plan(g, side) {
  const { x, seconds } = landing(g, side);
  const half = batWidth(g) / 2;
  // Meet the ball off-centre on purpose, or every return would come straight back.
  const aim = (g.rng() * 2 - 1) * 0.72 * half;
  // It is steady at first and gets shakier as the ball speeds up, as people do.
  const { first, fastest, cpuError } = LEVELS[g.level];
  const rush = clamp((first - paceSeconds(g, g.hits)) / (first - fastest), 0, 1);
  let miss = gauss(g.rng) * cpuError * (0.5 + 0.8 * rush) * half;
  if (g.auto) miss = g.hits > 6 && g.rng() < 0.16 ? half * 2.6 * (g.rng() < 0.5 ? -1 : 1) : 0;
  return { x: x - aim + miss, wait: g.auto ? 0.06 : 0.16 + g.rng() * 0.12, seconds };
}

function moveComputer(g, bat, side) {
  const p = g.plans[side];
  let goal = g.w / 2 + (g.ball.x - g.w / 2) * 0.25; // drift back towards the middle between shots
  let top = (g.auto ? 0.5 : 0.3) * g.w;
  if (p) {
    p.wait -= STEP;
    if (p.wait > 0) { goal = bat.x; } else { goal = p.x; top = (g.auto ? 1.6 : LEVELS[g.level].cpuSpeed) * g.w; }
  }
  const want = clamp((goal - bat.x) * 9, -top, top);
  bat.v += (want - bat.v) * Math.min(1, STEP * 16);
  const x = clamp(bat.x + bat.v * STEP, bat.w / 2, g.w - bat.w / 2);
  if (x !== bat.x + bat.v * STEP) bat.v = 0;
  bat.x = x;
}

function gauss(rng) {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

/** A small seeded generator (mulberry32), so that tests can replay a game exactly. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
