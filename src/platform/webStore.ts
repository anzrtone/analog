// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
/**
 * The web build's own small database, apart from the app's Dexie database: the automatic backups, the sync folder
 * handles, and the notification taps the service worker queued while the page slept. The service worker (pwa/sw.js)
 * opens the same database, so the name, version and stores must stay the same in both files.
 */

export const WEB_DB = 'analog-web';
export const WEB_DB_VERSION = 1;
export const STORES = ['backups', 'kv', 'actions'] as const;
export type StoreName = (typeof STORES)[number];

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(WEB_DB, WEB_DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab (or a newer service worker) upgrading: let go so it isn't blocked.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error ?? new Error('IndexedDB unavailable'));
    };
  });
  return opening;
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function tx<T>(store: StoreName, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  const t = db.transaction(store, mode);
  const result = await done(run(t.objectStore(store)));
  await new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('aborted'));
  });
  return result;
}

export const webStore = {
  get: <T>(store: StoreName, key: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  put: (store: StoreName, key: string, value: unknown) => tx(store, 'readwrite', (s) => s.put(value, key)).then(() => undefined),
  delete: (store: StoreName, key: string) => tx(store, 'readwrite', (s) => s.delete(key)).then(() => undefined),
  keys: (store: StoreName) => tx(store, 'readonly', (s) => s.getAllKeys()).then((k) => k.map(String)),
  /** Every entry, then the store emptied, in one transaction (nothing is read twice or lost in between). */
  async takeAll<T>(store: StoreName): Promise<{ key: string; value: T }[]> {
    const db = await open();
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    const [keys, values] = await Promise.all([done(s.getAllKeys()), done(s.getAll())]);
    s.clear();
    await new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    return keys.map((k, i) => ({ key: String(k), value: values[i] as T }));
  },
};
