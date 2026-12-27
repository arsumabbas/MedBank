/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { SqlJsStatic } from 'sql.js';
import type {
  ExamQuestionType,
  QuestionMediaAttachment,
  QuestionMediaPlacement,
  QuestionMediaType,
  QuestionOption,
  SqliteInspectionStats,
} from '../src/types.ts';
import {
  findDuplicateOptionIds,
  findOptionById,
} from '../src/lib/questionHelpers.ts';

export const MAX_SQLITE_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB server limit
const SQLITE_MAGIC_HEADER = 'SQLite format 3\0';
const VALID_MEDIA_TYPES = new Set<string>([
  'image',
  'audio',
  'video',
  'pdf',
  'diagram',
  'other',
]);
const VALID_MEDIA_PLACEMENTS = new Set<string>([
  'stem',
  'option',
  'explanation',
  'reference',
]);

export interface ValidatedSqliteQuestionRow {
  id: string;
  qbank_slug: string;
  question_type: ExamQuestionType;
  stem: string;
  clinical_vitals_json: unknown;
  lab_table_json: unknown;
  image_url: string | null;
  image_caption: string | null;
  options_json: QuestionOption[];
  correct_option_id: string;
  educational_objective: string;
  explanation: string;
  incorrect_explanations_json: Record<string, string>;
  comparison_table_json: unknown;
  references_json: unknown;
  tags_json: string[] | null;
  media_json: QuestionMediaAttachment[];
  media_in_stem: boolean;
  randomize_options: boolean;
  system: string;
  subject: string;
  difficulty: string;
  high_yield_topic: string;
  created_at?: string;
  updated_at?: string;
}

export interface SqliteInspectionReport {
  valid: boolean;
  sha256: string;
  sizeBytes: number;
  integrityCheck: string;
  schemaVersion: number;
  journalMode: string;
  foreignKeyIssues: number;
  stats: SqliteInspectionStats;
  meta: {
    slug: string;
    name: string;
    step: string;
    description: string;
    version: string;
    questionCount: number;
    schemaVersion?: number;
    mediaCount?: number;
  };
  fieldsPresent: string[];
  errors: string[];
  warnings: string[];
  previewQuestions: Array<{
    id: string;
    system: string;
    subject: string;
    difficulty: string;
    highYieldTopic: string;
    stemPreview: string;
    optionCount: number;
    hasReferences: boolean;
    questionType?: ExamQuestionType;
    mediaCount?: number;
    tags?: string[];
  }>;
  extractedQuestions: ValidatedSqliteQuestionRow[];
}

function emptyStats(): SqliteInspectionStats {
  return {
    totalQuestions: 0,
    totalOptions: 0,
    minOptionsPerQuestion: 0,
    maxOptionsPerQuestion: 0,
    avgOptionsPerQuestion: 0,
    questionsWithMedia: 0,
    totalMediaFiles: 0,
    totalMediaBytes: 0,
    imageCount: 0,
    audioCount: 0,
    videoCount: 0,
    pdfCount: 0,
    otherMediaCount: 0,
    missingMediaRefs: 0,
    orphanedMediaCount: 0,
    checksumMismatches: 0,
  };
}

function safeJsonParse<T>(raw: unknown): { value: T | null; ok: boolean } {
  if (raw == null || raw === '') return { value: null, ok: true };
  if (typeof raw !== 'string') return { value: raw as T, ok: true };
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, ok: true };
  try {
    return { value: JSON.parse(trimmed) as T, ok: true };
  } catch {
    return { value: null, ok: false };
  }
}

function inferMediaType(mimeType: string, filename: string): QuestionMediaType {
  const mime = mimeType.toLowerCase();
  const ext = filename.split('.').pop()?.toLowerCase() || '';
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

function isMimeConsistentWithMediaType(
  mediaType: string,
  mimeType: string
): boolean {
  const mime = mimeType.trim().toLowerCase();
  if (!mime || mime === 'application/octet-stream') return true;
  switch (mediaType) {
    case 'image':
      return mime.startsWith('image/');
    case 'diagram':
      return mime === 'image/svg+xml' || mime.startsWith('image/');
    case 'audio':
      return mime.startsWith('audio/') || mime === 'video/mp4'; // m4a sometimes tagged mp4
    case 'video':
      return mime.startsWith('video/');
    case 'pdf':
      return mime === 'application/pdf';
    case 'other':
      return true;
    default:
      return false;
  }
}

export async function inspectAndValidateSqliteBuffer(
  SQL: SqlJsStatic,
  fileBuffer: Buffer,
  fallbackMeta: {
    slug?: string;
    name?: string;
    step?: string;
    description?: string;
    version?: string;
  } = {}
): Promise<SqliteInspectionReport> {
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const sizeBytes = fileBuffer.byteLength;
  const errors: string[] = [];
  const warnings: string[] = [];
  const stats = emptyStats();

  const cleanFallbackSlug = String(fallbackMeta.slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const baseMeta: SqliteInspectionReport['meta'] = {
    slug: cleanFallbackSlug || '',
    name: String(fallbackMeta.name || '').trim(),
    step: String(fallbackMeta.step || 'Step 1').trim() || 'Step 1',
    description: String(fallbackMeta.description || '').trim(),
    version: String(fallbackMeta.version || '1.0.0').trim() || '1.0.0',
    questionCount: 0,
  };

  if (sizeBytes === 0) {
    return {
      valid: false,
      sha256,
      sizeBytes,
      integrityCheck: 'not_run',
      schemaVersion: 1,
      journalMode: 'unknown',
      foreignKeyIssues: 0,
      stats,
      meta: baseMeta,
      fieldsPresent: [],
      errors: ['Uploaded SQLite file is empty (0 bytes).'],
      warnings,
      previewQuestions: [],
      extractedQuestions: [],
    };
  }

  if (sizeBytes > MAX_SQLITE_UPLOAD_BYTES) {
    return {
      valid: false,
      sha256,
      sizeBytes,
      integrityCheck: 'not_run',
      schemaVersion: 1,
      journalMode: 'unknown',
      foreignKeyIssues: 0,
      stats,
      meta: baseMeta,
      fieldsPresent: [],
      errors: [
        `Uploaded SQLite file exceeds maximum allowed size (${Math.round(
          MAX_SQLITE_UPLOAD_BYTES / (1024 * 1024)
        )} MB).`,
      ],
      warnings,
      previewQuestions: [],
      extractedQuestions: [],
    };
  }

  if (
    fileBuffer.byteLength < 100 ||
    fileBuffer.subarray(0, 16).toString('utf8') !== SQLITE_MAGIC_HEADER
  ) {
    return {
      valid: false,
      sha256,
      sizeBytes,
      integrityCheck: 'invalid_header',
      schemaVersion: 1,
      journalMode: 'unknown',
      foreignKeyIssues: 0,
      stats,
      meta: baseMeta,
      fieldsPresent: [],
      errors: ['File does not have a valid SQLite 3 database header.'],
      warnings,
      previewQuestions: [],
      extractedQuestions: [],
    };
  }

  // SQLite file header offsets 18 & 19 denote write/read format versions (2 = WAL mode, 1 = DELETE/legacy).
  const headerWriteVer = fileBuffer[18];
  const headerReadVer = fileBuffer[19];
  const headerIndicatesWal = headerWriteVer === 2 || headerReadVer === 2;
  let journalMode = headerIndicatesWal ? 'wal' : 'delete';

  if (headerIndicatesWal) {
    errors.push(
      'SQLite database uses WAL journal mode (header format version 2). Convert to standalone journal_mode=DELETE before packaging.'
    );
  }

  let db;
  try {
    db = new SQL.Database(new Uint8Array(fileBuffer));
  } catch {
    return {
      valid: false,
      sha256,
      sizeBytes,
      integrityCheck: 'open_failed',
      schemaVersion: 1,
      journalMode,
      foreignKeyIssues: 0,
      stats,
      meta: baseMeta,
      fieldsPresent: [],
      errors: [
        'Unable to open SQLite database (file may be corrupted or truncated).',
      ],
      warnings,
      previewQuestions: [],
      extractedQuestions: [],
    };
  }

  try {
    let integrityCheck = 'unknown';
    try {
      const res = db.exec('PRAGMA integrity_check');
      integrityCheck = String(res?.[0]?.values?.[0]?.[0] ?? '');
      if (integrityCheck !== 'ok') {
        errors.push(`SQLite integrity check failed: ${integrityCheck || 'error'}`);
      }
    } catch {
      integrityCheck = 'failed';
      errors.push('SQLite PRAGMA integrity_check failed (database is malformed).');
    }

    // Check PRAGMA journal_mode runtime state (sql.js in-memory reports 'memory' for non-WAL buffers)
    try {
      const jmRes = db.exec('PRAGMA journal_mode');
      const runtimeJm = String(jmRes?.[0]?.values?.[0]?.[0] ?? '').trim().toLowerCase();
      if (!headerIndicatesWal && runtimeJm && runtimeJm !== 'memory') {
        journalMode = runtimeJm;
      }
    } catch {
      // ignore pragma error
    }

    // Check PRAGMA foreign_key_check
    let foreignKeyIssues = 0;
    try {
      db.run('PRAGMA foreign_keys = ON;');
      const fkRes = db.exec('PRAGMA foreign_key_check');
      if (fkRes.length > 0 && fkRes[0].values.length > 0) {
        foreignKeyIssues = fkRes[0].values.length;
        for (const row of fkRes[0].values.slice(0, 10)) {
          errors.push(
            `Foreign key integrity violation in table "${String(row[0])}" (rowid ${String(row[1])}) referencing "${String(row[2])}".`
          );
        }
      }
    } catch {
      warnings.push('Could not execute PRAGMA foreign_key_check cleanly.');
    }

    const tableExists = (name: string): boolean => {
      const r = db.exec(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='${name.replace(/'/g, "''")}'`
      );
      return r.length > 0 && r[0].values.length > 0;
    };

    const getColumns = (name: string): string[] => {
      if (!tableExists(name)) return [];
      const info = db.exec(`PRAGMA table_info(${name})`);
      return info.length > 0 ? info[0].values.map((r) => String(r[1])) : [];
    };

    if (!tableExists('questions')) {
      errors.push('Required SQLite table "questions" was not found.');
      return {
        valid: false,
        sha256,
        sizeBytes,
        integrityCheck,
        schemaVersion: 1,
        journalMode,
        foreignKeyIssues,
        stats,
        meta: baseMeta,
        fieldsPresent: [],
        errors,
        warnings,
        previewQuestions: [],
        extractedQuestions: [],
      };
    }

    const fieldsPresent = getColumns('questions');
    const fieldSet = new Set(fieldsPresent);

    for (const reqCol of ['id', 'stem', 'options_json', 'correct_option_id']) {
      if (
        !fieldSet.has(reqCol) &&
        !(reqCol === 'options_json' && fieldSet.has('options'))
      ) {
        errors.push(`"questions" table is missing required column "${reqCol}".`);
      }
    }

    // Detect schema version and validate qbank_meta
    const hasQuestionMediaTable = tableExists('question_media');
    const hasMediaTable = tableExists('media');
    const mediaCols = new Set(getColumns('media'));
    const metaCols = new Set(getColumns('qbank_meta'));

    let schemaVersion =
      hasQuestionMediaTable && mediaCols.has('media_id') && fieldSet.has('question_type')
        ? 2
        : 1;
    let declaredMediaCount: number | null = null;

    if (tableExists('qbank_meta')) {
      try {
        const countRes = db.exec('SELECT COUNT(*) FROM qbank_meta');
        const metaRowCount = Number(countRes?.[0]?.values?.[0]?.[0] ?? 0);
        if (metaRowCount === 0) {
          warnings.push('qbank_meta table exists but contains 0 rows.');
        } else if (metaRowCount > 1) {
          warnings.push(
            `qbank_meta table contains ${metaRowCount} rows; expected a single QBank metadata row.`
          );
        }

        const selectCols = [
          'slug',
          'name',
          'step',
          'description',
          'version',
          ...(metaCols.has('schema_version') ? ['schema_version'] : []),
          ...(metaCols.has('media_count') ? ['media_count'] : []),
        ];
        const mRes = db.exec(`SELECT ${selectCols.join(', ')} FROM qbank_meta LIMIT 1`);
        if (mRes.length > 0 && mRes[0].values.length > 0) {
          const m = mRes[0].values[0];
          const colIdx = new Map(selectCols.map((c, i) => [c, i]));
          if (!baseMeta.slug && m[colIdx.get('slug')!]) {
            baseMeta.slug = String(m[colIdx.get('slug')!]).trim().toLowerCase();
          }
          if (!baseMeta.name && m[colIdx.get('name')!]) {
            baseMeta.name = String(m[colIdx.get('name')!]).trim();
          }
          if (!fallbackMeta.step && m[colIdx.get('step')!]) {
            baseMeta.step = String(m[colIdx.get('step')!]).trim();
          }
          if (!fallbackMeta.description && m[colIdx.get('description')!]) {
            baseMeta.description = String(m[colIdx.get('description')!]).trim();
          }
          if (!fallbackMeta.version && m[colIdx.get('version')!]) {
            baseMeta.version = String(m[colIdx.get('version')!]).trim();
          }
          if (colIdx.has('schema_version') && m[colIdx.get('schema_version')!] != null) {
            const ver = Number(m[colIdx.get('schema_version')!]);
            if (ver === 1 || ver === 2) {
              schemaVersion = ver;
            } else {
              errors.push(`Unsupported qbank_meta.schema_version "${String(m[colIdx.get('schema_version')!])}".`);
            }
          }
          if (colIdx.has('media_count') && m[colIdx.get('media_count')!] != null) {
            declaredMediaCount = Number(m[colIdx.get('media_count')!]);
          }
        }
      } catch {
        warnings.push('Could not read optional qbank_meta table cleanly.');
      }
    } else {
      warnings.push(
        'Optional qbank_meta table not present; catalog metadata must be specified explicitly.'
      );
    }

    if (!baseMeta.slug) {
      errors.push(
        'QBank slug is required (either in qbank_meta or request configuration).'
      );
    }
    if (!baseMeta.name) {
      baseMeta.name = baseMeta.slug || 'Imported QBank';
    }

    // Validate media table if present
    interface InspectedMediaRow {
      mediaId: string;
      filename: string;
      mediaType: QuestionMediaType;
      mimeType: string;
      fileSize: number;
      sha256: string;
    }

    const mediaById = new Map<string, InspectedMediaRow>();
    const mediaByFilename = new Map<string, InspectedMediaRow>();
    const referencedMediaIds = new Set<string>();

    if (hasMediaTable) {
      if (schemaVersion >= 2) {
        for (const reqMediaCol of ['media_id', 'filename', 'mime_type', 'data']) {
          if (!mediaCols.has(reqMediaCol)) {
            errors.push(
              `Schema v2 "media" table is missing required column "${reqMediaCol}".`
            );
          }
        }
      }

      const mStmt = db.prepare('SELECT * FROM media');
      let mRowIndex = 0;
      while (mStmt.step()) {
        mRowIndex += 1;
        const mRow = mStmt.getAsObject() as Record<string, unknown>;
        const filename = String(mRow.filename ?? '').trim();
        const mediaId =
          mediaCols.has('media_id') && mRow.media_id != null
            ? String(mRow.media_id).trim()
            : `legacy_${filename || mRowIndex}`;
        const mimeType = String(mRow.mime_type ?? 'application/octet-stream').trim();
        const rawMediaType =
          mediaCols.has('media_type') && mRow.media_type != null
            ? String(mRow.media_type).trim().toLowerCase()
            : inferMediaType(mimeType, filename);

        if (!filename) {
          errors.push(`Media row #${mRowIndex} has an empty "filename".`);
        }
        if (mediaCols.has('media_id') && !String(mRow.media_id ?? '').trim()) {
          errors.push(`Media row #${mRowIndex} ("${filename}") has an empty "media_id".`);
        }
        if (mediaId && mediaById.has(mediaId)) {
          errors.push(`Duplicate media_id "${mediaId}" detected in media table.`);
        }
        if (filename && mediaByFilename.has(filename)) {
          errors.push(`Duplicate filename "${filename}" detected in media table.`);
        }

        if (!VALID_MEDIA_TYPES.has(rawMediaType)) {
          errors.push(
            `Media "${filename || mediaId}" has invalid media_type "${rawMediaType}".`
          );
        } else if (!isMimeConsistentWithMediaType(rawMediaType, mimeType)) {
          errors.push(
            `Media "${filename || mediaId}" MIME type "${mimeType}" conflicts with media_type "${rawMediaType}".`
          );
        }

        const rawBytes = mRow.data;
        if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength === 0) {
          errors.push(
            `Media "${filename || mediaId}" has empty or invalid binary BLOB data.`
          );
          continue;
        }

        const actualSize = rawBytes.byteLength;
        if (mediaCols.has('file_size') && mRow.file_size != null) {
          const declaredSize = Number(mRow.file_size);
          if (!Number.isFinite(declaredSize) || declaredSize !== actualSize) {
            errors.push(
              `Media "${filename || mediaId}" file_size (${String(mRow.file_size)}) does not match actual BLOB size (${actualSize} bytes).`
            );
          }
        }

        const actualSha256 = crypto
          .createHash('sha256')
          .update(rawBytes)
          .digest('hex');
        if (mediaCols.has('sha256')) {
          const storedSha = String(mRow.sha256 ?? '').trim().toLowerCase();
          if (storedSha) {
            if (storedSha !== actualSha256) {
              stats.checksumMismatches += 1;
              errors.push(
                `Media "${filename || mediaId}" failed SHA-256 checksum verification.`
              );
            }
          } else if (schemaVersion >= 2) {
            warnings.push(
              `Media "${filename || mediaId}" has an empty sha256 checksum.`
            );
          }
        }

        stats.totalMediaFiles += 1;
        stats.totalMediaBytes += actualSize;
        if (rawMediaType === 'image' || rawMediaType === 'diagram') {
          stats.imageCount += 1;
        } else if (rawMediaType === 'audio') {
          stats.audioCount += 1;
        } else if (rawMediaType === 'video') {
          stats.videoCount += 1;
        } else if (rawMediaType === 'pdf') {
          stats.pdfCount += 1;
        } else {
          stats.otherMediaCount += 1;
        }

        const info: InspectedMediaRow = {
          mediaId,
          filename,
          mediaType: (VALID_MEDIA_TYPES.has(rawMediaType)
            ? rawMediaType
            : 'other') as QuestionMediaType,
          mimeType,
          fileSize: actualSize,
          sha256: actualSha256,
        };
        if (mediaId) mediaById.set(mediaId, info);
        if (filename) mediaByFilename.set(filename, info);
      }
      mStmt.free();
    }

    if (
      schemaVersion >= 2 &&
      declaredMediaCount !== null &&
      declaredMediaCount !== stats.totalMediaFiles
    ) {
      warnings.push(
        `qbank_meta.media_count (${declaredMediaCount}) differs from media table row count (${stats.totalMediaFiles}).`
      );
    }

    // Load question_media rows first (validate question_id & option_id after questions pass)
    interface RawQuestionMediaLink {
      rowIndex: number;
      id: string;
      questionId: string;
      mediaId: string;
      placement: string;
      optionId: string | null;
      caption?: string;
      altText?: string;
      transcript?: string;
      sortOrder: number;
      durationSeconds: number | null;
      metadata?: Record<string, unknown>;
    }
    const rawQuestionMediaLinks: RawQuestionMediaLink[] = [];

    if (hasQuestionMediaTable) {
      const qmCols = new Set(getColumns('question_media'));
      for (const reqQmCol of ['question_id', 'media_id', 'placement']) {
        if (!qmCols.has(reqQmCol)) {
          errors.push(
            `Schema v2 "question_media" table is missing required column "${reqQmCol}".`
          );
        }
      }

      if (qmCols.has('question_id') && qmCols.has('media_id') && qmCols.has('placement')) {
        const qmStmt = db.prepare(
          'SELECT * FROM question_media ORDER BY sort_order ASC, rowid ASC'
        );
        let linkIdx = 0;
        while (qmStmt.step()) {
          linkIdx += 1;
          const link = qmStmt.getAsObject() as Record<string, unknown>;
          const linkId = String(link.id ?? `qm_row_${linkIdx}`).trim();
          const questionId = String(link.question_id ?? '').trim();
          const mediaId = String(link.media_id ?? '').trim();
          const placement = String(link.placement ?? '').trim().toLowerCase();
          const optionId =
            link.option_id != null && String(link.option_id).trim() !== ''
              ? String(link.option_id).trim()
              : null;

          if (!questionId) {
            errors.push(`question_media row #${linkIdx} has an empty "question_id".`);
            continue;
          }
          if (!mediaId) {
            errors.push(`question_media row #${linkIdx} ("${questionId}") has an empty "media_id".`);
            continue;
          }
          if (!VALID_MEDIA_PLACEMENTS.has(placement)) {
            errors.push(
              `question_media row #${linkIdx} ("${questionId}") has invalid placement "${placement}".`
            );
            continue;
          }
          if (placement === 'option' && !optionId) {
            errors.push(
              `question_media row #${linkIdx} ("${questionId}") has placement="option" without an "option_id".`
            );
            continue;
          }

          const mediaRecord = mediaById.get(mediaId);
          if (!mediaRecord) {
            stats.missingMediaRefs += 1;
            errors.push(
              `Question "${questionId}" references missing media_id "${mediaId}" in question_media.`
            );
            continue;
          }

          referencedMediaIds.add(mediaId);

          const rawDuration = link.duration ?? link.duration_seconds;
          const durationSeconds =
            typeof rawDuration === 'number' && Number.isFinite(rawDuration)
              ? rawDuration
              : null;
          const parsedLinkMeta = safeJsonParse<Record<string, unknown>>(
            link.metadata_json
          );
          if (!parsedLinkMeta.ok) {
            warnings.push(
              `question_media row "${linkId}" has malformed metadata_json.`
            );
          }

          rawQuestionMediaLinks.push({
            rowIndex: linkIdx,
            id: linkId,
            questionId,
            mediaId,
            placement,
            optionId,
            caption: link.caption ? String(link.caption) : undefined,
            altText: link.alt_text ? String(link.alt_text) : undefined,
            transcript: link.transcript ? String(link.transcript) : undefined,
            sortOrder: Number(link.sort_order ?? 0),
            durationSeconds,
            metadata:
              parsedLinkMeta.ok && parsedLinkMeta.value
                ? parsedLinkMeta.value
                : undefined,
          });
        }
        qmStmt.free();
      }
    }

    const linksByQuestion = new Map<string, RawQuestionMediaLink[]>();
    for (const l of rawQuestionMediaLinks) {
      const list = linksByQuestion.get(l.questionId) || [];
      list.push(l);
      linksByQuestion.set(l.questionId, list);
    }

    // Validate all questions
    const extractedQuestions: ValidatedSqliteQuestionRow[] = [];
    const previewQuestions: SqliteInspectionReport['previewQuestions'] = [];
    const seenIds = new Set<string>();
    const validQuestionOptionSets = new Map<string, Set<string>>();

    const canScanQuestions = fieldSet.has('id') && fieldSet.has('stem') && (fieldSet.has('options_json') || fieldSet.has('options')) && fieldSet.has('correct_option_id');

    if (canScanQuestions) {
      const stmt = db.prepare('SELECT * FROM questions');
      let rowIndex = 0;
      let minOpts = Number.POSITIVE_INFINITY;
      let maxOpts = 0;

      while (stmt.step()) {
        rowIndex += 1;
        const r = stmt.getAsObject() as Record<string, unknown>;
        const qId = String(r.id ?? '').trim();
        if (!qId) {
          errors.push(`Question row #${rowIndex} has an empty "id".`);
          if (errors.length >= 40) break;
          continue;
        }
        if (seenIds.has(qId)) {
          errors.push(`Duplicate question ID "${qId}" detected.`);
          if (errors.length >= 40) break;
          continue;
        }
        seenIds.add(qId);

        const stem = String(r.stem ?? '').trim();
        if (!stem) {
          errors.push(`Question "${qId}" has an empty "stem".`);
          if (errors.length >= 40) break;
          continue;
        }

        const parsedOpts = safeJsonParse<unknown[]>(r.options_json ?? r.options);
        if (
          !parsedOpts.ok ||
          !Array.isArray(parsedOpts.value) ||
          parsedOpts.value.length < 2
        ) {
          errors.push(
            `Question "${qId}" must have valid JSON options with at least 2 choices.`
          );
          if (errors.length >= 40) break;
          continue;
        }

        let optionInvalid = false;
        const normalizedOpts: QuestionOption[] = [];
        for (let optIdx = 0; optIdx < parsedOpts.value.length; optIdx++) {
          const rawOpt = parsedOpts.value[optIdx];
          if (!rawOpt || typeof rawOpt !== 'object') {
            errors.push(
              `Question "${qId}" option #${optIdx + 1} must be an object.`
            );
            optionInvalid = true;
            break;
          }
          const item = rawOpt as Record<string, unknown>;
          // CRITICAL: Preserve exact case-sensitive option ID (e.g. 'opt_01', 'Opt_A', 'A')
          const optId = String(item.id ?? '').trim();
          if (!optId) {
            errors.push(
              `Question "${qId}" option #${optIdx + 1} has an empty "id".`
            );
            optionInvalid = true;
            break;
          }
          const optText = String(item.text ?? '').trim();
          if (!optText) {
            errors.push(
              `Question "${qId}" option "${optId}" has empty option text.`
            );
            optionInvalid = true;
            break;
          }

          let peerPct: number | null = null;
          if (
            item.peerPercentage !== null &&
            item.peerPercentage !== undefined &&
            item.peerPercentage !== ''
          ) {
            if (
              typeof item.peerPercentage !== 'number' ||
              !Number.isFinite(item.peerPercentage) ||
              item.peerPercentage < 0 ||
              item.peerPercentage > 100
            ) {
              errors.push(
                `Question "${qId}" option "${optId}" has invalid peerPercentage (${String(item.peerPercentage)}). Must be null or 0..100.`
              );
              optionInvalid = true;
              break;
            }
            peerPct = item.peerPercentage;
          }

          normalizedOpts.push({
            id: optId,
            text: optText,
            peerPercentage: peerPct,
            ...(typeof item.label === 'string' && item.label.trim()
              ? { label: item.label.trim() }
              : {}),
            ...(item.metadata && typeof item.metadata === 'object'
              ? { metadata: item.metadata as Record<string, unknown> }
              : {}),
          });
        }

        if (optionInvalid) {
          if (errors.length >= 40) break;
          continue;
        }

        const dupIds = findDuplicateOptionIds(normalizedOpts);
        if (dupIds.length > 0) {
          errors.push(
            `Question "${qId}" contains duplicate option ID(s): ${dupIds.join(', ')}.`
          );
          if (errors.length >= 40) break;
          continue;
        }

        // Preserve case-sensitive correct_option_id; match exact first, unambiguous legacy A-F fallback
        const rawCorrectOpt = String(
          r.correct_option_id ?? r.correctOptionId ?? ''
        ).trim();
        const matchedCorrectOpt = findOptionById(normalizedOpts, rawCorrectOpt);
        if (!rawCorrectOpt || !matchedCorrectOpt) {
          errors.push(
            `Question "${qId}" has invalid correct_option_id "${rawCorrectOpt}" not matching its options.`
          );
          if (errors.length >= 40) break;
          continue;
        }

        const optIdSet = new Set(normalizedOpts.map((o) => o.id));
        validQuestionOptionSets.set(qId, optIdSet);

        const explanation = String(r.explanation ?? '').trim();
        if (!explanation) {
          warnings.push(`Question "${qId}" is missing a detailed explanation.`);
        }

        const parsedVitals = safeJsonParse(
          r.clinical_vitals_json ?? r.clinicalVitals
        );
        const parsedLabs = safeJsonParse(r.lab_table_json ?? r.labTable);
        const parsedIncorrect = safeJsonParse<Record<string, string>>(
          r.incorrect_explanations_json ?? r.incorrectExplanations
        );
        const parsedComparison = safeJsonParse(
          r.comparison_table_json ?? r.comparisonTable
        );
        const parsedRefs = safeJsonParse(r.references_json ?? r.references);
        const parsedTags = safeJsonParse<string[]>(r.tags_json ?? r.tags);

        if (!parsedIncorrect.ok) {
          errors.push(
            `Question "${qId}" has malformed incorrect_explanations_json.`
          );
          if (errors.length >= 40) break;
          continue;
        }

        const incorrectMap =
          parsedIncorrect.value && typeof parsedIncorrect.value === 'object'
            ? parsedIncorrect.value
            : {};

        // Check for missing incorrect option explanations (warning for v1 compatibility; exact ID match)
        const missingIncorrectLabels = normalizedOpts
          .filter(
            (o) =>
              o.id !== matchedCorrectOpt.id &&
              (!incorrectMap[o.id] || !String(incorrectMap[o.id]).trim())
          )
          .map((o) => o.id);
        if (missingIncorrectLabels.length > 0 && warnings.length < 30) {
          warnings.push(
            `Question "${qId}" is missing incorrect-option explanation(s) for: ${missingIncorrectLabels.join(', ')}.`
          );
        }

        // Validate legacy image_url reference & build QuestionMediaAttachment[]
        const rawImageUrl = r.image_url ? String(r.image_url).trim() : null;
        if (rawImageUrl) {
          if (rawImageUrl.startsWith('media://')) {
            const cleanName = rawImageUrl.replace(/^media:\/\//i, '');
            const mediaRec = mediaByFilename.get(cleanName);
            if (!mediaRec) {
              stats.missingMediaRefs += 1;
              errors.push(
                `Question "${qId}" references missing embedded media "${rawImageUrl}".`
              );
            } else {
              referencedMediaIds.add(mediaRec.mediaId);
            }
          } else {
            warnings.push(
              `Question "${qId}" uses legacy external image_url "${rawImageUrl}" (not embedded as SQLite BLOB).`
            );
          }
        }

        const qLinks = linksByQuestion.get(qId) || [];
        const mediaAttachments: QuestionMediaAttachment[] = [];
        for (const l of qLinks) {
          if (l.placement === 'option' && l.optionId && !optIdSet.has(l.optionId)) {
            errors.push(
              `Question "${qId}" question_media link "${l.id}" targets nonexistent option_id "${l.optionId}".`
            );
            continue;
          }
          const mInfo = mediaById.get(l.mediaId)!;
          mediaAttachments.push({
            mediaId: mInfo.mediaId,
            filename: mInfo.filename,
            mimeType: mInfo.mimeType,
            mediaType: mInfo.mediaType,
            placement: l.placement as QuestionMediaPlacement,
            optionId: l.optionId,
            caption: l.caption,
            altText: l.altText,
            transcript: l.transcript,
            sortOrder: l.sortOrder,
            durationSeconds: l.durationSeconds,
            fileSize: mInfo.fileSize,
            sha256: mInfo.sha256,
            checksum: mInfo.sha256,
            metadata: l.metadata,
          });
        }

        if (mediaAttachments.length > 0 || rawImageUrl) {
          stats.questionsWithMedia += 1;
        }
        stats.totalOptions += normalizedOpts.length;
        minOpts = Math.min(minOpts, normalizedOpts.length);
        maxOpts = Math.max(maxOpts, normalizedOpts.length);

        const tags = Array.isArray(parsedTags.value)
          ? parsedTags.value.map((t) => String(t).trim()).filter(Boolean)
          : null;
        const questionType = String(
          r.question_type ?? r.questionType ?? 'single_best_answer'
        ).trim() || 'single_best_answer';

        const normalizedRow: ValidatedSqliteQuestionRow = {
          id: qId,
          qbank_slug: baseMeta.slug,
          question_type: questionType,
          stem,
          clinical_vitals_json: parsedVitals.ok ? parsedVitals.value : null,
          lab_table_json: parsedLabs.ok ? parsedLabs.value : null,
          image_url: rawImageUrl,
          image_caption: r.image_caption ? String(r.image_caption) : null,
          options_json: normalizedOpts,
          correct_option_id: matchedCorrectOpt.id,
          educational_objective: String(
            r.educational_objective ?? r.educationalObjective ?? ''
          ),
          explanation,
          incorrect_explanations_json: incorrectMap,
          comparison_table_json: parsedComparison.ok
            ? parsedComparison.value
            : null,
          references_json: parsedRefs.ok ? parsedRefs.value : null,
          tags_json: tags,
          media_json: mediaAttachments,
          media_in_stem:
            Number(r.media_in_stem || 0) === 1 ||
            mediaAttachments.some((m) => m.placement === 'stem') ||
            Boolean(rawImageUrl),
          randomize_options: Number(r.randomize_options || 0) === 1,
          system: String(r.system ?? 'General Principles'),
          subject: String(r.subject ?? 'Pathology'),
          difficulty: String(r.difficulty ?? 'Medium'),
          high_yield_topic: String(
            r.high_yield_topic ?? r.highYieldTopic ?? 'Clinical Medicine'
          ),
          ...(r.created_at ? { created_at: String(r.created_at) } : {}),
          ...(r.updated_at ? { updated_at: String(r.updated_at) } : {}),
        };

        extractedQuestions.push(normalizedRow);
        if (previewQuestions.length < 5) {
          previewQuestions.push({
            id: normalizedRow.id,
            system: normalizedRow.system,
            subject: normalizedRow.subject,
            difficulty: normalizedRow.difficulty,
            highYieldTopic: normalizedRow.high_yield_topic,
            stemPreview:
              normalizedRow.stem.length > 140
                ? `${normalizedRow.stem.slice(0, 140)}...`
                : normalizedRow.stem,
            optionCount: normalizedOpts.length,
            hasReferences: Boolean(normalizedRow.references_json),
            questionType: normalizedRow.question_type,
            mediaCount: mediaAttachments.length + (rawImageUrl && mediaAttachments.length === 0 ? 1 : 0),
            tags: tags ?? undefined,
          });
        }
      }
      stmt.free();

      stats.totalQuestions = extractedQuestions.length;
      if (extractedQuestions.length > 0) {
        stats.minOptionsPerQuestion = Number.isFinite(minOpts) ? minOpts : 0;
        stats.maxOptionsPerQuestion = maxOpts;
        stats.avgOptionsPerQuestion =
          Math.round((stats.totalOptions / extractedQuestions.length) * 100) /
          100;
      }

      if (extractedQuestions.length === 0 && errors.length === 0) {
        errors.push('SQLite "questions" table contains 0 questions.');
      }

      // Check for question_media rows referencing nonexistent question_ids (dangling FK)
      for (const link of rawQuestionMediaLinks) {
        if (!seenIds.has(link.questionId)) {
          errors.push(
            `question_media row "${link.id}" references nonexistent question_id "${link.questionId}".`
          );
        }
      }
    }

    // Detect orphaned media rows never linked to any question
    for (const m of mediaById.values()) {
      if (!referencedMediaIds.has(m.mediaId)) {
        stats.orphanedMediaCount += 1;
        warnings.push(
          `Orphaned media record "${m.filename}" (media_id="${m.mediaId}") is not linked to any question.`
        );
      }
    }

    // Warn if private user_progress rows were bundled into an upload package
    if (tableExists('user_progress')) {
      try {
        const upRes = db.exec('SELECT COUNT(*) FROM user_progress');
        const upCount = Number(upRes?.[0]?.values?.[0]?.[0] ?? 0);
        if (upCount > 0) {
          warnings.push(
            `Uploaded SQLite contains ${upCount} private user_progress row(s); shared publishing excludes student progress.`
          );
        }
      } catch {
        // ignore
      }
    }

    baseMeta.questionCount = extractedQuestions.length;
    baseMeta.schemaVersion = schemaVersion;
    baseMeta.mediaCount = stats.totalMediaFiles;

    return {
      valid: errors.length === 0,
      sha256,
      sizeBytes,
      integrityCheck,
      schemaVersion,
      journalMode,
      foreignKeyIssues,
      stats,
      meta: baseMeta,
      fieldsPresent,
      errors,
      warnings: warnings.slice(0, 50),
      previewQuestions,
      extractedQuestions,
    };
  } finally {
    db.close();
  }
}
