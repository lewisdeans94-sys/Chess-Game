// The page: what is on the glass at each stage, who is steering, and the loop that draws it all.
//
//   ask → loading → find → play ⇄ lost, paused → (end) → over → find …
//   off: the camera would not start, or was turned off.
//
// With the camera on, no hands are needed after the first click: hold your finger still to start, lower it and
// the game waits, raise it and it goes on. After a game, lowering and raising it starts the next one.
import { advance, H, LEVELS, newGame, reshape, setLevel, slide } from './sim.js';
import { along, createFollower, createHold, fingertip, isPointing, mirror, palm, pose, pushReach, reachFrom } from './motion.js';
import { createFinger } from './finger.js';
import { createScreen, still } from './screen.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clock = () => performance.now() / 1000;

const GONE = 0.6; // seconds without a finger before the game waits
const BACK = 0.25; // seconds it must be back for before the game goes on
const PIXELS = 4.2e6; // the most the canvas is drawn at, so that a very large screen stays smooth
const LIGHT = { ask: 0.24, loading: 0.24, find: 0.24, lost: 0.4, paused: 0.24, off: 0.18, over: 0.34, play: 1, end: 1 };
const ABOVE = 0.65; // the share of the court that is clear of a hand standing on the bat
const PADDING = 12; // above and below the words, as in the style sheet
const SHOWING_OFF = new Set(['ask', 'loading']); // the computer plays both sides, with a hand on the lower bat
const SEEKING = new Set(['find', 'lost']); // waiting for a finger

// A real pointing hand as the tracker sees it, for showing what to do before there is one to draw.
const EXAMPLE = [
  [-0.01, 1.95], [-0.22, 1.67], [-0.35, 1.3], [-0.16, 1.11], [0.1, 1.06], [0.01, 0.88], [-0.02, 0.48], [-0.02, 0.22], [0, 0], [0.28, 0.99], [0.2, 0.8],
  [0.07, 1.15], [0.1, 1.29], [0.48, 1.14], [0.38, 1.04], [0.23, 1.36], [0.29, 1.43], [0.66, 1.35], [0.57, 1.22], [0.41, 1.42], [0.44, 1.49],
];

const TROUBLE = {
  blocked: ['The camera is blocked', 'Allow it for this page in your browser, then try again. The Claude phone app can’t use the camera, so on a phone open this page in a web browser.'],
  missing: ['There’s no camera here', 'Plug one in and try again, or play without it.'],
  busy: ['The camera is busy', 'Another app may be using it. Close that app and try again.'],
  unsupported: ['This browser can’t use the camera here', 'Try another browser, or play without it.'],
  tracker: ['The hand tracker didn’t load', 'Check your connection and try again.'],
  stopped: ['The camera is off', 'Turn it back on to carry on where you were.'],
};

/** Small things to remember in this browser. The page works the same without them. */
function memory(open) {
  return (key, value) => {
    try {
      if (value === undefined) return open().getItem(`finger-pong-${key}`);
      open().setItem(`finger-pong-${key}`, value);
    } catch { /* storage is off */ }
    return null;
  };
}
const kept = memory(() => localStorage);
const visit = memory(() => sessionStorage);

let level = LEVELS[kept('level')] ? kept('level') : 'medium';
let swapped = kept('swap') === 'yes'; // some cameras hand over a picture that is already mirrored
let stage = 'ask';
let mode = 'finger'; // or 'pointer'
let going = false; // is there an unfinished game to go back to?
let demo = newGame({ auto: true, score: [6, 4] });
let game = newGame({ level });

const screen = createScreen($('screen'));
const sound = createSound(kept('sound') !== 'off');
const follower = createFollower();
const hold = createHold();
const finger = createFinger({ onHand, onProgress: progress, onLost: () => trouble('stopped') });

let court = null; // where it is on the page, in CSS pixels
let roomy = true; // is there room for a hand under the words?
let gap = [2, 2]; // where words run across the net, in court widths
let crowded = false; // do they run across the score?
let under = false; // or across the computer's bat?
let light = 0;
let batLight = 0;
let pace = 1; // eases the game back in after a pause
let ending = 0;

/* ---- Stages ---- */

function show(next) {
  if (SHOWING_OFF.has(stage) !== SHOWING_OFF.has(next) || next === 'find') screen.on({ type: 'place' }); // another ball
  stage = next;
  document.body.dataset.stage = next;
  for (const part of $('card').querySelectorAll('[data-for]')) part.hidden = !part.dataset.for.split(' ').includes(next);
  $('swap').hidden ||= mode !== 'finger';
  $('pause').hidden = !waitingOrPlaying();
  showCamera();
  place();
  const title = $('card').querySelector('section:not([hidden]) h2');
  if (title && next !== 'ask') say(title.textContent);
  if (['paused', 'over', 'off'].includes(next)) $('card').querySelector('section:not([hidden]) .go').focus({ preventScroll: true });
}

/** Is there a game on that could be paused? */
const waitingOrPlaying = () => stage === 'play' || stage === 'lost' || (stage === 'find' && going);
const say = (text) => { $('says').textContent = text; };

function showCamera() {
  const button = $('camera');
  button.hidden = SHOWING_OFF.has(stage) || stage === 'off';
  button.setAttribute('aria-pressed', finger.on);
  button.lastElementChild.textContent = finger.on ? 'Camera on' : 'Use the camera';
  button.title = finger.on ? 'Turn the camera off' : 'Steer with your finger';
}

async function startCamera() {
  sound.wake();
  mode = 'finger';
  progress(0);
  show('loading');
  visit('asked', 'yes'); // allowing the camera reloads the page in some places: see `boot`
  try {
    await finger.start();
  } catch (problem) {
    // Where allowing the camera reloads the page, this refusal comes just before it: don't flash up bad news.
    if (problem.why === 'blocked') await new Promise((done) => { setTimeout(done, 700); });
    if (stage === 'loading' && mode === 'finger') trouble(problem.why);
    return;
  }
  visit('asked', 'no');
  if (stage !== 'loading') finger.stop(); // they chose the mouse meanwhile
  else find();
}

/** Wait for a finger held still, then start: a new game, or the one that was going. */
function find() {
  hold.reset();
  follower.reset();
  if (!going) game = newGame({ w: demo.w, level });
  hint();
  show('find');
}

function start() {
  going = true;
  pace = 0;
  show('play');
}

function startWithPointer() {
  sound.wake();
  finger.stop();
  mode = 'pointer';
  pointer = game.you.x / game.w;
  if (!going) game = newGame({ w: demo.w, level });
  start();
}

function another() {
  sound.wake();
  going = false;
  if (mode === 'pointer') { game = newGame({ w: demo.w, level }); start(); } else if (finger.on) find(); else startCamera();
}

function pause() {
  if (waitingOrPlaying()) show('paused');
}

function resume() {
  sound.wake();
  if (mode === 'finger' && !finger.on) return startCamera();
  pace = 0;
  if (mode === 'finger' && clock() - heard > GONE) show('lost');
  else show('play');
}

function trouble(why) {
  finger.stop();
  const [title, remedy] = TROUBLE[why];
  $('off').textContent = title;
  $('retry').textContent = why === 'stopped' ? 'Turn on the camera' : 'Try again';
  $('remedy').textContent = why === 'stopped' && !going ? 'Turn it on to play with your finger.' : remedy;
  show('off');
}

/* ---- The finger ---- */

let reach = null; // the stretch of the picture that covers the court
let heard = 0; // when a hand was last seen
let since = null; // how long it has been in view without a break
let down = null; // after a game: how long the finger has been lowered
let lowered = false;
let drawn = null; // the hand, for drawing

function onHand({ points, shape, seen }) {
  const now = clock();
  const hand = points && (swapped ? points : mirror(points));
  const up = !!hand && isPointing(hand, shape);
  drawn = hand && pose(hand, shape);
  if (hand) { heard = now; since ??= now; } else since = null;

  if (stage === 'find') {
    hold.sample(up, hand && fingertip(hand), hand && palm(hand, shape), seen);
    if (hold.x !== null) reach = reachFrom(hold.x, hold.palm); // it follows them until they settle
    hint(hand, up);
  } else if (stage === 'play' && hand) reach = pushReach(reach, fingertip(hand));

  if (hand && reach) follower.sample(along(fingertip(hand), reach), seen);

  if (stage === 'find' && hold.progress === 1) start();
  else if (stage === 'lost' && hand && now - since > BACK) { pace = 0; show('play'); }
  else if (stage === 'over') {
    if (up) { down = null; if (lowered) another(); } else { down ??= now; lowered ||= now - down > 0.5; }
  }
}

let asking = 0; // when the current wait for a finger began to go nowhere
function hint(hand = null, up = false) {
  const now = clock();
  if (up || !asking || stage !== 'find') asking = now;
  const slow = now - asking > 4;
  const title = up ? 'Hold it still' : 'Hold up your index finger';
  const more = up ? 'Where it is now becomes the middle of the court.'
    : hand && slow ? 'That’s a hand. Point the index finger straight up and fold the others.'
      : slow ? 'Nothing yet. Raise your hand to about face height, and check there’s enough light on it.'
        : 'Point it at the ceiling, where the camera can see your whole hand.';
  if ($('hint').textContent === more) return;
  $('find').textContent = title;
  $('hint').textContent = more;
  if (stage === 'find') { place(); say(title); }
}

function progress(done) {
  const percent = Math.round(done * 100);
  $('bar').firstElementChild.style.width = `${percent}%`;
  $('bar').setAttribute('aria-valuenow', percent);
  $('percent').textContent = done < 1 ? `Loading the hand tracker, ${percent}%` : 'Almost ready';
}

/* ---- Mouse, touch and keys ---- */

let pointer = 0.5; // where they want the bat, 0–1
const held = new Set();

function point(event) {
  if (court) pointer = clamp((event.clientX - court.left) / court.width, 0, 1);
}
addEventListener('pointermove', point);
addEventListener('pointerdown', point);

const LEFT = ['ArrowLeft', 'a', 'A'];
const RIGHT = ['ArrowRight', 'd', 'D'];
addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const { key, target } = event;
  if (LEFT.includes(key) || RIGHT.includes(key)) { if (target.name !== 'level') held.add(LEFT.includes(key) ? -1 : 1); return; }
  if (event.repeat || target.matches?.('button, input')) return;
  if (key === ' ' || key === 'Enter' || key === 'Escape' || key === 'p') {
    event.preventDefault();
    const go = $('card').querySelector('section:not([hidden]) .go');
    if (waitingOrPlaying()) pause();
    else if (key !== 'Escape') go?.click();
  } else if (key === 'm') $('sound').click();
  else if (key === 'f' && !$('full').hidden) $('full').click();
});
addEventListener('keyup', ({ key }) => held.delete(LEFT.includes(key) ? -1 : RIGHT.includes(key) ? 1 : 0));
addEventListener('blur', () => held.clear());

/* ---- Drawing ---- */

function happened(event) {
  screen.on(event);
  if (event.type === 'hit' || event.type === 'wall' || event.type === 'point') sound.play(event.type);
  if (event.type === 'point') say(`Computer ${event.score[0]}, you ${event.score[1]}`);
  if (event.type !== 'over') return;
  going = false;
  ending = 1.3; // let the last point sink in
  sound.play(event.side ? 'win' : 'lose', 0.5);
  $('result').textContent = event.side ? 'You win' : 'The computer wins';
  $('replay').hidden = mode !== 'finger';
  stage = document.body.dataset.stage = 'end';
}

let last = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = clamp(ms / 1000 - last, 0, 0.05);
  last = ms / 1000;
  const now = clock();
  const playing = SHOWING_OFF.has(stage) ? demo : game;

  if (mode === 'pointer') for (const way of held) pointer = clamp(pointer + way * dt * 1.4, 0, 1);
  const target = mode === 'pointer' ? pointer : follower.at(now, dt);
  if (playing === demo) {
    if (!still) advance(demo, dt).forEach(screen.on);
    if (demo.phase === 'over') demo = newGame({ w: demo.w, auto: true });
  } else if (stage === 'play') {
    pace = Math.min(1, pace + dt / 0.9);
    advance(game, dt * pace, target).forEach(happened);
    if (stage === 'play' && mode === 'finger' && now - heard > GONE) show('lost');
  } else if (target !== null && stage !== 'paused' && stage !== 'off') slide(game, target);
  if (stage === 'end' && (ending -= dt) < 0) { lowered = false; down = null; show('over'); }

  // The words are read over a dimmed picture; the hand and its bat stay bright.
  const ease = still ? 1 : 1 - Math.exp(-dt / 0.16);
  const seeking = SEEKING.has(stage);
  const hand = !roomy ? null
    : SHOWING_OFF.has(stage) ? { points: EXAMPLE, light: 0.85 * batLight }
      : seeking && drawn ? { points: drawn, light: 1 }
        : seeking ? { points: EXAMPLE, light: still ? 0.4 : 0.3 + 0.16 * Math.sin(now * 3) } : null;
  light += (LIGHT[stage] - light) * ease;
  batLight += ((SHOWING_OFF.has(stage) || seeking ? 0.9 : LIGHT[stage]) - batLight) * ease;

  const { ball, cpu, you, w, score } = playing;
  screen.draw({
    light, hand, score, gap,
    figures: light * (crowded ? light : 1),
    ball: { x: ball.x / w, y: ball.y / H, on: stage !== 'find' && playing.phase !== 'over' },
    cpu: { x: cpu.x / w, w: cpu.w / w, light: light * (under ? light : 1) },
    you: { x: you.x / w, w: you.w / w, light: batLight, ready: stage === 'find' ? hold.progress : 1 },
  }, dt);
}

function layout() {
  const { width, height } = $('set').getBoundingClientRect();
  if (!width || !height) return;
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(PIXELS / (width * height)));
  const canvas = $('screen');
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const { x, y, w, h, score } = screen.layout(canvas.width, canvas.height);
  const { left, top } = canvas.getBoundingClientRect();
  court = { left: left + x / dpr, top: top + y / dpr, x: x / dpr, y: y / dpr, width: w / dpr, height: h / dpr, score };
  for (const g of [demo, game]) reshape(g, (H * w) / h);
  place();
}

/** Put the words on the glass: above the hand if both fit, with the rest of the picture giving way to them. */
function place() {
  if (!court) return;
  const card = $('card');
  const set = (name, value) => card.style.setProperty(name, `${Math.round(value)}px`);
  set('--x', court.x);
  set('--y', court.y);
  set('--w', court.width);
  const seen = (parts) => [...parts].filter((part) => part.offsetParent);
  const blocks = seen(card.children).map((part) => part.getBoundingClientRect());
  const height = Math.max(...blocks.map((b) => b.bottom)) - Math.min(...blocks.map((b) => b.top)) + PADDING * 2;
  const above = court.height * ABOVE;
  roomy = height <= above;
  set('--h', roomy && (SHOWING_OFF.has(stage) || SEEKING.has(stage)) ? above : court.height);

  const words = seen(card.querySelectorAll('h2, p, button, legend, #level span, #swap')).map(box);
  const net = court.top + court.height / 2;
  const across = words.filter((b) => b.top - 6 < net && b.bottom + 6 > net);
  const at = (x) => (x - court.left) / court.width;
  gap = across.length ? [at(Math.min(...across.map((b) => b.left)) - 16), at(Math.max(...across.map((b) => b.right)) + 16)] : [2, 2];
  crowded = words.some((b) => at(b.left) < court.score);
  under = words.some((b) => b.top < court.top + court.height * 0.09);
}

/** Where an element's words are, rather than the box they are centred in. */
function box(part) {
  if (part.matches('.go')) return part.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(part);
  return range.getBoundingClientRect();
}

/* ---- Buttons ---- */

const ACTIONS = { camera: startCamera, pointer: startWithPointer, resume, new: another };
$('card').addEventListener('click', ({ target }) => ACTIONS[target.closest('[data-do]')?.dataset.do]?.());
$('level').addEventListener('change', ({ target }) => {
  level = target.value;
  kept('level', level);
  setLevel(game, level);
});
$('swapped').addEventListener('change', ({ target }) => { swapped = target.checked; kept('swap', swapped ? 'yes' : 'no'); follower.reset(); });
$('camera').addEventListener('click', () => { if (finger.on) trouble('stopped'); else startCamera(); });
$('pause').addEventListener('click', pause);
$('sound').addEventListener('click', () => {
  sound.on = !sound.on;
  kept('sound', sound.on ? 'on' : 'off');
  $('sound').setAttribute('aria-pressed', sound.on);
});
$('full').hidden = !document.fullscreenEnabled;
$('full').addEventListener('click', () => {
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  done?.catch(() => { $('full').hidden = true; });
});
// After a click on the bar, the space bar should pause the game rather than press that button again.
document.querySelector('header').addEventListener('click', (event) => { if (event.detail) document.activeElement?.blur(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

/* ---- Starting up ---- */

function boot(saved) {
  $(level).checked = true;
  $('swapped').checked = swapped;
  $('sound').setAttribute('aria-pressed', sound.on);
  if (saved?.game) { // a new version of the page arrived mid-game
    Object.assign(game, saved.game);
    mode = saved.mode;
    going = true;
  }
  new ResizeObserver(layout).observe($('set'));
  layout();
  document.fonts?.ready.then(place);
  if (going) show('paused');
  else if (visit('asked') === 'yes') { // back from allowing the camera: get the tracker while they press again
    $('again').hidden = false;
    finger.load();
  }
  requestAnimationFrame(frame);
}

const hot = window.claude?.hot;
hot?.snapshot?.(() => (going ? { mode, game: JSON.parse(JSON.stringify(game)) } : {}));
if (hot?.ready) hot.ready(boot);
else boot(hot?.data);
