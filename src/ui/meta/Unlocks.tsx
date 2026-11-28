import { useState } from 'react';
import { Backdrop } from '../Backdrop';
import { ABILITY_BY_ID, DIFFICULTY_TIERS, LOCKED_ABILITIES, RELICS, STARTING_ARMIES, STARTING_RELIC_UNLOCK_COST } from '../../content';
import { abilityUnlockCost, unlockAbility, unlockArmy, unlockStartingRelic, type ProfileResult, type ProfileState } from '../../meta/profile';
import { AbilityCard, Card } from '../cards/Card';
import { Paths, relicPaths } from '../PixelArt';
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
    <main className="screen unlocks scene">
      <Backdrop act={1} />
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
          <div className="card-row">
            {locked.map((id) => {
              const cost = abilityUnlockCost(id);
              return (
                <AbilityCard
                  key={id}
                  abilityId={id}
                  act={1}
                  size="sm"
                  footer={
                    <button type="button" className="pxbtn" disabled={profile.embers < cost} onClick={() => apply(unlockAbility(profile, id))} aria-label={`Unlock ${ABILITY_BY_ID[id]!.name} for ${cost} Embers`}>
                      Unlock · {cost} ✦
                    </button>
                  }
                />
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Starting relics">
        <h3>Starting relics ({STARTING_RELIC_UNLOCK_COST} ✦ each)</h3>
        <div className="card-row">
          {RELICS.map((r) => {
            const have = profile.startingRelics.includes(r.id);
            return (
              <Card
                key={r.id}
                kind="relic"
                name={r.name}
                fits={have ? 'Unlocked' : 'Starting relic'}
                description={r.description}
                art={<Paths paths={relicPaths(r.id)} />}
                act={1}
                size="sm"
                footer={
                  <button type="button" className="pxbtn" disabled={have || profile.embers < STARTING_RELIC_UNLOCK_COST} onClick={() => apply(unlockStartingRelic(profile, r.id))}>
                    {have ? 'Unlocked' : `Unlock · ${STARTING_RELIC_UNLOCK_COST} ✦`}
                  </button>
                }
              />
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
