import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAiClient, searchOptionsFor, type AiClient } from '../../ai';
import { difficultyFor, RARITIES, type Act } from '../../content';
import { getAbility, isInCheck, kingsOf, legalMoves, makeMove, type GameEvent, type GameState, type Move, type PieceId, type Square } from '../../engine';
import { answer, groupMoves, nextQuestion, type Answer, type Question } from './choices';
import { describeEvent } from './describe';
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
}

export interface BattleHooks {
  /** Called with every new authoritative state (after each move or outside change), e.g. to auto-save. */
  onStateChange?(state: GameState): void;
}

export type Phase = 'player' | 'animating' | 'ai' | 'over';

export interface Effect {
  id: number;
  kind: 'float' | 'ring' | 'burst' | 'flash';
  square: Square | null;
  text?: string;
  color: string;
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
  const [config, setConfig] = useState({ act: initial.act, boss: initial.boss });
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
          addEffect({ kind: 'ring', square: e.square >= 0 ? e.square : squareOf(e.pieceId), color, text: def.name });
          addToast(def.name, color);
          break;
        }
        case 'goldEarned':
          if (e.side === 'white') addEffect({ kind: 'float', square: e.square, text: `+${e.amount}g`, color: 'var(--gold)' });
          break;
        case 'goldLost':
          if (e.side === 'white') addEffect({ kind: 'float', square: e.square, text: `−${e.amount}g`, color: 'var(--danger)' });
          break;
        case 'captured':
          addEffect({ kind: 'burst', square: e.square, color: 'var(--capture)' });
          break;
        case 'pieceDestroyed':
          addEffect({ kind: 'burst', square: e.square, color: 'var(--destroy)' });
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
        const line = describeEvent(e, v, final);
        if (line) {
          const p = 'pieceId' in e ? v[e.pieceId] : undefined;
          pushLog(line, 'side' in e ? e.side : (p?.side ?? 'neutral'));
        }
        if (e.type === 'goldEarned' && e.side === 'white') setShownGold((g) => g + e.amount);
        if (e.type === 'goldLost' && e.side === 'white') setShownGold((g) => g - e.amount);
        if (!skipRef.current.skipping && speedRef.current !== 'instant') effectsFor(e, v);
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
    setSelected(null);
    setPending(null);
    setLastMove({ from: move.from, to: move.to !== move.from ? move.to : (move.capture ?? move.target ?? move.from) });
    await animate(events, state, run);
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
    const client = clientRef.current;
    if (!client) return;
    const started = Date.now();
    const { act, boss } = configRef.current;
    try {
      const result = await client.chooseMove(state, searchOptionsFor(state, difficultyFor(act, boss)));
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
    setConfig({ act: next.act, boss: next.boss });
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
    return { dest, capture, ask, check, viaAbility };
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
    addToast,
    cancel,
    skip,
    restart,
  };
}
