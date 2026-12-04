import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAiClient, searchOptionsFor, type AiClient } from '../../ai';
import { difficultyFor, RARITIES, type Act, type AiDifficulty } from '../../content';
import { getAbility, isInCheck, kingsOf, legalMoves, makeMove, type GameEvent, type GameState, type Move, type PieceId, type Square } from '../../engine';
import { answer, groupMoves, nextQuestion, type Answer, type Question } from './choices';
import { soundForEvent } from '../../theme';
import { playSound } from '../sound';
import { describeEvent } from './describe';
import { captureGoldBySquare } from '../../run/previews';
import { visibleSquares } from './fog';
import { applyEventToView, scaledDuration, viewFromState, type AnimationSpeed, type View } from './view';

/** Quick-play settings from the menu. */
export interface BattleConfig {
  act: Act;
  seed: string;
  playerAbilities: number;
  boss: boolean;
}

/** What a battle screen plays: a starting position plus the AI strength to use. */
export interface BattleSource {
  state: GameState;
  act: Act;
  boss: boolean;
  /** Fog of War: hide enemy pieces far from the player's (display only). */
  fog?: boolean;
  /** AI strength override (difficulty tiers); defaults to the act's preset. */
  difficulty?: AiDifficulty;
}

export interface BattleHooks {
  /** Called with every new authoritative state (after each move or outside change), e.g. to auto-save. */
  onStateChange?(state: GameState): void;
  /** Plays the enemy's moves instead of the AI worker (puzzles: a fixed, best defence). */
  reply?(state: GameState): Move | null;
  /** Called after each of the player's moves has played out; return true to end the game there (puzzles). */
  onPlayerMove?(move: Move, before: GameState, after: GameState): boolean;
}

export type Phase = 'player' | 'animating' | 'ai' | 'over';

export interface Effect {
  id: number;
  /** float: rising text · ring: expanding pixel frame · burst: soft glow · shards: pixel debris · item: an ability's item pops up · flash: whole board */
  kind: 'float' | 'ring' | 'burst' | 'shards' | 'item' | 'flash';
  square: Square | null;
  text?: string;
  color: string;
  abilityId?: string;
}

export interface Toast {
  id: number;
  text: string;
  color: string;
}

export interface LogLine {
  id: number;
  text: string;
  side: 'white' | 'black' | 'neutral';
}

const AI_MIN_THINK_MS = 350;
const EFFECT_MS = 900;

let uid = 1;

function sameMove(a: Move, b: Move): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function useBattle(initial: BattleSource, speed: AnimationSpeed, hooks: BattleHooks = {}) {
  const [config, setConfig] = useState({ act: initial.act, boss: initial.boss, difficulty: initial.difficulty ?? difficultyFor(initial.act, initial.boss) });
  const [game, setGame] = useState<GameState>(initial.state);
  const [view, setView] = useState<View>(() => viewFromState(game));
  const [phase, setPhase] = useState<Phase>('player');
  const [selected, setSelected] = useState<PieceId | null>(null);
  const [pending, setPending] = useState<Move[] | null>(null);
  const [effects, setEffects] = useState<Effect[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [shownGold, setShownGold] = useState(initial.state.gold.white);
  const [aiInfo, setAiInfo] = useState<string>('');
  /** Fog Lantern: the enemy's planned move, shown until the next move. */
  const [plan, setPlan] = useState<{ from: Square; to: Square } | null>(null);
  const fogRef = useRef(initial.fog ?? false);

  const gameRef = useRef(game);
  const viewRef = useRef(view);
  const speedRef = useRef(speed);
  const runRef = useRef(0);
  const skipRef = useRef<{ skipping: boolean; wake: (() => void) | null }>({ skipping: false, wake: null });
  const clientRef = useRef<AiClient | null>(null);
  speedRef.current = speed;
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;

  useEffect(() => {
    clientRef.current = createAiClient();
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const pushLog = useCallback((text: string, side: LogLine['side']) => {
    setLog((l) => [...l.slice(-59), { id: uid++, text, side }]);
  }, []);

  const addEffect = useCallback((e: Omit<Effect, 'id'>) => {
    const id = uid++;
    setEffects((list) => [...list, { ...e, id }]);
    setTimeout(() => setEffects((list) => list.filter((x) => x.id !== id)), EFFECT_MS);
  }, []);

  const addToast = useCallback((text: string, color: string) => {
    const id = uid++;
    setToasts((list) => [...list.slice(-2), { id, text, color }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 1800);
  }, []);

  const wait = useCallback((ms: number) => {
    if (ms <= 0 || skipRef.current.skipping) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const t = setTimeout(done, ms);
      function done() {
        clearTimeout(t);
        skipRef.current.wake = null;
        resolve();
      }
      skipRef.current.wake = done;
    });
  }, []);

  /** Tap anywhere during an animation: finish the rest of the current move instantly. */
  const skip = useCallback(() => {
    skipRef.current.skipping = true;
    skipRef.current.wake?.();
  }, []);

  const effectsFor = useCallback(
    (e: GameEvent, v: View) => {
      const squareOf = (id: string) => v[id]?.square ?? null;
      switch (e.type) {
        case 'abilityTriggered': {
          const def = getAbility(e.abilityId);
          const color = RARITIES[def.rarity].glow;
          const at = e.square >= 0 ? e.square : squareOf(e.pieceId);
          addEffect({ kind: 'ring', square: at, color, text: def.name });
          addEffect({ kind: 'item', square: at, color, abilityId: e.abilityId });
          addToast(def.name, color);
          break;
        }
        case 'moved':
          // Moves only an ability allows (Long Knight, Teleport…) show the item as the piece lands.
          if (e.ability) addEffect({ kind: 'item', square: e.to, color: RARITIES[getAbility(e.ability).rarity].glow, abilityId: e.ability });
          break;
        case 'swapped':
        case 'pushed':
          addEffect({ kind: 'item', square: e.type === 'swapped' ? e.to : e.from, color: RARITIES[getAbility(e.abilityId).rarity].glow, abilityId: e.abilityId });
          break;
        case 'goldEarned':
          if (e.side === 'white') addEffect({ kind: 'float', square: e.square, text: `+${e.amount}g`, color: 'var(--gold)' });
          break;
        case 'goldLost':
          if (e.side === 'white') addEffect({ kind: 'float', square: e.square, text: `−${e.amount}g`, color: 'var(--danger)' });
          break;
        case 'captured':
          addEffect({ kind: 'shards', square: e.square, color: e.side === 'white' ? '#f4e2c4' : '#56698a' });
          addEffect({ kind: 'burst', square: e.square, color: 'var(--capture)' });
          break;
        case 'pieceDestroyed':
          addEffect({ kind: 'shards', square: e.square, color: e.side === 'white' ? '#f4e2c4' : '#56698a' });
          addEffect({ kind: 'burst', square: e.square, color: e.cause === 'hazard' ? 'var(--danger)' : 'var(--destroy)' });
          break;
        case 'pieceSpawned':
          addEffect({ kind: 'ring', square: e.square, color: 'var(--spawn)' });
          break;
        case 'promoted':
          addEffect({ kind: 'ring', square: e.square, color: 'var(--gold)', text: 'Promoted' });
          break;
        case 'check':
          for (const id of e.kingIds) addEffect({ kind: 'ring', square: squareOf(id), color: 'var(--danger)' });
          break;
        case 'timeWarped':
          addEffect({ kind: 'flash', square: null, color: 'var(--warp)' });
          addToast('Time Warp!', RARITIES.epic.glow);
          break;
        case 'extraMove':
          addToast('Royal Decree: two moves this turn', RARITIES.legendary.glow);
          break;
        default:
          break;
      }
    },
    [addEffect, addToast],
  );

  /** Play a batch of events on the board, then snap to the final state. */
  const animate = useCallback(
    async (events: GameEvent[], final: GameState, run: number) => {
      setPhase('animating');
      skipRef.current.skipping = false;
      let v = viewRef.current;
      for (const e of events) {
        if (run !== runRef.current) return;
        let line = describeEvent(e, v, final);
        // Fog of War: don't narrate enemy moves the player can't see.
        if (line && fogRef.current && e.type === 'moved' && v[e.pieceId]?.side === 'black') {
          const seen = visibleSquares(final, v);
          if (!seen.has(e.from) && !seen.has(e.to)) line = 'Something moves in the fog…';
        }
        if (line) {
          const p = 'pieceId' in e ? v[e.pieceId] : undefined;
          pushLog(line, 'side' in e ? e.side : (p?.side ?? 'neutral'));
        }
        if (e.type === 'goldEarned' && e.side === 'white') setShownGold((g) => g + e.amount);
        if (e.type === 'goldLost' && e.side === 'white') setShownGold((g) => g - e.amount);
        if (!skipRef.current.skipping && speedRef.current !== 'instant') effectsFor(e, v);
        if (!skipRef.current.skipping) playSound(soundForEvent(e));
        v = applyEventToView(v, e);
        viewRef.current = v;
        setView(v);
        await wait(scaledDuration(e, speedRef.current));
      }
      if (run !== runRef.current) return;
      // Let leaving pieces finish fading, then show the exact final state.
      await wait(speedRef.current === 'instant' ? 0 : 120);
      const finalView = viewFromState(final);
      viewRef.current = finalView;
      setView(finalView);
      setShownGold(final.gold.white);
    },
    [effectsFor, pushLog, wait],
  );

  const configRef = useRef(config);
  configRef.current = config;

  /**
   * Turn flow. These call each other (a move may hand over to the AI, whose move hands back), so
   * they read state through refs and are reached through `flow.current`, which always holds the
   * latest versions.
   */
  const flow = useRef({
    async runMove(_move: Move, _run: number): Promise<void> {},
    continueTurn(_state: GameState, _run: number): void {},
    async aiTurn(_state: GameState, _run: number): Promise<void> {},
  });

  flow.current.runMove = async (move: Move, run: number) => {
    const before = gameRef.current;
    const { state, events } = makeMove(before, move);
    gameRef.current = state;
    setGame(state);
    hooksRef.current.onStateChange?.(state);
    setPlan(null);
    setSelected(null);
    setPending(null);
    setLastMove({ from: move.from, to: move.to !== move.from ? move.to : (move.capture ?? move.target ?? move.from) });
    await animate(events, state, run);
    if (run !== runRef.current) return;
    if (before.turn === 'white' && hooksRef.current.onPlayerMove?.(move, before, state)) {
      setPhase('over');
      return;
    }
    flow.current.continueTurn(state, run);
  };

  flow.current.continueTurn = (state: GameState, run: number) => {
    if (run !== runRef.current) return;
    if (state.status.kind !== 'ongoing') setPhase('over');
    else if (state.turn === 'black') void flow.current.aiTurn(state, run);
    else setPhase('player');
  };

  flow.current.aiTurn = async (state: GameState, run: number) => {
    setPhase('ai');
    const reply = hooksRef.current.reply;
    if (reply) {
      await new Promise((r) => setTimeout(r, speedRef.current === 'instant' ? 0 : AI_MIN_THINK_MS));
      if (run !== runRef.current) return;
      const move = reply(state);
      if (move) await flow.current.runMove(move, run);
      else setPhase('player');
      return;
    }
    const client = clientRef.current;
    if (!client) return;
    const started = Date.now();
    const { difficulty } = configRef.current;
    try {
      const result = await client.chooseMove(state, searchOptionsFor(state, difficulty));
      const elapsed = Date.now() - started;
      if (elapsed < AI_MIN_THINK_MS && speedRef.current !== 'instant') await new Promise((r) => setTimeout(r, AI_MIN_THINK_MS - elapsed));
      if (run !== runRef.current) return;
      setAiInfo(`AI: depth ${result.depth}, ${result.nodes} nodes, ${result.elapsedMs} ms${result.blundered ? ' (blundered)' : ''}`);
      // Never trust a move blindly: match it against this position's legal moves.
      const legal = legalMoves(state);
      const move = (result.move && legal.find((m) => sameMove(m, result.move!))) ?? legal[0];
      if (move) await flow.current.runMove(move, run);
    } catch (err) {
      if (run !== runRef.current) return;
      pushLog(`AI error: ${err instanceof Error ? err.message : String(err)}`, 'neutral');
      setPhase('player');
    }
  };

  /**
   * Fog Lantern: ask the AI what it would play if it were its turn now (full strength, no
   * blunders) and show that move until the next move is made.
   */
  const revealPlan = useCallback(async (): Promise<boolean> => {
    const client = clientRef.current;
    const s = gameRef.current;
    if (!client || s.status.kind !== 'ongoing') return false;
    const asEnemy: GameState = { ...s, turn: 'black', decree: null, turnStart: null, enPassant: null };
    const options = { ...searchOptionsFor(asEnemy, configRef.current.difficulty), blunderChance: 0 };
    try {
      const result = await client.chooseMove(asEnemy, options);
      if (!result.move) return false;
      setPlan({ from: result.move.from, to: result.move.to !== result.move.from ? result.move.to : (result.move.capture ?? result.move.from) });
      return true;
    } catch {
      return false;
    }
  }, []);

  const commit = useCallback((move: Move) => {
    void flow.current.runMove(move, runRef.current);
  }, []);

  /**
   * Adopt a state changed outside the board (a shop purchase or sale), animate its events, then
   * carry on: if the change passed the turn, the AI moves next.
   */
  const applyExternal = useCallback(
    (state: GameState, events: GameEvent[]) => {
      const run = runRef.current;
      gameRef.current = state;
      setGame(state);
      setSelected(null);
      setPending(null);
      hooksRef.current.onStateChange?.(state);
      void (async () => {
        await animate(events, state, run);
        flow.current.continueTurn(state, run);
      })();
    },
    [animate],
  );

  // A resumed battle may be over already, or waiting for the AI.
  useEffect(() => {
    const s = gameRef.current;
    if (s.status.kind !== 'ongoing') setPhase('over');
    else if (s.turn === 'black') void flow.current.aiTurn(s, runRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resolveCandidates = useCallback(
    (candidates: Move[]) => {
      if (candidates.length === 0) return;
      if (nextQuestion(candidates) === null) commit(candidates[0]!);
      else setPending(candidates);
    },
    [commit],
  );

  const selectedMoves = useMemo(() => (selected && phase === 'player' ? legalMoves(game, selected) : []), [game, selected, phase]);
  const grouped = useMemo(() => groupMoves(selectedMoves), [selectedMoves]);
  const question: Question | null = pending ? nextQuestion(pending) : null;

  const tap = useCallback(
    (sq: Square) => {
      if (phase === 'animating') {
        skip();
        return;
      }
      if (phase !== 'player') return;
      if (pending && question?.kind === 'square') {
        if (question.squares.includes(sq)) resolveCandidates(answer(pending, { kind: 'square', field: question.field, square: sq }));
        else setPending(null);
        return;
      }
      if (pending) {
        setPending(null);
        return;
      }
      const id = game.squares[sq];
      const piece = id ? game.pieces[id] : undefined;
      if (selected && grouped.destinations.has(sq)) {
        resolveCandidates(grouped.destinations.get(sq)!);
        return;
      }
      if (piece && piece.side === 'white' && game.turn === 'white') {
        if (piece.id !== selected) playSound('select');
        setSelected(piece.id === selected ? null : piece.id);
        return;
      }
      setSelected(null);
    },
    [phase, pending, question, game, selected, grouped, resolveCandidates, skip],
  );

  const respond = useCallback(
    (a: Answer) => {
      if (!pending) return;
      resolveCandidates(answer(pending, a));
    },
    [pending, resolveCandidates],
  );

  const triggerAction = useCallback(
    (abilityId: string) => {
      const moves = grouped.actions.get(abilityId);
      if (moves) resolveCandidates(moves);
    },
    [grouped, resolveCandidates],
  );

  const cancel = useCallback(() => {
    setPending(null);
    setSelected(null);
  }, []);

  const restart = useCallback((next: BattleSource) => {
    runRef.current++;
    skipRef.current = { skipping: false, wake: null };
    const state = next.state;
    setConfig({ act: next.act, boss: next.boss, difficulty: next.difficulty ?? difficultyFor(next.act, next.boss) });
    gameRef.current = state;
    setGame(state);
    const v = viewFromState(state);
    viewRef.current = v;
    setView(v);
    setPhase('player');
    setSelected(null);
    setPending(null);
    setEffects([]);
    setToasts([]);
    setLog([]);
    setLastMove(null);
    setShownGold(state.gold.white);
    setAiInfo('');
    setPlan(null);
    fogRef.current = next.fog ?? false;
    hooksRef.current.onStateChange?.(state);
    if (state.turn === 'black' && state.status.kind === 'ongoing') void flow.current.aiTurn(state, runRef.current);
  }, []);

  // Squares to highlight.
  const highlights = useMemo(() => {
    const dest = new Set<Square>();
    const capture = new Set<Square>();
    const ask = new Set<Square>();
    const viaAbility = new Set<Square>();
    if (question?.kind === 'square') for (const s of question.squares) ask.add(s);
    else if (!pending) {
      for (const [sq, moves] of grouped.destinations) {
        dest.add(sq);
        if (moves.some((m) => m.capture !== null)) capture.add(sq);
        if (moves.every((m) => m.ability !== undefined)) viaAbility.add(sq);
      }
    }
    const check = new Set<Square>();
    if (phase !== 'animating') {
      for (const side of ['white', 'black'] as const) if (isInCheck(game, side)) for (const k of kingsOf(game, side)) check.add(k.square);
    }
    // What each capture would pay, worked out by the engine (abilities, relics and modifiers included).
    const gold = !pending && capture.size > 0 ? captureGoldBySquare(game, grouped.destinations) : new Map<Square, number>();
    return { dest, capture, ask, check, viaAbility, gold };
  }, [question, pending, grouped, game, phase]);

  return {
    config,
    game,
    view,
    phase,
    selected,
    question,
    actions: grouped.actions,
    highlights,
    effects,
    toasts,
    log,
    lastMove,
    shownGold,
    aiInfo,
    tap,
    respond,
    triggerAction,
    applyExternal,
    plan,
    revealPlan,
    fog: fogRef.current,
    addToast,
    cancel,
    skip,
    restart,
  };
}
