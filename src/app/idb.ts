/**
 * Minimal IndexedDB key-value store for the offline save queue and the
 * read cache. Falls back to memory when IndexedDB is unavailable (private
 * browsing on some browsers), so the app still works, just without
 * surviving a closed tab while offline.
 */
const DB_NAME = "ba-recipes";
const STORE = "kv";

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = new Map<string, unknown>();

/**
 * Safari can leave an IndexedDB request unanswered (no success, no error),
 * which would leave a button waiting forever. Every request here gives up
 * after this long and the app carries on with its in-memory copy.
 */
export const IDB_TIMEOUT_MS = 3000;

function withTimeout<T>(work: Promise<T>, fallback: () => T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback()), IDB_TIMEOUT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback());
      },
    );
  });
}

function open(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  dbPromise = withTimeout(opening, () => null);
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return memory.get(key) as T | undefined;
  const reading = new Promise<T | undefined>((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(memory.get(key) as T | undefined);
    } catch {
      resolve(memory.get(key) as T | undefined);
    }
  });
  return withTimeout(reading, () => memory.get(key) as T | undefined);
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  const db = await open();
  if (!db) return;
  await withTimeout(
    new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    }),
    () => undefined,
  );
}

/** Removes every key that starts with `prefix` (one person's cached copies). */
export async function idbClearPrefix(prefix: string): Promise<void> {
  for (const key of [...memory.keys()])
    if (key.startsWith(prefix)) memory.delete(key);
  const db = await open();
  if (!db) return;
  await withTimeout(
    new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(IDBKeyRange.bound(prefix, `${prefix}￿`));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    }),
    () => undefined,
  );
}
