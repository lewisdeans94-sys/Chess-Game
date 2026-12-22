import './ui.css';
import * as THREE from 'three';
import { PRESETS } from '../sim/presets';
import type { Blueprint } from '../sim/blueprint';
import { SimClient } from '../sim/client';
import type { Frame } from '../sim/host';
import { Ev, EVN, H, POSE } from '../sim/world';
import type { V3 } from '../sim/geom';
import { Crane, ironBall, yardProps } from '../render/crane';
import { Fx } from '../render/fx';
import { Buf, bevelBox, tube } from '../render/mesh';
import { QUALITY, Stage } from '../render/stage';
import { Layer } from '../render/textures';
import { Orbit } from './orbit';
import { Sound } from './sound';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view'), boot = $('boot'), opts = $('opts'), sheet = $<HTMLDialogElement>('sheet');
const fail = (m: string) => { boot.classList.remove('gone'); boot.innerHTML = ''; const p = document.createElement('p'); p.textContent = m; boot.append(p); };

type Tool = 'swing' | 'shot' | 'charge' | 'cut' | 'quake';
const TOOLS: { id: Tool; name: string; icon: string }[] = [
  { id: 'swing', name: 'Wrecker', icon: '<path d="M18 3 10.4 12.2"/><circle cx="7.6" cy="15.8" r="4.6"/>' },
  { id: 'shot', name: 'Iron shot', icon: '<circle cx="15.8" cy="8.2" r="3.7"/><path d="m10.5 13.5-6.8 6.8M8 10.5l-3.4 3.4M13.5 16l-3.4 3.4"/>' },
  { id: 'charge', name: 'Charges', icon: '<rect x="4" y="10" width="4.6" height="10" rx="1"/><rect x="9.7" y="10" width="4.6" height="10" rx="1"/><rect x="15.4" y="10" width="4.6" height="10" rx="1"/><path d="M12 10V7c0-3 4-1.4 4-4"/>' },
  { id: 'cut', name: 'Cut out', icon: '<path d="M4 4h16v16H4zM4 12h5.5M14.5 12H20M12 4v5.5M12 14.5V20"/>' },
  { id: 'quake', name: 'Quake', icon: '<path d="M2.5 12h3.2L8 6l3.4 12L14.6 4l2.6 11 1.6-3h2.7"/>' },
];

const mobile = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const forced = new URLSearchParams(location.search).get('q') as keyof typeof QUALITY | null;
const quality = QUALITY[forced && forced in QUALITY ? forced : !mobile ? 'high' : (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'medium'];

let stage: Stage, fx: Fx, crane: Crane | null = null, orbit: Orbit;
const sim = new SimClient(), sound = new Sound();
let bp: Blueprint, id = PRESETS[0]!.id;
let tool: Tool = 'swing', power = 0.7, quake = 0, speed = 1, total = 1;
let frames: Frame[] = [], clock = 0, wake = 0, shake = 0, load = 0, dpr = 1, dirty = true, shown = false, lastStanding = -1, charges = 0;

/** Small rigid things drawn as instances: iron shot and explosive charges. */
class Many {
  readonly p: Float32Array; readonly q: Float32Array; private readonly g = new THREE.InstancedBufferGeometry();
  constructor(base: THREE.BufferGeometry, readonly n: number, layer: number, tint: V3) {
    this.p = new Float32Array(n * 4); this.q = new Float32Array(n * 4);
    const look = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) look.set([layer, ...tint], i * 4);
    this.g.index = base.index;
    for (const k of Object.keys(base.attributes)) this.g.setAttribute(k, base.attributes[k]!);
    for (const [k, d] of [['iPos', this.p], ['iRot', this.q], ['iLook', look]] as const) this.g.setAttribute(k, new THREE.InstancedBufferAttribute(d, 4));
    this.g.instanceCount = n;
    stage.add(this.g, 'inst');
  }
  flush() { this.g.attributes.iPos!.needsUpdate = true; this.g.attributes.iRot!.needsUpdate = true; }
}
let shots: Many, packs: Many, caps: Many;

function chargeMesh() {
  const B = new Buf(), X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
  for (const x of [-0.062, 0, 0.062]) tube(B, [[x, -0.15, 0.034], [x, 0.15, 0.034]], 0.03, 10, 0, 0);
  void X; void Y; void Z;
  return B.geometry();
}
function bandMesh() {
  const B = new Buf(), a: [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const y of [-0.08, 0.08]) bevelBox(B, [0, y, 0.034], a, [0.097, 0.011, 0.034], 0, 0, 0.003, y);
  bevelBox(B, [0, 0, 0.08], a, [0.045, 0.03, 0.014], 0, 0, 0.004, 1);
  tube(B, [[0.02, 0.03, 0.085], [0.05, 0.16, 0.12], [0.02, 0.25, 0.06], [-0.05, 0.3, 0.02]], 0.0045, 5, 0, 0, false);
  return B.geometry();
}

function start() {
  try { stage = new Stage(canvas, quality); } catch { return fail('This game needs WebGL 2, which this browser has turned off or does not support.'); }
  fx = new Fx(stage);
  yardProps(stage);
  shots = new Many(ironBall(0.2, false), 13, Layer.Steel, [0.36, 0.34, 0.32]);
  packs = new Many(chargeMesh(), 24, Layer.Steel, [1.35, 0.42, 0.3]);
  caps = new Many(bandMesh(), 24, Layer.Steel, [0.14, 0.14, 0.15]);
  orbit = new Orbit(canvas);
  orbit.onTouch = () => sound.unlock();
  orbit.onTap = tap;
  dpr = Math.min(devicePixelRatio || 1, quality.dpr);
  resize();
  addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('The graphics card dropped the scene. Reload the page to carry on.'); });
  buildUi();
  sim.onFrame = onFrame;
  sim.onError = () => fail('The simulation stopped unexpectedly. Reload the page to start again.');
  void sim.ready.then(() => { open(id); requestAnimationFrame(tick); });
}

function resize() {
  stage.resize(innerWidth, innerHeight, dpr);
  // Wider lens on tall screens so buildings still fit.
  stage.cam.fov = innerWidth < innerHeight ? 50 : 38;
  if (bp) orbit.frame(bp.height, bp.radius, innerWidth / innerHeight, stage.cam.fov, false);
  dirty = true;
}

function open(next: string) {
  id = next;
  const p = PRESETS.find((q) => q.id === id)!;
  const same = bp?.name && $('name').textContent === p.name;
  $('name').textContent = p.name;
  if (!same) {
    bp = p.build();
    total = bp.cells.reduce((s, c) => s + c.mass, 0);
    stage.setStructure(bp);
    crane?.dispose();
    crane = new Crane(stage, Math.max(13, bp.height + 5.5));
    orbit.frame(bp.height, bp.radius, innerWidth / innerHeight, stage.cam.fov, !calm);
  }
  fx.clear();
  frames = []; clock = 0; wake = 6; shake = 0; charges = 0;
  setQuake(0);
  sim.load(id);
  showOpts();
}

function onFrame(f: Frame) {
  frames.push(f);
  if (frames.length === 1) { clock = f.time; use(f); }
  if (f.lively) wake = 4; else if (wake > 0) wake--;
  dirty = true;
}
function cmd(c: Parameters<SimClient['cmd']>[0]) { sim.cmd(c); wake = 8; }

/** A frame becomes current: play its events. */
function use(f: Frame) {
  const e = f.events, cam = stage.cam.position, right = new THREE.Vector3(1, 0, 0).applyQuaternion(stage.cam.quaternion);
  fx.events(e);
  sound.play(e, (x, y, z) => { const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z, d = Math.hypot(dx, dy, dz) || 1; return { gain: Math.min(1.2, 15 / (d + 4)), pan: ((dx * right.x + dz * right.z) / d) * 0.8, delay: speed < 1 ? 0 : d / 340 }; });
  for (let i = 0; i < e.length; i += EVN) {
    const J = e[i + 5]! * e[i + 6]!, d = Math.hypot(e[i + 1]! - cam.x, e[i + 2]! - cam.y, e[i + 3]! - cam.z);
    if (e[i] === Ev.Blast) shake = Math.min(0.5, shake + 3.4 / (d + 4)); else if (e[i] === Ev.Impact || e[i] === Ev.Clang) { shake = Math.min(0.4, shake + Math.min(0.07, J / 2.2e6) * (14 / (d + 5))); load = Math.min(1, load + J / 5e5); }
  }
  if (f.charges.length / 6 !== charges) { charges = f.charges.length / 6; if (tool === 'charge') showOpts(); }
  if (Math.abs(f.standing - lastStanding) > 1) {
    lastStanding = f.standing;
    const t = f.standing / 1000, T = total / 1000;
    $('bar').style.transform = `scaleX(${Math.max(0, t / T)})`;
    $('tonnes').textContent = `${Math.round(t)} of ${Math.round(T)} t standing`;
    $('standing').setAttribute('aria-label', $('tonnes').textContent!);
  }
}

const slow: number[] = [];
let prev = 0, hot = 0;
const q0 = new THREE.Quaternion(), qz = new THREE.Vector3(0, 0, 1), nv = new THREE.Vector3();
function tick(now: number) {
  requestAnimationFrame(tick);
  const real = Math.min(0.1, (now - prev) / 1000 || 0.016);
  prev = now;
  adapt(real);
  const dt = Math.min(0.05, real) * speed;
  const last = frames[frames.length - 1];
  if (last) {
    clock = Math.min(clock + dt, last.time);
    while (frames.length > 1 && clock >= frames[1]!.time - 1e-6) { frames.shift(); use(frames[0]!); }
    // Keep a couple of steps ready so motion stays smooth.
    let ahead = last.time + sim.pending * H - clock;
    while (wake > 0 && ahead < H * 3 && sim.pending < 3) { sim.step(); ahead += H; }
  }
  const moving = wake > 0;
  orbit.update(real, stage.cam);
  load *= Math.exp(-real * 2.2); shake *= Math.exp(-real * 6.5);
  sound.update(real, load * 0.8 + quake * 0.8);
  const airborne = fx.count > 0;
  if (!moving && !airborne && !orbit.changed && !dirty && shown) return;
  dirty = false;
  const a = frames[0], b = frames[1] ?? a;
  if (!a || !b) return;
  const t = b === a ? 0 : Math.max(0, Math.min(1, (clock - a.time) / (b.time - a.time)));
  if (moving || !shown) {
    stage.setPoses(a.pose, b.pose, a.flags, t);
    placeBalls(a, b, t);
    stage.light.touch();
  }
  fx.update(airborne || moving ? dt : 0, stage.cam.position);
  const cam = stage.cam.position, k = calm ? 0.2 : 1, s = shake * k;
  if (s > 0.001) { const w = now / 1000; cam.x += Math.sin(w * 71) * s * 0.22; cam.y += Math.sin(w * 83 + 1) * s * 0.25; cam.z += Math.sin(w * 64 + 2) * s * 0.18; }
  cam.x += a.shake[0] * 0.7 * k; cam.z += a.shake[2] * 0.7 * k;
  stage.flash = fx.blast.i * 0.12;
  stage.render(real);
  if (!shown) { shown = true; $('ui').hidden = false; boot.classList.add('gone'); setTimeout(() => boot.remove(), 800); document.title = 'Demolition yard'; }
}

function placeBalls(a: Frame, b: Frame, t: number) {
  const n = Math.min(a.balls.length, b.balls.length) / 8, m = new Float32Array(8), L = (x: number, y: number) => x + (y - x) * t;
  for (let i = 0; i < n; i++) {
    const o = i * 8;
    for (let k = 0; k < 8; k++) m[k] = L(a.balls[o + k]!, b.balls[o + k]!);
    const l = 1 / (Math.hypot(m[4]!, m[5]!, m[6]!, m[7]!) || 1);
    if (i === 0) crane!.update([L(a.pivot[0], b.pivot[0]), L(a.pivot[1], b.pivot[1]), L(a.pivot[2], b.pivot[2])], m, 0);
    else { shots.p.set([m[0]!, m[1]!, m[2]!, 1], (i - 1) * 4); shots.q.set([m[4]! * l, m[5]! * l, m[6]! * l, m[7]! * l], (i - 1) * 4); }
  }
  for (let i = Math.max(0, n - 1); i < 13; i++) shots.p[i * 4 + 3] = 0;
  const c = a.charges;
  for (let i = 0; i < 24; i++) {
    const o = i * 6, on = o < c.length;
    if (on) { q0.setFromUnitVectors(qz, nv.set(c[o + 3]!, c[o + 4]!, c[o + 5]!).normalize()); for (const x of [packs, caps]) { x.p.set([c[o]!, c[o + 1]!, c[o + 2]!, 1], i * 4); x.q.set([q0.x, q0.y, q0.z, q0.w], i * 4); } } else packs.p[i * 4 + 3] = caps.p[i * 4 + 3] = 0;
  }
  shots.flush(); packs.flush(); caps.flush();
}

/** Trades sharpness for smoothness when the device cannot keep up. */
function adapt(dt: number) {
  if (!shown || document.hidden || dt > 0.09) return;
  slow.push(dt);
  if (slow.length < 45) return;
  slow.sort((x, y) => x - y);
  const mid = slow[22]!, max = Math.min(devicePixelRatio || 1, quality.dpr);
  slow.length = 0;
  if (mid > 0.0235 && dpr > 0.55) { dpr = Math.max(0.55, dpr * 0.84); hot++; resizeOnly(); } else if (mid < 0.0125 && dpr < max && hot < 4) { dpr = Math.min(max, dpr * 1.1); resizeOnly(); }
}
function resizeOnly() { stage.resize(innerWidth, innerHeight, dpr); dirty = true; }

// ------------------------------------------------------------------ tools

function tap(x: number, y: number) {
  const ndc = new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), ray = new THREE.Raycaster();
  stage.cam.updateMatrixWorld();
  ray.setFromCamera(ndc, stage.cam);
  const o = ray.ray.origin.toArray() as V3, d = ray.ray.direction.toArray() as V3;
  const m = document.createElement('div');
  m.className = 'tap'; m.style.left = `${x}px`; m.style.top = `${y}px`;
  document.body.append(m); setTimeout(() => m.remove(), 460);
  if (tool === 'swing') cmd({ t: 'swing', o, d, power });
  else if (tool === 'shot') cmd({ t: 'shoot', o, d });
  else if (tool === 'charge') cmd({ t: 'charge', o, d });
  else if (tool === 'cut') cmd({ t: 'cut', o, d });
}
function setQuake(v: number) { quake = v; if (sim.gen) cmd({ t: 'quake', level: v }); }
function detonate() { if (charges) cmd({ t: 'detonate' }); }

const range = (label: string, value: number, on: (v: number) => void) => {
  const l = document.createElement('label'), i = document.createElement('input');
  l.append(label, i); i.type = 'range'; i.min = '0'; i.max = '100'; i.value = String(Math.round(value * 100));
  i.oninput = () => { sound.unlock(); on(Number(i.value) / 100); };
  return l;
};
const button = (text: string, cls: string, on: () => void) => { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = () => { sound.unlock(); on(); }; return b; };
function showOpts() {
  opts.replaceChildren();
  if (tool === 'swing') opts.append(range('Swing', power, (v) => { power = v; }), 'Tap a target');
  else if (tool === 'shot') opts.append('Tap to fire at that spot');
  else if (tool === 'cut') opts.append('Tap a piece to cut it out');
  else if (tool === 'quake') opts.append(range('Shaking', quake, setQuake));
  else {
    opts.append(charges ? `${charges} placed` : 'Tap to place charges');
    if (charges) opts.append(button('Clear', 'quiet', () => cmd({ t: 'clearCharges' })));
    const b = button('Detonate', 'act', detonate); b.disabled = !charges; opts.append(b);
  }
}
function setTool(t: Tool) {
  if (tool === 'quake' && t !== 'quake' && quake) setQuake(0);
  tool = t;
  for (const b of $('tools').querySelectorAll('button')) { const on = b.dataset.t === t; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
  showOpts();
}

function buildUi() {
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.dataset.t = t.id; b.setAttribute('role', 'radio'); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg><span>${t.name}</span>`;
    b.onclick = () => { sound.unlock(); setTool(t.id); };
    $('tools').append(b);
  }
  $('tools').addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const i = (TOOLS.findIndex((t) => t.id === tool) + d + TOOLS.length) % TOOLS.length;
    setTool(TOOLS[i]!.id); ($('tools').children[i] as HTMLElement).focus();
  });
  for (const p of PRESETS) {
    const b = document.createElement('button');
    b.dataset.id = p.id; b.innerHTML = `<b></b><span></span>`;
    b.children[0]!.textContent = p.name; b.children[1]!.textContent = p.blurb;
    b.onclick = () => { sheet.close(); open(p.id); };
    $('list').append(b);
  }
  $('pick').onclick = () => { sound.unlock(); for (const b of $('list').querySelectorAll('button')) b.setAttribute('aria-current', String(b.dataset.id === id)); $('pick').setAttribute('aria-expanded', 'true'); sheet.showModal(); };
  sheet.addEventListener('close', () => $('pick').setAttribute('aria-expanded', 'false'));
  sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
  const toggle = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', String(on));
  $('rebuild').onclick = () => open(id);
  $('slow').onclick = () => { speed = speed === 1 ? 0.2 : 1; toggle($('slow'), speed < 1); };
  $('stress').onclick = () => { const u = stage.u.uStress!; u.value = u.value ? 0 : 1; toggle($('stress'), !!u.value); $('scale').hidden = !u.value; dirty = true; };
  $('sound').onclick = () => { sound.unlock(); sound.set(!sound.on); toggle($('sound'), sound.on); };
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (sheet.open || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
    const k = e.key.toLowerCase(), i = Number(k) - 1;
    if (i >= 0 && i < TOOLS.length) setTool(TOOLS[i]!.id);
    else if (k === 'r') open(id);
    else if (k === 's') $('slow').click();
    else if (k === 'l') $('stress').click();
    else if (k === 'm') $('sound').click();
    else if (k === 'enter' && tool === 'charge' && (e.target === document.body || e.target === canvas)) detonate();
    else if (k.startsWith('arrow')) orbit.turn(k === 'arrowleft' ? -0.12 : k === 'arrowright' ? 0.12 : 0, k === 'arrowup' ? 0.08 : k === 'arrowdown' ? -0.08 : 0);
  });
  setTool('swing');
}
void POSE;
start();
if (location.hash === '#shot') Object.assign(window, { yard: { sim, tap, cmd, setTool, open, orbit: () => orbit, stage: () => stage, fx: () => fx, frames: () => frames, wake: () => wake, clock: () => clock, dpr: () => dpr } });
