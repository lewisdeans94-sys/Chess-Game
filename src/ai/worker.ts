/// <reference lib="webworker" />
import { handleAiRequest } from './handler';
import type { AiRequest } from './protocol';

/** Web Worker entry: searches off the UI thread so the board never freezes. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (event: MessageEvent<AiRequest>) => {
  scope.postMessage(handleAiRequest(event.data));
};
