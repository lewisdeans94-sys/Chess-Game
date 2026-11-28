import type { GameState } from '../engine';
import { handleAiRequest } from './handler';
import type { AiRequest, AiResponse } from './protocol';
import type { SearchOptions, SearchResult } from './search';

/** The parts of a Worker the client uses (lets tests pass a fake). */
export interface WorkerLike {
  postMessage(message: AiRequest): void;
  onmessage: ((event: { data: AiResponse }) => void) | null;
  terminate(): void;
}

export interface AiClient {
  /** Ask the AI for a move. Resolves with the search result (move is null if there are no legal moves). */
  chooseMove(state: GameState, options: Omit<SearchOptions, 'now'>): Promise<SearchResult>;
  dispose(): void;
}

function defaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/**
 * Talks to the AI in a Web Worker. Where workers aren't available (tests, odd embeds) it falls back
 * to searching on the current thread, deferred by a tick so callers stay asynchronous either way.
 */
export function createAiClient(makeWorker: () => WorkerLike | null = defaultWorker): AiClient {
  const worker = makeWorker();
  const pending = new Map<number, { resolve: (r: SearchResult) => void; reject: (e: Error) => void }>();
  let nextId = 1;

  const settle = (res: AiResponse) => {
    const p = pending.get(res.id);
    if (!p) return;
    pending.delete(res.id);
    if (res.ok) p.resolve(res.result);
    else p.reject(new Error(res.error));
  };
  if (worker) worker.onmessage = (event) => settle(event.data);

  return {
    chooseMove(state, options) {
      const req: AiRequest = { id: nextId++, state, options };
      return new Promise<SearchResult>((resolve, reject) => {
        pending.set(req.id, { resolve, reject });
        if (worker) worker.postMessage(req);
        else setTimeout(() => settle(handleAiRequest(req)), 0);
      });
    },
    dispose() {
      worker?.terminate();
      for (const p of pending.values()) p.reject(new Error('AI client disposed'));
      pending.clear();
    },
  };
}
