import { useEffect, useRef, useState } from 'react';
import { BOSS_BY_ID, difficultyFor, DIFFICULTY_TIERS, MODIFIER_BY_ID, RARITIES, RELIC_BY_ID, tieredDifficulty, type RelicId } from '../../content';
import type { AwardResult } from '../../meta/profile';
import { getAbility, type GameEvent, type PieceType } from '../../engine';
import {
  abilityCost,
  armyCap,
  buyAbility,
  buyBlocker,
  buyRecruit,
  buyRelic,
  rerollCost,
  lightLantern,
  chooseReward,
  continueRun,
  finishBattle,
  rerollShop,
  runGold,
  sellAbility,
  skipReward,
  stageLabel,
  updateBattle,
  type BattleSummary,
  type RunResult,
  type RunState,
} from '../../run/run';
import { BattleScreen, type BattleController, type Settings } from '../battle/BattleScreen';
import { Card } from '../cards/Card';
import { Backdrop } from '../Backdrop';
import { playSound } from '../sound';
import { Modal } from '../Modal';
import { Paths, PieceLayers, pieceLayers, PixelPiece, PixelRelic, relicPaths } from '../PixelArt';
import { iconPixels } from '../../theme';
import { clearRun, saveRun } from '../save';
import { ShopPanel } from './ShopPanel';
import { embersText } from '../meta/format';

const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

/** The run's relics as chips; tapping one shows what it does. */
function RelicBar({ relics }: { relics: readonly RelicId[] }) {
  if (relics.length === 0) return null;
  return (
    <details className="relics">
      <summary className="chips" aria-label="Your relics">
        {relics.map((id) => (
          <span key={id} className="chip relic">
            <PixelRelic id={id} className="chip-icon" />
            {RELIC_BY_ID[id].name}
          </span>
        ))}
      </summary>
      <ul className="info-list">
        {relics.map((id) => (
          <li key={id}>
            <strong>{RELIC_BY_ID[id].name}:</strong> {RELIC_BY_ID[id].description}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The in-battle shop starts open beside the board on wide screens, collapsed under it on phones. */
const shopOpenByDefault = (() => {
  try {
    return window.matchMedia('(min-width: 900px) and (orientation: landscape)').matches;
  } catch {
    return true;
  }
})();

export interface RunScreenProps {
  initial: RunState;
  settings: Settings;
  onSettings(s: Settings): void;
  onExit(): void;
  onNewRun(): void;
  /** Bank a finished run's Embers in the profile (idempotent). */
  onRunEnded(run: RunState): AwardResult;
}

/** Owns the run state, saves it after every change, and shows the screen for the current phase. */
export function RunScreen({ initial, settings, onSettings, onExit, onNewRun, onRunEnded }: RunScreenProps) {
  const [run, setRunState] = useState(initial);
  const runRef = useRef(run);
  const [message, setMessage] = useState('');

  const setRun = (next: RunState) => {
    runRef.current = next;
    setRunState(next);
    void saveRun(next);
  };

  /** Apply a run action; show its reason if it was refused. Returns the result. */
  const act = (res: RunResult): RunResult => {
    if (res.ok) {
      setRun(res.run);
      setMessage('');
    } else setMessage(res.reason);
    return res;
  };

  useEffect(() => {
    if (run.phase === 'won' || run.phase === 'lost') void clearRun();
    window.scrollTo(0, 0);
  }, [run.phase]);

  switch (run.phase) {
    case 'battle':
      return (
        <RunBattle
          run={run}
          runRef={runRef}
          setRun={setRun}
          settings={settings}
          onSettings={onSettings}
          onExit={onExit}
          message={message}
          setMessage={setMessage}
        />
      );
    case 'reward':
      return (
        <RewardScreen
          run={run}
          onChoose={(i) => {
            if (act(chooseReward(run, i)).ok) playSound('coin');
          }}
          onSkip={() => act(skipReward(run))}
          message={message}
        />
      );
    case 'camp':
      return <CampScreen run={run} act={act} message={message} onExit={onExit} />;
    case 'won':
    case 'lost':
      return <RunSummary run={run} onNewRun={onNewRun} onExit={onExit} onRunEnded={onRunEnded} />;
  }
}

function RunBattle({
  run,
  runRef,
  setRun,
  settings,
  onSettings,
  onExit,
  message,
  setMessage,
}: {
  run: RunState;
  runRef: React.MutableRefObject<RunState>;
  setRun(r: RunState): void;
  settings: Settings;
  onSettings(s: Settings): void;
  onExit(): void;
  message: string;
  setMessage(m: string): void;
}) {
  const battle = run.battle!;
  const tier = DIFFICULTY_TIERS[run.tier] ?? DIFFICULTY_TIERS[0]!;
  const source = {
    state: battle.state,
    act: battle.act,
    boss: battle.boss,
    fog: battle.modifiers.includes('fogOfWar'),
    difficulty: tieredDifficulty(difficultyFor(battle.act, battle.boss), tier),
  };
  const boss = battle.bossId ? BOSS_BY_ID[battle.bossId] : null;
  const [lanternBusy, setLanternBusy] = useState(false);

  /** A shop action during the battle: sync the board's latest state into the run first. */
  const shopAction = (b: BattleController, perform: (r: RunState) => RunResult, toast?: string) => {
    const base = updateBattle(runRef.current, b.game);
    const res = perform(base);
    if (!res.ok) {
      setMessage(res.reason);
      return;
    }
    setMessage('');
    setRun(res.run);
    playSound('coin');
    if (toast) b.addToast(toast, 'var(--gold)');
    b.applyExternal(res.run.battle!.state, res.events as GameEvent[]);
  };

  return (
    <BattleScreen
      key={battle.seed}
      tint={boss?.tint}
      source={source}
      settings={settings}
      onSettings={onSettings}
      onMenu={onExit}
      title={
        <>
          {stageLabel(run)}
          {boss && (
            <span className="boss-tag" style={{ background: boss.tint }}>
              {boss.name}
            </span>
          )}
        </>
      }
      footnote={
        <>
          {tier.name} · run seed {run.seed} · army {run.army.length + run.pending.length}/{armyCap(run)}
        </>
      }
      onStateChange={(state) => setRun(updateBattle(runRef.current, state))}
      renderOver={(b) => (
        <button
          type="button"
          className="primary"
          onClick={() => {
            const res = finishBattle(updateBattle(runRef.current, b.game));
            if (res.ok) setRun(res.run);
            else setMessage(res.reason);
          }}
        >
          Continue
        </button>
      )}
      renderExtra={(b) => {
        const live = updateBattle(run, b.game);
        const header = (
          <>
            {boss && (
              <div className="boss-banner" style={{ borderLeftColor: boss.tint }}>
                <strong>{boss.name}</strong>
                <p>{boss.twist}</p>
              </div>
            )}
            {battle.modifiers.length > 0 && (
              <details className="modifiers">
                <summary className="chips" aria-label="Enemy modifiers">
                  {battle.modifiers.map((id) => (
                    <span key={id} className="chip modifier">
                      {MODIFIER_BY_ID[id].name}
                    </span>
                  ))}
                </summary>
                <ul className="info-list">
                  {battle.modifiers.map((id) => (
                    <li key={id}>
                      <strong>{MODIFIER_BY_ID[id].name}:</strong> {MODIFIER_BY_ID[id].description}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <RelicBar relics={run.relics} />
            {run.relics.includes('fogLantern') && (
              <button
                type="button"
                disabled={battle.lanternUsed || b.phase !== 'player' || lanternBusy}
                onClick={() => {
                  const res = lightLantern(updateBattle(runRef.current, b.game));
                  if (!res.ok) return setMessage(res.reason);
                  setRun(res.run);
                  setLanternBusy(true);
                  void b.revealPlan().then((shown) => {
                    setLanternBusy(false);
                    b.addToast(shown ? 'Fog Lantern: the enemy plans the marked move' : 'The enemy has no plan', 'var(--gold)');
                  });
                }}
              >
                {battle.lanternUsed ? 'Fog Lantern used' : "Fog Lantern: reveal the enemy's plan"}
              </button>
            )}
          </>
        );
        const piece = b.selected ? b.game.pieces[b.selected] : undefined;
        const blocker = b.phase !== 'player' ? (b.phase === 'over' ? 'The battle is over' : 'Wait for your turn') : buyBlocker(live);
        return (
          <>
          {header}
          <details className="shop-wrap" open={shopOpenByDefault}>
            <summary>Shop · {b.game.gold.white}g</summary>
            <ShopPanel
              shop={run.shop}
              gold={b.game.gold.white}
              mode="battle"
              act={battle.act}
              blocker={blocker}
              target={piece ? { label: `your ${PIECE_LABEL[piece.type].toLowerCase()}`, type: piece.type, abilities: piece.abilities } : null}
              armyCount={run.army.length + run.pending.length}
              armyCap={armyCap(run)}
              message={message}
              hideTitle
              onBuy={(slot) => {
                const id = run.shop.abilities[slot]?.abilityId;
                shopAction(b, (r) => buyAbility(r, slot, b.selected ?? ''), id ? `Bought ${getAbility(id).name}` : undefined);
              }}
              onRecruit={() => shopAction(b, (r) => buyRecruit(r), 'Recruit joins next battle')}
              onReroll={() => shopAction(b, (r) => rerollShop(r))}
              onSell={(abilityId) => shopAction(b, (r) => sellAbility(r, b.selected ?? '', abilityId), `Sold ${getAbility(abilityId).name}`)}
              onBuyRelic={() => shopAction(b, (r) => buyRelic(r), run.shop.relic ? `Relic: ${RELIC_BY_ID[run.shop.relic.id].name}` : undefined)}
              rerollCost={rerollCost(run)}
              priceFor={(abilities, id) => abilityCost(run, abilities, id)}
            />
          </details>
          </>
        );
      }}
    />
  );
}

function BattleSummaryCard({ summary }: { summary: BattleSummary }) {
  const title = summary.outcome === 'win' ? (summary.boss ? 'Boss defeated!' : 'Victory') : summary.outcome === 'draw' ? 'Draw' : 'Defeat';
  return (
    <div className="summary-card">
      <h2>{title}</h2>
      <ul className="gold-lines">
        <li>
          Gold after the battle <span>{summary.goldFromBattle}g</span>
        </li>
        {summary.winGold > 0 && (
          <li>
            Battle won <span>+{summary.winGold}g</span>
          </li>
        )}
        <li>
          Interest <span>+{summary.interest}g</span>
        </li>
      </ul>
      <p className="muted small">
        Enemies captured: {summary.enemiesCaptured} · Pieces lost: {summary.piecesLost}
      </p>
    </div>
  );
}

function rewardName(r: NonNullable<RunState['reward']>[number]): string {
  return r.kind === 'gold' ? `${r.amount} gold` : r.kind === 'relic' ? RELIC_BY_ID[r.id].name : `a free ${PIECE_LABEL[r.type].toLowerCase()}`;
}

/**
 * After a won battle: the summary stays on screen behind a centred pop-up that has to be dealt with
 * before the run moves on. Pick one reward, or skip (tap twice, so a stray tap can't throw it away).
 */
function RewardScreen({ run, onChoose, onSkip, message }: { run: RunState; onChoose(i: number): void; onSkip(): void; message: string }) {
  const [confirmSkip, setConfirmSkip] = useState(false);
  const full = run.army.length >= armyCap(run);
  return (
    <main className="screen scene">
      <Backdrop act={run.act} />
      {run.lastBattle && <BattleSummaryCard summary={run.lastBattle} />}
      <RelicBar relics={run.relics} />
      <Modal title="Choose a reward" subtitle={run.lastBattle?.boss ? 'Boss defeated! Take one relic.' : 'Battle won! Take one.'} className="modal-wide">
        <div className="card-row reward-cards">
          {run.reward!.map((r, i) => {
            const blocked = r.kind === 'recruit' && full;
            const take = (
              <button type="button" className="pxbtn" onClick={() => onChoose(i)} disabled={blocked} aria-label={`Take ${rewardName(r)}`}>
                Take
              </button>
            );
            return r.kind === 'gold' ? (
              <Card key={i} kind="recruit" name={`+${r.amount} gold`} fits="Gold" description={`Spend it in the shop. You have ${run.gold}g.`} art={<Paths paths={iconPixels('gold')} />} act={run.act} size="sm" footer={take} />
            ) : r.kind === 'relic' ? (
              <Card key={i} kind="relic" name={RELIC_BY_ID[r.id].name} fits="Relic · whole run" description={RELIC_BY_ID[r.id].description} art={<Paths paths={relicPaths(r.id)} />} act={run.act} size="sm" footer={take} />
            ) : (
              <Card
                key={i}
                kind="recruit"
                name={`Free ${PIECE_LABEL[r.type].toLowerCase()}`}
                fits="Joins your army"
                description={blocked ? 'Your army is full.' : `A ${PIECE_LABEL[r.type].toLowerCase()} joins your army now.`}
                art={<PieceLayers layers={pieceLayers(r.type, 'white', [], run.act)} />}
                act={run.act}
                size="sm"
                footer={take}
              />
            );
          })}
        </div>
        {message && <p className="shop-blocker">{message}</p>}
        <button type="button" className={`ghost modal-cancel${confirmSkip ? ' confirm' : ''}`} onClick={() => (confirmSkip ? onSkip() : setConfirmSkip(true))}>
          {confirmSkip ? 'Tap again to skip the reward' : 'Skip reward'}
        </button>
      </Modal>
    </main>
  );
}

function CampScreen({ run, act, message, onExit }: { run: RunState; act(res: RunResult): RunResult; message: string; onExit(): void }) {
  const [targetUid, setTargetUid] = useState<number | null>(null);
  const target = run.army.find((p) => p.uid === targetUid) ?? null;
  return (
    <main className="screen camp scene">
      <Backdrop act={run.act} />
      <header className="row spread wrap">
        <div>
          <h2>Camp</h2>
          <p className="muted">Next: {stageLabel(run)}</p>
        </div>
        <div className="hud-gold" aria-label="Your gold">
          <span className="coin" aria-hidden />
          {run.gold}g
        </div>
      </header>

      <RelicBar relics={run.relics} />

      {run.lastBattle?.outcome === 'draw' && (
        <p className="shop-blocker">The battle ended in a draw. The enemy regroups: you'll refight it on a new field.</p>
      )}

      <section className="army" aria-label="Your army">
        <h3>
          Your army ({run.army.length}/{armyCap(run)})
        </h3>
        <div className="army-grid">
          {run.army.map((p) => (
            <button
              type="button"
              key={p.uid}
              className={`army-piece${p.uid === targetUid ? ' on' : ''}`}
              onClick={() => setTargetUid(p.uid === targetUid ? null : p.uid)}
              aria-pressed={p.uid === targetUid}
            >
              <PixelPiece type={p.type} abilities={p.abilities.map((a) => a.id)} act={run.act} className="army-sprite" />
              <strong>{PIECE_LABEL[p.type]}</strong>
              <span className="army-abilities">
                {p.abilities.length === 0
                  ? 'No abilities'
                  : p.abilities.map((a) => {
                      const def = getAbility(a.id);
                      return (
                        <span key={a.id} className="ability-chip" style={{ borderColor: RARITIES[def.rarity].glow }}>
                          {def.name}
                        </span>
                      );
                    })}
              </span>
            </button>
          ))}
        </div>
      </section>

      <ShopPanel
        shop={run.shop}
        gold={run.gold}
        mode="camp"
        act={run.act}
        blocker={null}
        target={target ? { label: `your ${PIECE_LABEL[target.type].toLowerCase()}`, type: target.type, abilities: target.abilities } : null}
        armyCount={run.army.length}
        armyCap={armyCap(run)}
        message={message}
        onBuy={(slot) => target && act(buyAbility(run, slot, target.uid)).ok && playSound('coin')}
        onRecruit={() => act(buyRecruit(run)).ok && playSound('coin')}
        onReroll={() => act(rerollShop(run))}
        onSell={(abilityId) => target && act(sellAbility(run, target.uid, abilityId)).ok && playSound('coin')}
        onBuyRelic={() => act(buyRelic(run)).ok && playSound('coin')}
        rerollCost={rerollCost(run)}
        priceFor={(abilities, id) => abilityCost(run, abilities, id)}
      />

      <div className="row wrap camp-actions">
        <button type="button" className="primary" onClick={() => act(continueRun(run))}>
          Fight: {stageLabel(run)}
        </button>
        <button type="button" className="ghost" onClick={onExit}>
          Save and quit
        </button>
      </div>
    </main>
  );
}

function RunSummary({ run, onNewRun, onExit, onRunEnded }: { run: RunState; onNewRun(): void; onExit(): void; onRunEnded(run: RunState): AwardResult }) {
  const s = run.stats;
  // Bank the Embers once when the summary first shows (awardRun ignores repeats by run id).
  const [award] = useState(() => onRunEnded(run));
  const e = run.embers;
  return (
    <main className="screen scene">
      <Backdrop act={run.act} />
      {run.lastBattle && run.phase === 'lost' && <BattleSummaryCard summary={run.lastBattle} />}
      <h1>{run.phase === 'won' ? 'Run complete!' : 'Your king has fallen'}</h1>
      <p className="muted">{run.phase === 'won' ? 'All three acts conquered.' : `The run ended at ${stageLabel(run)}.`}</p>
      <ul className="gold-lines">
        <li>
          Battles won <span>{s.battlesWon}</span>
        </li>
        <li>
          Bosses beaten <span>{s.bossesBeaten}</span>
        </li>
        <li>
          Enemies captured <span>{s.enemiesCaptured}</span>
        </li>
        <li>
          Pieces lost <span>{s.piecesLost}</span>
        </li>
        <li>
          Gold earned <span>{s.goldEarned}g</span>
        </li>
        <li>
          Final gold <span>{runGold(run)}g</span>
        </li>
      </ul>
      {e && (
        <div className="summary-card embers-card">
          <h2>+{embersText(e.total)}</h2>
          <ul className="gold-lines">
            <li>
              Battles won <span>{e.battles}</span>
            </li>
            <li>
              Bosses beaten <span>{e.bosses}</span>
            </li>
            <li>
              Captures <span>{e.captures}</span>
            </li>
            {e.victory > 0 && (
              <li>
                Victory <span>{e.victory}</span>
              </li>
            )}
            {e.multiplier > 1 && (
              <li>
                {DIFFICULTY_TIERS[run.tier]?.name} bonus <span>×{e.multiplier}</span>
              </li>
            )}
          </ul>
          {award.alreadyAwarded && <p className="muted small">Already added to your Embers.</p>}
          {award.tierUnlocked !== null && <p className="shop-blocker">New difficulty unlocked: {DIFFICULTY_TIERS[award.tierUnlocked]?.name}!</p>}
        </div>
      )}
      <div className="row wrap">
        <button type="button" className="primary" onClick={onNewRun}>
          New run
        </button>
        <button type="button" className="ghost" onClick={onExit}>
          Menu
        </button>
      </div>
    </main>
  );
}
