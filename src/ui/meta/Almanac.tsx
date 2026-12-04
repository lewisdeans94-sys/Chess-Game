import { useState } from 'react';
import { ABILITIES, ARMY_BY_ID, BOSSES, DIFFICULTY_TIERS, MODIFIERS, RELIC_BY_ID, RELICS } from '../../content';
import { getAbility } from '../../engine';
import type { ProfileState, RunRecord } from '../../meta/profile';
import { BOSS_PIECE } from '../../theme';
import { Backdrop } from '../Backdrop';
import { AbilityCard, Card, fitsText } from '../cards/Card';
import { Paths, PieceLayers, pieceLayers, PixelPiece, PixelRelic, relicPaths } from '../PixelArt';
import { PIECE_LABEL } from '../run/parts';
import { embersText } from './format';

type Tab = 'abilities' | 'relics' | 'enemies' | 'history';

/** Everything met so far: abilities, relics, enemy modifiers and bosses (the rest as silhouettes), and past runs. */
export function Almanac({ profile, onBack }: { profile: ProfileState; onBack(): void }) {
  const [tab, setTab] = useState<Tab>('abilities');
  const seen = profile.seen;
  const tabs: [Tab, string][] = [
    ['abilities', `Abilities ${seen.abilities.length}/${ABILITIES.length}`],
    ['relics', `Relics ${seen.relics.length}/${RELICS.length}`],
    ['enemies', `Enemies ${seen.modifiers.length + seen.bosses.length}/${MODIFIERS.length + BOSSES.length}`],
    ['history', `Runs ${profile.history.length}`],
  ];

  return (
    <main className="screen almanac scene">
      <Backdrop act={1} />
      <header className="row spread wrap">
        <h1>Almanac</h1>
        <button type="button" className="ghost" onClick={onBack}>
          Back
        </button>
      </header>
      <div className="row wrap tabs" role="tablist" aria-label="Almanac sections">
        {tabs.map(([id, label]) => (
          <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'abilities' && (
        <section aria-label="Abilities">
          <p className="muted small">Abilities appear here once you meet them: in a shop, as a reward, on your pieces or on an enemy's.</p>
          <div className="card-row">
            {ABILITIES.map((def) =>
              seen.abilities.includes(def.id) ? (
                <AbilityCard
                  key={def.id}
                  abilityId={def.id}
                  act={1}
                  size="sm"
                  footer={!profile.abilityPool.includes(def.id) ? <span className="almanac-note">Locked: unlock with Embers</span> : undefined}
                />
              ) : (
                <Card
                  key={def.id}
                  kind={def.rarity}
                  name="???"
                  fits={fitsText(def.pieces)}
                  description="Not found yet."
                  art={
                    <g className="silhouette">
                      <PieceLayers layers={pieceLayers(def.pieces.includes('pawn') ? 'pawn' : (def.pieces[0] ?? 'pawn'), 'white', [def.id], 1)} />
                    </g>
                  }
                  act={1}
                  size="sm"
                />
              ),
            )}
          </div>
        </section>
      )}

      {tab === 'relics' && (
        <section aria-label="Relics">
          <p className="muted small">Relics come from elites, bosses, treasure, merchants and the odd lucky reward.</p>
          <div className="card-row">
            {RELICS.map((r) => {
              const known = seen.relics.includes(r.id);
              return (
                <Card
                  key={r.id}
                  kind="relic"
                  name={known ? r.name : '???'}
                  fits="Relic · whole run"
                  description={known ? r.description : 'Not found yet.'}
                  art={known ? <Paths paths={relicPaths(r.id)} /> : <g className="silhouette"><Paths paths={relicPaths(r.id)} /></g>}
                  act={1}
                  size="sm"
                />
              );
            })}
          </div>
        </section>
      )}

      {tab === 'enemies' && (
        <section aria-label="Enemies" className="almanac-enemies">
          <h3>Bosses</h3>
          <ul className="almanac-list">
            {BOSSES.map((b) => {
              const known = seen.bosses.includes(b.id);
              return (
                <li key={b.id} className={known ? '' : 'unknown'} style={{ borderLeftColor: known ? b.tint : undefined }}>
                  <PixelPiece type={BOSS_PIECE[b.id]} side="black" className={`almanac-icon${known ? '' : ' silhouette'}`} />
                  <div>
                    <strong>{known ? b.name : '???'}</strong> <span className="muted small">· Act {b.act} boss</span>
                    <p>{known ? b.twist : 'Not met yet.'}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <h3>Enemy modifiers</h3>
          <p className="muted small">Modifiers change battles from Act 2 on, and elites always bring one more.</p>
          <ul className="almanac-list">
            {MODIFIERS.map((m) => {
              const known = seen.modifiers.includes(m.id);
              return (
                <li key={m.id} className={known ? '' : 'unknown'}>
                  <div>
                    <strong>{known ? m.name : '???'}</strong>
                    <p>{known ? m.description : 'Not met yet.'}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {tab === 'history' && (
        <section aria-label="Run history">
          <p className="muted small">
            {profile.runsPlayed} runs · {profile.runsWon} won · {embersText(profile.embersEarned)} earned in all. Your last 20 runs are kept here; tap one for its relics and final army.
          </p>
          {profile.history.length === 0 && <p className="muted">No finished runs yet.</p>}
          <ol className="history">
            {[...profile.history].reverse().map((r) => (
              <HistoryRun key={r.id} record={r} />
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}

function HistoryRun({ record: r }: { record: RunRecord }) {
  const tier = DIFFICULTY_TIERS[r.tier]?.name ?? `Tier ${r.tier}`;
  const date = r.endedAt !== null ? new Date(r.endedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  return (
    <li>
      <details className="history-run">
        <summary>
          <span className={`history-badge ${r.won ? 'won' : 'lost'}`}>{r.won ? 'Won' : 'Lost'}</span>
          <span className="history-main">
            <strong>{r.won ? 'Victory' : r.stage || `Act ${r.act}`}</strong>
            <span className="muted small">
              {[date, ARMY_BY_ID[r.armyId]?.name ?? r.armyId, tier].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="embers small">{embersText(r.embers)}</span>
        </summary>
        <div className="history-body">
          <p className="small">
            {r.battlesWon} battles won · {r.bossesBeaten} bosses · {r.enemiesCaptured} captures · {r.piecesLost} pieces lost · {r.goldEarned}g earned
            {r.puzzlesSolved > 0 ? ` · ${r.puzzlesSolved} puzzles` : ''} · seed {r.seed}
          </p>
          {r.relics.length > 0 && (
            <div className="chips">
              {r.relics.map((id) => (
                <span key={id} className="chip relic">
                  <PixelRelic id={id} className="chip-icon" />
                  {RELIC_BY_ID[id]?.name ?? id}
                </span>
              ))}
            </div>
          )}
          {r.army.length > 0 && (
            <ul className="history-army" aria-label="Final army">
              {r.army.map((p, i) => (
                <li key={i} title={`${PIECE_LABEL[p.type]}${p.abilities.length ? `: ${p.abilities.map((a) => getAbility(a).name).join(', ')}` : ''}`}>
                  <PixelPiece type={p.type} abilities={p.abilities} className="history-sprite" />
                  <span className="small">{p.abilities.length ? p.abilities.map((a) => getAbility(a).name).join(', ') : PIECE_LABEL[p.type]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </li>
  );
}
