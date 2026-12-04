import { useState } from 'react';
import { TUTORIAL } from '../../content';
import { Backdrop } from '../Backdrop';
import type { Settings } from '../battle/BattleScreen';
import { playSound } from '../sound';
import { markSeen } from '../tips';
import { PuzzleScreen } from './PuzzleScreen';

const AFTER_STEP = [
  'Every capture pays gold; the tag on the square showed how much before you moved. Spend gold in the shop on abilities and recruits.',
  'Red corners show which of your pieces the enemy could take next turn. They update after every move.',
  'Checkmate wins the battle. Win battles, climb the map, and beat the boss at the end of each act.',
];

/** How to play: a short intro, three one-move lessons on a small board, and what a run looks like. */
export function Tutorial({ settings, onSettings, onDone, onStartRun }: { settings: Settings; onSettings(s: Settings): void; onDone(): void; onStartRun(): void }) {
  // -1: intro · 0..2: lessons · 3: wrap-up
  const [step, setStep] = useState(-1);

  if (step >= 0 && step < TUTORIAL.length) {
    const def = TUTORIAL[step]!;
    return (
      <PuzzleScreen
        def={def}
        act={1}
        settings={settings}
        onSettings={onSettings}
        title={`How to play · ${step + 1} of ${TUTORIAL.length}`}
        onSolved={() => {
          playSound('coin');
          setStep(step + 1);
        }}
        solvedLabel={step + 1 < TUTORIAL.length ? 'Next lesson' : 'Finish'}
        solvedText={AFTER_STEP[step]}
        onQuit={onDone}
        quitLabel="Back to the menu"
      />
    );
  }

  const intro = step < 0;
  return (
    <main className="menu scene tutorial">
      <Backdrop act={1} />
      <h1>{intro ? 'How to play' : 'You are ready'}</h1>
      {intro ? (
        <section className="panel tutorial-panel">
          <p>Pawn Again is chess with a twist: short battles on small boards, captures that pay gold, and gold that buys abilities to bend the rules.</p>
          <p>Three quick lessons, one move each. You play white, from the bottom of the board.</p>
          <div className="row wrap">
            <button type="button" className="primary" onClick={() => setStep(0)}>
              Start
            </button>
            <button type="button" className="ghost" onClick={onDone}>
              Back
            </button>
          </div>
        </section>
      ) : (
        <section className="panel tutorial-panel">
          <p>A run is three acts. Each act is a map of stops ending in a boss:</p>
          <ul className="info-list">
            <li>
              <strong>Battles</strong> pay gold for captures and a reward for winning. Lose one and the run ends.
            </li>
            <li>
              <strong>The shop</strong> sells abilities for your pieces. Buying during a battle uses your turn.
            </li>
            <li>
              <strong>Merchants, camps, mysteries, treasure and puzzles</strong> sit between battles.
            </li>
            <li>
              <strong>Embers</strong> earned in every run unlock new abilities, armies and harder tiers.
            </li>
          </ul>
          <p className="muted small">Tips pop up the first time something new appears.</p>
          <div className="row wrap">
            <button
              type="button"
              className="primary"
              onClick={() => {
                markSeen('tutorial');
                onStartRun();
              }}
            >
              Start a run
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                markSeen('tutorial');
                onDone();
              }}
            >
              Back to the menu
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
