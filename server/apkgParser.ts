/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import JSZip from 'jszip';
import crypto from 'node:crypto';
import type { SqlJsStatic } from 'sql.js';
import type { Flashcard, FlashcardDeck, FlashcardType } from '../src/types.ts';

export const MAX_APKG_UPLOAD_BYTES = 75 * 1024 * 1024; // 75 MB
const MAX_DB_BYTES = 120 * 1024 * 1024; // 120 MB uncompressed SQLite guard
const MAX_SINGLE_MEDIA_BYTES = 6 * 1024 * 1024; // 6 MB per image/audio file
const MAX_TOTAL_MEDIA_BYTES = 45 * 1024 * 1024; // 45 MB total extracted media
const MAX_IMPORTED_CARDS = 25_000;

export interface ParsedApkgDeckBundle {
  deck: FlashcardDeck & {
    sourceFileName: string;
    importId: string;
    importedBy: string;
    cardCount: number;
    mediaCount: number;
  };
  cards: Flashcard[];
}

export interface ParsedApkgMediaFile {
  safeName: string;
  originalName: string;
  mimeType: string;
  data: Uint8Array;
}

export interface ParsedApkgResult {
  importId: string;
  fileName: string;
  decks: ParsedApkgDeckBundle[];
  media: ParsedApkgMediaFile[];
  totalCards: number;
  totalNotes: number;
  mediaCount: number;
  warnings: string[];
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
};

const AUDIO_EXT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'anki-deck';
}

function sanitizeSafeMediaName(originalName: string, index: number): {
  safeName: string;
  mimeType: string;
  kind: 'image' | 'audio';
} | null {
  const base = originalName.replace(/^.*[\\/]/, '').trim();
  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(base);
  if (!extMatch) return null;
  const ext = extMatch[1].toLowerCase();

  const imgMime = IMAGE_EXT_MIME[ext];
  if (imgMime) {
    const hash = crypto.createHash('sha1').update(originalName).digest('hex').slice(0, 12);
    return { safeName: `img_${index}_${hash}.${ext}`, mimeType: imgMime, kind: 'image' };
  }

  const audioMime = AUDIO_EXT_MIME[ext];
  if (audioMime) {
    const hash = crypto.createHash('sha1').update(originalName).digest('hex').slice(0, 12);
    return { safeName: `aud_${index}_${hash}.${ext}`, mimeType: audioMime, kind: 'audio' };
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

function convertHtmlToRichMarkdown(
  rawHtml: string,
  mediaUrlMap: Map<string, { url: string; kind: 'image' | 'audio' }>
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

  // Strip dangerous / non-content tags completely
  s = s.replace(/<(script|style|iframe|object|embed|noscript|svg)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  // Extract [sound:filename] references
  s = s.replace(/\[sound:([^\]]+)\]/gi, (_m, rawName: string) => {
    const clean = rawName.trim();
    const mapped = mediaUrlMap.get(clean) || mediaUrlMap.get(clean.toLowerCase());
    if (mapped && mapped.kind === 'audio' && !audioUrl) {
      audioUrl = mapped.url;
      audioLabel = clean.replace(/\.[^.]+$/, '');
    }
    return '';
  });

  // Extract <img src="..."> references
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag);
    const rawSrc = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
    if (!rawSrc) return '';
    const decoded = decodeHtmlEntities(rawSrc);
    const mapped = mediaUrlMap.get(decoded) || mediaUrlMap.get(decoded.toLowerCase());
    if (mapped && mapped.kind === 'image' && !imageUrl) {
      imageUrl = mapped.url;
    } else if (/^https:\/\//i.test(decoded) && !imageUrl) {
      imageUrl = decoded;
    }
    return '';
  });

  // Convert structural & formatting tags safely into our RichFlashcardContent markdown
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

  // Normalize whitespace & empty lines cleanly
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

function readAllRows(db: { exec: (sql: string) => Array<{ columns: string[]; values: unknown[][] }> }, sql: string): Array<Record<string, unknown>> {
  const result = db.exec(sql);
  if (!result || result.length === 0) return [];
  const { columns, values } = result[0];
  return values.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < columns.length; i++) {
      obj[columns[i]] = row[i];
    }
    return obj;
  });
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function verifyZipMagicBytes(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  );
}

export function verifySqliteMagicBytes(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 16) return false;
  const header = Buffer.from(buffer.subarray(0, 16)).toString('ascii');
  return header.startsWith('SQLite format 3\0');
}

export async function parseApkgBuffer(
  apkgBuffer: Uint8Array,
  options: {
    fileName: string;
    importedBy: string;
    customDeckName?: string;
    sqlJs: SqlJsStatic;
  }
): Promise<ParsedApkgResult> {
  if (apkgBuffer.byteLength === 0) {
    throw new Error('Uploaded .apkg file is empty.');
  }
  if (apkgBuffer.byteLength > MAX_APKG_UPLOAD_BYTES) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(MAX_APKG_UPLOAD_BYTES / 1024 / 1024)} MB).`);
  }
  if (!verifyZipMagicBytes(apkgBuffer)) {
    throw new Error('Invalid .apkg file. Expected a valid Anki ZIP package (.apkg).');
  }

  const warnings: string[] = [];
  const importId = `apkg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const cleanFileName = (options.fileName || 'imported-deck.apkg')
    .replace(/^.*[\\/]/, '')
    .replace(/[^\w.\- ()]/g, '')
    .slice(0, 120) || 'imported-deck.apkg';

  const zip = await JSZip.loadAsync(apkgBuffer);

  const hasAnki21b = Boolean(zip.file('collection.anki21b'));
  const dbEntry = zip.file('collection.anki21') || zip.file('collection.anki2');

  if (!dbEntry) {
    if (hasAnki21b) {
      throw new Error(
        'This .apkg uses Anki’s newer compressed (.anki21b) format. Re-export from Anki with "Support older Anki versions" checked and upload again.'
      );
    }
    throw new Error('No Anki collection database (collection.anki21 or collection.anki2) found inside this .apkg file.');
  }

  if (hasAnki21b && !zip.file('collection.anki21')) {
    warnings.push(
      'Detected collection.anki21b; falling back to legacy collection.anki2 inside the package.'
    );
  }

  const dbBytes = await dbEntry.async('uint8array');
  if (dbBytes.byteLength > MAX_DB_BYTES) {
    throw new Error('Embedded Anki database exceeds safety size limit (120 MB uncompressed).');
  }
  if (!verifySqliteMagicBytes(dbBytes)) {
    throw new Error('Embedded Anki collection database is corrupted or not a valid SQLite 3 file.');
  }

  // Extract media map & safe image/audio assets
  const mediaFiles: ParsedApkgMediaFile[] = [];
  const mediaUrlMap = new Map<string, { url: string; kind: 'image' | 'audio' }>();
  const mediaManifestEntry = zip.file('media');
  if (mediaManifestEntry) {
    try {
      const manifestRaw = await mediaManifestEntry.async('string');
      if (manifestRaw.trim().startsWith('{')) {
        const manifest = JSON.parse(manifestRaw) as Record<string, string>;
        let totalMediaBytes = 0;
        let idx = 0;
        for (const [zipKey, origName] of Object.entries(manifest)) {
          if (typeof origName !== 'string' || !origName.trim()) continue;
          const entry = zip.file(zipKey);
          if (!entry) continue;
          const sanitized = sanitizeSafeMediaName(origName, idx++);
          if (!sanitized) continue;
          const data = await entry.async('uint8array');
          if (data.byteLength === 0 || data.byteLength > MAX_SINGLE_MEDIA_BYTES) {
            warnings.push(`Skipped oversized media file: ${origName}`);
            continue;
          }
          if (totalMediaBytes + data.byteLength > MAX_TOTAL_MEDIA_BYTES) {
            warnings.push('Media size cap reached (45 MB); remaining media files were skipped.');
            break;
          }
          totalMediaBytes += data.byteLength;
          mediaFiles.push({
            safeName: sanitized.safeName,
            originalName: origName,
            mimeType: sanitized.mimeType,
            data,
          });
          const publicUrl = `/api/apkg/media/${encodeURIComponent(importId)}/${encodeURIComponent(sanitized.safeName)}`;
          mediaUrlMap.set(origName, { url: publicUrl, kind: sanitized.kind });
          mediaUrlMap.set(origName.toLowerCase(), { url: publicUrl, kind: sanitized.kind });
        }
      }
    } catch {
      warnings.push('Could not parse bundled media manifest; imported card text only.');
    }
  }

  const db = new options.sqlJs.Database(dbBytes);
  try {
    const tablesRes = readAllRows(db, `SELECT name FROM sqlite_master WHERE type='table'`);
    const tableNames = new Set(tablesRes.map((r) => String(r.name || '')));

    if (!tableNames.has('notes') || !tableNames.has('cards')) {
      throw new Error('This .apkg collection is missing required Anki tables (notes/cards).');
    }

    // Parse decks metadata
    const deckMap = new Map<string, AnkiDeckMeta>();
    const modelMap = new Map<string, AnkiModelMeta>();

    if (tableNames.has('col')) {
      const colRows = readAllRows(db, `SELECT decks, models FROM col LIMIT 1`);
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

    // Fallback for newer Anki schema tables (`decks` and `notetypes`)
    if (deckMap.size === 0 && tableNames.has('decks')) {
      const deckRows = readAllRows(db, `SELECT id, name FROM decks`);
      for (const r of deckRows) {
        const id = String(r.id);
        const name = String(r.name || '').replace(/\x1f/g, '::').trim();
        if (name) deckMap.set(id, { id, name });
      }
    }
    if (modelMap.size === 0 && tableNames.has('notetypes')) {
      const ntRows = readAllRows(db, `SELECT id, name FROM notetypes`);
      for (const r of ntRows) {
        const id = String(r.id);
        const name = String(r.name || 'Standard').trim();
        const type = /cloze/i.test(name) ? 1 : 0;
        modelMap.set(id, { id, name, type, fields: [] });
      }
    }

    const noteRows = readAllRows(db, `SELECT id, mid, flds, tags FROM notes`);
    const noteById = new Map<
      string,
      { id: string; mid: string; fields: string[]; tags: string[] }
    >();
    for (const r of noteRows) {
      const id = String(r.id);
      const mid = String(r.mid ?? '');
      const flds = String(r.flds ?? '').split('\x1f');
      const tags = String(r.tags ?? '')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean);
      noteById.set(id, { id, mid, fields: flds, tags });
    }

    const cardRows = readAllRows(db, `SELECT id, nid, did, ord FROM cards ORDER BY did, id`);
    if (cardRows.length === 0) {
      throw new Error('No cards found in this .apkg file.');
    }

    const createdAt = new Date().toISOString();
    const overrideName = options.customDeckName?.trim();
    const singleDeckFallback =
      overrideName || cleanFileName.replace(/\.apkg$/i, '').trim() || 'Imported Anki Deck';

    const bundlesByDeckKey = new Map<string, ParsedApkgDeckBundle>();
    const mediaPerDeck = new Map<string, Set<string>>();
    let totalCards = 0;

    for (let i = 0; i < cardRows.length; i++) {
      if (totalCards >= MAX_IMPORTED_CARDS) {
        warnings.push(`Reached safety limit of ${MAX_IMPORTED_CARDS.toLocaleString()} cards per import.`);
        break;
      }
      const cRow = cardRows[i];
      const cardId = String(cRow.id);
      const nid = String(cRow.nid);
      const did = String(cRow.did ?? '1');
      const ord = Number(cRow.ord ?? 0);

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

      // Convert fields safely
      const convertedFields = note.fields.map((f) => convertHtmlToRichMarkdown(f, mediaUrlMap));
      const nonEmptyFields = convertedFields
        .map((cf, idx) => ({ ...cf, idx, label: model?.fields[idx] || '' }))
        .filter((cf) => Boolean(cf.text || cf.imageUrl || cf.audioUrl));

      if (nonEmptyFields.length === 0) continue;

      const combinedTextForCloze = convertedFields.map((f) => f.text).join('\n');
      const isCloze = model?.type === 1 || hasClozeMarkup(combinedTextForCloze);

      let cardType: FlashcardType = 'basic';
      let front = '';
      let back = '';
      let extraParts: string[] = [];

      if (isCloze) {
        cardType = 'cloze';
        front = nonEmptyFields[0].text || 'Cloze card';
        // Show full answered text or secondary field on back
        const rest = nonEmptyFields.slice(1);
        back = rest.length > 0 ? rest[0].text : '';
        if (rest.length > 1) {
          extraParts = rest
            .slice(1)
            .filter((f) => f.text)
            .map((f) => (f.label ? `**${f.label}:** ${f.text}` : f.text));
        }
      } else {
        const isReversed = ord === 1 && /reverse/i.test(model?.name || '') && nonEmptyFields.length >= 2;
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

      // Track media refs per deck
      if (!mediaPerDeck.has(deckId)) mediaPerDeck.set(deckId, new Set());
      if (imageUrl) mediaPerDeck.get(deckId)!.add(imageUrl);
      if (audioField?.audioUrl) mediaPerDeck.get(deckId)!.add(audioField.audioUrl);

      const topicCandidate =
        finalDeckName.split('::').pop()?.trim() ||
        model?.name ||
        'Anki Card';

      const card: Flashcard = {
        id: `APKG-${importId}-${cardId}`,
        deckId,
        deckName: finalDeckName,
        cardType,
        topic: note.tags[0] ? note.tags[0].replace(/_/g, ' ').slice(0, 64) : topicCandidate.slice(0, 64),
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

      let bundle = bundlesByDeckKey.get(deckId);
      if (!bundle) {
        bundle = {
          deck: {
            id: deckId,
            name: finalDeckName,
            description: `Imported from ${cleanFileName} (Anki .apkg package).`,
            category: 'Imported (.apkg)',
            isPrebuilt: false,
            isImportedApkg: true,
            sourceFileName: cleanFileName,
            importId,
            importedBy: options.importedBy,
            cardCount: 0,
            mediaCount: 0,
            createdAt,
          },
          cards: [],
        };
        bundlesByDeckKey.set(deckId, bundle);
      }

      bundle.cards.push(card);
      bundle.deck.cardCount = bundle.cards.length;
      bundle.deck.mediaCount = mediaPerDeck.get(deckId)?.size || 0;
      totalCards++;
    }

    const decks = Array.from(bundlesByDeckKey.values()).filter((b) => b.cards.length > 0);
    if (decks.length === 0) {
      throw new Error('Could not extract any readable flashcards from this .apkg file.');
    }

    // Drop unused media files to keep disk clean
    const usedUrls = new Set<string>();
    for (const set of mediaPerDeck.values()) {
      for (const u of set) usedUrls.add(u);
    }
    const referencedMedia = mediaFiles.filter((m) =>
      usedUrls.has(`/api/apkg/media/${encodeURIComponent(importId)}/${encodeURIComponent(m.safeName)}`)
    );

    return {
      importId,
      fileName: cleanFileName,
      decks,
      media: referencedMedia,
      totalCards,
      totalNotes: noteById.size,
      mediaCount: referencedMedia.length,
      warnings,
    };
  } finally {
    db.close();
  }
}
