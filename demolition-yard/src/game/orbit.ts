import * as THREE from 'three';
import { groundHeight } from '../render/stage';

/** Drag to look around, pinch or scroll to zoom, two fingers or right-drag to pan. A short press is a tap. */
export class Orbit {
  readonly target = new THREE.Vector3(0, 3, 0);
  az = 0.57; el = 0.16; dist = 22;
  private readonly goal = { az: 0.57, el: 0.16, dist: 22, t: new THREE.Vector3(0, 3, 0) };
  private readonly p = new Map<number, { x: number; y: number }>();
  private down = { x: 0, y: 0, t: 0, moved: false, button: 0 };
  onTap: (x: number, y: number) => void = () => {};
  onTouch: () => void = () => {};
  changed = true;

  constructor(readonly el_: HTMLElement) {
    const e = el_;
    e.addEventListener('pointerdown', (ev) => {
      e.setPointerCapture(ev.pointerId);
      this.p.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.p.size === 1) this.down = { x: ev.clientX, y: ev.clientY, t: performance.now(), moved: false, button: ev.button }; else this.down.moved = true;
      this.onTouch();
    });
    e.addEventListener('pointermove', (ev) => {
      const q = this.p.get(ev.pointerId);
      if (!q) return;
      const dx = ev.clientX - q.x, dy = ev.clientY - q.y, H = e.clientHeight;
      if (Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > (ev.pointerType === 'mouse' ? 5 : 11)) this.down.moved = true;
      if (this.p.size === 1) {
        if (!this.down.moved) return;
        if (this.down.button === 2 || this.down.button === 1 || ev.shiftKey) this.pan(dx, dy, H);
        else { this.goal.az -= (dx / H) * 3.4; this.goal.el = Math.max(-0.06, Math.min(1.35, this.goal.el + (dy / H) * 2.6)); }
      } else {
        const o = [...this.p.entries()].find(([k]) => k !== ev.pointerId)![1], d0 = Math.hypot(q.x - o.x, q.y - o.y), d1 = Math.hypot(ev.clientX - o.x, ev.clientY - o.y);
        this.zoom(d0 / Math.max(20, d1));
        this.pan(dx / 2, dy / 2, H);
      }
      q.x = ev.clientX; q.y = ev.clientY;
    });
    const up = (ev: PointerEvent) => {
      if (!this.p.delete(ev.pointerId)) return;
      if (!this.p.size && ev.type === 'pointerup' && !this.down.moved && this.down.button === 0 && performance.now() - this.down.t < 500) this.onTap(ev.clientX, ev.clientY);
    };
    e.addEventListener('pointerup', up);
    e.addEventListener('pointercancel', up);
    e.addEventListener('contextmenu', (ev) => ev.preventDefault());
    e.addEventListener('wheel', (ev) => { ev.preventDefault(); this.zoom(Math.exp(Math.max(-60, Math.min(60, ev.deltaY)) * 0.0022)); }, { passive: false });
  }
  zoom(k: number) { this.goal.dist = Math.max(4, Math.min(58, this.goal.dist * k)); }
  turn(a: number, e: number) { this.goal.az += a; this.goal.el = Math.max(-0.06, Math.min(1.35, this.goal.el + e)); }
  private pan(dx: number, dy: number, H: number) {
    const s = (this.goal.dist * 0.75) / H, c = Math.cos(this.az), n = Math.sin(this.az), t = this.goal.t;
    t.x -= dx * s * c; t.z += dx * s * n; t.y += dy * s;
    const r = Math.hypot(t.x, t.z), m = 16;
    if (r > m) { t.x *= m / r; t.z *= m / r; }
    t.y = Math.max(0.3, Math.min(26, t.y));
  }
  /** Frames a structure for the current screen shape. */
  frame(height: number, radius: number, aspect: number, fov: number, snap: boolean) {
    const v = Math.tan((fov * Math.PI) / 360), need = Math.max((height * 0.62 + 1.6) / v, (radius * 0.86 + 1) / (v * aspect));
    this.goal.dist = Math.min(58, need * (aspect < 1 ? 1.1 : 0.98) + radius * 0.55);
    this.goal.az = 0.57; this.goal.el = height > 12 ? 0.05 : 0.15;
    this.goal.t.set(0, height * 0.46, 0);
    if (snap) { this.az = this.goal.az - 0.35; this.el = this.goal.el + 0.12; this.dist = this.goal.dist * 1.12; this.target.copy(this.goal.t); }
  }
  update(dt: number, cam: THREE.PerspectiveCamera) {
    const g = this.goal, k = 1 - Math.exp(-dt * 11), k2 = 1 - Math.exp(-dt * 5), d = Math.abs(g.az - this.az) + Math.abs(g.el - this.el) + Math.abs(g.dist - this.dist) * 0.1 + g.t.distanceTo(this.target);
    this.changed = d > 0.0006;
    this.az += (g.az - this.az) * (this.p.size ? k : k2); this.el += (g.el - this.el) * (this.p.size ? k : k2); this.dist += (g.dist - this.dist) * k; this.target.lerp(g.t, k);
    const c = Math.cos(this.el), p = cam.position;
    p.set(this.target.x + Math.sin(this.az) * c * this.dist, this.target.y + Math.sin(this.el) * this.dist, this.target.z + Math.cos(this.az) * c * this.dist);
    p.y = Math.max(p.y, groundHeight(p.x, p.z) + 0.6);
    cam.lookAt(this.target);
  }
}
