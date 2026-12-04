import { useEffect, useRef, useState } from 'react';
import { Backdrop } from './Backdrop';
import { setSoundEnabled, unlockAudio } from './sound';
import '../content';
import type { Act } from '../content';
import { awardRun, newProfile, noteSeen, rememberSetup, runOptions, type AwardResult, type ProfileState, type RunSetup as RunSetupChoice } from '../meta/profile';
import { newRun, stageLabel, type RunState } from '../run/run';
import { createSkirmish } from '../run/skirmish';
import { BattleScreen, type Settings } from './battle/BattleScreen';
import type { BattleConfig, BattleSource } from './battle/useBattle';
import { RunScreen } from './run/RunScreen';
import { RunSetup } from './meta/RunSetup';
import { Unlocks } from './meta/Unlocks';
import { Almanac } from './meta/Almanac';
import { loadProfile, loadRun, saveProfile, saveRun } from './save';
import { embersText } from './meta/format';
import { Tutorial } from './puzzle/Tutorial';
import { resetTips, useSeenTips } from './tips';

// Storage keys keep the working title's prefix so saves from before the rename still load.
const SETTINGS_KEY = 'roguelike-chess:settings';

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function loadSettings(): Settings {
  const fallback: Settings = { speed: 1, reducedMotion: prefersReducedMotion(), sound: true, dangerMarks: true };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      speed: s.speed === 1 || s.speed === 2 || s.speed === 'instant' ? s.speed : fallback.speed,
      reducedMotion: typeof s.reducedMotion === 'boolean' ? s.reducedMotion : fallback.reducedMotion,
      sound: typeof s.sound === 'boolean' ? s.sound : fallback.sound,
      dangerMarks: typeof s.dangerMarks === 'boolean' ? s.dangerMarks : fallback.dangerMarks,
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

type Screen =
  | { kind: 'menu' }
  | { kind: 'run'; run: RunState }
  | { kind: 'skirmish'; config: BattleConfig }
  | { kind: 'setup' }
  | { kind: 'unlocks'; back: 'menu' | 'setup' }
  | { kind: 'tutorial' }
  | { kind: 'almanac' };

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [saved, setSaved] = useState<RunState | null>(null);
  const [act, setAct] = useState<Act>(1);
  const [abilities, setAbilities] = useState(3);
  const [boss, setBoss] = useState(false);
  const [seed, setSeed] = useState('');
  const [profile, setProfileState] = useState<ProfileState | null>(null);
  const profileRef = useRef<ProfileState | null>(null);
  const seenTips = useSeenTips();

  const setProfile = (p: ProfileState) => {
    profileRef.current = p;
    setProfileState(p);
    void saveProfile(p);
  };

  useEffect(() => {
    void loadProfile().then((p) => {
      profileRef.current = p;
      setProfileState(p);
    });
  }, []);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  // Sound follows the setting; audio can only start after a user gesture, so unlock it on the first tap.
  useEffect(() => setSoundEnabled(settings.sound), [settings.sound]);
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Look for a saved run whenever the menu is shown.
  useEffect(() => {
    if (screen.kind !== 'menu') return;
    let live = true;
    void loadRun().then((r) => live && setSaved(r));
    return () => {
      live = false;
    };
  }, [screen.kind]);

  const startRun = (setup: RunSetupChoice, chosenSeed: string) => {
    const p = profileRef.current ?? newProfile();
    const runSeed = chosenSeed || randomSeed();
    // The id only has to be unique per run (it guards against banking Embers twice).
    const run = newRun(runOptions(p, setup, runSeed, `${runSeed}-${Date.now().toString(36)}`));
    setProfile(rememberSetup(p, setup));
    void saveRun(run);
    setScreen({ kind: 'run', run });
  };

  // The Almanac notes abilities, relics, modifiers and bosses as runs show them.
  const onRunChange = (run: RunState) => {
    const p = profileRef.current;
    if (!p) return;
    const next = noteSeen(p, run);
    if (next !== p) setProfile(next);
  };

  const onRunEnded = (run: RunState): AwardResult => {
    const res = awardRun(profileRef.current ?? newProfile(), run, Date.now());
    if (!res.alreadyAwarded && res.earned > 0) setProfile(res.profile);
    return res;
  };

  if (screen.kind === 'setup' && profile) {
    return <RunSetup profile={profile} onStart={startRun} onBack={() => setScreen({ kind: 'menu' })} onUnlocks={() => setScreen({ kind: 'unlocks', back: 'setup' })} />;
  }

  if (screen.kind === 'unlocks' && profile) {
    return <Unlocks profile={profile} onChange={setProfile} onBack={() => setScreen({ kind: screen.back })} />;
  }

  if (screen.kind === 'run') {
    return (
      <RunScreen
        key={screen.run.seed}
        initial={screen.run}
        settings={settings}
        onSettings={updateSettings}
        onExit={() => setScreen({ kind: 'menu' })}
        onNewRun={() => setScreen({ kind: 'setup' })}
        onRunEnded={onRunEnded}
        onRunChange={onRunChange}
      />
    );
  }

  if (screen.kind === 'almanac' && profile) {
    return <Almanac profile={profile} onBack={() => setScreen({ kind: 'menu' })} />;
  }

  if (screen.kind === 'tutorial') {
    return <Tutorial settings={settings} onSettings={updateSettings} onDone={() => setScreen({ kind: 'menu' })} onStartRun={() => setScreen({ kind: 'setup' })} />;
  }

  if (screen.kind === 'skirmish') {
    return <SkirmishScreen config={screen.config} settings={settings} onSettings={updateSettings} onMenu={() => setScreen({ kind: 'menu' })} />;
  }

  return (
    <main className="menu scene">
      <Backdrop act={1} />
      <h1>Pawn Again</h1>
      <p className="muted">Three acts of short battles. Captures earn gold; gold buys abilities that bend the rules.</p>

      {profile && (
        <p className="embers" aria-label="Embers">
          {embersText(profile.embers)} · {profile.runsPlayed} runs · {profile.runsWon} wins
        </p>
      )}

      {!seenTips.has('tutorial') && !saved && (
        <section className="panel callout">
          <p>
            <strong>New here?</strong> Learn the basics in three one-move lessons (about a minute).
          </p>
          <button type="button" className="primary" onClick={() => setScreen({ kind: 'tutorial' })}>
            How to play
          </button>
        </section>
      )}

      <section className="menu-run">
        {saved && (
          <button type="button" className="primary" onClick={() => setScreen({ kind: 'run', run: saved })}>
            Continue run ·{' '}
            {saved.phase === 'won' || saved.phase === 'lost' ? 'See results' : saved.phase === 'reward' ? 'Choose a reward' : saved.phase === 'puzzle' ? 'Puzzle' : stageLabel(saved)}
          </button>
        )}
        <button type="button" className={saved || !seenTips.has('tutorial') ? '' : 'primary'} disabled={!profile} onClick={() => setScreen({ kind: 'setup' })}>
          {saved ? 'Start a new run (replaces the saved one)' : 'New run'}
        </button>
        <div className="row menu-pair">
          <button type="button" disabled={!profile} onClick={() => setScreen({ kind: 'unlocks', back: 'menu' })}>
            Unlocks
          </button>
          <button type="button" disabled={!profile} onClick={() => setScreen({ kind: 'almanac' })}>
            Almanac
          </button>
        </div>
        <div className="row wrap menu-help">
          {(seenTips.has('tutorial') || saved) && (
            <button type="button" className="ghost" onClick={() => setScreen({ kind: 'tutorial' })}>
              How to play
            </button>
          )}
          {seenTips.size > (seenTips.has('tutorial') ? 1 : 0) && (
            <button type="button" className="ghost" onClick={resetTips}>
              Show tips again
            </button>
          )}
        </div>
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
        <fieldset>
          <legend>Seed (optional)</legend>
          <input className="text" value={seed} placeholder="random" onChange={(e) => setSeed(e.target.value)} aria-label="Seed" />
        </fieldset>
        <button
          type="button"
          onClick={() => setScreen({ kind: 'skirmish', config: { act, boss, playerAbilities: abilities, seed: seed.trim() || randomSeed() } })}
        >
          Start skirmish
        </button>
      </details>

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
