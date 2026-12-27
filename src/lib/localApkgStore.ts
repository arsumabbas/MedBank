/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Flashcard, FlashcardDeck } from '../types';

const DB_NAME = 'coursology_local_apkg_v1';
const DB_VERSION = 1;

const STORE_DECKS = 'decks';
const STORE_CARDS = 'cards';
const STORE_MEDIA = 'media';
const STORE_PROGRESS = 'progress';

export const LOCAL_APKG_MEDIA_PREFIX = 'idb-apkg://';

export interface StoredLocalApkgMediaRecord {
  key: string; // `${importId}::${safeName}`
  importId: string;
  safeName: string;
  mimeType: string;
  size: number;
  blob: Blob;
}

export interface StoredLocalApkgProgressRecord {
  key: string; // `${scope}::${cardId}`
  scope: string;
  deckId: string;
  cardId: string;
  patch: Partial<Flashcard>;
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local device storage (IndexedDB) is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DECKS)) {
        db.createObjectStore(STORE_DECKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CARDS)) {
        const cardsStore = db.createObjectStore(STORE_CARDS, { keyPath: 'id' });
        cardsStore.createIndex('by_deckId', 'deckId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'key' });
        mediaStore.createIndex('by_importId', 'importId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        const progressStore = db.createObjectStore(STORE_PROGRESS, { keyPath: 'key' });
        progressStore.createIndex('by_scope', 'scope', { unique: false });
        progressStore.createIndex('by_deckId', 'deckId', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Could not open local flashcard storage.'));
    };
  });
  return dbPromise;
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
  });
}

export async function requestPersistentLocalStorage(): Promise<boolean> {
  try {
    if (navigator?.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function getLocalStorageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number;
} | null> {
  try {
    if (navigator?.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: typeof est.usage === 'number' ? est.usage : 0,
        quotaBytes: typeof est.quota === 'number' ? est.quota : 0,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildLocalApkgMediaUri(importId: string, safeName: string): string {
  return `${LOCAL_APKG_MEDIA_PREFIX}${encodeURIComponent(importId)}/${encodeURIComponent(safeName)}`;
}

export function parseLocalApkgMediaUri(
  uri: string
): { importId: string; safeName: string; key: string } | null {
  if (!uri || !uri.startsWith(LOCAL_APKG_MEDIA_PREFIX)) return null;
  const rest = uri.slice(LOCAL_APKG_MEDIA_PREFIX.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) return null;
  try {
    const importId = decodeURIComponent(rest.slice(0, slashIdx));
    const safeName = decodeURIComponent(rest.slice(slashIdx + 1));
    if (!importId || !safeName) return null;
    return { importId, safeName, key: `${importId}::${safeName}` };
  } catch {
    return null;
  }
}

export async function listLocalApkgDecks(): Promise<FlashcardDeck[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_DECKS, 'readonly');
  const rows = await reqPromise<FlashcardDeck[]>(tx.objectStore(STORE_DECKS).getAll());
  return (rows || []).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

export async function saveLocalApkgDecks(decks: FlashcardDeck[]): Promise<void> {
  if (decks.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(STORE_DECKS, 'readwrite');
  const store = tx.objectStore(STORE_DECKS);
  for (const d of decks) {
    store.put({
      ...d,
      isImportedApkg: true,
      storageLocation: 'local',
    });
  }
  await waitTx(tx);
}

export async function updateLocalApkgDeck(
  deckId: string,
  patch: Partial<FlashcardDeck>
): Promise<FlashcardDeck | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_DECKS, 'readwrite');
  const store = tx.objectStore(STORE_DECKS);
  const existing = await reqPromise<FlashcardDeck | undefined>(store.get(deckId));
  if (!existing) {
    await waitTx(tx);
    return null;
  }
  const updated: FlashcardDeck = {
    ...existing,
    ...patch,
    id: existing.id,
    isImportedApkg: true,
    storageLocation: 'local',
  };
  store.put(updated);
  await waitTx(tx);
  return updated;
}

export async function saveLocalApkgCardsBatch(cards: Flashcard[]): Promise<void> {
  if (cards.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(STORE_CARDS, 'readwrite');
  const store = tx.objectStore(STORE_CARDS);
  for (const card of cards) {
    store.put(card);
  }
  await waitTx(tx);
}

export async function saveLocalApkgMediaBlob(record: StoredLocalApkgMediaRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_MEDIA, 'readwrite');
  tx.objectStore(STORE_MEDIA).put(record);
  await waitTx(tx);
}

export async function getLocalApkgMediaBlob(
  importId: string,
  safeName: string
): Promise<Blob | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_MEDIA, 'readonly');
  const rec = await reqPromise<StoredLocalApkgMediaRecord | undefined>(
    tx.objectStore(STORE_MEDIA).get(`${importId}::${safeName}`)
  );
  return rec?.blob || null;
}

export async function getLocalApkgCardsForDeck(deckId: string): Promise<Flashcard[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_CARDS, 'readonly');
  const idx = tx.objectStore(STORE_CARDS).index('by_deckId');
  const rows = await reqPromise<Flashcard[]>(idx.getAll(deckId));
  return rows || [];
}

export async function getLocalApkgProgressMap(
  scope: string
): Promise<Record<string, Partial<Flashcard>>> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROGRESS, 'readonly');
  const idx = tx.objectStore(STORE_PROGRESS).index('by_scope');
  const rows = await reqPromise<StoredLocalApkgProgressRecord[]>(idx.getAll(scope));
  const map: Record<string, Partial<Flashcard>> = {};
  for (const r of rows || []) {
    map[r.cardId] = r.patch;
  }
  return map;
}

export async function saveLocalApkgProgress(
  scope: string,
  deckId: string,
  cardId: string,
  patch: Partial<Flashcard>
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROGRESS, 'readwrite');
  const record: StoredLocalApkgProgressRecord = {
    key: `${scope}::${cardId}`,
    scope,
    deckId,
    cardId,
    patch,
    updatedAt: new Date().toISOString(),
  };
  tx.objectStore(STORE_PROGRESS).put(record);
  await waitTx(tx);
}

export async function saveLocalApkgProgressBulk(
  scope: string,
  entries: Array<{ deckId: string; cardId: string; patch: Partial<Flashcard> }>
): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(STORE_PROGRESS, 'readwrite');
  const store = tx.objectStore(STORE_PROGRESS);
  const now = new Date().toISOString();
  for (const e of entries) {
    store.put({
      key: `${scope}::${e.cardId}`,
      scope,
      deckId: e.deckId,
      cardId: e.cardId,
      patch: e.patch,
      updatedAt: now,
    } satisfies StoredLocalApkgProgressRecord);
  }
  await waitTx(tx);
}

async function deleteByIndexCursor(
  store: IDBObjectStore,
  indexName: string,
  value: IDBValidKey
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = store.index(indexName).openKeyCursor(IDBKeyRange.only(value));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => reject(req.error || new Error('Failed deleting indexed entries.'));
  });
}

export async function deleteLocalApkgDeck(deckId: string): Promise<boolean> {
  const db = await openDb();
  const readTx = db.transaction(STORE_DECKS, 'readonly');
  const existing = await reqPromise<FlashcardDeck | undefined>(
    readTx.objectStore(STORE_DECKS).get(deckId)
  );
  if (!existing) return false;

  const allDecks = await listLocalApkgDecks();
  const remaining = allDecks.filter((d) => d.id !== deckId);

  // Delete deck + cards + progress in a single active transaction turn
  const delTx = db.transaction([STORE_DECKS, STORE_CARDS, STORE_PROGRESS], 'readwrite');
  delTx.objectStore(STORE_DECKS).delete(deckId);
  await Promise.all([
    deleteByIndexCursor(delTx.objectStore(STORE_CARDS), 'by_deckId', deckId),
    deleteByIndexCursor(delTx.objectStore(STORE_PROGRESS), 'by_deckId', deckId),
  ]);
  await waitTx(delTx);

  // Revoke any cached object URLs for this import if no remaining deck references it
  if (existing.importId && !remaining.some((d) => d.importId === existing.importId)) {
    const mediaTx = db.transaction(STORE_MEDIA, 'readwrite');
    await deleteByIndexCursor(mediaTx.objectStore(STORE_MEDIA), 'by_importId', existing.importId);
    await waitTx(mediaTx);
    evictObjectUrlsForImport(existing.importId);
  }

  return true;
}

export async function cleanupLocalApkgImport(importId: string, deckIds: string[]): Promise<void> {
  if (!importId && deckIds.length === 0) return;
  const db = await openDb();
  const tx = db.transaction([STORE_DECKS, STORE_CARDS, STORE_MEDIA], 'readwrite');
  const decksStore = tx.objectStore(STORE_DECKS);
  const cardsStore = tx.objectStore(STORE_CARDS);
  const mediaStore = tx.objectStore(STORE_MEDIA);
  const ops: Promise<void>[] = [];
  for (const id of deckIds) {
    decksStore.delete(id);
    ops.push(deleteByIndexCursor(cardsStore, 'by_deckId', id));
  }
  if (importId) {
    ops.push(deleteByIndexCursor(mediaStore, 'by_importId', importId));
    evictObjectUrlsForImport(importId);
  }
  await Promise.all(ops);
  await waitTx(tx);
}

// Bounded LRU cache for object URLs so studying media-rich decks stays snappy & low-RAM
const MAX_CACHED_OBJECT_URLS = 250;
const objectUrlCache = new Map<string, string>();
const inflightMediaLoads = new Map<string, Promise<string | null>>();

export function evictObjectUrlsForImport(importId: string): void {
  const prefix = `${importId}::`;
  for (const [key, url] of objectUrlCache.entries()) {
    if (key.startsWith(prefix)) {
      URL.revokeObjectURL(url);
      objectUrlCache.delete(key);
    }
  }
}

export async function resolveLocalApkgMediaUrl(uri: string): Promise<string | null> {
  const parsed = parseLocalApkgMediaUri(uri);
  if (!parsed) return uri || null;

  const cached = objectUrlCache.get(parsed.key);
  if (cached) {
    // Refresh LRU order
    objectUrlCache.delete(parsed.key);
    objectUrlCache.set(parsed.key, cached);
    return cached;
  }

  const inflight = inflightMediaLoads.get(parsed.key);
  if (inflight) return inflight;

  const loadPromise = (async () => {
    try {
      const blob = await getLocalApkgMediaBlob(parsed.importId, parsed.safeName);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      objectUrlCache.set(parsed.key, url);
      if (objectUrlCache.size > MAX_CACHED_OBJECT_URLS) {
        const oldestKey = objectUrlCache.keys().next().value;
        if (oldestKey) {
          const oldestUrl = objectUrlCache.get(oldestKey);
          if (oldestUrl) URL.revokeObjectURL(oldestUrl);
          objectUrlCache.delete(oldestKey);
        }
      }
      return url;
    } catch {
      return null;
    } finally {
      inflightMediaLoads.delete(parsed.key);
    }
  })();

  inflightMediaLoads.set(parsed.key, loadPromise);
  return loadPromise;
}
