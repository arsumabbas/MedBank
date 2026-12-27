/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import {
  type ExamQuestion,
  LATEST_QBANK_SCHEMA_VERSION,
  type LocalSQLiteQBank,
  type QBankSchemaVersion,
  type QuestionMediaAttachment,
  type QuestionMediaPlacement,
  type QuestionMediaType,
  type QuestionOption,
  type SchemaMigrationContext,
  type SchemaMigrationResult,
  type SqliteSchemaMigrator,
} from '../types.ts';
import { normalizePeerPercentage } from './peerStats.ts';
import { findDuplicateOptionIds, findOptionById } from './questionHelpers.ts';
import { sha256Hex } from './sha256.ts';

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

export async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    if (typeof window === 'undefined') {
      sqlJsPromise = initSqlJs();
    } else {
      sqlJsPromise = initSqlJs({
        locateFile: (file: string) => `/${file}`,
      });
    }
  }
  return sqlJsPromise;
}

export interface QuestionProgressEntry {
  selectedOptionId?: string;
  isSubmitted?: boolean;
  isMarked?: boolean;
  isFlagged?: boolean;
  isCompleted?: boolean;
  struckOptions?: string[];
  note?: string;
  timeSpentSeconds?: number;
  sessionTotalTimeSpent?: number;
  updatedAt?: string;
}

export interface ParsedSQLiteQBank {
  meta: Omit<LocalSQLiteQBank, 'sizeBytes' | 'downloadedAt'> & {
    schemaVersion?: QBankSchemaVersion;
    mediaCount?: number;
  };
  questions: ExamQuestion[];
  progress: Record<string, QuestionProgressEntry>;
  schemaVersion?: QBankSchemaVersion;
  warnings?: string[];
}

export interface BuildQBankSqliteOptions {
  /** Binary media payloads keyed by mediaId or filename (avoids base64 conversion) */
  mediaBlobs?: Map<string, Uint8Array> | Record<string, Uint8Array>;
  /** Must be explicitly true to write local user_progress rows; shared exports omit user progress */
  includeUserProgress?: boolean;
}

export const CREATE_SCHEMA_V2_SQL = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = DELETE;

  CREATE TABLE IF NOT EXISTS qbank_meta (
    slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    step TEXT NOT NULL DEFAULT 'Step 1',
    description TEXT NOT NULL DEFAULT '',
    version TEXT NOT NULL DEFAULT '1.0.0',
    schema_version INTEGER NOT NULL DEFAULT 2,
    question_count INTEGER NOT NULL DEFAULT 0,
    media_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    qbank_slug TEXT NOT NULL,
    question_type TEXT NOT NULL DEFAULT 'single_best_answer',
    stem TEXT NOT NULL,
    clinical_vitals_json TEXT,
    lab_table_json TEXT,
    image_url TEXT,
    image_caption TEXT,
    options_json TEXT NOT NULL,
    correct_option_id TEXT NOT NULL,
    educational_objective TEXT NOT NULL,
    explanation TEXT NOT NULL,
    incorrect_explanations_json TEXT NOT NULL DEFAULT '{}',
    comparison_table_json TEXT,
    references_json TEXT,
    tags_json TEXT,
    system TEXT NOT NULL,
    subject TEXT NOT NULL,
    difficulty TEXT NOT NULL DEFAULT 'Medium',
    high_yield_topic TEXT NOT NULL,
    media_in_stem INTEGER NOT NULL DEFAULT 0,
    randomize_options INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_questions_qbank_slug ON questions(qbank_slug);
  CREATE INDEX IF NOT EXISTS idx_questions_system_subject ON questions(system, subject);

  CREATE TABLE IF NOT EXISTS media (
    media_id TEXT PRIMARY KEY,
    filename TEXT NOT NULL UNIQUE,
    media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'audio', 'video', 'pdf', 'diagram', 'other')),
    mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
    data BLOB NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
    sha256 TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_media_filename ON media(filename);

  CREATE TABLE IF NOT EXISTS question_media (
    id TEXT PRIMARY KEY,
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    media_id TEXT NOT NULL REFERENCES media(media_id) ON DELETE CASCADE,
    placement TEXT NOT NULL CHECK (placement IN ('stem', 'option', 'explanation', 'reference')),
    option_id TEXT,
    caption TEXT,
    alt_text TEXT,
    transcript TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    duration REAL,
    metadata_json TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_question_media_question ON question_media(question_id, placement, sort_order);
  CREATE INDEX IF NOT EXISTS idx_question_media_media_id ON question_media(media_id);

  CREATE TABLE IF NOT EXISTS user_progress (
    question_id TEXT PRIMARY KEY,
    selected_option_id TEXT,
    is_submitted INTEGER NOT NULL DEFAULT 0,
    is_marked INTEGER NOT NULL DEFAULT 0,
    is_flagged INTEGER NOT NULL DEFAULT 0,
    is_completed INTEGER NOT NULL DEFAULT 0,
    struck_options_json TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    time_spent_seconds INTEGER NOT NULL DEFAULT 0,
    session_total_time_spent INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
`;

// ============================================================================
// Object URL & In-Memory BLOB Lifecycle Management
// ============================================================================

const objectUrlsBySlug = new Map<string, Set<string>>();
const allActiveObjectUrls = new Set<string>();
const blobUrlToBytes = new Map<string, Uint8Array>();
const mediaKeyToBytes = new Map<string, Uint8Array>();

function registerManagedObjectUrl(slug: string, url: string, bytes: Uint8Array): void {
  allActiveObjectUrls.add(url);
  blobUrlToBytes.set(url, bytes);
  let set = objectUrlsBySlug.get(slug);
  if (!set) {
    set = new Set<string>();
    objectUrlsBySlug.set(slug, set);
  }
  set.add(url);
}

function registerMediaBlobKey(key: string, bytes: Uint8Array): void {
  if (key) {
    mediaKeyToBytes.set(key, bytes);
  }
}

export function getManagedObjectUrlCount(slug?: string): number {
  if (slug) {
    return objectUrlsBySlug.get(slug)?.size ?? 0;
  }
  return allActiveObjectUrls.size;
}

/**
 * Revokes created blob: object URLs to prevent memory leaks when switching,
 * re-importing, or unloading a QBank.
 */
export function revokeQBankObjectUrls(slugOrUrls?: string | string[]): void {
  const canRevoke =
    typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function';

  const revokeOne = (url: string) => {
    if (canRevoke && url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore invalid or already-revoked object URLs
      }
    }
    allActiveObjectUrls.delete(url);
    blobUrlToBytes.delete(url);
  };

  if (Array.isArray(slugOrUrls)) {
    for (const url of slugOrUrls) {
      revokeOne(url);
      for (const set of objectUrlsBySlug.values()) {
        set.delete(url);
      }
    }
    return;
  }

  if (typeof slugOrUrls === 'string' && slugOrUrls.length > 0) {
    const set = objectUrlsBySlug.get(slugOrUrls);
    if (set) {
      for (const url of set) {
        revokeOne(url);
      }
      objectUrlsBySlug.delete(slugOrUrls);
    }
    return;
  }

  for (const url of Array.from(allActiveObjectUrls)) {
    revokeOne(url);
  }
  objectUrlsBySlug.clear();
}

// ============================================================================
// Table / Column Helpers & Media Classification
// ============================================================================

function tableExists(db: Database, tableName: string): boolean {
  const res = db.exec(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='${tableName.replace(/'/g, "''")}'`
  );
  return res.length > 0 && res[0].values.length > 0;
}

function getTableColumns(db: Database, tableName: string): Set<string> {
  if (!tableExists(db, tableName)) return new Set();
  const info = db.exec(`PRAGMA table_info(${tableName})`);
  if (info.length === 0 || info[0].values.length === 0) return new Set();
  return new Set(info[0].values.map((row) => String(row[1])));
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseStrictJson<T>(
  raw: unknown,
  fieldLabel: string,
  questionId: string
): { present: boolean; value: T | null } {
  if (raw === null || raw === undefined) {
    return { present: false, value: null };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { present: false, value: null };
    }
    try {
      return { present: true, value: JSON.parse(trimmed) as T };
    } catch {
      throw new Error(
        `Question "${questionId}" contains malformed JSON in "${fieldLabel}".`
      );
    }
  }
  return { present: true, value: raw as T };
}

export function inferMediaTypeFromMimeOrFilename(
  mimeType: string | null | undefined,
  filename?: string | null
): QuestionMediaType {
  const mime = String(mimeType || '').trim().toLowerCase();
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';

  if (mime === 'image/svg+xml' || ext === 'svg') return 'diagram';
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) {
    return 'video';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  return 'other';
}

export function inferMimeTypeFromFilename(filename: string): string {
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'ogg':
      return 'audio/ogg';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

function sanitizeMediaFilename(filename: string, fallback: string): string {
  const clean = String(filename || '').trim().replace(/^media:\/\//i, '');
  return clean || fallback;
}

function ensureUserProgressColumns(db: Database): void {
  if (!tableExists(db, 'user_progress')) return;
  const cols = getTableColumns(db, 'user_progress');
  if (!cols.has('time_spent_seconds')) {
    db.run('ALTER TABLE user_progress ADD COLUMN time_spent_seconds INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.has('session_total_time_spent')) {
    db.run('ALTER TABLE user_progress ADD COLUMN session_total_time_spent INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.has('is_flagged')) {
    db.run('ALTER TABLE user_progress ADD COLUMN is_flagged INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.has('is_completed')) {
    db.run('ALTER TABLE user_progress ADD COLUMN is_completed INTEGER NOT NULL DEFAULT 0');
  }
}

// ============================================================================
// Schema Version Detection & Safe v1 -> v2 Migration
// ============================================================================

export function detectSqliteSchemaVersion(db: Database): QBankSchemaVersion {
  if (tableExists(db, 'qbank_meta')) {
    const metaCols = getTableColumns(db, 'qbank_meta');
    if (metaCols.has('schema_version')) {
      const res = db.exec('SELECT schema_version FROM qbank_meta LIMIT 1');
      if (res.length > 0 && res[0].values.length > 0) {
        const rawVer = Number(res[0].values[0][0]);
        if (rawVer >= 2) return 2;
        if (rawVer === 1) return 1;
      }
    }
  }

  const hasQuestionMedia = tableExists(db, 'question_media');
  const mediaCols = getTableColumns(db, 'media');
  const questionCols = getTableColumns(db, 'questions');
  if (hasQuestionMedia && mediaCols.has('media_id') && questionCols.has('question_type')) {
    return 2;
  }

  return 1;
}

export const SqliteV1ToV2Migrator: SqliteSchemaMigrator = {
  fromVersion: 1,
  toVersion: 2,

  detectVersion(db: unknown): QBankSchemaVersion {
    return detectSqliteSchemaVersion(db as Database);
  },

  migrate(dbRaw: unknown, context: SchemaMigrationContext): SchemaMigrationResult {
    const db = dbRaw as Database;
    const warnings: string[] = [];
    const currentVersion = detectSqliteSchemaVersion(db);
    const nowIso = new Date().toISOString();

    if (!tableExists(db, 'questions')) {
      throw new Error('Cannot migrate SQLite database: required table "questions" does not exist.');
    }

    let inTransaction = false;
    try {
      db.run('PRAGMA foreign_keys = ON;');
      db.run('BEGIN TRANSACTION;');
      inTransaction = true;

      // 1. Ensure qbank_meta exists and has v2 columns (preserving existing metadata)
      if (!tableExists(db, 'qbank_meta')) {
        db.run(`
          CREATE TABLE qbank_meta (
            slug TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            step TEXT NOT NULL DEFAULT 'Step 1',
            description TEXT NOT NULL DEFAULT '',
            version TEXT NOT NULL DEFAULT '1.0.0',
            schema_version INTEGER NOT NULL DEFAULT 1,
            question_count INTEGER NOT NULL DEFAULT 0,
            media_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
          );
        `);
        db.run(
          `INSERT INTO qbank_meta (slug, name, step, description, version, schema_version, question_count, media_count, created_at, updated_at)
           VALUES (?, ?, 'Step 1', '', '1.0.0', 1, 0, 0, ?, ?)`,
          [context.qbankSlug || 'migrated-qbank', context.qbankSlug || 'Migrated QBank', nowIso, nowIso]
        );
        warnings.push('Created missing qbank_meta table during migration using fallback slug.');
      } else {
        const metaCols = getTableColumns(db, 'qbank_meta');
        if (!metaCols.has('schema_version')) {
          db.run('ALTER TABLE qbank_meta ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1');
        }
        if (!metaCols.has('media_count')) {
          db.run('ALTER TABLE qbank_meta ADD COLUMN media_count INTEGER NOT NULL DEFAULT 0');
        }
        if (!metaCols.has('created_at')) {
          db.run("ALTER TABLE qbank_meta ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
          db.run("UPDATE qbank_meta SET created_at = COALESCE(NULLIF(updated_at, ''), ?) WHERE created_at = ''", [nowIso]);
        }
      }

      // 2. Upgrade questions table additively (preserve IDs, options_json, correct_option_id, legacy image_url/image_caption)
      const qCols = getTableColumns(db, 'questions');
      if (!qCols.has('question_type')) {
        db.run("ALTER TABLE questions ADD COLUMN question_type TEXT NOT NULL DEFAULT 'single_best_answer'");
      }
      if (!qCols.has('tags_json')) {
        db.run('ALTER TABLE questions ADD COLUMN tags_json TEXT');
      }
      if (!qCols.has('references_json')) {
        db.run('ALTER TABLE questions ADD COLUMN references_json TEXT');
      }
      if (!qCols.has('media_in_stem')) {
        db.run('ALTER TABLE questions ADD COLUMN media_in_stem INTEGER NOT NULL DEFAULT 0');
      }
      if (!qCols.has('randomize_options')) {
        db.run('ALTER TABLE questions ADD COLUMN randomize_options INTEGER NOT NULL DEFAULT 0');
      }
      if (!qCols.has('created_at')) {
        db.run("ALTER TABLE questions ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
        db.run("UPDATE questions SET created_at = ? WHERE created_at = ''", [nowIso]);
      }
      if (!qCols.has('updated_at')) {
        db.run("ALTER TABLE questions ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
        db.run("UPDATE questions SET updated_at = ? WHERE updated_at = ''", [nowIso]);
      }
      db.run('CREATE INDEX IF NOT EXISTS idx_questions_qbank_slug ON questions(qbank_slug);');
      db.run('CREATE INDEX IF NOT EXISTS idx_questions_system_subject ON questions(system, subject);');

      // 3. Upgrade or create v2 media table
      const mediaFilenameToId = new Map<string, string>();
      if (!tableExists(db, 'media')) {
        db.run(`
          CREATE TABLE media (
            media_id TEXT PRIMARY KEY,
            filename TEXT NOT NULL UNIQUE,
            media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'audio', 'video', 'pdf', 'diagram', 'other')),
            mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
            data BLOB NOT NULL,
            file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
            sha256 TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT ''
          );
        `);
      } else {
        const mCols = getTableColumns(db, 'media');
        if (!mCols.has('media_id')) {
          // Legacy v1 media table had filename PRIMARY KEY without media_id/file_size/sha256.
          // Rebuild into media_v2 inside the transaction without losing any BLOBs.
          db.run(`
            CREATE TABLE media_v2_tmp (
              media_id TEXT PRIMARY KEY,
              filename TEXT NOT NULL UNIQUE,
              media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'audio', 'video', 'pdf', 'diagram', 'other')),
              mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
              data BLOB NOT NULL,
              file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
              sha256 TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL DEFAULT ''
            );
          `);
          const legacyMediaStmt = db.prepare('SELECT filename, mime_type, data FROM media');
          const insertV2Media = db.prepare(`
            INSERT INTO media_v2_tmp (media_id, filename, media_type, mime_type, data, file_size, sha256, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          let mIdx = 0;
          while (legacyMediaStmt.step()) {
            const row = legacyMediaStmt.getAsObject() as Record<string, unknown>;
            const filename = String(row.filename || '').trim();
            const rawBytes = row.data;
            if (!filename || !(rawBytes instanceof Uint8Array)) continue;
            mIdx += 1;
            const digest = sha256Hex(rawBytes);
            const mediaId = `med_${digest.slice(0, 16)}_${mIdx}`;
            const mimeType = String(row.mime_type || inferMimeTypeFromFilename(filename));
            const mediaType = inferMediaTypeFromMimeOrFilename(mimeType, filename);
            insertV2Media.run([
              mediaId,
              filename,
              mediaType,
              mimeType,
              rawBytes,
              rawBytes.byteLength,
              digest,
              nowIso,
            ]);
            mediaFilenameToId.set(filename, mediaId);
          }
          legacyMediaStmt.free();
          insertV2Media.free();

          db.run('DROP TABLE media;');
          db.run('ALTER TABLE media_v2_tmp RENAME TO media;');
        } else {
          // Already has media_id column; fill any missing metadata columns if needed and index existing rows
          if (!mCols.has('media_type')) {
            db.run("ALTER TABLE media ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image'");
          }
          if (!mCols.has('file_size')) {
            db.run('ALTER TABLE media ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0');
          }
          if (!mCols.has('sha256')) {
            db.run("ALTER TABLE media ADD COLUMN sha256 TEXT NOT NULL DEFAULT ''");
          }
          if (!mCols.has('created_at')) {
            db.run("ALTER TABLE media ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
          }

          const existingMediaStmt = db.prepare('SELECT media_id, filename, mime_type, data, sha256, file_size FROM media');
          const fixMediaStmt = db.prepare(
            'UPDATE media SET media_type = ?, file_size = ?, sha256 = ?, created_at = COALESCE(NULLIF(created_at, \'\'), ?) WHERE media_id = ?'
          );
          while (existingMediaStmt.step()) {
            const row = existingMediaStmt.getAsObject() as Record<string, unknown>;
            const mediaId = String(row.media_id || '');
            const filename = String(row.filename || '');
            if (filename && mediaId) {
              mediaFilenameToId.set(filename, mediaId);
            }
            const rawBytes = row.data;
            if (rawBytes instanceof Uint8Array && (!row.sha256 || Number(row.file_size || 0) !== rawBytes.byteLength)) {
              const digest = sha256Hex(rawBytes);
              const mType = inferMediaTypeFromMimeOrFilename(String(row.mime_type || ''), filename);
              fixMediaStmt.run([mType, rawBytes.byteLength, digest, nowIso, mediaId]);
            }
          }
          existingMediaStmt.free();
          fixMediaStmt.free();
        }
      }
      db.run('CREATE INDEX IF NOT EXISTS idx_media_filename ON media(filename);');

      // 4. Ensure question_media table exists
      db.run(`
        CREATE TABLE IF NOT EXISTS question_media (
          id TEXT PRIMARY KEY,
          question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          media_id TEXT NOT NULL REFERENCES media(media_id) ON DELETE CASCADE,
          placement TEXT NOT NULL CHECK (placement IN ('stem', 'option', 'explanation', 'reference')),
          option_id TEXT,
          caption TEXT,
          alt_text TEXT,
          transcript TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          duration REAL,
          metadata_json TEXT
        );
      `);
      db.run('CREATE INDEX IF NOT EXISTS idx_question_media_question ON question_media(question_id, placement, sort_order);');
      db.run('CREATE INDEX IF NOT EXISTS idx_question_media_media_id ON question_media(media_id);');

      // 5. Link legacy media:// image_url references into question_media idempotently;
      //    never fabricate BLOBs for external URLs.
      let legacyMediaConverted = 0;
      const qStmt = db.prepare('SELECT id, image_url, image_caption FROM questions');
      const linkExistsStmt = db.prepare(
        "SELECT id FROM question_media WHERE question_id = ? AND media_id = ? AND placement = 'stem' LIMIT 1"
      );
      const insertLinkStmt = db.prepare(`
        INSERT INTO question_media (id, question_id, media_id, placement, option_id, caption, alt_text, transcript, sort_order, duration, metadata_json)
        VALUES (?, ?, ?, 'stem', NULL, ?, ?, NULL, 0, NULL, NULL)
      `);
      const markStemStmt = db.prepare('UPDATE questions SET media_in_stem = 1 WHERE id = ?');

      let questionsMigrated = 0;
      while (qStmt.step()) {
        questionsMigrated += 1;
        const row = qStmt.getAsObject() as Record<string, unknown>;
        const qId = String(row.id || '');
        const imgUrl = row.image_url ? String(row.image_url).trim() : '';
        if (!imgUrl) continue;

        const cleanName = imgUrl.replace(/^media:\/\//i, '');
        const matchedMediaId = mediaFilenameToId.get(cleanName) ?? mediaFilenameToId.get(imgUrl);

        if (matchedMediaId) {
          linkExistsStmt.bind([qId, matchedMediaId]);
          const alreadyLinked = linkExistsStmt.step();
          linkExistsStmt.reset();
          if (!alreadyLinked) {
            const caption = row.image_caption ? String(row.image_caption) : null;
            const linkId = `qm_migr_${qId}_${matchedMediaId}`.slice(0, 128);
            insertLinkStmt.run([linkId, qId, matchedMediaId, caption, caption]);
            markStemStmt.run([qId]);
            legacyMediaConverted += 1;
          }
        } else if (imgUrl.startsWith('media://')) {
          warnings.push(`Question "${qId}" references missing internal media asset "${imgUrl}".`);
        } else {
          warnings.push(
            `Question "${qId}" keeps legacy external image_url "${imgUrl}" (not converted to BLOB).`
          );
        }
      }
      qStmt.free();
      linkExistsStmt.free();
      insertLinkStmt.free();
      markStemStmt.free();

      // 6. Ensure user_progress stays isolated and backward-compatible
      if (!tableExists(db, 'user_progress')) {
        db.run(`
          CREATE TABLE user_progress (
            question_id TEXT PRIMARY KEY,
            selected_option_id TEXT,
            is_submitted INTEGER NOT NULL DEFAULT 0,
            is_marked INTEGER NOT NULL DEFAULT 0,
            is_flagged INTEGER NOT NULL DEFAULT 0,
            is_completed INTEGER NOT NULL DEFAULT 0,
            struck_options_json TEXT NOT NULL DEFAULT '[]',
            note TEXT NOT NULL DEFAULT '',
            time_spent_seconds INTEGER NOT NULL DEFAULT 0,
            session_total_time_spent INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
          );
        `);
      } else {
        ensureUserProgressColumns(db);
      }

      // 7. Record counts and schema_version = 2 only at end of transaction
      const qCountRes = db.exec('SELECT COUNT(*) FROM questions');
      const mCountRes = db.exec('SELECT COUNT(*) FROM media');
      const totalQ = Number(qCountRes?.[0]?.values?.[0]?.[0] ?? 0);
      const totalM = Number(mCountRes?.[0]?.values?.[0]?.[0] ?? 0);

      db.run(
        'UPDATE qbank_meta SET schema_version = 2, question_count = ?, media_count = ?, updated_at = COALESCE(NULLIF(updated_at, \'\'), ?)',
        [totalQ, totalM, nowIso]
      );

      db.run('COMMIT;');
      inTransaction = false;

      return {
        migrated: currentVersion < LATEST_QBANK_SCHEMA_VERSION,
        fromVersion: currentVersion,
        toVersion: LATEST_QBANK_SCHEMA_VERSION,
        questionsMigrated,
        legacyMediaConverted,
        warnings,
      };
    } catch (err) {
      if (inTransaction) {
        try {
          db.run('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`SQLite v1-to-v2 migration failed safely (database rolled back): ${message}`);
    }
  },
};

export async function migrateQBankSqliteBytesToV2(
  bytes: Uint8Array,
  options?: { qbankSlug?: string; sql?: SqlJsStatic }
): Promise<{ bytes: Uint8Array; result: SchemaMigrationResult }> {
  const SQL = options?.sql ?? (await getSqlJs());
  const db = new SQL.Database(bytes);
  try {
    let detectedSlug = options?.qbankSlug || 'migrated-qbank';
    if (tableExists(db, 'qbank_meta')) {
      const m = db.exec('SELECT slug FROM qbank_meta LIMIT 1');
      if (m.length > 0 && m[0].values.length > 0 && m[0].values[0][0]) {
        detectedSlug = String(m[0].values[0][0]);
      }
    }

    const sourceVersion = SqliteV1ToV2Migrator.detectVersion(db);
    const result = SqliteV1ToV2Migrator.migrate(db, {
      sourceVersion,
      targetVersion: 2,
      qbankSlug: detectedSlug,
      preserveLegacyOptionIds: true,
      preserveUserProgress: true,
    });

    db.run('PRAGMA journal_mode = DELETE;');
    return {
      bytes: db.export(),
      result,
    };
  } finally {
    db.close();
  }
}

// ============================================================================
// Export / Build Schema v2 SQLite
// ============================================================================

function resolveMediaBytesForAttachment(
  att: QuestionMediaAttachment,
  explicitMap?: Map<string, Uint8Array> | Record<string, Uint8Array>
): Uint8Array | null {
  const maybeBinary = (att as QuestionMediaAttachment & { binaryData?: Uint8Array }).binaryData;
  if (maybeBinary instanceof Uint8Array && maybeBinary.byteLength > 0) {
    return maybeBinary;
  }

  if (explicitMap instanceof Map) {
    const hit =
      explicitMap.get(att.mediaId) ??
      explicitMap.get(att.filename) ??
      (att.objectUrl ? explicitMap.get(att.objectUrl) : undefined);
    if (hit instanceof Uint8Array && hit.byteLength > 0) return hit;
  } else if (explicitMap && typeof explicitMap === 'object') {
    const hit =
      explicitMap[att.mediaId] ??
      explicitMap[att.filename] ??
      (att.objectUrl ? explicitMap[att.objectUrl] : undefined);
    if (hit instanceof Uint8Array && hit.byteLength > 0) return hit;
  }

  if (att.objectUrl && blobUrlToBytes.has(att.objectUrl)) {
    return blobUrlToBytes.get(att.objectUrl)!;
  }
  if (att.mediaId && mediaKeyToBytes.has(`id:${att.mediaId}`)) {
    return mediaKeyToBytes.get(`id:${att.mediaId}`)!;
  }
  if (att.sha256 && mediaKeyToBytes.has(`sha:${att.sha256}`)) {
    return mediaKeyToBytes.get(`sha:${att.sha256}`)!;
  }
  if (att.filename && mediaKeyToBytes.has(`file:${att.filename}`)) {
    return mediaKeyToBytes.get(`file:${att.filename}`)!;
  }

  return null;
}

export async function buildQBankSqliteBytes(
  meta: {
    slug: string;
    name: string;
    step: string;
    description: string;
    version: string;
    updatedAt?: string;
    createdAt?: string;
  },
  questions: ExamQuestion[],
  progress?: ParsedSQLiteQBank['progress'],
  options?: BuildQBankSqliteOptions
): Promise<Uint8Array> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database();
  try {
    db.run(CREATE_SCHEMA_V2_SQL);

    const nowIso = new Date().toISOString();
    const updatedAt = meta.updatedAt || nowIso;
    const createdAt = meta.createdAt || updatedAt;

    // 1. Collect deduplicated media BLOBs and question_media links first
    const mediaRecords = new Map<
      string,
      {
        mediaId: string;
        filename: string;
        mediaType: QuestionMediaType;
        mimeType: string;
        bytes: Uint8Array;
        fileSize: number;
        sha256: string;
        createdAt: string;
      }
    >();
    const usedFilenames = new Set<string>();
    const questionMediaLinks: Array<{
      id: string;
      questionId: string;
      mediaId: string;
      placement: QuestionMediaPlacement;
      optionId: string | null;
      caption: string | null;
      altText: string | null;
      transcript: string | null;
      sortOrder: number;
      duration: number | null;
      metadataJson: string | null;
    }> = [];
    const stemMediaQuestionIds = new Set<string>();

    const collectAttachment = (
      q: ExamQuestion,
      att: QuestionMediaAttachment,
      fallbackPlacement: QuestionMediaPlacement,
      fallbackOptionId: string | null,
      fallbackIndex: number
    ) => {
      const bytes = resolveMediaBytesForAttachment(att, options?.mediaBlobs);
      if (!bytes || bytes.byteLength === 0) return;

      const digest = sha256Hex(bytes);
      const rawMediaId = String(att.mediaId || `med_${digest.slice(0, 16)}`).trim();
      const mediaId = rawMediaId || `med_${digest.slice(0, 16)}`;

      if (!mediaRecords.has(mediaId)) {
        let filename = sanitizeMediaFilename(
          att.filename,
          `${mediaId}.bin`
        );
        if (usedFilenames.has(filename)) {
          filename = `${mediaId}_${filename}`;
        }
        usedFilenames.add(filename);

        const mimeType =
          String(att.mimeType || '').trim() || inferMimeTypeFromFilename(filename);
        const mediaType =
          att.mediaType || inferMediaTypeFromMimeOrFilename(mimeType, filename);

        mediaRecords.set(mediaId, {
          mediaId,
          filename,
          mediaType,
          mimeType,
          bytes,
          fileSize: bytes.byteLength,
          sha256: digest,
          createdAt: nowIso,
        });
      }

      const placement = att.placement || fallbackPlacement;
      const optionId = placement === 'option' ? att.optionId ?? fallbackOptionId ?? null : null;
      if (placement === 'stem') {
        stemMediaQuestionIds.add(q.id);
      }

      const linkId = `qm_${q.id}_${mediaId}_${placement}_${optionId || 'none'}_${fallbackIndex}`;
      questionMediaLinks.push({
        id: linkId,
        questionId: q.id,
        mediaId,
        placement,
        optionId,
        caption: att.caption ?? null,
        altText: att.altText ?? null,
        transcript: att.transcript ?? null,
        sortOrder: Number.isFinite(att.sortOrder) ? Number(att.sortOrder) : fallbackIndex,
        duration:
          typeof att.durationSeconds === 'number' && Number.isFinite(att.durationSeconds)
            ? att.durationSeconds
            : null,
        metadataJson: att.metadata ? JSON.stringify(att.metadata) : null,
      });
    };

    for (const q of questions) {
      if (Array.isArray(q.media)) {
        q.media.forEach((att, idx) =>
          collectAttachment(q, att, att.placement || 'stem', att.optionId ?? null, idx)
        );
      }
      if (Array.isArray(q.options)) {
        for (const opt of q.options) {
          if (!Array.isArray(opt.media)) continue;
          opt.media.forEach((att, idx) => {
            // Skip duplicate if already included in q.media with same mediaId+placement+optionId
            const dup =
              Array.isArray(q.media) &&
              q.media.some(
                (qm) =>
                  qm.mediaId === att.mediaId &&
                  qm.placement === 'option' &&
                  qm.optionId === opt.id
              );
            if (!dup) {
              collectAttachment(q, att, 'option', opt.id, idx);
            }
          });
        }
      }
      if (
        (!Array.isArray(q.media) || !q.media.some((m) => m.placement === 'stem')) &&
        typeof q.imageUrl === 'string' &&
        q.imageUrl.startsWith('blob:') &&
        blobUrlToBytes.has(q.imageUrl)
      ) {
        const bytes = blobUrlToBytes.get(q.imageUrl)!;
        const digest = sha256Hex(bytes);
        collectAttachment(
          q,
          {
            mediaId: `med_${digest.slice(0, 16)}`,
            filename: `${q.id}_stem.jpg`,
            mimeType: 'image/jpeg',
            mediaType: 'image',
            placement: 'stem',
            caption: q.imageCaption,
            objectUrl: q.imageUrl,
            binaryData: bytes,
          } as QuestionMediaAttachment & { binaryData: Uint8Array },
          'stem',
          null,
          0
        );
      }
    }

    // 2. Insert qbank_meta
    const insertMeta = db.prepare(`
      INSERT OR REPLACE INTO qbank_meta (
        slug, name, step, description, version, schema_version,
        question_count, media_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMeta.run([
      meta.slug,
      meta.name,
      meta.step || 'Step 1',
      meta.description || '',
      meta.version || '1.0.0',
      LATEST_QBANK_SCHEMA_VERSION,
      questions.length,
      mediaRecords.size,
      createdAt,
      updatedAt,
    ]);
    insertMeta.free();

    // 3. Insert questions preserving exact option IDs & nullable peerPercentage
    const insertQuestion = db.prepare(`
      INSERT OR REPLACE INTO questions (
        id, qbank_slug, question_type, stem, clinical_vitals_json, lab_table_json,
        image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json,
        comparison_table_json, references_json, tags_json,
        system, subject, difficulty, high_yield_topic,
        media_in_stem, randomize_options, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of questions) {
      const normalizedOptions: QuestionOption[] = (q.options || []).map((opt) => ({
        id: String(opt.id),
        text: String(opt.text ?? ''),
        peerPercentage: normalizePeerPercentage(opt.peerPercentage),
        ...(opt.label ? { label: opt.label } : {}),
        ...(opt.metadata ? { metadata: opt.metadata } : {}),
      }));

      if (!q.correctOptionId || !findOptionById(normalizedOptions, q.correctOptionId)) {
        throw new Error(
          `Cannot build SQLite: Question "${q.id}" has missing or unmatched correctOptionId "${String(q.correctOptionId ?? '')}".`
        );
      }

      const legacyMediaFilename =
        Array.isArray(q.media)
          ? q.media.find(
              (m) => m.placement === 'stem' && (m.mediaType === 'image' || m.mediaType === 'diagram')
            )?.filename
          : undefined;
      const exportedImageUrl =
        q.imageUrl && !q.imageUrl.startsWith('blob:')
          ? q.imageUrl
          : legacyMediaFilename
          ? `media://${legacyMediaFilename}`
          : null;

      insertQuestion.run([
        q.id,
        meta.slug,
        q.questionType || 'single_best_answer',
        q.stem,
        q.clinicalVitals ? JSON.stringify(q.clinicalVitals) : null,
        q.labTable ? JSON.stringify(q.labTable) : null,
        exportedImageUrl,
        q.imageCaption || null,
        JSON.stringify(normalizedOptions),
        q.correctOptionId,
        q.educationalObjective || '',
        q.explanation || '',
        JSON.stringify(q.incorrectExplanations || {}),
        q.comparisonTable ? JSON.stringify(q.comparisonTable) : null,
        Array.isArray(q.references) && q.references.length > 0
          ? JSON.stringify(q.references)
          : null,
        Array.isArray(q.tags) && q.tags.length > 0 ? JSON.stringify(q.tags) : null,
        q.system || 'General Principles',
        q.subject || 'Pathology',
        q.difficulty || 'Medium',
        q.highYieldTopic || 'Clinical Medicine',
        q.mediaInStem || stemMediaQuestionIds.has(q.id) || Boolean(exportedImageUrl) ? 1 : 0,
        q.randomizeOptions === true ? 1 : 0,
        q.createdAt || createdAt,
        q.updatedAt || updatedAt,
      ]);
    }
    insertQuestion.free();

    // 4. Insert media BLOBs & question_media relationships
    if (mediaRecords.size > 0) {
      const insertMedia = db.prepare(`
        INSERT OR REPLACE INTO media (
          media_id, filename, media_type, mime_type, data, file_size, sha256, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of mediaRecords.values()) {
        insertMedia.run([
          m.mediaId,
          m.filename,
          m.mediaType,
          m.mimeType,
          m.bytes,
          m.fileSize,
          m.sha256,
          m.createdAt,
        ]);
      }
      insertMedia.free();
    }

    if (questionMediaLinks.length > 0) {
      const insertQM = db.prepare(`
        INSERT OR REPLACE INTO question_media (
          id, question_id, media_id, placement, option_id, caption, alt_text,
          transcript, sort_order, duration, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const link of questionMediaLinks) {
        insertQM.run([
          link.id,
          link.questionId,
          link.mediaId,
          link.placement,
          link.optionId,
          link.caption,
          link.altText,
          link.transcript,
          link.sortOrder,
          link.duration,
          link.metadataJson,
        ]);
      }
      insertQM.free();
    }

    // 5. Write user_progress ONLY when progress is provided and includeUserProgress !== false
    const allowProgressWrite =
      Boolean(progress) && options?.includeUserProgress !== false;
    if (allowProgressWrite && progress) {
      const insertProg = db.prepare(`
        INSERT OR REPLACE INTO user_progress (
          question_id, selected_option_id, is_submitted, is_marked,
          is_flagged, is_completed,
          struck_options_json, note, time_spent_seconds, session_total_time_spent, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const [qId, p] of Object.entries(progress)) {
        insertProg.run([
          qId,
          p.selectedOptionId || null,
          p.isSubmitted ? 1 : 0,
          p.isMarked ? 1 : 0,
          p.isFlagged ? 1 : 0,
          p.isCompleted ? 1 : 0,
          JSON.stringify(p.struckOptions || []),
          p.note || '',
          Math.max(0, Math.round(p.timeSpentSeconds ?? 0)),
          Math.max(0, Math.round(p.sessionTotalTimeSpent ?? 0)),
          p.updatedAt || new Date().toISOString(),
        ]);
      }
      insertProg.free();
    }

    return db.export();
  } finally {
    db.close();
  }
}

/**
 * Exports a clean shared/publishable Schema v2 SQLite package with all private
 * student progress explicitly excluded.
 */
export async function exportSharedQBankSqliteBytes(
  meta: {
    slug: string;
    name: string;
    step: string;
    description: string;
    version: string;
    updatedAt?: string;
    createdAt?: string;
  },
  questions: ExamQuestion[],
  options?: Omit<BuildQBankSqliteOptions, 'includeUserProgress'>
): Promise<Uint8Array> {
  return buildQBankSqliteBytes(meta, questions, undefined, {
    ...options,
    includeUserProgress: false,
  });
}

/**
 * Strips any private user_progress rows from an existing SQLite QBank buffer
 * without modifying questions, options, metadata, or media BLOBs.
 */
export async function stripUserProgressFromSqliteBytes(
  bytes: Uint8Array,
  sql?: SqlJsStatic
): Promise<{ bytes: Uint8Array; removedRows: number }> {
  const SQL = sql ?? (await getSqlJs());
  const db = new SQL.Database(bytes);
  try {
    if (!tableExists(db, 'user_progress')) {
      return { bytes, removedRows: 0 };
    }
    const countRes = db.exec('SELECT COUNT(*) FROM user_progress');
    const removedRows = Number(countRes?.[0]?.values?.[0]?.[0] ?? 0);
    if (removedRows === 0) {
      return { bytes, removedRows: 0 };
    }
    db.run('DELETE FROM user_progress;');
    return { bytes: db.export(), removedRows };
  } finally {
    db.close();
  }
}

// ============================================================================
// Parse Schema v1 & Schema v2 SQLite Databases
// ============================================================================

interface LoadedMediaRecord {
  mediaId: string;
  filename: string;
  mediaType: QuestionMediaType;
  mimeType: string;
  bytes: Uint8Array;
  fileSize: number;
  sha256: string;
  objectUrl: string;
}

export async function parseQBankSqliteBytes(
  bytes: Uint8Array,
  fallbackSlug = 'local-qbank',
  fallbackName = 'Imported QBank'
): Promise<ParsedSQLiteQBank> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database(bytes);
  try {
    const warnings: string[] = [];
    const schemaVersion = detectSqliteSchemaVersion(db);

    let meta: ParsedSQLiteQBank['meta'] = {
      slug: fallbackSlug,
      name: fallbackName,
      step: 'Step 1',
      description: 'Local SQLite QBank database',
      version: '1.0.0',
      questionCount: 0,
      mediaCount: 0,
      schemaVersion,
      updatedAt: new Date().toISOString(),
    };

    if (tableExists(db, 'qbank_meta')) {
      const metaCols = getTableColumns(db, 'qbank_meta');
      const selectCols = [
        'slug',
        'name',
        'step',
        'description',
        'version',
        'question_count',
        'updated_at',
        ...(metaCols.has('schema_version') ? ['schema_version'] : []),
        ...(metaCols.has('media_count') ? ['media_count'] : []),
      ];
      const res = db.exec(`SELECT ${selectCols.join(', ')} FROM qbank_meta LIMIT 1`);
      if (res.length > 0 && res[0].values.length > 0) {
        const row = res[0].values[0];
        const colIdx = new Map(selectCols.map((c, i) => [c, i]));
        meta = {
          slug: String(row[colIdx.get('slug')!] || fallbackSlug),
          name: String(row[colIdx.get('name')!] || fallbackName),
          step: String(row[colIdx.get('step')!] || 'Step 1'),
          description: String(row[colIdx.get('description')!] || ''),
          version: String(row[colIdx.get('version')!] || '1.0.0'),
          questionCount: Number(row[colIdx.get('question_count')!] || 0),
          mediaCount: colIdx.has('media_count') ? Number(row[colIdx.get('media_count')!] || 0) : 0,
          schemaVersion: colIdx.has('schema_version')
            ? (Number(row[colIdx.get('schema_version')!] || schemaVersion) >= 2 ? 2 : 1)
            : schemaVersion,
          updatedAt: String(row[colIdx.get('updated_at')!] || new Date().toISOString()),
        };
      }
    }

    // Revoke stale object URLs previously created for this same QBank slug before re-hydrating
    revokeQBankObjectUrls(meta.slug);

    // Load media BLOBs (both v1 and v2 media tables)
    const mediaById = new Map<string, LoadedMediaRecord>();
    const mediaByFilename = new Map<string, LoadedMediaRecord>();
    const mediaByFilenameLower = new Map<string, LoadedMediaRecord>();
    const mediaUrlMap = new Map<string, string>();
    const mediaUrlMapLower = new Map<string, string>();
    const canCreateObjectUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

    if (tableExists(db, 'media')) {
      const mCols = getTableColumns(db, 'media');
      const mStmt = db.prepare('SELECT * FROM media');
      while (mStmt.step()) {
        const mRow = mStmt.getAsObject() as Record<string, unknown>;
        const fname = String(mRow.filename || '').trim();
        const rawBytes = mRow.data;
        if (!fname || !(rawBytes instanceof Uint8Array)) continue;

        const mime =
          String(mRow.mime_type || '').trim() || inferMimeTypeFromFilename(fname);
        const mediaId =
          mCols.has('media_id') && mRow.media_id
            ? String(mRow.media_id).trim()
            : `legacy_${fname}`;
        const mediaType =
          mCols.has('media_type') && mRow.media_type
            ? (String(mRow.media_type) as QuestionMediaType)
            : inferMediaTypeFromMimeOrFilename(mime, fname);
        const hasBytes = rawBytes.byteLength > 0;
        const sha256 =
          mCols.has('sha256') && mRow.sha256
            ? String(mRow.sha256)
            : hasBytes
            ? sha256Hex(rawBytes)
            : '';
        const fileSize =
          mCols.has('file_size') && typeof mRow.file_size === 'number'
            ? Number(mRow.file_size)
            : rawBytes.byteLength;

        const bytesCopy = rawBytes.slice();
        let objectUrl = '';
        if (hasBytes) {
          objectUrl = `media://${fname}`;
          if (canCreateObjectUrl) {
            const blob = new Blob([bytesCopy.buffer], { type: mime });
            objectUrl = URL.createObjectURL(blob);
            registerManagedObjectUrl(meta.slug, objectUrl, bytesCopy);
          }
          registerMediaBlobKey(`id:${mediaId}`, bytesCopy);
          registerMediaBlobKey(`sha:${sha256}`, bytesCopy);
          registerMediaBlobKey(`file:${fname}`, bytesCopy);
        }

        const rec: LoadedMediaRecord = {
          mediaId,
          filename: fname,
          mediaType,
          mimeType: mime,
          bytes: bytesCopy,
          fileSize,
          sha256,
          objectUrl,
        };
        mediaById.set(mediaId, rec);
        mediaByFilename.set(fname, rec);
        mediaByFilenameLower.set(fname.toLowerCase(), rec);
        if (objectUrl) {
          mediaUrlMap.set(fname, objectUrl);
          mediaUrlMap.set(`media://${fname}`, objectUrl);
          mediaUrlMapLower.set(fname.toLowerCase(), objectUrl);
          mediaUrlMapLower.set(`media://${fname.toLowerCase()}`, objectUrl);
        }
      }
      mStmt.free();
    }

    // Load v2 question_media links grouped by question_id
    const attachmentsByQuestionId = new Map<string, QuestionMediaAttachment[]>();
    if (tableExists(db, 'question_media')) {
      const qmStmt = db.prepare(
        'SELECT * FROM question_media ORDER BY sort_order ASC, rowid ASC'
      );
      while (qmStmt.step()) {
        const link = qmStmt.getAsObject() as Record<string, unknown>;
        const qId = String(link.question_id || '').trim();
        const mediaId = String(link.media_id || '').trim();
        const placement = String(link.placement || 'stem') as QuestionMediaPlacement;
        if (!qId || !mediaId) continue;

        const mediaRec = mediaById.get(mediaId);
        if (!mediaRec) {
          warnings.push(
            `Question "${qId}" references missing media_id "${mediaId}" in question_media.`
          );
          continue;
        }

        const rawDuration = link.duration ?? link.duration_seconds;
        const durationSeconds =
          typeof rawDuration === 'number' && Number.isFinite(rawDuration)
            ? rawDuration
            : null;
        const metadata = safeJsonParse<Record<string, unknown> | undefined>(
          link.metadata_json,
          undefined
        );
        const metadataUrlRaw =
          metadata && typeof metadata.url === 'string'
            ? metadata.url.trim()
            : metadata && typeof metadata.publicUrl === 'string'
            ? metadata.publicUrl.trim()
            : '';
        const externalUrl =
          metadataUrlRaw && !metadataUrlRaw.startsWith('blob:') ? metadataUrlRaw : undefined;
        const liveObjectUrl =
          mediaRec.objectUrl && mediaRec.objectUrl.startsWith('blob:')
            ? mediaRec.objectUrl
            : undefined;
        const fallbackUrl =
          externalUrl || liveObjectUrl || (mediaRec.objectUrl ? mediaRec.objectUrl : undefined);

        const attachment: QuestionMediaAttachment = {
          mediaId: mediaRec.mediaId,
          filename: mediaRec.filename,
          mimeType: mediaRec.mimeType,
          mediaType: mediaRec.mediaType,
          placement,
          optionId: link.option_id ? String(link.option_id) : null,
          caption: link.caption ? String(link.caption) : undefined,
          altText: link.alt_text ? String(link.alt_text) : undefined,
          transcript: link.transcript ? String(link.transcript) : undefined,
          durationSeconds,
          sortOrder: Number(link.sort_order ?? 0),
          fileSize: mediaRec.fileSize,
          sha256: mediaRec.sha256,
          checksum: mediaRec.sha256,
          metadata,
          ...(liveObjectUrl ? { objectUrl: liveObjectUrl } : {}),
          ...(fallbackUrl ? { url: fallbackUrl } : {}),
        };

        const existingList = attachmentsByQuestionId.get(qId) || [];
        existingList.push(attachment);
        attachmentsByQuestionId.set(qId, existingList);
      }
      qmStmt.free();
    }

    if (!tableExists(db, 'questions')) {
      throw new Error('SQLite QBank is missing required table "questions".');
    }

    const questions: ExamQuestion[] = [];
    const seenQuestionIds = new Set<string>();
    const stmt = db.prepare('SELECT * FROM questions');
    let rowNumber = 0;

    while (stmt.step()) {
      rowNumber += 1;
      const row = stmt.getAsObject() as Record<string, unknown>;
      const qId = String(row.id ?? '').trim();
      if (!qId) {
        throw new Error(`Malformed question at row #${rowNumber}: missing "id".`);
      }
      if (seenQuestionIds.has(qId)) {
        throw new Error(`Malformed QBank: duplicate question ID "${qId}".`);
      }
      seenQuestionIds.add(qId);

      const parsedOptions = parseStrictJson<unknown[]>(
        row.options_json ?? row.options,
        'options_json',
        qId
      );
      if (!parsedOptions.present || !Array.isArray(parsedOptions.value) || parsedOptions.value.length < 2) {
        throw new Error(
          `Question "${qId}" must have an "options_json" array with at least 2 options.`
        );
      }

      const attachments = attachmentsByQuestionId.get(qId) || [];

      const options: QuestionOption[] = parsedOptions.value.map((rawOpt, optIdx) => {
        if (!rawOpt || typeof rawOpt !== 'object') {
          throw new Error(
            `Question "${qId}" option #${optIdx + 1} is not a valid option object.`
          );
        }
        const item = rawOpt as Record<string, unknown>;
        const rawId = typeof item.id === 'string' ? item.id.trim() : String(item.id ?? '').trim();
        if (!rawId) {
          throw new Error(
            `Question "${qId}" option #${optIdx + 1} has an empty "id".`
          );
        }

        let peerPct: number | null = null;
        if (item.peerPercentage !== null && item.peerPercentage !== undefined && item.peerPercentage !== '') {
          if (
            typeof item.peerPercentage !== 'number' ||
            !Number.isFinite(item.peerPercentage) ||
            item.peerPercentage < 0 ||
            item.peerPercentage > 100
          ) {
            throw new Error(
              `Question "${qId}" option "${rawId}" has invalid peerPercentage (${String(item.peerPercentage)}).`
            );
          }
          peerPct = item.peerPercentage;
        }

        const optionAttachments = attachments.filter(
          (att) => att.placement === 'option' && att.optionId === rawId
        );

        return {
          id: rawId, // Preserve exact case-sensitive option ID (e.g. 'A' or 'opt_01' or 'Opt_A')
          text: String(item.text ?? ''),
          peerPercentage: peerPct,
          ...(typeof item.label === 'string' && item.label.trim()
            ? { label: item.label.trim() }
            : {}),
          ...(optionAttachments.length > 0 ? { media: optionAttachments } : {}),
          ...(item.metadata && typeof item.metadata === 'object'
            ? { metadata: item.metadata as Record<string, unknown> }
            : {}),
        };
      });

      const dupOptIds = findDuplicateOptionIds(options);
      if (dupOptIds.length > 0) {
        throw new Error(
          `Question "${qId}" contains duplicate option ID(s): ${dupOptIds.join(', ')}.`
        );
      }

      const rawCorrectId = row.correct_option_id ?? row.correctOptionId;
      const correctOptionId =
        typeof rawCorrectId === 'string'
          ? rawCorrectId.trim()
          : rawCorrectId != null
          ? String(rawCorrectId).trim()
          : '';
      if (!correctOptionId) {
        throw new Error(
          `Question "${qId}" is missing required "correct_option_id".`
        );
      }
      const matchedCorrect = findOptionById(options, correctOptionId);
      if (!matchedCorrect) {
        throw new Error(
          `Question "${qId}" has invalid correct_option_id "${correctOptionId}" not matching any option ID.`
        );
      }

      const resolveImageRef = (rawRef: string): string | undefined => {
        const direct = mediaUrlMap.get(rawRef);
        if (direct) return direct;
        const stripped = rawRef.replace(/^media:\/\//i, '').replace(/^\.\//, '');
        const byClean = mediaUrlMap.get(stripped) ?? mediaUrlMap.get(`media://${stripped}`);
        if (byClean) return byClean;
        const base = stripped.split(/[?#]/)[0].split('/').pop() || '';
        if (base) {
          const byBase = mediaUrlMap.get(base) ?? mediaUrlMapLower.get(base.toLowerCase());
          if (byBase) return byBase;
        }
        return (
          mediaUrlMapLower.get(rawRef.toLowerCase()) ??
          mediaUrlMapLower.get(stripped.toLowerCase())
        );
      };

      const rawImg = row.image_url ? String(row.image_url).trim() : undefined;
      const resolvedImg = rawImg ? resolveImageRef(rawImg) ?? rawImg : undefined;
      const imageCaption = row.image_caption ? String(row.image_caption) : undefined;

      // Fallback: if question_media table had no entries for this row, check optional row.media_json
      const baseAttachments =
        attachments.length > 0
          ? attachments
          : (() => {
              const rawMediaJson = safeJsonParse<QuestionMediaAttachment[]>(
                row.media_json,
                []
              );
              if (!Array.isArray(rawMediaJson) || rawMediaJson.length === 0) return [];
              return rawMediaJson
                .filter((m) => m && typeof m === 'object')
                .map((m) => {
                  const rec =
                    (m.mediaId ? mediaById.get(m.mediaId) : undefined) ??
                    (m.filename
                      ? mediaByFilename.get(m.filename) ??
                        mediaByFilenameLower.get(m.filename.toLowerCase())
                      : undefined);
                  const liveObj =
                    rec?.objectUrl && rec.objectUrl.startsWith('blob:')
                      ? rec.objectUrl
                      : undefined;
                  const metaUrl =
                    m.metadata && typeof m.metadata.url === 'string'
                      ? m.metadata.url.trim()
                      : '';
                  const cleanUrl =
                    m.url && !String(m.url).startsWith('blob:')
                      ? String(m.url)
                      : metaUrl || liveObj;
                  return {
                    ...m,
                    ...(liveObj ? { objectUrl: liveObj } : {}),
                    ...(cleanUrl ? { url: cleanUrl } : {}),
                  };
                });
            })();

      // If v1/hybrid DB has media://<file> or filename in image_url without a question_media row,
      // synthesize a stem attachment backed by the BLOB so media[] is consistently populated.
      const finalMedia = baseAttachments.slice();
      if (rawImg && !finalMedia.some((m) => m.placement === 'stem')) {
        const cleanName = rawImg.replace(/^media:\/\//i, '').replace(/^\.\//, '');
        const baseName = cleanName.split(/[?#]/)[0].split('/').pop() || cleanName;
        const legacyRec =
          mediaByFilename.get(cleanName) ??
          mediaByFilename.get(baseName) ??
          mediaByFilenameLower.get(cleanName.toLowerCase()) ??
          mediaByFilenameLower.get(baseName.toLowerCase());
        if (legacyRec && legacyRec.objectUrl) {
          finalMedia.push({
            mediaId: legacyRec.mediaId,
            filename: legacyRec.filename,
            mimeType: legacyRec.mimeType,
            mediaType: legacyRec.mediaType,
            placement: 'stem',
            caption: imageCaption,
            altText: imageCaption || 'Clinical exhibit',
            sortOrder: 0,
            fileSize: legacyRec.fileSize,
            sha256: legacyRec.sha256,
            checksum: legacyRec.sha256,
            ...(legacyRec.objectUrl.startsWith('blob:')
              ? { objectUrl: legacyRec.objectUrl }
              : {}),
            url: legacyRec.objectUrl,
          });
        }
      }

      // Populate legacy imageUrl from first stem image when image_url wasn't set on v2 rows
      const firstStemImg = finalMedia.find(
        (m) => m.placement === 'stem' && (m.mediaType === 'image' || m.mediaType === 'diagram')
      );
      const effectiveImageUrl =
        resolvedImg || firstStemImg?.objectUrl || firstStemImg?.url || undefined;
      const effectiveImageCaption = imageCaption || firstStemImg?.caption || undefined;

      const parsedVitals = parseStrictJson<ExamQuestion['clinicalVitals']>(
        row.clinical_vitals_json ?? row.clinicalVitals,
        'clinical_vitals_json',
        qId
      );
      const parsedLabs = parseStrictJson<ExamQuestion['labTable']>(
        row.lab_table_json ?? row.labTable,
        'lab_table_json',
        qId
      );
      const parsedIncorrect = parseStrictJson<Record<string, string>>(
        row.incorrect_explanations_json ?? row.incorrectExplanations,
        'incorrect_explanations_json',
        qId
      );
      const parsedComparison = parseStrictJson<ExamQuestion['comparisonTable']>(
        row.comparison_table_json ?? row.comparisonTable,
        'comparison_table_json',
        qId
      );
      const parsedRefs = parseStrictJson<string[]>(
        row.references_json ?? row.references,
        'references_json',
        qId
      );
      const parsedTags = parseStrictJson<string[]>(
        row.tags_json ?? row.tags,
        'tags_json',
        qId
      );

      questions.push({
        id: qId,
        stem: String(row.stem || ''),
        questionType: row.question_type ? String(row.question_type) : undefined,
        tags: Array.isArray(parsedTags.value) ? parsedTags.value.map(String) : undefined,
        clinicalVitals: parsedVitals.value ?? undefined,
        labTable: parsedLabs.value ?? undefined,
        imageUrl: effectiveImageUrl,
        imageCaption: effectiveImageCaption,
        media: finalMedia.length > 0 ? finalMedia : undefined,
        mediaInStem:
          Number(row.media_in_stem || 0) === 1 ||
          finalMedia.some((m) => m.placement === 'stem') ||
          Boolean(effectiveImageUrl),
        randomizeOptions: Number(row.randomize_options || 0) === 1,
        options,
        correctOptionId: matchedCorrect.id,
        educationalObjective: String(
          row.educational_objective ?? row.educationalObjective ?? ''
        ),
        explanation: String(row.explanation ?? ''),
        incorrectExplanations:
          parsedIncorrect.value && typeof parsedIncorrect.value === 'object'
            ? parsedIncorrect.value
            : {},
        comparisonTable: parsedComparison.value ?? undefined,
        references: Array.isArray(parsedRefs.value)
          ? parsedRefs.value.map(String)
          : undefined,
        system: String(row.system ?? 'General Principles'),
        subject: String(row.subject ?? 'Pathology'),
        difficulty:
          (String(row.difficulty ?? 'Medium') as 'Easy' | 'Medium' | 'Hard') ||
          'Medium',
        highYieldTopic: String(
          row.high_yield_topic ?? row.highYieldTopic ?? 'Clinical Medicine'
        ),
        createdAt: row.created_at ? String(row.created_at) : undefined,
        updatedAt: row.updated_at ? String(row.updated_at) : undefined,
      });
    }
    stmt.free();

    meta.questionCount = questions.length;
    meta.mediaCount = mediaById.size;

    const progress: ParsedSQLiteQBank['progress'] = {};
    if (tableExists(db, 'user_progress')) {
      const pStmt = db.prepare('SELECT * FROM user_progress');
      while (pStmt.step()) {
        const row = pStmt.getAsObject() as Record<string, unknown>;
        const qId = String(row.question_id);
        progress[qId] = {
          selectedOptionId: row.selected_option_id
            ? String(row.selected_option_id)
            : undefined,
          isSubmitted: Number(row.is_submitted) === 1,
          isMarked: Number(row.is_marked) === 1,
          isFlagged: Number(row.is_flagged || 0) === 1,
          isCompleted:
            Number(row.is_completed || 0) === 1 || Number(row.is_submitted) === 1,
          struckOptions: safeJsonParse(row.struck_options_json, []),
          note: row.note ? String(row.note) : '',
          timeSpentSeconds: Number(row.time_spent_seconds || 0),
          sessionTotalTimeSpent: Number(row.session_total_time_spent || 0),
          updatedAt: row.updated_at ? String(row.updated_at) : undefined,
        };
      }
      pStmt.free();
    }

    return { meta, questions, progress, schemaVersion, warnings };
  } finally {
    db.close();
  }
}

export async function updateLocalSqliteProgress(
  bytes: Uint8Array,
  questionId: string,
  entry: QuestionProgressEntry
): Promise<Uint8Array> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database(bytes);
  try {
    if (!tableExists(db, 'user_progress')) {
      db.run(`
        CREATE TABLE IF NOT EXISTS user_progress (
          question_id TEXT PRIMARY KEY,
          selected_option_id TEXT,
          is_submitted INTEGER NOT NULL DEFAULT 0,
          is_marked INTEGER NOT NULL DEFAULT 0,
          is_flagged INTEGER NOT NULL DEFAULT 0,
          is_completed INTEGER NOT NULL DEFAULT 0,
          struck_options_json TEXT NOT NULL DEFAULT '[]',
          note TEXT NOT NULL DEFAULT '',
          time_spent_seconds INTEGER NOT NULL DEFAULT 0,
          session_total_time_spent INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
      `);
    } else {
      ensureUserProgressColumns(db);
    }

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO user_progress (
        question_id, selected_option_id, is_submitted, is_marked,
        is_flagged, is_completed,
        struck_options_json, note, time_spent_seconds, session_total_time_spent, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run([
      questionId,
      entry.selectedOptionId || null,
      entry.isSubmitted ? 1 : 0,
      entry.isMarked ? 1 : 0,
      entry.isFlagged ? 1 : 0,
      entry.isCompleted ? 1 : 0,
      JSON.stringify(entry.struckOptions || []),
      entry.note || '',
      Math.max(0, Math.round(entry.timeSpentSeconds ?? 0)),
      Math.max(0, Math.round(entry.sessionTotalTimeSpent ?? 0)),
      entry.updatedAt || new Date().toISOString(),
    ]);
    stmt.free();
    return db.export();
  } finally {
    db.close();
  }
}

export async function clearLocalSqliteProgress(
  bytes: Uint8Array
): Promise<Uint8Array> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database(bytes);
  try {
    if (!tableExists(db, 'user_progress')) {
      db.run(`
        CREATE TABLE IF NOT EXISTS user_progress (
          question_id TEXT PRIMARY KEY,
          selected_option_id TEXT,
          is_submitted INTEGER NOT NULL DEFAULT 0,
          is_marked INTEGER NOT NULL DEFAULT 0,
          is_flagged INTEGER NOT NULL DEFAULT 0,
          is_completed INTEGER NOT NULL DEFAULT 0,
          struck_options_json TEXT NOT NULL DEFAULT '[]',
          note TEXT NOT NULL DEFAULT '',
          time_spent_seconds INTEGER NOT NULL DEFAULT 0,
          session_total_time_spent INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
      `);
    } else {
      ensureUserProgressColumns(db);
      db.run('DELETE FROM user_progress');
    }
    return db.export();
  } finally {
    db.close();
  }
}
