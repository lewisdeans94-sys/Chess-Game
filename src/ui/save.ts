import { isRunState, type RunState } from '../run/run';

/**
 * Auto-save for the current run: IndexedDB when available, localStorage as a fallback, and a
 * silent no-op if neither works (private browsing, blocked storage). The run is plain JSON, so
 * saving after every move and purchase is cheap and resuming is exact.
 */

const DB_NAME = 'roguelike-chess';
const STORE = 'saves';
const KEY = 'run';
const LS_KEY = 'roguelike-chess:run';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idb<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = op(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

// Writes are chained so a slow save can't overwrite a newer one.
let chain: Promise<unknown> = Promise.resolve();

export function saveRun(run: RunState): Promise<void> {
  const json = JSON.stringify(run);
  chain = chain.then(async () => {
    const ok = await idb('readwrite', (s) => s.put(json, KEY));
    if (ok === undefined) {
      try {
        localStorage.setItem(LS_KEY, json);
      } catch {
        // No storage available: the run lasts for this session only.
      }
    }
  });
  return chain.then(() => undefined);
}

export async function loadRun(): Promise<RunState | null> {
  await chain;
  let raw = await idb<string>('readonly', (s) => s.get(KEY) as IDBRequest<string>);
  if (raw === undefined) {
    try {
      raw = localStorage.getItem(LS_KEY) ?? undefined;
    } catch {
      raw = undefined;
    }
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRunState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearRun(): Promise<void> {
  chain = chain.then(async () => {
    await idb('readwrite', (s) => s.delete(KEY));
    try {
      localStorage.removeItem(LS_KEY);
    } catch {
      // ignore
    }
  });
  return chain.then(() => undefined);
}
