import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Act, PuzzleDef } from '../../content';
import { parseSquare, pieceAt, type GameState, type Move } from '../../engine';
import { defenderReply, moveName, puzzleProgress, puzzleState, type PuzzleStatus } from '../../run/puzzle';
import { BattleScreen, type Settings } from '../battle/BattleScreen';
import type { BattleHooks, BattleSource } from '../battle/useBattle';
import { PIECE_LABEL } from '../run/parts';

export interface PuzzleScreenProps {
  def: PuzzleDef;
  act: Act;
  settings: Settings;
  onSettings(s: Settings): void;
  /** Shown in the title strip, e.g. "How to play · 1 of 3". */
  title: ReactNode;
  /** Tries left, this one included (undefined: as many as you like). */
  triesLeft?: number;
  /** Solved: the player's moves, for the run to check. */
  onSolved(line: string[]): void;
  solvedLabel: string;
  solvedText?: ReactNode;
  /** A try failed and the player moved on (to try again, or past the last try). */
  onFailed?(): void;
  /** Leave the puzzle (give up / back to the menu). */
  onQuit(): void;
  quitLabel: string;
}

/** Why a try failed, in plain words. */
function failReason(def: PuzzleDef): string {
  switch (def.goal.kind) {
    case 'capture':
      return "That move didn't capture anything.";
    case 'safe':
      return 'One of your pieces can still be captured: look for the red corners.';
    case 'mate':
      return def.goal.moves === 1 ? "That isn't checkmate: the king can still get away." : 'That lets the enemy king slip away.';
  }
}

/** "Queen f2 → c5": a puzzle's winning first move, for when the tries run out. */
function answerText(def: PuzzleDef): string {
  const first = def.solution[0] ?? '';
  const state = puzzleState(def);
  const from = parseSquare(state, first.slice(0, 2));
  const piece = from === null ? undefined : pieceAt(state, from);
  return `${piece ? `${PIECE_LABEL[piece.type]} ` : ''}${first.slice(0, 2)} → ${first.slice(2, 4)}`;
}

/** A puzzle on the battle board: the player is white, the enemy defends as well as it can. */
export function PuzzleScreen({ def, act, settings, onSettings, title, triesLeft, onSolved, solvedLabel, solvedText, onFailed, onQuit, quitLabel }: PuzzleScreenProps) {
  const source: BattleSource = useMemo(() => ({ state: puzzleState(def), act, boss: false }), [def, act]);
  const line = useRef<string[]>([]);
  const [result, setResult] = useState<PuzzleStatus>('ongoing');

  const hooks: BattleHooks = useMemo(
    () => ({
      reply: (state: GameState) => defenderReply(state, def.goal.kind === 'mate' ? def.goal.moves - line.current.length : 0),
      onPlayerMove: (move: Move, before: GameState, after: GameState) => {
        line.current = [...line.current, moveName(before, move)];
        const status = puzzleProgress(def, before, after, line.current.length);
        setResult(status);
        return status !== 'ongoing';
      },
    }),
    [def],
  );

  const outOfTries = triesLeft !== undefined && triesLeft <= 1;
  const tries = triesLeft === undefined ? null : `${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left`;

  return (
    <BattleScreen
      key={def.id}
      source={source}
      settings={settings}
      onSettings={onSettings}
      onMenu={onQuit}
      quitLabel={quitLabel}
      title={title}
      hooks={hooks}
      overLine={result === 'solved' ? 'Solved!' : 'Not quite'}
      hint={
        <>
          <strong className="puzzle-title">{def.title}</strong> {def.prompt}
          {tries && <span className="muted small"> · {tries}</span>}
        </>
      }
      renderOver={() => null}
      renderOverlay={(b) =>
        result === 'solved' ? (
          <div className="overlay" role="dialog" aria-label="Puzzle solved">
            <h2>Solved!</h2>
            {solvedText && <p className="overlay-sub">{solvedText}</p>}
            <div className="row">
              <button type="button" className="primary" onClick={() => onSolved(line.current)}>
                {solvedLabel}
              </button>
            </div>
          </div>
        ) : (
          <div className="overlay" role="dialog" aria-label="Puzzle failed">
            <h2>Not quite</h2>
            <p className="overlay-sub">
              {failReason(def)}
              {outOfTries && (
                <>
                  <br />
                  The winning first move was {answerText(def)}.
                </>
              )}
            </p>
            <div className="row">
              {outOfTries ? (
                <button type="button" className="primary" onClick={() => onFailed?.()}>
                  Back to the map
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      onFailed?.();
                      line.current = [];
                      setResult('ongoing');
                      b.restart(source);
                    }}
                  >
                    Try again{triesLeft !== undefined ? ` (${triesLeft - 1} left)` : ''}
                  </button>
                  <button type="button" className="ghost" onClick={onQuit}>
                    {quitLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        )
      }
    />
  );
}
