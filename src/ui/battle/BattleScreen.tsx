import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { RARITIES } from '../../content';
import { getAbility, isReady, squareName, type AbilityInstance, type GameState, type PieceType } from '../../engine';
import { Backdrop } from '../Backdrop';
import { Modal } from '../Modal';
import { PixelItem } from '../PixelArt';
import { Board, PieceIcon } from './Board';
import { statusText } from './describe';
import { visibleSquares } from './fog';
import { dangerSquares } from './previews';
import { useBattle, type BattleSource } from './useBattle';
import type { AnimationSpeed } from './view';

export interface Settings {
  speed: AnimationSpeed;
  reducedMotion: boolean;
  /** Sound effects on (true) or muted. */
  sound: boolean;
  /** Mark the player's pieces that the enemy could capture next move. */
  dangerMarks: boolean;
}

const PIECE_LABEL: Record<PieceType, string> = { king: 'King', queen: 'Queen', rook: 'Rook', bishop: 'Bishop', knight: 'Knight', pawn: 'Pawn' };

/** The centred promotion choice: a picture and name per piece, plus any abilities the piece would lose. */
export function PromotionDialog({ options, abilities, onPick, onCancel }: { options: PieceType[]; abilities: AbilityInstance[]; onPick(p: PieceType): void; onCancel(): void }) {
  return (
    <Modal title="Promote your pawn" subtitle="Your pawn reached the far side. Choose what it becomes.">
      <div className="promo-grid">
        {options.map((p) => {
          const lost = abilities.filter((a) => !getAbility(a.id).pieces.includes(p)).map((a) => getAbility(a.id).name);
          return (
            <button type="button" key={p} className="promo-option" onClick={() => onPick(p)} aria-label={`Promote to ${PIECE_LABEL[p]}`}>
              <PieceIcon type={p} />
              <strong>{PIECE_LABEL[p]}</strong>
              {lost.length > 0 && <span className="promo-lose">Loses {lost.join(', ')}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className="ghost modal-cancel" onClick={onCancel}>
        Choose a different move
      </button>
    </Modal>
  );
}

function abilityState(a: AbilityInstance): string {
  const def = getAbility(a.id);
  if (isReady(a, def)) return 'Ready';
  if (def.limit?.kind === 'cooldown') return `Recharging (${a.cooldown})`;
  return def.limit?.kind === 'oncePerRun' ? 'Used this run' : 'Used this battle';
}

function AbilityList({ abilities }: { abilities: AbilityInstance[] }) {
  if (abilities.length === 0) return <p className="muted">No abilities.</p>;
  return (
    <ul className="ability-list">
      {abilities.map((a) => {
        const def = getAbility(a.id);
        return (
          <li key={a.id}>
            <PixelItem abilityId={a.id} className="ability-icon" />
            <strong>{def.name}</strong> <span className="muted">· {def.rarity} · {abilityState(a)}</span>
            <div className="ability-desc">{def.description}</div>
          </li>
        );
      })}
    </ul>
  );
}

function turnLine(game: GameState, phase: string): string {
  if (phase === 'over') return statusText(game.status);
  if (phase === 'ai') return 'Enemy is thinking…';
  if (phase === 'animating') return 'Tap to skip';
  if (game.decree?.side === 'white') return game.decree.stage === 'first' ? 'Royal Decree: first of two moves' : 'Royal Decree: bonus move (can’t mate)';
  return 'Your move';
}

export type BattleController = ReturnType<typeof useBattle>;

export interface BattleScreenProps {
  source: BattleSource;
  settings: Settings;
  onSettings(s: Settings): void;
  onMenu(): void;
  /** Shown above the HUD, e.g. "Act 2 · Battle 1 of 3". */
  title: ReactNode;
  /** Small print under the settings (seed, AI stats are appended). */
  footnote?: ReactNode;
  /** Buttons on the end-of-battle overlay. */
  renderOver(b: BattleController): ReactNode;
  /** Extra panel content (the run's shop). */
  renderExtra?(b: BattleController): ReactNode;
  /** Extra settings-row buttons (quick play's "New skirmish"). */
  renderActions?(b: BattleController): ReactNode;
  onStateChange?(state: BattleSource['state']): void;
  /** Boss colour washed over the scene. */
  tint?: string | undefined;
}

export function BattleScreen({ source, settings, onSettings, onMenu, title, footnote, renderOver, renderExtra, renderActions, onStateChange, tint }: BattleScreenProps) {
  const b = useBattle(source, settings.speed, onStateChange ? { onStateChange } : {});
  const [infoSquare, setInfoSquare] = useState<number | null>(null);
  const logRef = useRef<HTMLOListElement>(null);

  // Keep the newest log line visible by scrolling the log box itself (never the page, which would
  // push the board off-screen on phones).
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [b.log]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Fog of War hides enemies far from your pieces (but never once the battle is over).
  const fogged = (() => {
    if (!b.fog || b.phase === 'over') return undefined;
    const seen = visibleSquares(b.game, b.view);
    const hidden = new Set<number>();
    for (let sq = 0; sq < b.game.width * b.game.height; sq++) if (!seen.has(sq)) hidden.add(sq);
    return hidden;
  })();
  // Danger marks: on your turn, your pieces the (visible) enemy could take next move.
  const danger = useMemo(() => {
    if (!settings.dangerMarks || b.phase !== 'player' || b.game.turn !== 'white') return undefined;
    const seen = b.fog ? visibleSquares(b.game, b.view) : null;
    return dangerSquares(b.game, seen ? (sq) => seen.has(sq) : undefined);
  }, [settings.dangerMarks, b.phase, b.game, b.fog, b.view]);
  const infoPieceRaw = infoSquare !== null ? b.game.pieces[b.game.squares[infoSquare] ?? ''] : undefined;
  const infoPiece = infoPieceRaw && !(infoPieceRaw.side === 'black' && fogged?.has(infoPieceRaw.square)) ? infoPieceRaw : undefined;
  const selectedPiece = b.selected ? b.game.pieces[b.selected] : undefined;
  const q = b.question;

  return (
    <>
    <div
      className={`battle scene${settings.reducedMotion ? ' reduced-motion' : ''}${settings.speed === 'instant' ? ' instant' : ''}`}
      onPointerDownCapture={() => {
        if (b.phase === 'animating') b.skip();
      }}
    >
      <section className="board-area">
        <div className="board-wrap">
          <Board
            act={source.act}
            game={b.game}
            view={b.view}
            selected={b.selected}
            highlights={b.highlights}
            lastMove={b.lastMove}
            effects={b.effects}
            {...(fogged ? { fogged } : {})}
            plan={b.plan}
            {...(danger ? { danger } : {})}
            onTap={(sq) => {
              setInfoSquare(null);
              b.tap(sq);
            }}
            onInfo={(sq) => setInfoSquare(b.game.squares[sq] || b.game.terrain[sq] !== 'normal' ? sq : null)}
          />
          <div className="toasts" aria-live="polite">
            {b.toasts.map((t) => (
              <div key={t.id} className="toast" style={{ borderColor: t.color, color: t.color }}>
                {t.text}
              </div>
            ))}
          </div>
          {q?.kind === 'promotion' && (
            <PromotionDialog
              options={q.options}
              abilities={selectedPiece?.abilities ?? []}
              onPick={(p) => b.respond({ kind: 'promotion', piece: p })}
              onCancel={b.cancel}
            />
          )}
          {b.phase === 'over' && (
            <div className="overlay" role="dialog" aria-label="Battle over">
              <h2>{b.game.status.kind === 'win' ? (b.game.status.winner === 'white' ? 'Victory' : 'Defeat') : 'Draw'}</h2>
              <p>{statusText(b.game.status).split(': ')[1]}</p>
              <p className="overlay-sub">Gold: {b.game.gold.white}g</p>
              <div className="row">{renderOver(b)}</div>
            </div>
          )}
        </div>
      </section>

      <aside className="panel">
        <div className="stage-title">{title}</div>
        <div className="hud">
          <div className="hud-turn" data-testid="turn">{turnLine(b.game, b.phase)}</div>
          <div className="hud-gold" aria-label="Your gold">
            <span className="coin" aria-hidden />
            {b.shownGold}g
          </div>
        </div>

        {q && q.kind !== 'promotion' && (
          <div className="prompt" data-testid="prompt">
            <p>{q.prompt}</p>
            <div className="row wrap">
              {q.kind === 'ability' &&
                q.options.map((o) => (
                  <button type="button" key={o.ability ?? 'base'} onClick={() => b.respond({ kind: 'ability', ability: o.ability })}>
                    {o.label}
                  </button>
                ))}
              {q.kind === 'square' && q.allowNone && (
                <button type="button" onClick={() => b.respond({ kind: 'square', field: q.field, square: null })}>
                  Skip
                </button>
              )}
              <button type="button" className="ghost" onClick={b.cancel}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {!q && selectedPiece && b.phase === 'player' && (
          <div className="selected-info">
            <h3>
              Your {PIECE_LABEL[selectedPiece.type].toLowerCase()} on {squareName(b.game, selectedPiece.square)}
            </h3>
            {b.actions.size > 0 && (
              <div className="row wrap" role="group" aria-label="Ability actions">
                {[...b.actions.keys()].map((id) => {
                  const def = getAbility(id);
                  return (
                    <button type="button" key={id} className="action" style={{ '--btn-ring': RARITIES[def.rarity].glow } as CSSProperties} onClick={() => b.triggerAction(id)}>
                      <PixelItem abilityId={id} className="action-icon" />
                      {def.name}
                    </button>
                  );
                })}
              </div>
            )}
            <AbilityList abilities={selectedPiece.abilities} />
            {b.highlights.viaAbility.size > 0 && <p className="muted small legend">Blue rings are squares only an ability can reach.</p>}
          </div>
        )}

        {infoSquare !== null && b.game.terrain[infoSquare] !== 'normal' && (
          <div className="info" role="dialog" aria-label="Square info">
            <div className="row spread">
              <h3>{b.game.terrain[infoSquare] === 'hazard' ? 'Hazard' : 'Blocked'} · {squareName(b.game, infoSquare)}</h3>
              {!infoPiece && (
                <button type="button" className="ghost" onClick={() => setInfoSquare(null)} aria-label="Close">
                  ✕
                </button>
              )}
            </div>
            <p className="muted small">
              {b.game.terrain[infoSquare] === 'hazard'
                ? 'Any piece that ends its move here is destroyed (no gold for anyone). Your king can never step here. Pieces can slide or jump over it safely.'
                : 'Nothing can stand here, and sliding pieces stop before it. Knights can jump over it.'}
            </p>
          </div>
        )}

        {infoPiece && (
          <div className="info" role="dialog" aria-label="Piece info">
            <div className="row spread">
              <h3>
                {infoPiece.side === 'white' ? 'Your' : 'Enemy'} {PIECE_LABEL[infoPiece.type].toLowerCase()} · {squareName(b.game, infoPiece.square)}
              </h3>
              <button type="button" className="ghost" onClick={() => setInfoSquare(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <AbilityList abilities={infoPiece.abilities} />
          </div>
        )}

        {!q && !selectedPiece && !infoPiece && b.phase === 'player' && (
          <p className="muted hint">Tap a piece to see its moves. Long-press (or right-click) any piece or special square to read about it.</p>
        )}

        {renderExtra?.(b)}

        <ol className="log" ref={logRef} aria-label="Battle log">
          {b.log.map((l) => (
            <li key={l.id} className={`log-${l.side}`}>
              {l.text}
            </li>
          ))}
        </ol>

        <div className="settings">
          <div className="row wrap" role="group" aria-label="Animation speed">
            {([1, 2, 'instant'] as const).map((s) => (
              <button type="button" key={String(s)} className={settings.speed === s ? 'on' : ''} onClick={() => onSettings({ ...settings, speed: s })}>
                {s === 'instant' ? 'Instant' : `${s}×`}
              </button>
            ))}
            <label className="toggle">
              <input type="checkbox" checked={settings.reducedMotion} onChange={(e) => onSettings({ ...settings, reducedMotion: e.target.checked })} />
              Reduced motion
            </label>
            <label className="toggle">
              <input type="checkbox" checked={settings.sound} onChange={(e) => onSettings({ ...settings, sound: e.target.checked })} />
              Sound
            </label>
            <label className="toggle">
              <input type="checkbox" checked={settings.dangerMarks} onChange={(e) => onSettings({ ...settings, dangerMarks: e.target.checked })} />
              Danger marks
            </label>
          </div>
          <div className="row wrap">
            {renderActions?.(b)}
            <button type="button" className="ghost" onClick={onMenu}>
              Menu
            </button>
          </div>
          <p className="muted small">
            {footnote}
            {b.aiInfo && ` · ${b.aiInfo}`}
          </p>
        </div>
      </aside>
    </div>
    <Backdrop act={source.act} tint={tint} />
    </>
  );
}
