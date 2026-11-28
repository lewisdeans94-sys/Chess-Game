import { useState } from 'react';
import { Backdrop } from '../Backdrop';
import { DIFFICULTY_TIERS, RELIC_BY_ID, STARTING_ARMIES } from '../../content';
import { PixelRelic } from '../PixelArt';
import { setupProblem, type ProfileState, type RunSetup as Setup } from '../../meta/profile';
import { embersText } from './format';

/** Choose army, starting relic and difficulty before a run. Locked options show how to get them. */
export function RunSetup({ profile, onStart, onBack, onUnlocks }: { profile: ProfileState; onStart(setup: Setup, seed: string): void; onBack(): void; onUnlocks(): void }) {
  const [setup, setSetup] = useState<Setup>(() => (setupProblem(profile, profile.lastSetup) ? { armyId: 'standard', startingRelic: null, tier: 0 } : profile.lastSetup));
  const [seed, setSeed] = useState('');
  const problem = setupProblem(profile, setup);

  return (
    <main className="screen setup scene">
      <Backdrop act={1} />
      <header className="row spread wrap">
        <h1>New run</h1>
        <span className="embers" aria-label="Embers">
          {embersText(profile.embers)}
        </span>
      </header>

      <section aria-label="Starting army">
        <h3>Starting army</h3>
        <div className="option-grid">
          {STARTING_ARMIES.map((a) => {
            const locked = !profile.armies.includes(a.id);
            return (
              <button
                type="button"
                key={a.id}
                className={`option${setup.armyId === a.id ? ' on' : ''}${locked ? ' locked' : ''}`}
                aria-pressed={setup.armyId === a.id}
                disabled={locked}
                onClick={() => setSetup({ ...setup, armyId: a.id })}
              >
                <strong>{a.name}</strong>
                <span className="muted small">{a.description}</span>
                {locked && <span className="lock">Unlock for {a.cost} Embers</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Starting relic">
        <h3>Starting relic</h3>
        {profile.startingRelics.length === 0 ? (
          <p className="muted small">Unlock starting relics with Embers to begin runs with one.</p>
        ) : (
          <div className="option-grid">
            <button type="button" className={`option${setup.startingRelic === null ? ' on' : ''}`} aria-pressed={setup.startingRelic === null} onClick={() => setSetup({ ...setup, startingRelic: null })}>
              <strong>None</strong>
            </button>
            {profile.startingRelics.map((id) => (
              <button
                type="button"
                key={id}
                className={`option${setup.startingRelic === id ? ' on' : ''}`}
                aria-pressed={setup.startingRelic === id}
                onClick={() => setSetup({ ...setup, startingRelic: id })}
              >
                <PixelRelic id={id} className="option-icon" />
                <strong>{RELIC_BY_ID[id].name}</strong>
                <span className="muted small">{RELIC_BY_ID[id].description}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Difficulty">
        <h3>Difficulty</h3>
        <div className="option-grid">
          {DIFFICULTY_TIERS.map((t) => {
            const locked = t.tier > profile.tierUnlocked;
            return (
              <button
                type="button"
                key={t.tier}
                className={`option${setup.tier === t.tier ? ' on' : ''}${locked ? ' locked' : ''}`}
                aria-pressed={setup.tier === t.tier}
                disabled={locked}
                onClick={() => setSetup({ ...setup, tier: t.tier })}
              >
                <strong>
                  {t.name} {t.emberMultiplier > 1 && <span className="muted">· ×{t.emberMultiplier} Embers</span>}
                </strong>
                <span className="muted small">{t.description}</span>
                {locked && <span className="lock">Win a run on {DIFFICULTY_TIERS[t.tier - 1]!.name} to unlock</span>}
              </button>
            );
          })}
        </div>
      </section>

      <fieldset>
        <legend>Seed (optional)</legend>
        <input className="text" value={seed} placeholder="random" onChange={(e) => setSeed(e.target.value)} aria-label="Run seed" />
      </fieldset>

      {problem && <p className="shop-blocker">{problem}</p>}
      <div className="row wrap">
        <button type="button" className="primary" disabled={!!problem} onClick={() => onStart(setup, seed.trim())}>
          Start run
        </button>
        <button type="button" onClick={onUnlocks}>
          Unlocks
        </button>
        <button type="button" className="ghost" onClick={onBack}>
          Back
        </button>
      </div>
    </main>
  );
}
