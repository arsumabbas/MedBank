/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { Flashcard, FlashcardDeck } from '../src/types.ts';
import type { ParsedApkgResult } from './apkgParser.ts';

const APKG_ROOT_DIR = path.resolve(process.cwd(), 'data', 'apkg-store');
const INDEX_FILE = path.join(APKG_ROOT_DIR, 'index.json');
const DECKS_DIR = path.join(APKG_ROOT_DIR, 'decks');
const MEDIA_DIR = path.join(APKG_ROOT_DIR, 'media');

const SAFE_DECK_ID_RE = /^[a-zA-Z0-9_-]{3,160}$/;
const SAFE_IMPORT_ID_RE = /^apkg_[a-z0-9_]{6,64}$/;
const SAFE_MEDIA_FILE_RE = /^(img|aud)_\d+_[a-f0-9]{12}\.(png|jpg|jpeg|gif|webp|mp3|wav|ogg|m4a|aac)$/;

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

export interface StoredApkgDeckSummary extends FlashcardDeck {
  isImportedApkg: true;
  sourceFileName: string;
  importId: string;
  importedBy: string;
  cardCount: number;
  mediaCount: number;
}

export interface StoredApkgDeckFile {
  deck: StoredApkgDeckSummary;
  cards: Flashcard[];
}

async function ensureDirs(): Promise<void> {
  await fs.mkdir(DECKS_DIR, { recursive: true });
  await fs.mkdir(MEDIA_DIR, { recursive: true });
}

export async function listStoredApkgDecks(): Promise<StoredApkgDeckSummary[]> {
  try {
    const raw = await fs.readFile(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (d): d is StoredApkgDeckSummary =>
          Boolean(d && typeof d.id === 'string' && SAFE_DECK_ID_RE.test(d.id))
      );
    }
  } catch {
    // No imported decks yet
  }
  return [];
}

async function writeIndex(decks: StoredApkgDeckSummary[]): Promise<void> {
  await ensureDirs();
  const tmpPath = `${INDEX_FILE}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(decks, null, 2), 'utf8');
  await fs.rename(tmpPath, INDEX_FILE);
}

export async function saveParsedApkgResult(
  result: ParsedApkgResult
): Promise<StoredApkgDeckSummary[]> {
  await ensureDirs();

  // Persist referenced media safely under MEDIA_DIR/<importId>/
  if (result.media.length > 0) {
    const importMediaDir = path.join(MEDIA_DIR, result.importId);
    await fs.mkdir(importMediaDir, { recursive: true });
    for (const file of result.media) {
      if (!SAFE_MEDIA_FILE_RE.test(file.safeName)) continue;
      const target = path.join(importMediaDir, file.safeName);
      await fs.writeFile(target, file.data);
    }
  }

  const savedSummaries: StoredApkgDeckSummary[] = [];
  for (const bundle of result.decks) {
    const deckId = bundle.deck.id;
    if (!SAFE_DECK_ID_RE.test(deckId)) continue;
    const summary: StoredApkgDeckSummary = {
      ...bundle.deck,
      isImportedApkg: true,
      sourceFileName: bundle.deck.sourceFileName,
      importId: bundle.deck.importId,
      importedBy: bundle.deck.importedBy,
      cardCount: bundle.cards.length,
      mediaCount: bundle.deck.mediaCount,
    };
    const filePayload: StoredApkgDeckFile = {
      deck: summary,
      cards: bundle.cards,
    };
    const deckPath = path.join(DECKS_DIR, `${deckId}.json`);
    const tmpDeck = `${deckPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmpDeck, JSON.stringify(filePayload), 'utf8');
    await fs.rename(tmpDeck, deckPath);
    savedSummaries.push(summary);
  }

  const existing = await listStoredApkgDecks();
  const existingById = new Set(savedSummaries.map((s) => s.id));
  const merged = [...savedSummaries, ...existing.filter((d) => !existingById.has(d.id))];
  await writeIndex(merged);

  return savedSummaries;
}

export async function getStoredApkgDeck(deckId: string): Promise<StoredApkgDeckFile | null> {
  if (!SAFE_DECK_ID_RE.test(deckId)) return null;
  try {
    const raw = await fs.readFile(path.join(DECKS_DIR, `${deckId}.json`), 'utf8');
    const parsed = JSON.parse(raw) as StoredApkgDeckFile;
    if (parsed && parsed.deck && Array.isArray(parsed.cards)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export async function deleteStoredApkgDeck(deckId: string): Promise<boolean> {
  if (!SAFE_DECK_ID_RE.test(deckId)) return false;
  const existing = await listStoredApkgDecks();
  const target = existing.find((d) => d.id === deckId);
  if (!target) return false;

  const remaining = existing.filter((d) => d.id !== deckId);
  await writeIndex(remaining);

  try {
    await fs.unlink(path.join(DECKS_DIR, `${deckId}.json`));
  } catch {
    // ignore if missing
  }

  // Clean up media folder if no other deck references the same importId
  if (
    SAFE_IMPORT_ID_RE.test(target.importId) &&
    !remaining.some((d) => d.importId === target.importId)
  ) {
    try {
      await fs.rm(path.join(MEDIA_DIR, target.importId), { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  return true;
}

export async function resolveStoredApkgMedia(
  importId: string,
  filename: string
): Promise<{ filePath: string; mimeType: string } | null> {
  if (!SAFE_IMPORT_ID_RE.test(importId) || !SAFE_MEDIA_FILE_RE.test(filename)) {
    return null;
  }
  const resolved = path.resolve(MEDIA_DIR, importId, filename);
  const expectedParent = path.resolve(MEDIA_DIR, importId);
  if (!resolved.startsWith(`${expectedParent}${path.sep}`)) {
    return null;
  }
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) return null;
    const ext = path.extname(filename).toLowerCase();
    return {
      filePath: resolved,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
    };
  } catch {
    return null;
  }
}
