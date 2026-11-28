import type { GameState } from '../engine';
import type { SearchOptions, SearchResult } from './search';

/** Message from the UI thread to the AI worker. Everything is structured-clone/JSON safe. */
export interface AiRequest {
  id: number;
  state: GameState;
  /** `now` is not sendable across threads; the worker uses its own clock. */
  options: Omit<SearchOptions, 'now'>;
}

export type AiResponse = { id: number; ok: true; result: SearchResult } | { id: number; ok: false; error: string };
