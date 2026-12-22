import { Host } from './host';
import type { FromSim, ToSim } from './host';

const post = (m: FromSim) => { (self as unknown as { postMessage(m: unknown, t?: Transferable[]): void }).postMessage(m, m.t === 'frame' ? [m.pose.buffer, m.flags.buffer, m.events.buffer, m.balls.buffer, m.charges.buffer] : []); };
const host = Host.create();
self.onmessage = async (e: MessageEvent<ToSim>) => {
  try {
    const h = await host, m = e.data;
    if (m.t === 'load') post(h.load(m.id, m.gen));
    else if (m.t === 'cmd') h.cmd(m.c, m.gen);
    else post({ ...h.step(m.n), gen: m.gen });
  } catch (err) { post({ t: 'error', message: String(err) }); }
};
