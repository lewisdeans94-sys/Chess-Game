import { useState } from 'react';
import { ABILITY_BY_ID, DIFFICULTY_TIERS, LOCKED_ABILITIES, RARITIES, RELICS, STARTING_ARMIES, STARTING_RELIC_UNLOCK_COST } from '../../content';
import { abilityUnlockCost, unlockAbility, unlockArmy, unlockStartingRelic, type ProfileResult, type ProfileState } from '../../meta/profile';
import { embersText } from './format';

/** Spend Embers on permanent unlocks. Unlocks add options, never raw power. */
export function Unlocks({ profile, onChange, onBack }: { profile: ProfileState; onChange(p: ProfileState): void; onBack(): void }) {
  const [message, setMessage] = useState('');
  const apply = (res: ProfileResult) => {
    if (res.ok) {
      onChange(res.profile);
      setMessage('');
    } else setMessage(res.reason);
  };
  const locked = LOCKED_ABILITIES.filter((id) => !profile.abilityPool.includes(id));

  return (
    <main className="screen unlocks">
      <header className="row spread wrap">
        <h1>Unlocks</h1>
        <span className="embers" aria-label="Embers">
          {embersText(profile.embers)}
        </span>
      </header>
      <p className="muted">Earn Embers at the end of every run, win or lose. They never carry into a run as power: they add options.</p>
      {message && <p className="shop-message" role="status">{message}</p>}

      <section aria-label="Abilities">
        <h3>
          Abilities for the shop ({profile.abilityPool.length}/36 available)
        </h3>
        {locked.length === 0 ? (
          <p className="muted small">Every ability is unlocked.</p>
        ) : (
          <div className="option-grid">
            {locked.map((id) => {
              const def = ABILITY_BY_ID[id]!;
              const cost = abilityUnlockCost(id);
              return (
                <article key={id} className="card" style={{ borderColor: RARITIES[def.rarity].glow }}>
                  <header className="row spread">
                    <strong>{def.name}</strong>
                    <span className="price">{cost} ✦</span>
                  </header>
                  <div className="muted small">{def.rarity}</div>
                  <p className="card-desc">{def.description}</p>
                  <button type="button" disabled={profile.embers < cost} onClick={() => apply(unlockAbility(profile, id))}>
                    Unlock
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Starting relics">
        <h3>Starting relics ({STARTING_RELIC_UNLOCK_COST} ✦ each)</h3>
        <div className="option-grid">
          {RELICS.map((r) => {
            const have = profile.startingRelics.includes(r.id);
            return (
              <article key={r.id} className={`card relic-card${have ? ' owned' : ''}`}>
                <strong>{r.name}</strong>
                <p className="card-desc">{r.description}</p>
                <button type="button" disabled={have || profile.embers < STARTING_RELIC_UNLOCK_COST} onClick={() => apply(unlockStartingRelic(profile, r.id))}>
                  {have ? 'Unlocked' : 'Unlock'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-label="Starting armies">
        <h3>Starting armies</h3>
        <div className="option-grid">
          {STARTING_ARMIES.map((a) => {
            const have = profile.armies.includes(a.id);
            return (
              <article key={a.id} className="card">
                <header className="row spread">
                  <strong>{a.name}</strong>
                  {!have && <span className="price">{a.cost} ✦</span>}
                </header>
                <p className="card-desc">{a.description}</p>
                <button type="button" disabled={have || profile.embers < a.cost} onClick={() => apply(unlockArmy(profile, a.id))}>
                  {have ? 'Unlocked' : 'Unlock'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-label="Difficulty tiers">
        <h3>Difficulty tiers</h3>
        <ul className="info-list">
          {DIFFICULTY_TIERS.map((t) => (
            <li key={t.tier}>
              <strong>{t.name}</strong> {t.tier <= profile.tierUnlocked ? '· unlocked' : `· win a run on ${DIFFICULTY_TIERS[t.tier - 1]!.name} to unlock`}: {t.description}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Record">
        <h3>Record</h3>
        <p className="muted small">
          Runs: {profile.runsPlayed} · Wins: {profile.runsWon} · Embers earned: {profile.embersEarned}
        </p>
      </section>

      <button type="button" className="ghost" onClick={onBack}>
        Back
      </button>
    </main>
  );
}
