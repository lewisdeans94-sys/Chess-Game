// What you see: white light on black glass, as in 1972. The picture is plain rectangles, as it was; the care
// goes into the tube itself: light that blooms and lingers, fine scan lines, and a bezel that catches the glow.
import { BALL, EDGE, H, THICK } from './sim.js';

export const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const WHITE = [243, 246, 255];
const QUIET = [163, 169, 184]; // the score and the net, held back so that the ball stands out as it crosses them
const GLOW = [169, 190, 255];
const FAINT = [102, 115, 156];
const MARGIN = 0.052; // around the court, as a share of the canvas's shorter side
const WIDEST = 1.56; // court width over height
const NARROWEST = 0.5;
const SHRINK = 3; // the afterglow is drawn this much smaller: it has no hard edges
const LINGER = 0.055; // seconds for it to fade to about a third
const STEPS = 26; // and how finely it is drawn, a hundredth of a second at a time

// The hand is drawn from the tracker's 21 points and nothing else: each finger a line of points with a width in
// palm lengths, from the back of the hand to the front. The index finger is solid, because it is the one that plays.
const PALM = [0, 1, 5, 9, 13, 17];
const FINGERS = [[17, 18, 19, 20], [13, 14, 15, 16], [9, 10, 11, 12], [5, 6, 7, 8], [1, 2, 3, 4]];
const INDEX = FINGERS[3];

const tone = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join()})`;

function layer(w, h, options) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return [canvas, canvas.getContext('2d', options)];
}

/** Boxes as one shape, so that where they overlap they are no brighter. */
function fill(c, boxes) {
  c.beginPath();
  for (const b of boxes) c.rect(b.x, b.y, b.w, b.h);
  c.fill();
}

// Seven bars to a figure: top, upper left, upper right, middle, lower left, lower right, bottom.
const BARS = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011'];

/** The score in square bars, `t` thick, its middle at x and its top at y. */
function figures(value, x, y, t) {
  const text = String(value);
  const w = 4 * t;
  const h = 7 * t;
  const half = (h - t) / 2;
  const step = w + t * 1.5;
  const left = x - (step * text.length - t * 1.5) / 2;
  const bars = [[0, 0, w, t], [0, 0, t, half + t], [w - t, 0, t, half + t], [0, half, w, t], [0, half, t, half + t], [w - t, half, t, half + t], [0, h - t, w, t]];
  return [...text].flatMap((digit, i) => bars.filter((_, k) => BARS[digit][k] === '1')
    .map(([bx, by, bw, bh]) => ({ x: Math.round(left + i * step + bx), y: Math.round(y + by), w: Math.round(bw), h: Math.round(bh) })));
}

/**
 * Soft light around bright things. Whatever is drawn into `source` is shrunk by halves and then added back up
 * the chain, which gives a wide, smooth glow from a few small copies (canvas blur filters are slow, and
 * missing from older Safari). `weights` says how much each wider ring adds.
 */
function bloom(W, tall, scale, weights) {
  const steps = weights.map((_, i) => layer(W / (scale * 2 ** i), tall / (scale * 2 ** i)));
  const [source, sc] = steps[0];
  for (const [, g] of steps) g.imageSmoothingQuality = 'high';
  return {
    source,
    /** Clears the source and lets `paint` draw into it in full-size coordinates. */
    fill(paint) {
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalAlpha = 1;
      sc.clearRect(0, 0, source.width, source.height);
      sc.setTransform(source.width / W, 0, 0, source.height / tall, 0, 0);
      paint(sc);
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalAlpha = 1;
      for (let i = 1; i < steps.length; i++) {
        const [canvas, g] = steps[i];
        g.globalCompositeOperation = 'copy';
        g.globalAlpha = 1;
        g.drawImage(steps[i - 1][0], 0, 0, canvas.width, canvas.height);
      }
      for (let i = steps.length - 1; i > 0; i--) {
        const [canvas, g] = steps[i - 1];
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = weights[i];
        g.drawImage(steps[i][0], 0, 0, canvas.width, canvas.height);
      }
      sc.globalCompositeOperation = 'source-over';
    },
  };
}

/**
 * layout(W, H)       fits the court into a canvas of this many device pixels. Returns where it is, and `score`:
 *                    how far across it the figures reach.
 * draw(scene, dt)    paints one frame. Positions are fractions of the court. scene = {
 *                      light               how bright the picture is, 0–1: it is turned down behind words
 *                      figures             how bright the score is, 0–1
 *                      gap: [from, to]     where the net is broken, because words run across it there
 *                      ball: { x, y, on }, score: [computer, player], cpu: { x, w, light },
 *                      you: { x, w, light, ready }   `ready` below 1 lights only that much of the bat, from the middle
 *                      hand: { points, light } | null }   a pose from motion.js, standing on the player's bat
 * on(event)          lets a hit or a point flare up for a moment. Also takes { type: 'place' }, whenever the ball is
 *                    moved rather than played.
 */
export function createScreen(canvas) {
  const c = canvas.getContext('2d', { alpha: false });
  const flare = { bats: [0, 0], score: [0, 0] };
  let past = []; // where the ball and bats were over the last moments, newest first
  let now = 0;
  let W, tall, court, u, ballSize, figureX, tube, back, front, glow, trail, tc, net, sketch, sc, tint, ic;

  /** The outline of the glass: four gently bowed sides meeting in round corners. */
  function glass(g, grow = 0) {
    const { bow, r } = tube;
    const [l, t, e, b] = [tube.x - grow, tube.y - grow, tube.x + tube.w + grow, tube.y + tube.h + grow];
    g.moveTo(l + r, t + bow);
    g.quadraticCurveTo((l + e) / 2, t - bow, e - r, t + bow);
    g.quadraticCurveTo(e - bow, t + bow, e - bow, t + r);
    g.quadraticCurveTo(e + bow, (t + b) / 2, e - bow, b - r);
    g.quadraticCurveTo(e - bow, b - bow, e - r, b - bow);
    g.quadraticCurveTo((l + e) / 2, b + bow, l + r, b - bow);
    g.quadraticCurveTo(l + bow, b - bow, l + bow, b - r);
    g.quadraticCurveTo(l - bow, (t + b) / 2, l + bow, t + r);
    g.quadraticCurveTo(l + bow, t + bow, l + r, t + bow);
    g.closePath();
  }
  const cut = (g, grow = 0) => { g.beginPath(); glass(g, grow); g.clip(); };
  const pour = (g, style, grow = 0) => { g.beginPath(); glass(g, grow); g.fillStyle = style; g.fill(); };

  function layout(width, height) {
    [W, tall] = [width, height];
    const margin = Math.round(Math.min(W, tall) * MARGIN);
    let w = W - margin * 2;
    let h = tall - margin * 2;
    if (w / h > WIDEST) w = h * WIDEST;
    if (w / h < NARROWEST) h = w / NARROWEST;
    [w, h] = [Math.round(w), Math.round(h)];
    court = { x: Math.round((W - w) / 2), y: Math.round((tall - h) / 2), w, h };
    u = Math.max(3, (h * THICK) / H);
    ballSize = Math.round(Math.max(4, (h * BALL) / H));
    const small = Math.min(w, h);
    const pad = Math.max(u * 0.9, small * 0.022);
    tube = { x: court.x - pad, y: court.y - pad, w: w + 2 * pad, h: h + 2 * pad, bow: small * 0.007, r: small * 0.06 };

    const n = Math.max(3, Math.round(w / (u * 2.2)));
    net = Array.from({ length: n }, (_, i) => ({ x: Math.round(court.x + ((i + 0.24) * w) / n), y: Math.round(court.y + h / 2 - u * 0.21), w: Math.round((w / n) * 0.52), h: Math.round(Math.max(2, u * 0.42)) }));

    let b;
    [back, b] = layer(W, tall);
    b.fillStyle = '#0b0c0e';
    b.fillRect(0, 0, W, tall);
    // The bezel: dark moulded plastic, lit from above.
    const lit = b.createLinearGradient(0, tube.y - pad * 2, 0, tube.y + tube.h + pad * 2);
    for (const [at, colour] of [[0, '#262a32'], [0.5, '#16181c'], [1, '#0f1013']]) lit.addColorStop(at, colour);
    pour(b, lit, pad * 0.95);
    pour(b, '#050506', pad * 0.16);
    const face = b.createRadialGradient(W / 2, tall * 0.44, 0, W / 2, tall * 0.44, Math.hypot(w, h) * 0.6);
    face.addColorStop(0, '#0e1015');
    face.addColorStop(1, '#040507');
    pour(b, face);

    let g;
    [front, g] = layer(W, tall);
    cut(g);
    const line = Math.max(3, Math.round(tube.h / 270));
    g.fillStyle = 'rgba(0,0,0,.32)';
    for (let y = Math.round(tube.y); y < tube.y + tube.h; y += line) g.fillRect(tube.x - 4, y, tube.w + 8, Math.max(1, Math.round(line * 0.36)));
    const dim = g.createRadialGradient(W / 2, tall / 2, small * 0.42, W / 2, tall / 2, Math.hypot(w, h) * 0.56);
    dim.addColorStop(0, 'rgba(0,0,0,0)');
    dim.addColorStop(1, 'rgba(0,0,0,.24)');
    g.fillStyle = dim;
    g.fillRect(tube.x - 4, tube.y - 4, tube.w + 8, tube.h + 8);
    // A window somewhere behind you, faint in the top of the glass.
    const sheen = g.createLinearGradient(tube.x, tube.y, tube.x + tube.w * 0.32, tube.y + tube.h * 0.5);
    for (const [at, alpha] of [[0, 0.075], [0.62, 0.012], [0.63, 0]]) sheen.addColorStop(at, `rgba(200,215,255,${alpha})`);
    g.fillStyle = sheen;
    g.fillRect(tube.x - 4, tube.y - 4, tube.w + 8, tube.h + 8);

    glow = bloom(W, tall, Math.max(2, u / 5), [0.4, 0.62, 0.74, 0.84, 0.9, 0.9]); // as wide as the bats are thick
    [trail, tc] = layer(W / SHRINK, tall / SHRINK);
    const size = Math.min(h * 0.4, w * 0.7);
    [sketch, sc] = layer(size, size);
    [tint, ic] = layer(size, size);
    figureX = court.x + Math.max(u * 7.3, w * 0.115);
    return { ...court, score: (figureX + u * 6.7 - court.x) / w }; // room for two figures
  }

  /**
   * The glass goes on glowing for a moment where the light has been. It is drawn afresh from the last few
   * positions, oldest first and each replacing what is under it: fading one picture over and over would leave a
   * faint stain, and break up into separate boxes on a slow computer.
   */
  function linger(scene) {
    const { ball, cpu, you } = scene;
    past.unshift({ at: now, ball: ball.on ? [ball.x, ball.y] : null, cpu: cpu.x, you: you.x });
    while (past.length > 2 && past.at(-2).at < now - STEPS / 100) past.pop();
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.clearRect(0, 0, trail.width, trail.height);
    if (still) return;
    tc.setTransform(1 / SHRINK, 0, 0, 1 / SHRINK, 0, 0);
    tc.fillStyle = tone(GLOW, GLOW, 0);
    const paint = (b, alpha) => { tc.clearRect(b.x, b.y, b.w, b.h); tc.globalAlpha = alpha; tc.fillRect(b.x, b.y, b.w, b.h); };
    let i = past.length - 1;
    for (let step = STEPS; step >= 0; step--) {
      const when = now - step / 100;
      while (i > 0 && past[i - 1].at <= when) i--;
      const [a, b] = [past[i], past[Math.max(0, i - 1)]];
      const t = b.at > a.at ? Math.min(1, Math.max(0, (when - a.at) / (b.at - a.at))) : 0;
      const between = (p, q) => p + (q - p) * t;
      const fade = Math.exp(-step / 100 / LINGER);
      paint(bat({ x: between(a.cpu, b.cpu), w: cpu.w }, EDGE / H), fade * cpu.light ** 2);
      if (!(you.ready < 1)) paint(bat({ x: between(a.you, b.you), w: you.w }, 1 - EDGE / H), fade * you.light ** 2);
      if (a.ball && b.ball) paint(square(between(a.ball[0], b.ball[0]), between(a.ball[1], b.ball[1])), fade * scene.light ** 2);
    }
    tc.globalAlpha = 1;
  }

  const square = (x, y) => ({ x: Math.round(court.x + x * court.w - ballSize / 2), y: Math.round(court.y + y * court.h - ballSize / 2), w: ballSize, h: ballSize });
  const bat = (b, middle, share = 1) => {
    const w = Math.round(b.w * court.w * share);
    return { x: Math.round(court.x + b.x * court.w - w / 2), y: Math.round(court.y + middle * court.h - u / 2), w, h: Math.round(u) };
  };

  /**
   * Draws the hand, and a second copy in the colour of its glow. Returns where they go: the fingertip over the
   * middle of the bat, and the wrist standing on it.
   */
  function drawHand(points, middle, floor) {
    const ys = points.map(([, y]) => y);
    const [high, low] = [Math.min(...ys), Math.max(...ys)];
    const k = Math.min(court.h * 0.108, court.w * 0.2, (court.h * 0.25) / (low - high + 0.3));
    const [cx, bottom] = [sketch.width / 2, sketch.height - u * 0.3];
    const line = Math.max(1.5, u * 0.15);
    const path = (list) => { sc.beginPath(); list.forEach((i, n) => sc[n ? 'lineTo' : 'moveTo'](cx + points[i][0] * k, bottom + (points[i][1] - low - 0.2) * k)); };
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = 'source-over';
    sc.clearRect(0, 0, sketch.width, sketch.height);
    sc.lineJoin = sc.lineCap = 'round';
    /** An outline that hides whatever is behind it: a wide stroke with a slightly narrower one cut out of it. */
    const outline = (list, wide, closed) => {
      path(list);
      if (closed) sc.closePath();
      sc.globalCompositeOperation = 'source-over';
      sc.strokeStyle = tone(QUIET, QUIET, 0);
      sc.lineWidth = wide * k + line * 2;
      sc.stroke();
      sc.globalCompositeOperation = 'destination-out';
      sc.lineWidth = wide * k;
      sc.stroke();
      if (closed) sc.fill();
    };
    outline(PALM, 0.3, true);
    for (const finger of FINGERS) {
      outline(finger, 0.23);
      if (finger !== INDEX) continue;
      path(finger);
      sc.globalCompositeOperation = 'source-over';
      sc.strokeStyle = tone(WHITE, WHITE, 0);
      sc.lineWidth = 0.2 * k;
      sc.stroke();
    }
    ic.globalCompositeOperation = 'copy';
    ic.drawImage(sketch, 0, 0);
    ic.globalCompositeOperation = 'source-in';
    ic.fillStyle = tone(GLOW, GLOW, 0);
    ic.fillRect(0, 0, tint.width, tint.height);
    return [Math.round(middle - cx), Math.round(floor - u * 0.7 - sketch.height)];
  }

  function draw(scene, dt) {
    now += dt;
    const fade = (seconds) => Math.exp(-dt / seconds);
    flare.bats = flare.bats.map((v) => v * fade(0.1));
    flare.score = flare.score.map((v) => v * fade(0.7));

    const cpu = bat(scene.cpu, EDGE / H);
    const you = bat(scene.you, 1 - EDGE / H);
    const ready = bat(scene.you, 1 - EDGE / H, scene.you.ready ?? 1);
    const ball = scene.ball.on ? [square(scene.ball.x, scene.ball.y)] : [];
    const t = u * 1.4;
    const gap = u * 1.9;
    const middle = court.y + court.h / 2;
    const score = [figures(scene.score[0], figureX, middle - gap - 7 * t, t), figures(scene.score[1], figureX, middle + gap, t)];
    const [from, to] = scene.gap.map((x) => court.x + x * court.w);
    const spot = scene.hand && drawHand(scene.hand.points, court.x + scene.you.x * court.w, you.y);

    /** The whole picture, once in light and once, in the glow's colours, as the source of the glow. */
    const picture = (g, white, quiet, spread = 0) => {
      const grow = (b, by) => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by });
      const at = (bright) => { g.globalAlpha = spread ? bright * bright : bright; }; // dim things hardly glow
      at(scene.light);
      g.fillStyle = tone(quiet, quiet, 0);
      fill(g, net.filter((b) => b.x + b.w < from || b.x > to));
      at(scene.figures);
      score.forEach((boxes, side) => { g.fillStyle = tone(quiet, white, flare.score[side]); fill(g, boxes); });
      at(scene.light);
      g.fillStyle = tone(white, white, 0);
      fill(g, ball.map((b) => grow(b, spread * Math.max(...flare.bats))));
      at(scene.cpu.light);
      fill(g, [grow(cpu, spread * flare.bats[0])]);
      if (ready.w < you.w) { at(scene.you.light * 0.3); fill(g, [you]); }
      at(scene.you.light);
      fill(g, [grow(ready, spread * flare.bats[1])]);
      if (spot) { at(scene.hand.light); g.drawImage(spread ? tint : sketch, ...spot); }
      g.globalAlpha = 1;
    };

    linger(scene);
    glow.fill((g) => { g.globalAlpha = 0.7; g.drawImage(trail, 0, 0, W, tall); picture(g, GLOW, FAINT, u * 0.9); });

    c.drawImage(back, 0, 0);
    c.save();
    cut(c);
    c.globalCompositeOperation = 'lighter';
    c.imageSmoothingQuality = 'high';
    c.globalAlpha = 0.5;
    c.drawImage(trail, 0, 0, W, tall);
    c.globalAlpha = 0.8;
    c.drawImage(glow.source, 0, 0, W, tall);
    c.globalCompositeOperation = 'source-over';
    picture(c, WHITE, QUIET);
    c.restore();
    c.drawImage(front, 0, 0);

    // The bezel's inner slope mirrors whatever is near the edge of the glass.
    const [right, bottom, edge] = [tube.x + tube.w, tube.y + tube.h, u * 0.5];
    c.save();
    c.beginPath();
    glass(c, u * 0.8);
    glass(c);
    c.clip('evenodd');
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.34;
    for (const [box, flip] of [
      [[0, 0, W, tube.y + u], [1, 0, 0, -1, 0, 2 * tube.y - edge]], [[0, bottom - u, W, tall], [1, 0, 0, -1, 0, 2 * bottom + edge]],
      [[0, 0, tube.x + u, tall], [-1, 0, 0, 1, 2 * tube.x - edge, 0]], [[right - u, 0, W, tall], [-1, 0, 0, 1, 2 * right + edge, 0]],
    ]) {
      c.save();
      c.beginPath();
      c.rect(...box);
      c.clip();
      c.setTransform(...flip);
      c.drawImage(glow.source, 0, 0, W, tall);
      c.restore();
    }
    c.restore();
  }

  return {
    layout,
    draw,
    on(event) {
      if (event.type === 'hit') flare.bats[event.side] = 1;
      else if (event.type === 'point') flare.score[event.side] = 1;
      else if (event.type === 'place') past = []; // the ball has jumped: don't draw a streak to where it is now
    },
  };
}
