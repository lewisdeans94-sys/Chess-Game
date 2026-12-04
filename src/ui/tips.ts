import { useSyncExternalStore } from 'react';

/**
 * First-time tips: each is shown once, the first time its situation comes up, until dismissed.
 * Which have been seen is kept in localStorage (silently session-only if storage is unavailable).
 * "tutorial" marks the How to play lessons as done.
 */
export type TipId = 'tutorial' | 'map' | 'battle' | 'terrain' | 'elite' | 'boss' | 'merchant' | 'camp' | 'mystery' | 'treasure' | 'puzzle' | 'freeAbility';

export const TIPS: Record<Exclude<TipId, 'tutorial'>, { title: string; text: string }> = {
  map: {
    title: 'The map',
    text: 'Choose your path one stop at a time. Battles pay gold and rewards; elites are tougher but richer. Tap a stop to see what it is, then Travel.',
  },
  battle: {
    title: 'Your first battle',
    text: 'Checkmate the enemy king to win. Gold tags show what a capture pays, red corners mark your pieces in danger. Buying in the shop uses your turn.',
  },
  terrain: {
    title: 'Special squares',
    text: 'A piece that stops on a red hazard square is destroyed. Dark squares are blocked. Hold any square to read about it.',
  },
  elite: { title: 'Elite battle', text: 'More enemy pieces and an extra modifier. Win for bonus gold and a choice of relics.' },
  boss: { title: 'Boss battle', text: "The boss has a special power: read it in the panel (Pieces on phones). Beat it to reach the next act." },
  merchant: { title: 'Merchant', text: 'Shopping here never costs a turn. Buy abilities, a recruit or a relic, then leave when you are done.' },
  camp: { title: 'Camp', text: 'Pick one way to strengthen your army, or move on.' },
  mystery: { title: 'Mystery', text: 'Something happens here. Read each choice: some cost gold or pieces, some are a gamble.' },
  treasure: { title: 'Treasure', text: 'Free loot: take one.' },
  puzzle: { title: 'Puzzle', text: 'Solve it within 3 tries for gold and a reward. The enemy always defends as well as it can.' },
  freeAbility: { title: 'Free ability', text: 'Pick an ability, then choose which of your pieces learns it.' },
};

const KEY = 'roguelike-chess:tips-seen';

function load(): ReadonlySet<TipId> {
  try {
    const raw = localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? (list.filter((x) => typeof x === 'string') as TipId[]) : []);
  } catch {
    return new Set();
  }
}

let seen: ReadonlySet<TipId> = load();
const listeners = new Set<() => void>();

function update(next: ReadonlySet<TipId>): void {
  seen = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    // Session-only without storage.
  }
  for (const l of listeners) l();
}

export function markSeen(id: TipId): void {
  if (!seen.has(id)) update(new Set([...seen, id]));
}

/** Show every tip again (keeps the tutorial marked as done). */
export function resetTips(): void {
  update(new Set(seen.has('tutorial') ? (['tutorial'] as TipId[]) : []));
}

/** The set of seen tips, re-rendering when it changes. */
export function useSeenTips(): ReadonlySet<TipId> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => seen,
  );
}
