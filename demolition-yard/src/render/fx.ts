/** Loose bits and air: crumbs, splinters and glass shards that bounce on the ground, and lit volumes of dust. */
import * as THREE from 'three';
import { Ev, EVN } from '../sim/world';
import { Mat } from '../sim/materials';
import { rng } from '../sim/geom';
import type { V3 } from '../sim/geom';
import { Buf } from './mesh';
import { LIGHT } from './shaders';
import type { Stage } from './stage';
import { Layer } from './textures';

const r = rng(4242);
const R = (a: number, b: number) => a + (b - a) * r();

/** A pool of small rigid scraps drawn as instances. */
class Scraps {
  readonly mesh: THREE.Mesh;
  private readonly p: Float32Array; private readonly q: Float32Array; private readonly look: Float32Array;
  private readonly v: Float32Array; private readonly w: Float32Array; private readonly life: Float32Array;
  private next = 0;
  private live = 0;
  private readonly g: THREE.InstancedBufferGeometry;
  constructor(stage: Stage, base: THREE.BufferGeometry, readonly n: number, readonly flat: number) {
    this.p = new Float32Array(n * 4); this.q = new Float32Array(n * 4); this.look = new Float32Array(n * 4); this.v = new Float32Array(n * 3); this.w = new Float32Array(n * 3); this.life = new Float32Array(n);
    const g = (this.g = new THREE.InstancedBufferGeometry());
    g.index = base.index; for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]!);
    const a = (name: string, d: Float32Array) => { const b = new THREE.InstancedBufferAttribute(d, 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, b); };
    a('iPos', this.p); a('iRot', this.q); a('iLook', this.look);
    g.instanceCount = n;
    this.mesh = stage.add(g, 'inst');
    this.mesh.visible = false;
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, layer: number, tint: V3) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.p.set([x, y, z, size], i * 4); this.v.set([vx, vy, vz], i * 3); this.w.set([R(-9, 9), R(-9, 9), R(-9, 9)], i * 3);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(R(0, 6), R(0, 6), R(0, 6))); this.q.set([q.x, q.y, q.z, q.w], i * 4);
    this.look.set([layer, ...tint], i * 4); this.life[i] = R(26, 50); this.live = this.n; this.mesh.visible = true;
  }
  clear() { this.p.fill(0); this.life.fill(0); this.live = 0; this.mesh.visible = false; this.g.attributes.iPos!.needsUpdate = true; }
  update(dt: number) {
    if (!this.live) return;
    const { p, v, w, q, life } = this;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (life[i]! <= 0) continue;
      any++;
      life[i]! -= dt;
      const a = i * 4, b = i * 3, s = p[a + 3]!;
      if (life[i]! < 1.5) p[a + 3] = Math.max(0, s - dt * s * 1.4);
      if (life[i]! <= 0) { p[a + 3] = 0; continue; }
      const moving = v[b]! !== 0 || v[b + 1]! !== 0 || v[b + 2]! !== 0;
      if (!moving) continue;
      v[b + 1]! -= 9.81 * dt;
      const drag = 1 - Math.min(0.5, dt * 0.012 / Math.max(s, 0.01)); v[b]! *= drag; v[b + 2]! *= drag;
      for (let k = 0; k < 3; k++) p[a + k]! += v[b + k]! * dt;
      const f = s * this.flat;
      if (p[a + 1]! < f && v[b + 1]! < 0) {
        p[a + 1] = f; v[b + 1]! *= -0.24; v[b]! *= 0.62; v[b + 2]! *= 0.62;
        for (let k = 0; k < 3; k++) w[b + k] = (w[b + k]! + R(-4, 4)) * 0.6;
        if (Math.abs(v[b + 1]!) < 0.35 && Math.hypot(v[b]!, v[b + 2]!) < 0.4) { v.fill(0, b, b + 3); if (this.flat < 0.2) { const c = R(0, 6.28); q.set([0, Math.sin(c), 0, Math.cos(c)], a); } continue; }
      }
      const X = q[a]!, Y = q[a + 1]!, Z = q[a + 2]!, W = q[a + 3]!, hx = w[b]! * dt * 0.5, hy = w[b + 1]! * dt * 0.5, hz = w[b + 2]! * dt * 0.5;
      const nx = X + hx * W + hy * Z - hz * Y, ny = Y + hy * W + hz * X - hx * Z, nz = Z + hz * W + hx * Y - hy * X, nw = W - hx * X - hy * Y - hz * Z, l = 1 / Math.hypot(nx, ny, nz, nw);
      q[a] = nx * l; q[a + 1] = ny * l; q[a + 2] = nz * l; q[a + 3] = nw * l;
    }
    this.live = any; if (!any) this.mesh.visible = false;
    for (const k of ['iPos', 'iRot', 'iLook']) this.g.attributes[k]!.needsUpdate = true;
  }
}

function lump(seed: number, sx: number, sy: number, sz: number) {
  const B = new Buf(), g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position'), k = rng(seed), off = new Map<string, number>();
  for (let i = 0; i < p.count; i += 3) {
    const q = [0, 1, 2].map((j) => { const v = [p.getX(i + j), p.getY(i + j), p.getZ(i + j)], id = v.map((x) => x.toFixed(2)).join(); if (!off.has(id)) off.set(id, 0.62 + k() * 0.55); const s = off.get(id)!; return [v[0]! * s * sx, v[1]! * s * sy, v[2]! * s * sz] as V3; });
    const u = new THREE.Vector3(...q[1]!).sub(new THREE.Vector3(...q[0]!)), w = new THREE.Vector3(...q[2]!).sub(new THREE.Vector3(...q[0]!)), n = u.cross(w).normalize();
    const ids = q.map((v) => B.v(v, [n.x, n.y, n.z], v[0] + v[2] * 0.6 + i, v[1] + v[2] * 0.5, 0, 0));
    B.tri(ids[0]!, ids[1]!, ids[2]!);
  }
  return B.geometry();
}
function shard() {
  const B = new Buf(), P: V3[] = [[-1, 0, -0.5], [0.9, 0, -0.75], [0.35, 0, 0.95]], t = 0.045;
  B.quad([[-1, t, -0.5], [0.35, t, 0.95], [0.9, t, -0.75], [0.9, t, -0.75]], [0, 1, 0], [[0, 0], [1, 1], [1, 0], [1, 0]], 0, 0);
  B.quad([[-1, -t, -0.5], [0.9, -t, -0.75], [0.35, -t, 0.95], [0.35, -t, 0.95]], [0, -1, 0], [[0, 0], [1, 1], [1, 0], [1, 0]], 0, 0);
  P.forEach((a, i) => { const b = P[(i + 1) % 3]!, n = new THREE.Vector3(b[2] - a[2], 0, a[0] - b[0]).normalize().negate(); B.quad([[a[0], -t, a[2]], [a[0], t, a[2]], [b[0], t, b[2]], [b[0], -t, b[2]]], [n.x, 0, n.z], [[0, 0], [0, 1], [1, 1], [1, 0]], 0, 0); });
  return B.geometry();
}

const DUST_V = /* glsl */ `
#define NO_SHADE
${LIGHT}
in vec4 iPos, iCol, iMisc; out vec2 vQ; out vec3 vLit; out vec4 vC; out vec3 vM; out float vZ; out vec3 vW;
uniform vec3 uBlastP, uBlastC;
void main(){ if(iCol.a<=.002){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec4 v=viewMatrix*vec4(iPos.xyz,1.); float c=cos(iMisc.x),s=sin(iMisc.x); vec2 p=mat2(c,s,-s,c)*position.xy*iPos.w; vQ=position.xy; v.xy+=p; vZ=-v.z; gl_Position=projectionMatrix*v;
  vec3 V=normalize(cameraPosition-iPos.xyz); float sh=0.; for(int i=0;i<3;i++){ vec3 q=iPos.xyz+uSunDir*(float(i)-.6)*iPos.w*.5; vec3 u=(uSunM*vec4(q,1.)).xyz*.5+.5; float z=texture(tSun,u.xy).r; sh+=step(u.z-.0015,z)/3.; }
  float mu=dot(-V,uSunDir); float g=.45; float ph=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.6+.75; float sp; vec4 sky=skyLight(iPos.xyz,vec3(0.,1.,0.),vec3(0.,1.,0.),0.,vec3(0.,1.,0.),sp);
  vLit=uSunCol*sh*ph*.115+mix(uSkyMean*.35,uSkyMean,sky.w)*.95+uBounce*.45; vec3 bd=uBlastP-iPos.xyz; vLit+=uBlastC/(1.5+dot(bd,bd))*.6; vC=iCol; vM=iMisc.yzw; vW=iPos.xyz; }`;
const DUST_F = /* glsl */ `
#define NO_SHADE
${LIGHT}
in vec2 vQ; in vec3 vLit; in vec4 vC; in vec3 vM; in float vZ; in vec3 vW; out vec4 o; uniform sampler2D tD; uniform vec4 uK; uniform highp sampler2DArray tNrm;
void main(){ float d=dot(vQ,vQ); if(d>1.) discard; vec2 q=vQ*.26+vec2(vM.x*7.3,vM.x*3.1); vec2 w=texture(tNrm,vec3(q*.6+vM.z*.018,1.)).xy-.5; float n=texture(tNrm,vec3(q+w*.10+vM.z*.012,1.)).w*.6+texture(tNrm,vec3(q*2.3-w*.12,1.)).w*.4;
  float dens=smoothstep(.98,.0,d*.9+(.56-n)*2.3)*smoothstep(1.,.55,d); float z=texture(tD,gl_FragCoord.xy/vec2(textureSize(tD,0))).r; float scene=uK.x*uK.y/(uK.y-z*(uK.y-uK.x)); float soft=clamp((scene-vZ)/(.35+.0*vZ),0.,1.)*smoothstep(.6,2.4,vZ);
  float a=vC.a*dens*soft; if(a<.003) discard; float shape=mix(.80,1.16,n)*(1.+.18*dot(vQ,normalize(vec2(-.7,.7)))); vec3 c=vC.rgb*vLit*shape*1.12; c+=vec3(9.,3.2,.75)*vM.y*vM.y*smoothstep(.25,.8,dens*n*1.8); c=mix(c,hazeCol(normalize(vW-cameraPosition)),hazeAmt(cameraPosition,vW)); o=vec4(c*a,a); }`;

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; s0: number; s1: number; a: number; age: number; life: number; rot: number; spin: number; seed: number; hot: number; col: V3; fall: number }

const TONE: Record<number, V3> = { [Mat.Concrete]: [0.62, 0.595, 0.55], [Mat.Brick]: [0.595, 0.515, 0.455], [Mat.Timber]: [0.52, 0.44, 0.34], [Mat.Steel]: [0.40, 0.36, 0.33], [Mat.Glass]: [0.7, 0.72, 0.7] };

export class Fx {
  private readonly crumbs: Scraps; private readonly splinters: Scraps; private readonly shards: Scraps;
  private readonly puffs: Puff[] = [];
  private readonly scene = new THREE.Scene();
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly pos: Float32Array; private readonly col: Float32Array; private readonly misc: Float32Array;
  private readonly mat: THREE.ShaderMaterial;
  private readonly max: number;
  /** Fire flash that lights the surroundings for a moment. */
  readonly blast = { p: new THREE.Vector3(), i: 0 };
  budget = 1;

  constructor(readonly stage: Stage) {
    const k = stage.q.name === 'low' ? 0.5 : 1;
    this.crumbs = new Scraps(stage, lump(3, 1, 0.8, 0.9), Math.round(1500 * k), 0.55);
    this.splinters = new Scraps(stage, lump(8, 3.2, 0.32, 0.42), Math.round(320 * k), 0.25);
    this.shards = new Scraps(stage, shard(), Math.round(700 * k), 0.06);
    this.max = stage.q.dust;
    this.pos = new Float32Array(this.max * 4); this.col = new Float32Array(this.max * 4); this.misc = new Float32Array(this.max * 4);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [n, d] of [['iPos', this.pos], ['iCol', this.col], ['iMisc', this.misc]] as const) { const a = new THREE.InstancedBufferAttribute(d, 4); a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(n, a); }
    this.mat = stage.shader(DUST_V, DUST_F, { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }, { ...stage.u, tD: { value: null }, uK: stage.lens });
    const m = new THREE.Mesh(this.geo, this.mat);
    m.frustumCulled = false;
    this.scene.add(m);
    stage.dust = { scene: this.scene, mat: this.mat, active: () => this.puffs.length > 0 };
  }
  clear() { this.puffs.length = 0; this.geo.instanceCount = 0; for (const s of [this.crumbs, this.splinters, this.shards]) s.clear(); this.blast.i = 0; }

  puff(x: number, y: number, z: number, v: V3, s0: number, s1: number, a: number, life: number, col: V3, hot = 0, fall = 0.25) {
    if (this.puffs.length >= this.max) { const k = this.puffs.findIndex((p) => p.age > p.life * 0.55); if (k < 0) return; this.puffs.splice(k, 1); }
    const t = R(0.9, 1.08);
    this.puffs.push({ x, y, z, vx: v[0], vy: v[1], vz: v[2], s0, s1, a, age: 0, life, rot: R(0, 6.28), spin: R(-0.25, 0.25), seed: r(), hot, col: [col[0] * t, col[1] * t, col[2] * t], fall });
  }

  /** Turns simulation events into flying bits and dust. */
  events(e: Float32Array) {
    const n = e.length / EVN, thin = Math.min(1, 70 / Math.max(1, n));
    for (let i = 0; i < e.length; i += EVN) {
      const t = e[i]!, x = e[i + 1]!, y = e[i + 2]!, z = e[i + 3]!, m = e[i + 4]!, amt = e[i + 5]!, sp = e[i + 6]!, tone = TONE[m] ?? TONE[0]!;
      if (t === Ev.Blast) { this.explode(x, y, z, tone, m); continue; }
      if (t === Ev.Glass) { const c = Math.min(46, 10 + amt * 0.55); for (let k = 0; k < c; k++) this.shards.spawn(x + R(-0.9, 0.9), y + R(-0.8, 0.8), z + R(-0.9, 0.9) * 0.6, R(-1.6, 1.6), R(-0.5, 1.8), R(-1.6, 1.6), R(0.02, 0.085), Layer.Steel, [1.5, 1.75, 1.65]); continue; }
      if (r() > thin && t !== Ev.Crush) continue;
      const dusty = m === Mat.Concrete || m === Mat.Brick;
      if (t === Ev.Break || t === Ev.Crush) {
        const big = t === Ev.Crush ? 3 : 1, k = Math.round((dusty ? 5 : 3) * big * Math.min(2.2, 0.6 + amt * 5));
        for (let j = 0; j < k; j++) this.scrap(m, x + R(-0.25, 0.25), y + R(-0.25, 0.25), z + R(-0.25, 0.25), R(-1, 1) * (1 + sp * 0.3), R(-0.6, 1.6) * (1 + sp * 0.12), R(-1, 1) * (1 + sp * 0.3));
        if (dusty || m === Mat.Timber) for (let j = 0; j < big; j++) this.puff(x + R(-0.2, 0.2), y + R(-0.2, 0.2), z + R(-0.2, 0.2), [R(-0.7, 0.7), R(-0.1, 0.7), R(-0.7, 0.7)], 0.22, dusty ? R(1.0, 1.9) : 0.7, dusty ? 0.26 : 0.12, R(2.6, 5.5), tone);
      } else if (t === Ev.Impact || t === Ev.Clang) {
        const E = amt * sp, f = Math.min(1, E / 26000), mm = m < 0 ? Mat.Concrete : m, tn = m < 0 ? ([0.52, 0.47, 0.4] as V3) : tone;
        if (r() < 0.35 + f) this.puff(x, Math.max(0.15, y - 0.2), z, [R(-1, 1) * (0.5 + 2.2 * f), R(0.1, 0.9), R(-1, 1) * (0.5 + 2.2 * f)], 0.3 + 0.3 * f, 1.1 + 2.6 * f, 0.13 + 0.26 * f, R(3, 6) + 3 * f, tn);
        if (f > 0.25) for (let j = 0; j < 5; j++) { const a = R(0, 6.28); this.puff(x, 0.35, z, [Math.cos(a) * R(2, 5) * f, R(0.1, 0.6), Math.sin(a) * R(2, 5) * f], 0.5, 2.2 + 1.8 * f, 0.24 * f + 0.06, R(4, 8), tn); }
        const k = Math.round(2 + 7 * f);
        for (let j = 0; j < k; j++) this.scrap(mm, x, y, z, R(-1.6, 1.6) * (1 + 2 * f), R(0.2, 2.6) * (0.6 + f), R(-1.6, 1.6) * (1 + 2 * f));
      }
    }
  }
  private scrap(m: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    y = Math.max(0.05, y);
    const t = R(0.75, 1.2), c: V3 = [t, t, t];
    if (m === Mat.Timber) this.splinters.spawn(x, y, z, vx, vy, vz, R(0.02, 0.06), Layer.TimberIn, c);
    else if (m === Mat.Brick) this.crumbs.spawn(x, y, z, vx, vy, vz, r() < 0.2 ? R(0.05, 0.085) : R(0.012, 0.045), r() < 0.25 ? Layer.ConcreteIn : Layer.BrickIn, c);
    else if (m === Mat.Concrete) this.crumbs.spawn(x, y, z, vx, vy, vz, r() < 0.15 ? R(0.05, 0.1) : R(0.012, 0.045), Layer.ConcreteIn, c);
  }
  private explode(x: number, y: number, z: number, tone: V3, m: number) {
    this.blast.p.set(x, y, z); this.blast.i = 1;
    for (let k = 0; k < 9; k++) { const a = R(0, 6.28), e = R(-0.3, 1.2), v = R(2, 7); this.puff(x, y, z, [Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v, Math.sin(a) * Math.cos(e) * v], 0.35, R(1.1, 1.7), 0.75, R(0.5, 0.9), [0.2, 0.17, 0.15], R(0.8, 1.25)); }
    for (let k = 0; k < 26; k++) { const a = R(0, 6.28), e = R(-0.4, 1.3), v = R(2.5, 9.5); this.puff(x, y, z, [Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v * 0.8, Math.sin(a) * Math.cos(e) * v], 0.4, R(2.1, 4.2), R(0.24, 0.42), R(5, 10), tone); }
    for (let k = 0; k < 40; k++) { const a = R(0, 6.28), e = R(-0.2, 1.3), v = R(5, 17); this.scrap(m, x, y, z, Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v, Math.sin(a) * Math.cos(e) * v); }
  }

  update(dt: number, cam: THREE.Vector3) {
    if (dt > 0) {
      const d = Math.min(dt, 0.05);
      for (const s of [this.crumbs, this.splinters, this.shards]) s.update(d);
      this.blast.i *= Math.exp(-d * 11);
      for (let i = this.puffs.length - 1; i >= 0; i--) {
        const p = this.puffs[i]!;
        p.age += d;
        if (p.age > p.life) { this.puffs[i] = this.puffs[this.puffs.length - 1]!; this.puffs.pop(); continue; }
        const k = Math.exp(-d * 1.9);
        // Drag to a light breeze; settle slowly and spread along the ground.
        p.vx = 0.32 + (p.vx - 0.32) * k; p.vz = -0.12 + (p.vz + 0.12) * k; p.vy = -p.fall * 0.22 + (p.vy + p.fall * 0.22) * k;
        if (p.hot > 0) { p.vy += 2.2 * d; p.hot = Math.max(0, p.hot - d * 2.6); }
        p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d; p.rot += p.spin * d;
        const s = this.size(p) * 0.45;
        if (p.y < s) { p.y += (s - p.y) * Math.min(1, d * 6); if (p.vy < 0) p.vy *= 0.5; }
      }
    }
    const u = this.stage.u;
    u.uBlastP!.value.copy(this.blast.p); u.uBlastC!.value.setRGB(260, 120, 42).multiplyScalar(this.blast.i > 0.01 ? this.blast.i : 0);
    this.puffs.sort((a, b) => (b.x - cam.x) ** 2 + (b.y - cam.y) ** 2 + (b.z - cam.z) ** 2 - (a.x - cam.x) ** 2 - (a.y - cam.y) ** 2 - (a.z - cam.z) ** 2);
    this.puffs.forEach((p, i) => {
      const t = p.age / p.life, o = i * 4;
      this.pos[o] = p.x; this.pos[o + 1] = p.y; this.pos[o + 2] = p.z; this.pos[o + 3] = this.size(p);
      this.col[o] = p.col[0]; this.col[o + 1] = p.col[1]; this.col[o + 2] = p.col[2]; this.col[o + 3] = p.a * Math.min(1, p.age * 9) * (1 - t) ** 1.35;
      this.misc[o] = p.rot; this.misc[o + 1] = p.seed; this.misc[o + 2] = p.hot; this.misc[o + 3] = p.age;
    });
    this.geo.instanceCount = this.puffs.length;
    if (this.puffs.length) for (const k of ['iPos', 'iCol', 'iMisc']) this.geo.attributes[k]!.needsUpdate = true;
  }
  private size(p: Puff) { return p.s0 + (p.s1 - p.s0) * (1 - Math.exp(-p.age * 1.5)) + p.age * 0.05; }
  get count() { return this.puffs.length; }
}
