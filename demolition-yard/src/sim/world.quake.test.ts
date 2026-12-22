import { beforeAll, describe, expect, it } from 'vitest';
import { RAPIER, make, run } from './testing';

beforeAll(async () => { await RAPIER.init(); });

describe('earthquake', () => {
  it('strong earthquake', () => {
    for (const id of ['warehouse', 'tower', 'bridge']) { const w = make(id); w.command({ t: 'quake', level: 1 }); run(w, 8, id + ' quake'); }
  });
});
