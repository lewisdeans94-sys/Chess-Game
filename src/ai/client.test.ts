import { describe, expect, it } from 'vitest';
import '../content';
import { fromFen, legalMoves } from '../engine';
import { createAiClient, type WorkerLike } from './client';
import { handleAiRequest } from './handler';
import type { AiRequest, AiResponse } from './protocol';

/** A fake worker that runs the real handler on a JSON-cloned request, like a structured clone would. */
function fakeWorker(log: AiRequest[]): WorkerLike {
  const w: WorkerLike = {
    onmessage: null,
    postMessage(message) {
      log.push(message);
      const cloned = JSON.parse(JSON.stringify(message)) as AiRequest;
      setTimeout(() => w.onmessage?.({ data: JSON.parse(JSON.stringify(handleAiRequest(cloned))) as AiResponse }), 0);
    },
    terminate() {},
  };
  return w;
}

describe('AI client', () => {
  const s = fromFen('k4/5/2q2/5/2R1K w');

  it('round-trips a request through a worker', async () => {
    const log: AiRequest[] = [];
    const client = createAiClient(() => fakeWorker(log));
    const result = await client.chooseMove(s, { maxDepth: 2, timeLimitMs: 1000 });
    expect(log).toHaveLength(1);
    expect(legalMoves(s)).toContainEqual(result.move);
    client.dispose();
  });

  it('matches concurrent requests to their answers', async () => {
    const client = createAiClient(() => fakeWorker([]));
    const other = fromFen('4k/3pp/5/5/K1R2 w');
    const [a, b] = await Promise.all([client.chooseMove(s, { maxDepth: 2 }), client.chooseMove(other, { maxDepth: 2 })]);
    expect(legalMoves(s)).toContainEqual(a.move);
    expect(legalMoves(other)).toContainEqual(b.move);
  });

  it('falls back to the current thread without workers', async () => {
    const client = createAiClient(() => null);
    const result = await client.chooseMove(s, { maxDepth: 2 });
    expect(legalMoves(s)).toContainEqual(result.move);
  });

  it('reports errors instead of hanging', async () => {
    const client = createAiClient(() => null);
    const broken = { ...s, pieces: { ...s.pieces, ghost: { id: 'ghost', type: 'pawn', side: 'white', square: 3, hasMoved: false, abilities: [{ id: 'noSuchAbility', cooldown: 0, usedThisBattle: false, usedThisRun: false }] } } };
    broken.squares = s.squares.slice();
    broken.squares[3] = 'ghost';
    await expect(client.chooseMove(broken as typeof s, { maxDepth: 1 })).rejects.toThrow(/Unknown ability/);
  });

  it('rejects pending requests on dispose', async () => {
    const silent: WorkerLike = { onmessage: null, postMessage() {}, terminate() {} };
    const client = createAiClient(() => silent);
    const p = client.chooseMove(s, { maxDepth: 1 });
    client.dispose();
    await expect(p).rejects.toThrow(/disposed/);
  });
});
