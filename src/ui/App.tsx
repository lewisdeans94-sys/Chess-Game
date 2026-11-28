import { useEffect, useState } from 'react';
import '../content';
import type { Act } from '../content';
import { newRun, stageLabel, type RunState } from '../run/run';
import { createSkirmish } from '../run/skirmish';
import { BattleScreen, type Settings } from './battle/BattleScreen';
import type { BattleConfig, BattleSource } from './battle/useBattle';
import { RunScreen } from './run/RunScreen';
import { loadRun, saveRun } from './save';

const SETTINGS_KEY = 'roguelike-chess:settings';

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function loadSettings(): Settings {
  const fallback: Settings = { speed: 1, reducedMotion: prefersReducedMotion() };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      speed: s.speed === 1 || s.speed === 2 || s.speed === 'instant' ? s.speed : fallback.speed,
      reducedMotion: typeof s.reducedMotion === 'boolean' ? s.reducedMotion : fallback.reducedMotion,
    };
  } catch {
    return fallback;
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // Storage can be unavailable (private mode); settings then last for the session only.
  }
}

function randomSeed(): string {
  return Math.random().toString(36).slice(2, 8);
}

type Screen = { kind: 'menu' } | { kind: 'run'; run: RunState } | { kind: 'skirmish'; config: BattleConfig };

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [saved, setSaved] = useState<RunState | null>(null);
  const [act, setAct] = useState<Act>(1);
  const [abilities, setAbilities] = useState(3);
  const [boss, setBoss] = useState(false);
  const [seed, setSeed] = useState('');

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  // Look for a saved run whenever the menu is shown.
  useEffect(() => {
    if (screen.kind !== 'menu') return;
    let live = true;
    void loadRun().then((r) => live && setSaved(r));
    return () => {
      live = false;
    };
  }, [screen.kind]);

  const startRun = () => {
    const run = newRun({ seed: seed.trim() || randomSeed() });
    void saveRun(run);
    setScreen({ kind: 'run', run });
  };

  if (screen.kind === 'run') {
    return (
      <RunScreen
        key={screen.run.seed}
        initial={screen.run}
        settings={settings}
        onSettings={updateSettings}
        onExit={() => setScreen({ kind: 'menu' })}
        onNewRun={() => {
          const run = newRun({ seed: randomSeed() });
          void saveRun(run);
          setScreen({ kind: 'run', run });
        }}
      />
    );
  }

  if (screen.kind === 'skirmish') {
    return <SkirmishScreen config={screen.config} settings={settings} onSettings={updateSettings} onMenu={() => setScreen({ kind: 'menu' })} />;
  }

  return (
    <main className="menu">
      <h1>Roguelike Chess</h1>
      <p className="muted">Three acts of short battles. Captures earn gold; gold buys abilities that bend the rules.</p>

      <section className="menu-run">
        {saved && (
          <button type="button" className="primary" onClick={() => setScreen({ kind: 'run', run: saved })}>
            Continue run · {saved.phase === 'battle' ? stageLabel(saved) : saved.phase === 'camp' ? `Camp before ${stageLabel(saved)}` : 'Choose a reward'}
          </button>
        )}
        <button type="button" className={saved ? '' : 'primary'} onClick={startRun}>
          {saved ? 'Start a new run (replaces the saved one)' : 'New run'}
        </button>
      </section>

      <details className="quick-play">
        <summary>Quick skirmish</summary>
        <fieldset>
          <legend>Act</legend>
          <div className="row wrap">
            {([1, 2, 3] as const).map((a) => (
              <button type="button" key={a} className={act === a ? 'on' : ''} onClick={() => setAct(a)}>
                Act {a} · {a === 1 ? '5×5' : a === 2 ? '6×6' : '8×8'}
              </button>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={boss} onChange={(e) => setBoss(e.target.checked)} />
            Boss-strength AI
          </label>
        </fieldset>
        <fieldset>
          <legend>Your abilities</legend>
          <div className="row wrap">
            {[0, 2, 3, 5].map((n) => (
              <button type="button" key={n} className={abilities === n ? 'on' : ''} onClick={() => setAbilities(n)}>
                {n === 0 ? 'None' : `${n} random`}
              </button>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          onClick={() => setScreen({ kind: 'skirmish', config: { act, boss, playerAbilities: abilities, seed: seed.trim() || randomSeed() } })}
        >
          Start skirmish
        </button>
      </details>

      <fieldset>
        <legend>Seed (optional)</legend>
        <input className="text" value={seed} placeholder="random" onChange={(e) => setSeed(e.target.value)} aria-label="Seed" />
      </fieldset>
    </main>
  );
}

function skirmishSource(config: BattleConfig): BattleSource {
  return { state: createSkirmish(config).state, act: config.act, boss: config.boss };
}

function SkirmishScreen({ config: initial, settings, onSettings, onMenu }: { config: BattleConfig; settings: Settings; onSettings(s: Settings): void; onMenu(): void }) {
  const [config, setConfig] = useState(initial);
  const [source] = useState(() => skirmishSource(initial));
  const restartWith = (b: { restart(s: BattleSource): void }, next: BattleConfig) => {
    setConfig(next);
    b.restart(skirmishSource(next));
  };
  return (
    <BattleScreen
      source={source}
      settings={settings}
      onSettings={onSettings}
      onMenu={onMenu}
      title={`Quick skirmish · Act ${config.act}${config.boss ? ' (boss AI)' : ''}`}
      footnote={<>Seed {config.seed}</>}
      renderOver={(b) => (
        <>
          <button type="button" onClick={() => restartWith(b, { ...config, seed: randomSeed() })}>
            New skirmish
          </button>
          <button type="button" onClick={() => restartWith(b, config)}>
            Retry this one
          </button>
          <button type="button" onClick={onMenu}>
            Menu
          </button>
        </>
      )}
      renderActions={(b) => (
        <button type="button" onClick={() => restartWith(b, { ...config, seed: randomSeed() })}>
          New skirmish
        </button>
      )}
    />
  );
}
