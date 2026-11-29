import '../content'; // registers abilities in whichever thread runs the AI
import type { AiRequest, AiResponse } from './protocol';
import { chooseMove } from './search';

/** Answer one AI request. Pure apart from reading the clock; used by the worker and the in-thread fallback. */
export function handleAiRequest(req: AiRequest): AiResponse {
  try {
    return { id: req.id, ok: true, result: chooseMove(req.state, req.options) };
  } catch (e) {
    return { id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
