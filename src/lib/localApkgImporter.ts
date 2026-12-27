/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Flashcard, FlashcardDeck, FlashcardType } from '../types';
import { getSqlJs } from './sqliteEngine';
import { StreamingZipReader } from './streamingZipReader';
import {
  buildLocalApkgMediaUri,
  cleanupLocalApkgImport,
  requestPersistentLocalStorage,
  saveLocalApkgCardsBatch,
  saveLocalApkgDecks,
  saveLocalApkgMediaBlob,
} from './localApkgStore';

export interface LocalApkgImportProgress {
  phase: 'opening' | 'database' | 'cards' | 'media' | 'done';
  label: string;
  percent: number;
  cardsImported: number;
  totalCards: number;
  mediaSaved: number;
  totalMedia: number;
  mediaBytesSaved: number;
}

export interface LocalApkgImportSummary {
  importId: string;
  fileName: string;
  fileSizeBytes: number;
  deckCount: number;
  totalCards: number;
  totalNotes: number;
  mediaCount: number;
  mediaBytesSaved: number;
  decks: FlashcardDeck[];
  warnings: string[];
  persistentStorageGranted: boolean;
}

interface AnkiDeckMeta {
  id: string;
  name: string;
}

interface AnkiModelMeta {
  id: string;
  name: string;
  type: number; // 0 = standard, 1 = cloze
  fields: string[];
}

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  webm: 'audio/webm',
  flac: 'audio/flac',
};

const CARD_BATCH_SIZE = 500;

function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'anki-deck';
}

function fastHashHex(input: string): string {
  // Deterministic 48-bit FNV-1a hex hash (no Node crypto dependency in browser)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(4, '0').slice(0, 4);
  return `${part1}${part2}`;
}

function sanitizeSafeMediaMeta(
  originalName: string,
  index: number
): { safeName: string; mimeType: string; kind: 'image' | 'audio' } | null {
  const base = originalName.replace(/^.*[\\/]/, '').trim();
  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(base);
  if (!extMatch) return null;
  const ext = extMatch[1].toLowerCase();

  const imgMime = IMAGE_EXT_MIME[ext];
  if (imgMime) {
    return {
      safeName: `img_${index}_${fastHashHex(originalName)}.${ext}`,
      mimeType: imgMime,
      kind: 'image',
    };
  }

  const audioMime = AUDIO_EXT_MIME[ext];
  if (audioMime) {
    return {
      safeName: `aud_${index}_${fastHashHex(originalName)}.${ext}`,
      mimeType: audioMime,
      kind: 'audio',
    };
  }

  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    });
}

interface MediaLookupEntry {
  zipKey: string;
  safeName: string;
  mimeType: string;
  kind: 'image' | 'audio';
  uri: string;
}

function convertHtmlToRichMarkdown(
  rawHtml: string,
  mediaByName: Map<string, MediaLookupEntry>,
  referencedMedia: Map<string, MediaLookupEntry>
): {
  text: string;
  imageUrl?: string;
  audioUrl?: string;
  audioLabel?: string;
} {
  if (!rawHtml) return { text: '' };

  let s = rawHtml;
  let imageUrl: string | undefined;
  let audioUrl: string | undefined;
  let audioLabel: string | undefined;

  // Strip unsafe / non-content tags completely
  s = s.replace(/<(script|style|iframe|object|embed|noscript|svg)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  // Extract [sound:filename] references
  s = s.replace(/\[sound:([^\]]+)\]/gi, (_m, rawName: string) => {
    const clean = rawName.trim();
    const mapped = mediaByName.get(clean) || mediaByName.get(clean.toLowerCase());
    if (mapped && mapped.kind === 'audio' && !audioUrl) {
      audioUrl = mapped.uri;
      audioLabel = clean.replace(/\.[^.]+$/, '');
      referencedMedia.set(mapped.safeName, mapped);
    }
    return '';
  });

  // Extract <img src="..."> references
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag);
    const rawSrc = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
    if (!rawSrc) return '';
    const decoded = decodeHtmlEntities(rawSrc);
    const mapped = mediaByName.get(decoded) || mediaByName.get(decoded.toLowerCase());
    if (mapped && mapped.kind === 'image' && !imageUrl) {
      imageUrl = mapped.uri;
      referencedMedia.set(mapped.safeName, mapped);
    } else if (/^https:\/\//i.test(decoded) && !imageUrl) {
      imageUrl = decoded;
    }
    return '';
  });

  // Convert formatting & structural tags to RichFlashcardContent markdown
  s = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, (_m, inner: string) => `\n### ${inner}\n`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
      const cleaned = inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
      return cleaned ? `\n> ${cleaned.replace(/\n+/g, '\n> ')}\n` : '';
    })
    .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) =>
      inner.trim() ? `**${inner.trim()}**` : inner
    )
    .replace(/<(em|i)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) =>
      inner.trim() ? `*${inner.trim()}*` : inner
    )
    .replace(/<u(?:\s[^>]*)?>([\s\S]*?)<\/u>/gi, (_m, inner: string) =>
      inner.trim() ? `__${inner.trim()}__` : inner
    )
    .replace(/<(s|del|strike)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) =>
      inner.trim() ? `~~${inner.trim()}~~` : inner
    )
    .replace(/<mark(?:\s[^>]*)?>([\s\S]*?)<\/mark>/gi, (_m, inner: string) =>
      inner.trim() ? `==${inner.trim()}==` : inner
    )
    .replace(/<code(?:\s[^>]*)?>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return plain ? `\`${plain}\`` : '';
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${inner.trim()}`)
    .replace(/<\/(p|div|tr|ul|ol|table|section|article)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' · ')
    .replace(/<[^>]+>/g, '');

  s = decodeHtmlEntities(s);

  const normalized = s
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\*\*(\s*)\*\*$/gm, '')
    .trim();

  return { text: normalized, imageUrl, audioUrl, audioLabel };
}

function hasClozeMarkup(text: string): boolean {
  return /\{\{c\d+::[^}]+?\}\}/.test(text);
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function verifySqliteMagicBytes(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 16) return false;
  const expected = 'SQLite format 3\0';
  for (let i = 0; i < expected.length; i++) {
    if (buffer[i] !== expected.charCodeAt(i)) return false;
  }
  return true;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('Import canceled by owner.');
    err.name = 'AbortError';
    throw err;
  }
}

/**
 * Streams an `.apkg` file of ANY size (including 5–6 GB+ AnKing packages) directly
 * from the owner's selected `File` into local IndexedDB storage on the device.
 *
 * - No file size limit
 * - No card count limit
 * - No media size limit
 * - Only referenced media files are extracted and stored as raw Blobs (one at a time)
 * - Supports cancellation with automatic cleanup
 */
export async function importApkgFileLocally(
  file: File,
  options: {
    importedBy: string;
    customDeckName?: string;
    signal?: AbortSignal;
    onProgress?: (progress: LocalApkgImportProgress) => void;
  }
): Promise<LocalApkgImportSummary> {
  const warnings: string[] = [];
  const importId = `apkg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanFileName =
    (file.name || 'imported-deck.apkg').replace(/^.*[\\/]/, '').slice(0, 140) ||
    'imported-deck.apkg';
  const createdDeckIds: string[] = [];

  const report = (p: LocalApkgImportProgress) => {
    options.onProgress?.(p);
  };

  try {
    throwIfAborted(options.signal);
    const persistentStorageGranted = await requestPersistentLocalStorage();

    report({
      phase: 'opening',
      label: `Reading package index (${(file.size / (1024 * 1024)).toFixed(1)} MB)...`,
      percent: 4,
      cardsImported: 0,
      totalCards: 0,
      mediaSaved: 0,
      totalMedia: 0,
      mediaBytesSaved: 0,
    });

    const zip = new StreamingZipReader(file);
    await zip.open();
    throwIfAborted(options.signal);

    const hasAnki21b = zip.hasEntry('collection.anki21b');
    const dbEntry = zip.getEntry('collection.anki21') || zip.getEntry('collection.anki2');

    if (!dbEntry) {
      if (hasAnki21b) {
        throw new Error(
          'This .apkg uses Anki’s compressed (.anki21b) format. Re-export from Anki with "Support older Anki versions" checked and try again.'
        );
      }
      throw new Error(
        'No Anki collection database (collection.anki21 or collection.anki2) found inside this .apkg file.'
      );
    }

    if (hasAnki21b && !zip.hasEntry('collection.anki21')) {
      warnings.push(
        'Detected collection.anki21b; falling back to legacy collection.anki2 inside the package.'
      );
    }

    report({
      phase: 'database',
      label: 'Extracting Anki collection database...',
      percent: 10,
      cardsImported: 0,
      totalCards: 0,
      mediaSaved: 0,
      totalMedia: 0,
      mediaBytesSaved: 0,
    });

    const dbBytes = await zip.readEntryUint8Array(dbEntry);
    throwIfAborted(options.signal);

    if (!verifySqliteMagicBytes(dbBytes)) {
      throw new Error('Embedded Anki collection database is corrupted or not a valid SQLite 3 file.');
    }

    // Build O(1) media manifest index (do NOT extract blobs yet — extract only referenced media!)
    const mediaByName = new Map<string, MediaLookupEntry>();
    const mediaManifestEntry = zip.getEntry('media');
    if (mediaManifestEntry) {
      try {
        const manifestRaw = await zip.readEntryText(mediaManifestEntry);
        if (manifestRaw.trim().startsWith('{')) {
          const manifest = JSON.parse(manifestRaw) as Record<string, string>;
          let idx = 0;
          for (const [zipKey, origName] of Object.entries(manifest)) {
            if (typeof origName !== 'string' || !origName.trim()) continue;
            if (!zip.hasEntry(zipKey)) continue;
            const meta = sanitizeSafeMediaMeta(origName, idx++);
            if (!meta) continue;
            const entry: MediaLookupEntry = {
              zipKey,
              safeName: meta.safeName,
              mimeType: meta.mimeType,
              kind: meta.kind,
              uri: buildLocalApkgMediaUri(importId, meta.safeName),
            };
            mediaByName.set(origName, entry);
            mediaByName.set(origName.toLowerCase(), entry);
          }
        }
      } catch {
        warnings.push('Could not parse media manifest; importing card text without media.');
      }
    }

    const sqlJs = await getSqlJs();
    const db = new sqlJs.Database(dbBytes);
    const referencedMedia = new Map<string, MediaLookupEntry>();
    let totalCardsImported = 0;
    let totalNotes = 0;
    const savedDecks: FlashcardDeck[] = [];

    try {
      const readAll = (sql: string): Array<Record<string, unknown>> => {
        const res = db.exec(sql);
        if (!res || res.length === 0) return [];
        const { columns, values } = res[0];
        return values.map((row) => {
          const obj: Record<string, unknown> = {};
          for (let i = 0; i < columns.length; i++) obj[columns[i]] = row[i];
          return obj;
        });
      };

      const tableNames = new Set(
        readAll(`SELECT name FROM sqlite_master WHERE type='table'`).map((r) => String(r.name || ''))
      );
      if (!tableNames.has('notes') || !tableNames.has('cards')) {
        throw new Error('This .apkg collection is missing required Anki tables (notes/cards).');
      }

      const deckMap = new Map<string, AnkiDeckMeta>();
      const modelMap = new Map<string, AnkiModelMeta>();

      if (tableNames.has('col')) {
        const colRows = readAll(`SELECT decks, models FROM col LIMIT 1`);
        if (colRows.length > 0) {
          const rawDecks = safeParseJson<Record<string, { id?: number | string; name?: string }>>(
            colRows[0].decks,
            {}
          );
          for (const [key, val] of Object.entries(rawDecks)) {
            const id = String(val?.id ?? key);
            const name = String(val?.name || '').trim();
            if (name) deckMap.set(id, { id, name });
          }

          const rawModels = safeParseJson<
            Record<
              string,
              {
                id?: number | string;
                name?: string;
                type?: number;
                flds?: Array<{ name?: string }>;
              }
            >
          >(colRows[0].models, {});
          for (const [key, val] of Object.entries(rawModels)) {
            const id = String(val?.id ?? key);
            const name = String(val?.name || 'Standard').trim();
            const type = Number(val?.type || 0);
            const fields = Array.isArray(val?.flds)
              ? val.flds.map((f) => String(f?.name || '').trim())
              : [];
            modelMap.set(id, { id, name, type, fields });
          }
        }
      }

      if (deckMap.size === 0 && tableNames.has('decks')) {
        for (const r of readAll(`SELECT id, name FROM decks`)) {
          const id = String(r.id);
          const name = String(r.name || '').replace(/\x1f/g, '::').trim();
          if (name) deckMap.set(id, { id, name });
        }
      }
      if (modelMap.size === 0 && tableNames.has('notetypes')) {
        for (const r of readAll(`SELECT id, name FROM notetypes`)) {
          const id = String(r.id);
          const name = String(r.name || 'Standard').trim();
          modelMap.set(id, { id, name, type: /cloze/i.test(name) ? 1 : 0, fields: [] });
        }
      }

      const noteById = new Map<
        string,
        { mid: string; fields: string[]; tags: string[] }
      >();
      const noteStmt = db.prepare(`SELECT id, mid, flds, tags FROM notes`);
      try {
        while (noteStmt.step()) {
          const row = noteStmt.get();
          const id = String(row[0]);
          const mid = String(row[1] ?? '');
          const fields = String(row[2] ?? '').split('\x1f');
          const tags = String(row[3] ?? '')
            .split(/\s+/)
            .map((t) => t.trim())
            .filter(Boolean);
          noteById.set(id, { mid, fields, tags });
        }
      } finally {
        noteStmt.free();
      }
      totalNotes = noteById.size;

      const countRes = readAll(`SELECT COUNT(*) AS cnt FROM cards`);
      const totalCardRows = Number(countRes[0]?.cnt || 0);
      if (totalCardRows === 0) {
        throw new Error('No cards found in this .apkg file.');
      }

      const createdAt = new Date().toISOString();
      const overrideName = options.customDeckName?.trim();
      const singleDeckFallback =
        overrideName || cleanFileName.replace(/\.apkg$/i, '').trim() || 'Imported Anki Deck';

      const deckMetaById = new Map<string, FlashcardDeck>();
      const mediaPerDeck = new Map<string, Set<string>>();

      report({
        phase: 'cards',
        label: `Importing ${totalCardRows.toLocaleString()} flashcards to device...`,
        percent: 16,
        cardsImported: 0,
        totalCards: totalCardRows,
        mediaSaved: 0,
        totalMedia: 0,
        mediaBytesSaved: 0,
      });

      const cardStmt = db.prepare(`SELECT id, nid, did, ord FROM cards ORDER BY did, id`);
      let batch: Flashcard[] = [];
      let processedRows = 0;

      try {
        while (cardStmt.step()) {
          processedRows++;
          const row = cardStmt.get();
          const cardId = String(row[0]);
          const nid = String(row[1]);
          const did = String(row[2] ?? '1');
          const ord = Number(row[3] ?? 0);

          const note = noteById.get(nid);
          if (!note) continue;

          const model = modelMap.get(note.mid);
          const rawDeckName = deckMap.get(did)?.name || singleDeckFallback;
          const finalDeckName =
            overrideName && deckMap.size <= 2 && (rawDeckName === 'Default' || deckMap.size <= 1)
              ? overrideName
              : overrideName && deckMap.size > 1
              ? `${overrideName} — ${rawDeckName}`
              : rawDeckName === 'Default'
              ? singleDeckFallback
              : rawDeckName;

          const deckId = `apkg-${importId}-${sanitizeSlug(did)}-${sanitizeSlug(finalDeckName).slice(0, 28)}`;

          const convertedFields = note.fields.map((f) =>
            convertHtmlToRichMarkdown(f, mediaByName, referencedMedia)
          );
          const nonEmptyFields = convertedFields
            .map((cf, idx) => ({ ...cf, idx, label: model?.fields[idx] || '' }))
            .filter((cf) => Boolean(cf.text || cf.imageUrl || cf.audioUrl));

          if (nonEmptyFields.length === 0) continue;

          const combinedForCloze = convertedFields.map((f) => f.text).join('\n');
          const isCloze = model?.type === 1 || hasClozeMarkup(combinedForCloze);

          let cardType: FlashcardType = 'basic';
          let front = '';
          let back = '';
          let extraParts: string[] = [];

          if (isCloze) {
            cardType = 'cloze';
            front = nonEmptyFields[0].text || 'Cloze card';
            const rest = nonEmptyFields.slice(1);
            back = rest.length > 0 ? rest[0].text : '';
            if (rest.length > 1) {
              extraParts = rest
                .slice(1)
                .filter((f) => f.text)
                .map((f) => (f.label ? `**${f.label}:** ${f.text}` : f.text));
            }
          } else {
            const isReversed =
              ord === 1 && /reverse/i.test(model?.name || '') && nonEmptyFields.length >= 2;
            cardType = isReversed ? 'basic-reversed' : 'basic';
            if (nonEmptyFields.length === 1) {
              front = nonEmptyFields[0].text;
              back = nonEmptyFields[0].text;
            } else if (isReversed) {
              front = nonEmptyFields[1].text || '(See attached media)';
              back = nonEmptyFields[0].text || '(See attached media)';
              extraParts = nonEmptyFields
                .slice(2)
                .filter((f) => f.text)
                .map((f) => (f.label ? `**${f.label}:** ${f.text}` : f.text));
            } else {
              front = nonEmptyFields[0].text || '(See attached media)';
              back = nonEmptyFields[1].text || '(See attached media)';
              extraParts = nonEmptyFields
                .slice(2)
                .filter((f) => f.text)
                .map((f) => (f.label ? `**${f.label}:** ${f.text}` : f.text));
            }
          }

          const imageUrl = nonEmptyFields.find((f) => f.imageUrl)?.imageUrl;
          const audioField = nonEmptyFields.find((f) => f.audioUrl);

          if (!front && imageUrl) front = 'Identify the finding in this image.';
          if (!front && audioField) front = 'Identify this audio clip.';
          if (!back && !isCloze) {
            back = imageUrl ? 'See image pearl.' : 'Imported Anki card';
          }

          if (!mediaPerDeck.has(deckId)) mediaPerDeck.set(deckId, new Set());
          if (imageUrl) mediaPerDeck.get(deckId)!.add(imageUrl);
          if (audioField?.audioUrl) mediaPerDeck.get(deckId)!.add(audioField.audioUrl);

          const topicCandidate =
            finalDeckName.split('::').pop()?.trim() || model?.name || 'Anki Card';

          const card: Flashcard = {
            id: `APKG-${importId}-${cardId}`,
            deckId,
            deckName: finalDeckName,
            cardType,
            topic: note.tags[0]
              ? note.tags[0].replace(/_/g, ' ').slice(0, 64)
              : topicCandidate.slice(0, 64),
            front,
            back,
            extra: extraParts.length > 0 ? extraParts.join('\n\n') : undefined,
            imageUrl,
            audioUrl: audioField?.audioUrl,
            audioLabel: audioField?.audioLabel,
            tags: Array.from(new Set(['Anki', ...note.tags.slice(0, 6)])),
            difficulty: 'medium',
            cardState: 'new',
            learningStep: 0,
            easeFactor: 2.5,
            intervalDays: 0,
            repetitions: 0,
            lapses: 0,
            createdAt,
          };

          let deckMeta = deckMetaById.get(deckId);
          if (!deckMeta) {
            deckMeta = {
              id: deckId,
              name: finalDeckName,
              description: '',
              category: 'Imported (.apkg)',
              isPrebuilt: false,
              isImportedApkg: true,
              storageLocation: 'local',
              sourceFileName: cleanFileName,
              importId,
              importedBy: options.importedBy,
              cardCount: 0,
              mediaCount: 0,
              sizeBytes: file.size,
              createdAt,
            };
            deckMetaById.set(deckId, deckMeta);
            createdDeckIds.push(deckId);
          }

          deckMeta.cardCount = (deckMeta.cardCount || 0) + 1;
          deckMeta.mediaCount = mediaPerDeck.get(deckId)?.size || 0;
          batch.push(card);
          totalCardsImported++;

          if (batch.length >= CARD_BATCH_SIZE) {
            throwIfAborted(options.signal);
            await saveLocalApkgCardsBatch(batch);
            batch = [];
            const cardPct = 16 + Math.round((processedRows / totalCardRows) * 34);
            report({
              phase: 'cards',
              label: `Saved ${totalCardsImported.toLocaleString()} / ${totalCardRows.toLocaleString()} flashcards locally...`,
              percent: cardPct,
              cardsImported: totalCardsImported,
              totalCards: totalCardRows,
              mediaSaved: 0,
              totalMedia: referencedMedia.size,
              mediaBytesSaved: 0,
            });
            await yieldToEventLoop();
          }
        }
      } finally {
        cardStmt.free();
      }

      if (batch.length > 0) {
        throwIfAborted(options.signal);
        await saveLocalApkgCardsBatch(batch);
        batch = [];
      }

      for (const deck of deckMetaById.values()) {
        if ((deck.cardCount || 0) > 0) {
          savedDecks.push(deck);
        }
      }
      if (savedDecks.length === 0) {
        throw new Error('Could not extract any readable flashcards from this .apkg file.');
      }

      await saveLocalApkgDecks(savedDecks);
    } finally {
      db.close();
    }

    // Stream ONLY referenced media blobs one by one directly into IndexedDB!
    const mediaList = Array.from(referencedMedia.values());
    let mediaSaved = 0;
    let mediaBytesSaved = 0;
    let skippedMediaCount = 0;

    if (mediaList.length > 0) {
      report({
        phase: 'media',
        label: `Saving ${mediaList.length.toLocaleString()} media files to device...`,
        percent: 52,
        cardsImported: totalCardsImported,
        totalCards: totalCardsImported,
        mediaSaved: 0,
        totalMedia: mediaList.length,
        mediaBytesSaved: 0,
      });

      for (let i = 0; i < mediaList.length; i++) {
        throwIfAborted(options.signal);
        const mediaItem = mediaList[i];
        const entry = zip.getEntry(mediaItem.zipKey);
        if (!entry) {
          skippedMediaCount++;
          continue;
        }
        try {
          const blob = await zip.readEntryBlob(entry, mediaItem.mimeType);
          await saveLocalApkgMediaBlob({
            key: `${importId}::${mediaItem.safeName}`,
            importId,
            safeName: mediaItem.safeName,
            mimeType: mediaItem.mimeType,
            size: blob.size,
            blob,
          });
          mediaSaved++;
          mediaBytesSaved += blob.size;
        } catch {
          skippedMediaCount++;
        }

        if (i % 15 === 0 || i === mediaList.length - 1) {
          const mediaPct = 52 + Math.round(((i + 1) / mediaList.length) * 47);
          report({
            phase: 'media',
            label: `Saving media ${(i + 1).toLocaleString()} / ${mediaList.length.toLocaleString()} (${(
              mediaBytesSaved /
              (1024 * 1024)
            ).toFixed(1)} MB saved locally)...`,
            percent: Math.min(99, mediaPct),
            cardsImported: totalCardsImported,
            totalCards: totalCardsImported,
            mediaSaved,
            totalMedia: mediaList.length,
            mediaBytesSaved,
          });
          await yieldToEventLoop();
        }
      }
    }

    if (skippedMediaCount > 0) {
      warnings.push(`${skippedMediaCount.toLocaleString()} media file(s) could not be extracted and were skipped.`);
    }

    if (!persistentStorageGranted) {
      warnings.push(
        'Browser did not confirm persistent storage; avoid clearing site data to keep large local decks.'
      );
    }

    report({
      phase: 'done',
      label: `Imported ${totalCardsImported.toLocaleString()} cards & ${mediaSaved.toLocaleString()} media files locally.`,
      percent: 100,
      cardsImported: totalCardsImported,
      totalCards: totalCardsImported,
      mediaSaved,
      totalMedia: mediaList.length,
      mediaBytesSaved,
    });

    return {
      importId,
      fileName: cleanFileName,
      fileSizeBytes: file.size,
      deckCount: savedDecks.length,
      totalCards: totalCardsImported,
      totalNotes,
      mediaCount: mediaSaved,
      mediaBytesSaved,
      decks: savedDecks,
      warnings,
      persistentStorageGranted,
    };
  } catch (err) {
    // Roll back any partial records on error or user cancel
    try {
      await cleanupLocalApkgImport(importId, createdDeckIds);
    } catch {
      // ignore cleanup failures
    }
    throw err;
  }
}
