import { useState } from 'react';
import '../content';
import type { Act } from '../content';
import { BattleScreen, type Settings } from './battle/BattleScreen';
import type { BattleConfig } from './battle/useBattle';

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

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [act, setAct] = useState<Act>(1);
  const [abilities, setAbilities] = useState(3);
  const [boss, setBoss] = useState(false);
  const [seed, setSeed] = useState('');
  const [battle, setBattle] = useState<BattleConfig | null>(null);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };
  const newConfig = (): BattleConfig => ({ act, boss, playerAbilities: abilities, seed: seed.trim() || randomSeed() });

  if (battle) {
    return (
      <BattleScreen
        key={`${battle.act}-${battle.seed}-${battle.boss}`}
        config={battle}
        settings={settings}
        onSettings={updateSettings}
        onMenu={() => setBattle(null)}
        onNew={() => ({ ...battle, seed: randomSeed() })}
      />
    );
  }

  return (
    <main className="menu">
      <h1>Roguelike Chess</h1>
      <p className="muted">A single skirmish against the AI (placeholder art). The full run comes in Phase 5.</p>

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
        <p className="muted small">Until the shop arrives, start with a few random abilities to try them out.</p>
        <div className="row wrap">
          {[0, 2, 3, 5].map((n) => (
            <button type="button" key={n} className={abilities === n ? 'on' : ''} onClick={() => setAbilities(n)}>
              {n === 0 ? 'None' : `${n} random`}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Seed (optional)</legend>
        <input className="text" value={seed} placeholder="random" onChange={(e) => setSeed(e.target.value)} aria-label="Seed" />
      </fieldset>

      <button type="button" className="primary" onClick={() => setBattle(newConfig())}>
        Start skirmish
      </button>
    </main>
  );
}
