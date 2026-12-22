/**
 * Light for the yard: a hazy low sun with contact-hardening shadows, and a sky split into 16 area lights that each
 * have their own shadow map. Sky maps refresh a couple per frame while things move, which gives soft, stable
 * ambient shadowing (dark interiors, glowing open sides) without baking anything.
 */
import * as THREE from 'three';
import { SKY } from './sky-data';

export const SKY_DIRS = 16;
const TILES = 4;

/** Where the sun stands: azimuth from +z towards +x, and elevation. */
export const SUN_AZ = -0.78, SUN_EL = 0.44;

export class LightRig {
  readonly sunDir = new THREE.Vector3(Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), Math.cos(SUN_AZ) * Math.cos(SUN_EL));
  readonly env: THREE.DataTexture;
  readonly sunRT: THREE.WebGLRenderTarget;
  readonly skyRT: THREE.WebGLRenderTarget;
  private readonly sunCam = new THREE.OrthographicCamera();
  private readonly skyCams: THREE.OrthographicCamera[] = [];
  /** Shadow casters, drawn depth-only. */
  readonly casters = new THREE.Scene();
  readonly u: Record<string, THREE.IUniform>;
  private next = 0;
  private stale = SKY_DIRS;
  private sunStale = true;
  readonly center = new THREE.Vector3(0, 6, 0);
  radius = 26;

  constructor(readonly r: THREE.WebGLRenderer, sunSize: number, skyTile: number) {
    this.env = decodeSky();
    const depth = (size: number, compare: boolean) => {
      const t = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      t.minFilter = t.magFilter = compare ? THREE.LinearFilter : THREE.NearestFilter;
      if (compare) t.compareFunction = THREE.LessEqualCompare;
      return new THREE.WebGLRenderTarget(size, size, { depthTexture: t, depthBuffer: true, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    };
    this.sunRT = depth(sunSize, false);
    this.skyRT = depth(skyTile * TILES, true);
    const dirs: THREE.Vector4[] = [], rights: THREE.Vector4[] = [], ups: THREE.Vector4[] = [], rad: THREE.Vector4[] = [];
    for (let i = 0; i < SKY_DIRS; i++) {
      // Even spread over the upper hemisphere, kept just above the horizon.
      const y = 0.1 + 0.9 * ((i + 0.5) / SKY_DIRS), a = i * 2.39996, s = Math.sqrt(1 - y * y);
      const d = new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s), ref = Math.abs(y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(ref, d).normalize(), up = new THREE.Vector3().crossVectors(d, right);
      dirs.push(v4(d)); rights.push(v4(right)); ups.push(v4(up));
      rad.push(v4(this.averageSky(d)));
      const c = new THREE.OrthographicCamera();
      c.matrixAutoUpdate = false;
      this.skyCams.push(c);
    }
    const up = new THREE.Vector3(0, 0, 0);
    rad.forEach((c, i) => up.add(new THREE.Vector3(c.x, c.y, c.z).multiplyScalar(dirs[i]!.y * ((2 * Math.PI) / SKY_DIRS))));
    // The photo's light is warm and dim; the sun is balanced against it for a soft, hazy look.
    const sun = new THREE.Vector3(1.0, 0.80, 0.58).multiplyScalar(((up.x + up.y + up.z) / 3) * 3.7);
    const bounce = sun.clone().multiplyScalar(Math.sin(SUN_EL) * 0.75).add(up).multiply(new THREE.Vector3(0.30, 0.27, 0.235)).multiplyScalar(1 / Math.PI);
    this.u = {
      tSun: { value: this.sunRT.depthTexture }, uSunM: { value: new THREE.Matrix4() }, uSunDir: { value: this.sunDir }, uSunCol: { value: sun }, uSunSpan: { value: new THREE.Vector3() },
      tSky: { value: this.skyRT.depthTexture }, uSkyD: { value: dirs }, uSkyR: { value: rights }, uSkyU: { value: ups }, uSkyL: { value: rad }, uSkyC: { value: new THREE.Vector4() },
      uBounce: { value: bounce }, uSkyMean: { value: up.clone().multiplyScalar(1 / Math.PI) },
      tEnv: { value: this.env }, uEnvRot: { value: envRot() },
      tAO: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uFrame: { value: 0 },
    };
    this.frame(26, 12);
  }

  /** Fits the shadow maps around the structure. */
  frame(radius: number, height: number) {
    this.radius = radius;
    this.center.set(0, height * 0.5, 0);
    const R = radius, place = (c: THREE.OrthographicCamera, d: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, far: number) => {
      c.left = c.bottom = -R; c.right = c.top = R; c.near = 0; c.far = far;
      const p = this.center.clone().addScaledVector(d, R * 1.5);
      c.matrixWorld.makeBasis(right, up, d).setPosition(p);
      c.matrixWorldInverse.copy(c.matrixWorld).invert();
      c.matrixWorldAutoUpdate = false;
      c.updateProjectionMatrix();
    };
    this.skyCams.forEach((c, i) => place(c, v3(this.u.uSkyD!.value[i]), v3(this.u.uSkyR!.value[i]), v3(this.u.uSkyU!.value[i]), R * 3));
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), this.sunDir).normalize();
    this.sunCam.matrixAutoUpdate = false;
    place(this.sunCam, this.sunDir, right, new THREE.Vector3().crossVectors(this.sunDir, right), R * 5);
    this.u.uSunM!.value.multiplyMatrices(this.sunCam.projectionMatrix, this.sunCam.matrixWorldInverse);
    this.u.uSunSpan!.value.set(R * 2, R * 5, 1 / this.sunRT.width);
    this.u.uSkyC!.value.set(this.center.x, this.center.y, this.center.z, R);
    this.touch();
  }

  /** Something moved: redraw the sun map now and work through the sky maps. */
  touch() { this.stale = SKY_DIRS + 4; this.sunStale = true; }

  update(perFrame: number) {
    const { r } = this;
    if (!this.sunStale && this.stale <= 0) return;
    const auto = r.autoClear;
    r.autoClear = false;
    if (this.sunStale) { r.setRenderTarget(this.sunRT); r.clear(true, true, false); r.render(this.casters, this.sunCam); this.sunStale = false; }
    const T = this.skyRT.width / TILES;
    for (let i = 0; i < perFrame && this.stale > 0; i++, this.stale--) {
      const k = this.next++ % SKY_DIRS, x = (k % TILES) * T, y = Math.floor(k / TILES) * T;
      this.skyRT.viewport.set(x, y, T, T);
      this.skyRT.scissor.set(x, y, T, T);
      this.skyRT.scissorTest = true;
      r.setRenderTarget(this.skyRT);
      r.clear(true, true, false);
      r.render(this.casters, this.skyCams[k]!);
    }
    r.setRenderTarget(null);
    r.autoClear = auto;
  }

  private averageSky(d: THREE.Vector3) {
    const { width: w, height: h } = this.env.image, px = this.env.userData.f32 as Float32Array, s = new THREE.Vector3(), rot = envRot();
    let W = 0;
    for (let y = 1; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const el = ((y + 0.5) / h) * (Math.PI / 2), az = ((x + 0.5) / w - rot) * Math.PI * 2, c = Math.cos(el);
      const k = d.x * Math.sin(az) * c + d.y * Math.sin(el) + d.z * Math.cos(az) * c;
      if (k < 0.8) continue;
      const q = c * (k - 0.8), o = (y * w + x) * 4;
      s.x += px[o]! * q; s.y += px[o + 1]! * q; s.z += px[o + 2]! * q; W += q;
    }
    return s.multiplyScalar(1 / W);
  }
}

const v4 = (v: THREE.Vector3) => new THREE.Vector4(v.x, v.y, v.z, 0);
const v3 = (v: THREE.Vector4) => new THREE.Vector3(v.x, v.y, v.z);
/** Turns the photo so its bright patch sits behind our sun. */
const envRot = () => SKY.sunU - SUN_AZ / (Math.PI * 2);

function decodeSky(): THREE.DataTexture {
  const bin = atob(SKY.data), bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0)), src = new Uint32Array(bytes.buffer), n = src.length;
  const half = new Uint16Array(n * 4), f32 = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = src[i]!, s = 2 ** ((v >>> 27) - 15) / 511, c = [(v & 511) * s, ((v >>> 9) & 511) * s, ((v >>> 18) & 511) * s, 1];
    // Haze scatters the blue out of a morning sky: pull it part-way to neutral.
    const g = c[0]! * 0.35 + c[1]! * 0.45 + c[2]! * 0.2; for (let k = 0; k < 3; k++) c[k] = (g + (c[k]! - g) * 0.62) * [1.03, 1, 0.97][k]!;
    c.forEach((q, k) => { half[i * 4 + k] = THREE.DataUtils.toHalfFloat(q); f32[i * 4 + k] = q; });
  }
  const t = new THREE.DataTexture(half, SKY.w, SKY.h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.userData.f32 = f32;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
