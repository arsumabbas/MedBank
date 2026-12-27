/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LocalSQLiteQBank } from '../types.ts';

const DB_NAME = 'coursology_sqlite_vault';
const DB_VERSION = 2;
const STORE_META = 'qbanks_meta';
const STORE_BYTES = 'qbanks_sqlite';
const ACTIVE_QBANK_KEY_PREFIX = 'coursology_active_qbank_slug';

let currentVaultScope = 'guest';

export function getVaultScope(userId?: string | null): string {
  const trimmed = typeof userId === 'string' ? userId.trim() : '';
  return trimmed ? `user:${trimmed}` : 'guest';
}

export function setVaultScope(userId?: string | null): string {
  currentVaultScope = getVaultScope(userId);
  return currentVaultScope;
}

export function getCurrentVaultScope(): string {
  return currentVaultScope;
}

function scopedKey(slug: string, scope = currentVaultScope): string {
  return `${scope}::${slug}`;
}

interface ScopedMetaRecord extends LocalSQLiteQBank {
  recordKey: string;
  scope: string;
}

function openVaultDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (db.objectStoreNames.contains(STORE_META)) {
        db.deleteObjectStore(STORE_META);
      }
      if (db.objectStoreNames.contains(STORE_BYTES)) {
        db.deleteObjectStore(STORE_BYTES);
      }
      const metaStore = db.createObjectStore(STORE_META, { keyPath: 'recordKey' });
      metaStore.createIndex('scope', 'scope', { unique: false });
      db.createObjectStore(STORE_BYTES, { keyPath: 'recordKey' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveLocalQBank(
  meta: LocalSQLiteQBank,
  bytes: Uint8Array,
  scope = currentVaultScope
): Promise<void> {
  const db = await openVaultDB();
  const recordKey = scopedKey(meta.slug, scope);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_BYTES], 'readwrite');
    tx.objectStore(STORE_META).put({
      ...meta,
      recordKey,
      scope,
    } satisfies ScopedMetaRecord);
    tx.objectStore(STORE_BYTES).put({ recordKey, scope, slug: meta.slug, bytes });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function listLocalQBanks(
  scope = currentVaultScope
): Promise<LocalSQLiteQBank[]> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const store = tx.objectStore(STORE_META);
    const index = store.index('scope');
    const req = index.getAll(scope);
    req.onsuccess = () => {
      db.close();
      const rows = (req.result as ScopedMetaRecord[]) || [];
      resolve(
        rows.map(({ recordKey: _rk, scope: _sc, ...rest }) => rest)
      );
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function loadLocalQBankBytes(
  slug: string,
  scope = currentVaultScope
): Promise<Uint8Array | null> {
  const db = await openVaultDB();
  const recordKey = scopedKey(slug, scope);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BYTES, 'readonly');
    const req = tx.objectStore(STORE_BYTES).get(recordKey);
    req.onsuccess = () => {
      db.close();
      const record = req.result as { recordKey: string; bytes: Uint8Array } | undefined;
      resolve(record ? record.bytes : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function deleteLocalQBank(
  slug: string,
  scope = currentVaultScope
): Promise<void> {
  const db = await openVaultDB();
  const recordKey = scopedKey(slug, scope);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_BYTES], 'readwrite');
    tx.objectStore(STORE_META).delete(recordKey);
    tx.objectStore(STORE_BYTES).delete(recordKey);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function getActiveQBankSlug(scope = currentVaultScope): string | null {
  try {
    return localStorage.getItem(`${ACTIVE_QBANK_KEY_PREFIX}:${scope}`);
  } catch {
    return null;
  }
}

export function setActiveQBankSlug(
  slug: string | null,
  scope = currentVaultScope
): void {
  try {
    const key = `${ACTIVE_QBANK_KEY_PREFIX}:${scope}`;
    if (slug) {
      localStorage.setItem(key, slug);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export async function estimateVaultStorage(): Promise<{
  usageBytes: number | null;
  quotaBytes: number | null;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: typeof est.usage === 'number' ? est.usage : null,
        quotaBytes: typeof est.quota === 'number' ? est.quota : null,
      };
    }
  } catch {
    // ignore
  }
  return { usageBytes: null, quotaBytes: null };
}
