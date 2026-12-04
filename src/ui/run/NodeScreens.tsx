import { useState } from 'react';
import { CAMP_TRAIN_TYPES, EVENT_BY_ID } from '../../content';
import { eventChoiceProblem } from '../../run/events';
import {
  abilityCost,
  armyCap,
  buyAbility,
  buyRecruit,
  buyRelic,
  campAction,
  campProblem,
  chooseEvent,
  finishEvent,
  leaveNode,
  rerollCost,
  rerollShop,
  sellAbility,
  type CampChoice,
  type RunResult,
  type RunState,
} from '../../run/run';
import type { ActNumber } from '../../theme';
import { Backdrop } from '../Backdrop';
import { Card } from '../cards/Card';
import { Modal } from '../Modal';
import { PieceLayers, pieceLayers } from '../PixelArt';
import { playSound } from '../sound';
import { ShopPanel } from './ShopPanel';
import { ArmyList, GoldChip, PIECE_LABEL, RelicBar } from './parts';

type Act = (res: RunResult) => RunResult;

/** The merchant: the free shop (no turn cost), with the army to buy for. */
export function MerchantScreen({ run, act, message }: { run: RunState; act: Act; message: string }) {
  const [targetUid, setTargetUid] = useState<number | null>(null);
  const target = run.army.find((p) => p.uid === targetUid) ?? null;
  const actNo = run.act as ActNumber;
  return (
    <main className="screen camp scene">
      <Backdrop act={actNo} />
      <header className="row spread wrap">
        <div>
          <h2>Merchant</h2>
          <p className="muted">Pick a piece, then buy for it. Nothing here costs a turn.</p>
        </div>
        <GoldChip gold={run.gold} />
      </header>
      <RelicBar relics={run.relics} />
      <ArmyList army={run.army} act={actNo} selected={targetUid} onSelect={setTargetUid} title={`Your army (${run.army.length}/${armyCap(run)})`} />
      <ShopPanel
        shop={run.shop}
        gold={run.gold}
        mode="merchant"
        act={actNo}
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
        <button type="button" className="primary" onClick={() => act(leaveNode(run))}>
          Leave for the map
        </button>
      </div>
    </main>
  );
}

/**
 * The camp: one choice. Recruit a free pawn; drill a piece (it learns a random common ability); or
 * train a pawn into a knight or bishop. Choices that need a piece ask for it next.
 */
export function CampScreen({ run, act, message }: { run: RunState; act: Act; message: string }) {
  const [mode, setMode] = useState<'drill' | 'train' | null>(null);
  const [uid, setUid] = useState<number | null>(null);
  const actNo = run.act as ActNumber;
  const choose = (choice: CampChoice) => {
    if (act(campAction(run, choice)).ok) playSound('coin');
  };
  const recruitProblem = campProblem(run, { kind: 'recruit' });
  const piece = run.army.find((p) => p.uid === uid);
  return (
    <main className="screen camp scene">
      <Backdrop act={actNo} />
      <header className="row spread wrap">
        <div>
          <h2>Camp</h2>
          <p className="muted">Your army rests. Choose one thing to do before moving on.</p>
        </div>
        <GoldChip gold={run.gold} />
      </header>
      <div className="card-row">
        <Card
          kind="recruit"
          name="Recruit"
          fits="Free pawn"
          description={recruitProblem ?? 'A pawn joins your army.'}
          art={<PieceLayers layers={pieceLayers('pawn', 'white', [], actNo)} />}
          act={actNo}
          size="sm"
          footer={
            <button type="button" className="pxbtn" disabled={!!recruitProblem} onClick={() => choose({ kind: 'recruit' })}>
              Recruit
            </button>
          }
        />
        <Card
          kind="common"
          name="Drill"
          fits="Any piece"
          description="Pick a piece: it learns a random Common ability it can hold."
          art={<PieceLayers layers={pieceLayers('rook', 'white', ['steadyRook'], actNo)} />}
          act={actNo}
          size="sm"
          lift={mode === 'drill'}
          footer={
            <button type="button" className="pxbtn alt" onClick={() => (setMode('drill'), setUid(null))}>
              Choose a piece
            </button>
          }
        />
        <Card
          kind="uncommon"
          name="Train"
          fits="Pawns only"
          description="Pick a pawn: it becomes a knight or a bishop. Pawn-only abilities are refunded at half price."
          art={<PieceLayers layers={pieceLayers('knight', 'white', [], actNo)} />}
          act={actNo}
          size="sm"
          lift={mode === 'train'}
          footer={
            <button type="button" className="pxbtn alt" disabled={!run.army.some((p) => p.type === 'pawn')} onClick={() => (setMode('train'), setUid(null))}>
              Choose a pawn
            </button>
          }
        />
      </div>
      {mode && (
        <>
          <ArmyList
            army={run.army}
            act={actNo}
            selected={uid}
            onSelect={setUid}
            eligible={(p) => (mode === 'train' ? p.type === 'pawn' : campProblem(run, { kind: 'drill', uid: p.uid }) === null)}
            title={mode === 'train' ? 'Which pawn trains?' : 'Which piece drills?'}
          />
          <div className="row wrap">
            {mode === 'drill' && (
              <button type="button" className="pxbtn" disabled={uid === null} onClick={() => uid !== null && choose({ kind: 'drill', uid })}>
                Drill {piece ? `your ${piece.type}` : ''}
              </button>
            )}
            {mode === 'train' &&
              CAMP_TRAIN_TYPES.map((type) => (
                <button type="button" key={type} className="pxbtn" disabled={uid === null} onClick={() => uid !== null && choose({ kind: 'train', uid, type })}>
                  Train into a {type}
                </button>
              ))}
          </div>
        </>
      )}
      {message && <p className="shop-blocker">{message}</p>}
      <div className="row wrap camp-actions">
        <button type="button" className="ghost" onClick={() => act(leaveNode(run))}>
          Move on without resting
        </button>
      </div>
    </main>
  );
}

/** A mystery event: a short scene and its choices, then what happened. */
export function EventScreen({ run, act }: { run: RunState; act: Act }) {
  const event = EVENT_BY_ID[run.event!.id]!;
  const outcome = run.event!.outcome;
  return (
    <main className="screen scene">
      <Backdrop act={run.act as ActNumber} />
      <ArmyList army={run.army} act={run.act as ActNumber} selected={null} title="Your army" />
      <Modal title={event.title} subtitle={outcome === null ? event.text : outcome} className="modal-wide">
        {outcome === null ? (
          <div className="event-choices">
            {event.choices.map((c, i) => {
              const problem = eventChoiceProblem(run, event.id, i);
              return (
                <button type="button" key={c.label} className="event-choice" disabled={!!problem} onClick={() => act(chooseEvent(run, i))}>
                  <strong>{c.label}</strong>
                  <span>{problem ?? c.detail}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <button type="button" className="pxbtn" onClick={() => act(finishEvent(run))}>
            Continue
          </button>
        )}
        <p className="muted small">Gold: {run.gold}g</p>
      </Modal>
    </main>
  );
}
