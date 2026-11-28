import { fromFen, toAscii } from '../engine';

/** Placeholder shell until Phase 4 builds the playable battle. */
export function App() {
  const demo = fromFen('rnbqk/ppppp/5/PPPPP/RNBQK w');
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 16, background: '#2b2340', color: '#f6ead7', minHeight: '100vh' }}>
      <h1>Roguelike Chess</h1>
      <p>Phase 1: rules engine. The playable board arrives in Phase 4.</p>
      <pre style={{ fontSize: 24, lineHeight: 1.2 }}>{toAscii(demo)}</pre>
    </main>
  );
}
