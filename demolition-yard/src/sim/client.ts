import type { Command } from './world';
import type { Frame, FromSim, Host, ToSim } from './host';

/** Talks to the simulation. Frames from an older structure are dropped by generation number. */
export class SimClient {
  gen = 0;
  /** Steps asked for but not yet received. */
  pending = 0;
  onFrame: (f: Frame) => void = () => {};
  onError: (m: string) => void = () => {};
  private send!: (m: ToSim) => void;
  readonly ready: Promise<void>;

  constructor() { this.ready = this.start(); }

  private receive(m: FromSim) {
    if (m.t === 'error') return this.onError(m.message);
    if (m.gen !== this.gen) return;
    this.pending = Math.max(0, this.pending - 1);
    this.onFrame(m);
  }
  private async start() {
    try {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.send = (m) => w.postMessage(m);
      w.onmessage = (e: MessageEvent<FromSim>) => this.receive(e.data);
      w.onerror = () => { if (this.gen === 0 || this.pending) void this.fallback(); };
    } catch { await this.fallback(); }
  }
  /** Same simulation on the main thread, for browsers that refuse the worker. */
  private async fallback() {
    const { Host: H } = await import('./host');
    const h: Host = await H.create();
    this.send = (m) => { if (m.t === 'cmd') h.cmd(m.c, m.gen); else setTimeout(() => { if (m.gen === this.gen) this.receive(m.t === 'load' ? h.load(m.id, m.gen) : { ...h.step(m.n), gen: m.gen }); }); };
    if (this.gen) { this.pending = 1; this.send({ t: 'load', id: this.id, gen: this.gen }); }
  }
  private id = '';
  load(id: string) { this.gen++; this.id = id; this.pending = 1; this.send({ t: 'load', id, gen: this.gen }); }
  step(n = 1) { this.pending++; this.send({ t: 'step', gen: this.gen, n }); }
  cmd(c: Command) { this.send({ t: 'cmd', c, gen: this.gen }); }
}
