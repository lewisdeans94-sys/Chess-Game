import { useEffect, useRef, useState } from 'react';
import { BOSS_BY_ID, difficultyFor, DIFFICULTY_TIERS, MODIFIER_BY_ID, PUZZLE_BY_ID, PUZZLE_GOLD, PUZZLE_TRIES, RELIC_BY_ID, tieredDifficulty } from '../../content';
import type { AwardResult } from '../../meta/profile';
import { getAbility, loadoutProblem, type GameEvent } from '../../engine';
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
  failPuzzle,
  finishBattle,
  leaveNode,
  solvePuzzle,
  rerollShop,
  runGold,
  sellAbility,
  skipReward,
  stageLabel,
  updateBattle,
  type BattleSummary,
  type RewardOption,
  type RunResult,
  type RunState,
} from '../../run/run';
import { BattleScreen, type BattleController, type Settings } from '../battle/BattleScreen';
import { AbilityCard, Card } from '../cards/Card';
import { Backdrop } from '../Backdrop';
import { playSound } from '../sound';
import { Modal } from '../Modal';
import { Paths, PieceLayers, pieceLayers, relicPaths } from '../PixelArt';
import { iconPixels, type ActNumber } from '../../theme';
import { clearRun, saveRun } from '../save';
import { ShopPanel } from './ShopPanel';
import { embersText } from '../meta/format';
import { MapScreen } from './MapScreen';
import { CampScreen, EventScreen, MerchantScreen } from './NodeScreens';
import { ArmyList, PIECE_LABEL, RelicBar } from './parts';
import { PuzzleScreen } from '../puzzle/PuzzleScreen';
import { TipBanner } from '../TipBanner';

export interface RunScreenProps {
  initial: RunState;
  settings: Settings;
  onSettings(s: Settings): void;
  onExit(): void;
  onNewRun(): void;
  /** Bank a finished run's Embers in the profile (idempotent). */
  onRunEnded(run: RunState): AwardResult;
  /** Every change to the run (the Almanac notes what it shows). */
  onRunChange?(run: RunState): void;
}

/** Owns the run state, saves it after every change, and shows the screen for the current phase. */
export function RunScreen({ initial, settings, onSettings, onExit, onNewRun, onRunEnded, onRunChange }: RunScreenProps) {
  const [run, setRunState] = useState(initial);
  const runRef = useRef(run);
  const [message, setMessage] = useState('');

  const setRun = (next: RunState) => {
    runRef.current = next;
    setRunState(next);
    void saveRun(next);
    onRunChange?.(next);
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
          onChoose={(i, target) => {
            if (act(chooseReward(run, i, target)).ok) playSound('coin');
          }}
          onSkip={() => act(skipReward(run))}
          message={message}
        />
      );
    case 'map':
      return (
        <>
          <MapScreen run={run} act={act} message={message} onExit={onExit} />
          <TipBanner ids={['map']} />
        </>
      );
    case 'merchant':
      return (
        <>
          <MerchantScreen run={run} act={act} message={message} />
          <TipBanner ids={['merchant']} />
        </>
      );
    case 'camp':
      return (
        <>
          <CampScreen run={run} act={act} message={message} />
          <TipBanner ids={['camp']} />
        </>
      );
    case 'event':
      return (
        <>
          <EventScreen run={run} act={act} />
          <TipBanner ids={['mystery']} />
        </>
      );
    case 'puzzle': {
      const def = run.puzzle ? PUZZLE_BY_ID[run.puzzle.id] : undefined;
      if (!def || !run.puzzle) return <MapScreen run={run} act={act} message={message} onExit={onExit} />;
      return (
        <>
          <PuzzleScreen
            def={def}
            act={run.act}
            settings={settings}
            onSettings={onSettings}
            title={`Act ${run.act} · Puzzle`}
            triesLeft={PUZZLE_TRIES - run.puzzle.tries}
            onSolved={(line) => {
              if (act(solvePuzzle(runRef.current, line)).ok) playSound('coin');
            }}
            solvedLabel={`Take ${PUZZLE_GOLD[run.act]}g and a reward`}
            onFailed={() => act(failPuzzle(runRef.current))}
            onQuit={() => act(leaveNode(runRef.current))}
            quitLabel="Give up"
          />
          <TipBanner placement="bottom" ids={['puzzle']} />
        </>
      );
    }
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

  const terrain = battle.state.terrain.some((t) => t !== 'normal');
  return (
    <>
    <TipBanner placement="bottom" ids={['battle', terrain && 'terrain', battle.elite && 'elite', battle.boss && 'boss']} />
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
          {battle.elite && (
            <span className="boss-tag" style={{ background: '#c2453a' }}>
              Elite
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
        return header;
      }}
      renderShop={(b) => {
        const live = updateBattle(run, b.game);
        const piece = b.selected ? b.game.pieces[b.selected] : undefined;
        const blocker = b.phase !== 'player' ? (b.phase === 'over' ? 'The battle is over' : 'Wait for your turn') : buyBlocker(live);
        return (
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
        );
      }}
    />
    </>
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
        {summary.bonusGold > 0 && (
          <li>
            Elite bonus <span>+{summary.bonusGold}g</span>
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

function rewardName(r: RewardOption): string {
  if (r.kind === 'gold') return `${r.amount} gold`;
  if (r.kind === 'relic') return RELIC_BY_ID[r.id].name;
  if (r.kind === 'ability') return getAbility(r.abilityId).name;
  return `a free ${PIECE_LABEL[r.type].toLowerCase()}`;
}

const REWARD_SUBTITLE: Record<string, string> = {
  skirmish: 'Battle won! Take one.',
  elite: 'Elite defeated! Take a relic.',
  boss: 'Boss defeated! Take a relic, then on to the next act.',
  treasure: 'You found a chest. Take one.',
  puzzle: 'Puzzle solved! Take one.',
};

/**
 * Rewards: a centred pop-up that has to be dealt with before the run moves on. Pick one, or skip
 * (tap twice, so a stray tap can't throw it away). A free ability then asks which piece learns it.
 */
function RewardScreen({ run, onChoose, onSkip, message }: { run: RunState; onChoose(i: number, target?: number): void; onSkip(): void; message: string }) {
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [teaching, setTeaching] = useState<number | null>(null);
  const [uid, setUid] = useState<number | null>(null);
  const full = run.army.length >= armyCap(run);
  const actNo = run.act as ActNumber;
  const teach = teaching !== null ? run.reward![teaching] : undefined;
  const teachId = teach?.kind === 'ability' ? teach.abilityId : null;
  return (
    <main className="screen scene">
      <Backdrop act={actNo} />
      <TipBanner ids={[run.rewardFrom === 'treasure' && 'treasure', run.reward?.some((r) => r.kind === 'ability') && 'freeAbility']} />
      {run.lastBattle && <BattleSummaryCard summary={run.lastBattle} />}
      <RelicBar relics={run.relics} />
      {teachId ? (
        <Modal title={`Who learns ${getAbility(teachId).name}?`} subtitle={getAbility(teachId).description} className="modal-wide">
          <ArmyList army={run.army} act={actNo} selected={uid} onSelect={setUid} eligible={(p) => loadoutProblem(p.type, p.abilities, teachId) === null} />
          {message && <p className="shop-blocker">{message}</p>}
          <div className="row wrap">
            <button type="button" className="pxbtn" disabled={uid === null} onClick={() => uid !== null && onChoose(teaching!, uid)}>
              Teach {uid !== null ? `your ${run.army.find((p) => p.uid === uid)?.type ?? 'piece'}` : ''}
            </button>
            <button type="button" className="ghost" onClick={() => (setTeaching(null), setUid(null))}>
              Back to the rewards
            </button>
          </div>
        </Modal>
      ) : (
        <Modal title="Choose a reward" subtitle={REWARD_SUBTITLE[run.rewardFrom ?? 'skirmish'] ?? 'Take one.'} className="modal-wide">
          <div className="card-row reward-cards">
            {run.reward!.map((r, i) => {
              const blocked = r.kind === 'recruit' && full;
              const take = (
                <button
                  type="button"
                  className="pxbtn"
                  onClick={() => (r.kind === 'ability' ? setTeaching(i) : onChoose(i))}
                  disabled={blocked}
                  aria-label={`Take ${rewardName(r)}`}
                >
                  {r.kind === 'ability' ? 'Choose a piece' : 'Take'}
                </button>
              );
              if (r.kind === 'ability') return <AbilityCard key={i} abilityId={r.abilityId} act={actNo} size="sm" footer={take} />;
              if (r.kind === 'gold')
                return <Card key={i} kind="recruit" name={`+${r.amount} gold`} fits="Gold" description={`Spend it at merchants or in battle. You have ${run.gold}g.`} art={<Paths paths={iconPixels('gold')} />} act={actNo} size="sm" footer={take} />;
              if (r.kind === 'relic')
                return <Card key={i} kind="relic" name={RELIC_BY_ID[r.id].name} fits="Relic · whole run" description={RELIC_BY_ID[r.id].description} art={<Paths paths={relicPaths(r.id)} />} act={actNo} size="sm" footer={take} />;
              return (
                <Card
                  key={i}
                  kind="recruit"
                  name={`Free ${PIECE_LABEL[r.type].toLowerCase()}`}
                  fits="Joins your army"
                  description={blocked ? 'Your army is full.' : `A ${PIECE_LABEL[r.type].toLowerCase()} joins your army now.`}
                  art={<PieceLayers layers={pieceLayers(r.type, 'white', [], actNo)} />}
                  act={actNo}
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
      )}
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
        {s.puzzlesSolved > 0 && (
          <li>
            Puzzles solved <span>{s.puzzlesSolved}</span>
          </li>
        )}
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
