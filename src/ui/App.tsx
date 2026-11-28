import { useEffect, useMemo, useState } from 'react';
import { createAiClient, type SearchResult } from '../ai';
import '../content';
import { fromFen, squareName, toAscii } from '../engine';

/** Placeholder shell until Phase 4 builds the playable battle. Shows the AI worker answering. */
export function App() {
  const demo = useMemo(() => fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w'), []);
  const client = useMemo(() => createAiClient(), []);
  const [result, setResult] = useState<SearchResult | null>(null);
  useEffect(() => () => client.dispose(), [client]);

  const think = () => {
    setResult(null);
    void client.chooseMove(demo, { maxDepth: 4, timeLimitMs: 1000 }).then(setResult);
  };

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 16, background: '#2b2340', color: '#f6ead7', minHeight: '100vh' }}>
      <h1>Roguelike Chess</h1>
      <p>Phases 1–3: rules engine, abilities and AI. The playable board arrives in Phase 4.</p>
      <pre style={{ fontSize: 24, lineHeight: 1.2 }}>{toAscii(demo)}</pre>
      <button type="button" onClick={think} style={{ minHeight: 44, padding: '0 16px', fontSize: 16 }}>
        Ask the AI for a move
      </button>
      {result && (
        <p data-testid="ai-result">
          AI plays {result.move ? `${squareName(demo, result.move.from)}${squareName(demo, result.move.to)}` : 'nothing'} (depth {result.depth},{' '}
          {result.nodes} nodes, {result.elapsedMs} ms)
        </p>
      )}
    </main>
  );
}
