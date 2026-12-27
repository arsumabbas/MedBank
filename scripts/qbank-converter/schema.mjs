/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../..');

export const PROTECTED_DB_PATHS = new Set([
  path.resolve(ROOT_DIR, 'public', 'uworld-sample.sqlite'),
  path.resolve(ROOT_DIR, 'public', 'mock-usmle-step1.sqlite'),
]);

export const PROTECTED_SLUGS = new Set(['uworld-sample', 'mock-usmle-step1']);

export const VALID_STEPS = ['Step 1', 'Step 2 CK', 'Step 3'];

export const VALID_SUBJECTS = [
  'Anatomy',
  'Behavioral Science',
  'Biochemistry',
  'Embryology',
  'Genetics',
  'Immunology',
  'Microbiology',
  'Pathology',
  'Pharmacology',
  'Physiology',
];

export const VALID_SYSTEMS = [
  'General Principles',
  'Behavioral Health',
  'Blood & Lymphoreticular',
  'Cardiovascular System',
  'Endocrine System',
  'Gastrointestinal System',
  'Immune System',
  'Multisystem Processes',
  'Musculoskeletal System',
  'Nervous System & Special Senses',
  'Renal & Urinary System',
  'Reproductive System',
  'Respiratory System',
  'Skin & Subcutaneous Tissue',
];

export const VALID_DIFFICULTIES = ['Easy', 'Medium', 'Hard'];
export const VALID_MEDIA_PLACEMENTS = new Set(['stem', 'option', 'explanation', 'reference']);
export const VALID_MEDIA_TYPES = new Set(['image', 'audio', 'video', 'pdf', 'diagram', 'other']);

/** Legacy 5-option list kept only as a backward-compat reference constant, never enforced as a limit. */
export const OPTION_IDS = ['A', 'B', 'C', 'D', 'E'];

/** Nullable peer percentage policy: missing peer percentages remain null (unavailable, never fabricated or forced to 0). */
export const NEUTRAL_PEER_PERCENTAGE = null;

/**
 * Excel-style dynamic option label generator matching src/lib/questionHelpers.ts:
 * 0 -> A, 25 -> Z, 26 -> AA, 27 -> AB, 51 -> AZ, 52 -> BA...
 */
export function getOptionLabel(index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Option index must be a non-negative integer, received: ${String(index)}`);
  }
  let n = index;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Generates a stable internal option ID ('opt_01', 'opt_02', ...).
 */
export function generateStableOptionId(index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Option index must be a non-negative integer, received: ${String(index)}`);
  }
  return `opt_${String(index + 1).padStart(2, '0')}`;
}

export const EXCEL_META_COLUMNS = [
  { key: 'slug', header: 'slug', width: 26 },
  { key: 'name', header: 'name', width: 34 },
  { key: 'step', header: 'step', width: 14 },
  { key: 'version', header: 'version', width: 14 },
  { key: 'description', header: 'description', width: 64 },
];

export const EXCEL_QUESTION_COLUMNS = [
  { key: 'question_id', header: 'question_id', width: 16 },
  { key: 'step', header: 'step', width: 12 },
  { key: 'subject', header: 'subject', width: 18 },
  { key: 'system', header: 'system', width: 28 },
  { key: 'topic', header: 'topic', width: 32 },
  { key: 'difficulty', header: 'difficulty', width: 12 },
  { key: 'question_type', header: 'question_type', width: 20 },
  { key: 'vignette', header: 'vignette', width: 60 },
  { key: 'option_a', header: 'option_a', width: 32 },
  { key: 'option_b', header: 'option_b', width: 32 },
  { key: 'option_c', header: 'option_c', width: 32 },
  { key: 'option_d', header: 'option_d', width: 32 },
  { key: 'option_e', header: 'option_e', width: 32 },
  { key: 'option_f', header: 'option_f', width: 32 },
  { key: 'options_json', header: 'options_json', width: 52 },
  { key: 'correct_answer', header: 'correct_answer', width: 15 },
  { key: 'detailed_explanation', header: 'detailed_explanation', width: 60 },
  { key: 'incorrect_options_explanation', header: 'incorrect_options_explanation', width: 60 },
  { key: 'learning_objective', header: 'learning_objective', width: 48 },
  { key: 'image_filename', header: 'image_filename', width: 26 },
  { key: 'image_caption', header: 'image_caption', width: 34 },
  { key: 'media_json', header: 'media_json', width: 52 },
  { key: 'tags_json', header: 'tags_json', width: 32 },
  { key: 'randomize_options', header: 'randomize_options', width: 18 },
  { key: 'clinical_vitals_json', header: 'clinical_vitals_json', width: 36 },
  { key: 'lab_table_json', header: 'lab_table_json', width: 44 },
  { key: 'comparison_table_json', header: 'comparison_table_json', width: 44 },
  { key: 'references', header: 'references', width: 48 },
];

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

export const CREATE_SCHEMA_SQL = CREATE_SCHEMA_V2_SQL;

export function sanitizeSlug(input) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function matchCanonical(value, allowedList) {
  const cleaned = String(value || '').trim().toLowerCase();
  if (!cleaned) return null;
  return allowedList.find((item) => item.toLowerCase() === cleaned) || null;
}

export function normalizeStep(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const direct = matchCanonical(raw, VALID_STEPS);
  if (direct) return direct;
  if (/^step\s*2(\s*ck)?$/i.test(raw)) return 'Step 2 CK';
  if (/^step\s*1$/i.test(raw)) return 'Step 1';
  if (/^step\s*3$/i.test(raw)) return 'Step 3';
  return null;
}

export function getMimeTypeFromFilename(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.svg':
      return 'image/svg+xml';
    case '.bmp':
      return 'image/bmp';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
      return 'audio/mp4';
    case '.aac':
      return 'audio/aac';
    case '.ogg':
      return 'audio/ogg';
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.pdf':
      return 'application/pdf';
    default:
      return null;
  }
}

export function inferMediaType(mimeType, filename) {
  const mime = String(mimeType || '').toLowerCase();
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (mime === 'image/svg+xml' || ext === '.svg') return 'diagram';
  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.aac', '.ogg'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || ['.mp4', '.webm', '.mov'].includes(ext)) {
    return 'video';
  }
  if (mime === 'application/pdf' || ext === '.pdf') {
    return 'pdf';
  }
  return 'other';
}

export function parseOptionLabelToIndex(label) {
  const upper = String(label || '').trim().toUpperCase();
  if (!/^[A-Z]+$/.test(upper)) return -1;
  let index = 0;
  for (let i = 0; i < upper.length; i++) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

export function formatIncorrectExplanationsText(obj, orderedOptionIds = null) {
  if (!obj || typeof obj !== 'object') return '';
  const keys = Array.isArray(orderedOptionIds) && orderedOptionIds.length > 0
    ? orderedOptionIds.filter((id) => typeof obj[id] === 'string' && obj[id].trim())
    : Object.keys(obj).filter((id) => typeof obj[id] === 'string' && obj[id].trim());
  return keys.map((id) => `${id}: ${obj[id].trim()}`).join('\n');
}

export function parseIncorrectExplanationsInput(raw) {
  const unparsedLines = [];
  if (!raw) {
    return { map: {}, unparsedLines };
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const map = {};
    for (const [k, v] of Object.entries(raw)) {
      const key = String(k).trim();
      if (key && v != null && String(v).trim()) {
        map[key] = String(v).trim();
      }
    }
    return { map, unparsedLines };
  }

  const text = String(raw).trim();
  if (!text) return { map: {}, unparsedLines };

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const map = {};
        for (const [k, v] of Object.entries(parsed)) {
          const key = String(k).trim();
          if (key && v != null && String(v).trim()) {
            map[key] = String(v).trim();
          }
        }
        return { map, unparsedLines };
      }
    } catch {
      unparsedLines.push(`Malformed JSON in incorrect_options_explanation: ${text.slice(0, 120)}`);
      return { map: {}, unparsedLines };
    }
  }

  const map = {};
  let currentKey = null;
  const normalizedText = text.replace(
    /(?<=[.!?;)])\s+(?=(?:[A-Za-z]{1,3}|opt_[0-9]+|[A-Za-z][A-Za-z0-9_-]{1,24})\s*[:)]\s+)/g,
    '\n'
  );
  const lines = normalizedText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([A-Za-z0-9][A-Za-z0-9_-]{0,31})\s*[:.)-]\s+(.+)$/);
    if (match) {
      // Preserve case exactly (important for case-sensitive custom IDs like opt_01 or Opt_Case_A)
      const optKey = match[1].trim();
      const body = match[2].trim();
      if (map[optKey]) {
        unparsedLines.push(`Duplicate incorrect rationale entry for option "${optKey}"`);
      } else {
        map[optKey] = body;
      }
      currentKey = optKey;
    } else if (currentKey && map[currentKey]) {
      map[currentKey] = `${map[currentKey]}\n${line}`;
    } else {
      unparsedLines.push(`Unlabeled incorrect-option line: "${line.slice(0, 100)}"`);
    }
  }
  return { map, unparsedLines };
}

export function parseClinicalVitalsInput(raw) {
  if (!raw) return { vitals: null, errors: [] };
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const allowed = ['bp', 'hr', 'rr', 'temp', 'spo2'];
    const vitals = {};
    const errors = [];
    for (const [k, v] of Object.entries(raw)) {
      const key = k.toLowerCase().trim();
      if (!allowed.includes(key)) {
        errors.push(`Unsupported clinical vitals key "${k}". Allowed: bp, hr, rr, temp, spo2.`);
      } else if (v != null && String(v).trim()) {
        vitals[key] = String(v).trim();
      }
    }
    return {
      vitals: Object.keys(vitals).length > 0 ? vitals : null,
      errors,
    };
  }

  const text = String(raw).trim();
  if (!text) return { vitals: null, errors: [] };

  if (text.startsWith('{')) {
    try {
      return parseClinicalVitalsInput(JSON.parse(text));
    } catch {
      return { vitals: null, errors: [`Malformed clinical_vitals_json: ${text.slice(0, 120)}`] };
    }
  }

  const vitals = {};
  const errors = [];
  const parts = text.split(/\r?\n|[;|]/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const m = part.match(/^([a-zA-Z0-9\s/_-]+?)\s*[:=]\s*(.+)$/);
    if (!m) {
      errors.push(`Unrecognized clinical vitals segment: "${part}"`);
      continue;
    }
    const rawKey = m[1].trim().toLowerCase();
    const val = m[2].trim();
    if (!val) continue;
    if (['bp', 'blood pressure'].includes(rawKey)) vitals.bp = val;
    else if (['hr', 'pulse', 'heart rate'].includes(rawKey)) vitals.hr = val;
    else if (['rr', 'resp', 'respiratory rate', 'respirations'].includes(rawKey)) vitals.rr = val;
    else if (['temp', 'temperature', 't'].includes(rawKey)) vitals.temp = val;
    else if (['spo2', 'o2 sat', 'oxygen saturation', 'sat'].includes(rawKey)) vitals.spo2 = val;
    else errors.push(`Unknown vital sign label "${m[1].trim()}"`);
  }
  return { vitals: Object.keys(vitals).length > 0 ? vitals : null, errors };
}

export function parseJsonField(raw, fieldName) {
  if (raw == null || raw === '') return { value: null, error: null };
  if (typeof raw === 'object') return { value: raw, error: null };
  const text = String(raw).trim();
  if (!text) return { value: null, error: null };
  try {
    return { value: JSON.parse(text), error: null };
  } catch (err) {
    return {
      value: null,
      error: `Invalid JSON in ${fieldName}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function parseTagsInput(raw) {
  if (raw == null || raw === '') return { tags: null, error: null };
  let items = [];
  if (Array.isArray(raw)) {
    items = raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  } else {
    const text = String(raw).trim();
    if (!text) return { tags: null, error: null };
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) {
          return { tags: null, error: 'tags_json must be a JSON array of strings.' };
        }
        items = parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      } catch (err) {
        return {
          tags: null,
          error: `Invalid JSON in tags_json: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    } else {
      items = text
        .split(/[;,|]/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  const unique = Array.from(new Set(items));
  return { tags: unique.length > 0 ? unique : null, error: null };
}

export function parseReferencesInput(raw) {
  if (raw == null || raw === '') return { references: null, error: null };
  let items = [];
  if (Array.isArray(raw)) {
    items = raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  } else {
    const text = String(raw).trim();
    if (!text) return { references: null, error: null };
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) {
          return { references: null, error: 'references JSON must be an array of strings.' };
        }
        items = parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      } catch (err) {
        return {
          references: null,
          error: `Invalid JSON in references: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    } else {
      items = text
        .split(/\r?\n|\s*;\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  for (const item of items) {
    if (/^(javascript|data|vbscript):/i.test(item)) {
      return {
        references: null,
        error: `Unsafe protocol in reference "${item.slice(0, 60)}".`,
      };
    }
  }
  return { references: items.length > 0 ? items : null, error: null };
}

function resolveOptionLookup(options, candidateId) {
  if (typeof candidateId !== 'string' || !candidateId.trim()) return null;
  const exact = options.find((o) => o.id === candidateId);
  if (exact) return exact;
  const trimmed = candidateId.trim();
  const trimmedExact = options.find((o) => o.id === trimmed);
  if (trimmedExact) return trimmedExact;
  // Unambiguous legacy single-letter A-F lookup or display-label lookup
  if (/^[A-F]$/i.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const matches = options.filter((o) => o.id.toUpperCase() === upper);
    if (matches.length === 1) return matches[0];
  }
  const byLabel = options.filter(
    (o, idx) => (o.label || getOptionLabel(idx)).toUpperCase() === trimmed.toUpperCase()
  );
  if (byLabel.length === 1) return byLabel[0];
  return null;
}

export async function validateQBankData({
  meta,
  questions,
  parseIssues = [],
  mediaDir = null,
}) {
  const errors = [];
  const warnings = [];

  for (const issue of parseIssues) {
    const entry = {
      code: issue.code || 'PARSE_ISSUE',
      questionId: issue.questionId || null,
      rowNumber: issue.rowNumber || null,
      field: issue.field || null,
      message: issue.message,
    };
    if (issue.severity === 'warning') {
      warnings.push(entry);
    } else {
      errors.push(entry);
    }
  }

  // 1. Validate QBank Metadata
  const rawSlug = String(meta?.slug || '').trim();
  const cleanSlug = sanitizeSlug(rawSlug);
  const name = String(meta?.name || '').trim();
  const normalizedStep = normalizeStep(meta?.step);
  const version = String(meta?.version || '').trim();
  const description = String(meta?.description || '').trim();

  if (!cleanSlug) {
    errors.push({
      code: 'MISSING_META_SLUG',
      questionId: null,
      rowNumber: 2,
      field: 'slug',
      message: 'QBank metadata is missing a valid "slug" (e.g., custom-step1-qbank).',
    });
  } else if (PROTECTED_SLUGS.has(cleanSlug)) {
    errors.push({
      code: 'PROTECTED_SLUG',
      questionId: null,
      rowNumber: 2,
      field: 'slug',
      message: `Slug "${cleanSlug}" is reserved by an existing protected QBank. Choose a new slug.`,
    });
  }

  if (!name) {
    errors.push({
      code: 'MISSING_META_NAME',
      questionId: null,
      rowNumber: 2,
      field: 'name',
      message: 'QBank metadata is missing "name".',
    });
  }

  if (!normalizedStep) {
    errors.push({
      code: 'INVALID_META_STEP',
      questionId: null,
      rowNumber: 2,
      field: 'step',
      message: `QBank metadata "step" must be one of: ${VALID_STEPS.join(', ')} (got "${meta?.step || ''}").`,
    });
  }

  if (!version) {
    errors.push({
      code: 'MISSING_META_VERSION',
      questionId: null,
      rowNumber: 2,
      field: 'version',
      message: 'QBank metadata is missing "version" (e.g., 1.0.0).',
    });
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    errors.push({
      code: 'NO_QUESTIONS',
      questionId: null,
      rowNumber: null,
      field: null,
      message: 'No questions were found to validate.',
    });
  }

  const seenIds = new Map();
  const normalizedQuestions = [];
  const referencedMediaFiles = new Map(); // filename -> resolved absolute path

  for (let idx = 0; idx < (questions || []).length; idx++) {
    const q = questions[idx] || {};
    const rowNumber = q._rowNumber ?? idx + 2;
    const rawId = String(q.id || q.question_id || '').trim();
    const labelId = rawId || `Row #${rowNumber}`;

    if (!rawId) {
      errors.push({
        code: 'MISSING_QUESTION_ID',
        questionId: labelId,
        rowNumber,
        field: 'question_id',
        message: `Row ${rowNumber}: missing required "question_id".`,
      });
    } else {
      const idKey = rawId.toLowerCase();
      if (seenIds.has(idKey)) {
        errors.push({
          code: 'DUPLICATE_QUESTION_ID',
          questionId: rawId,
          rowNumber,
          field: 'question_id',
          message: `Duplicate question ID "${rawId}" (first seen at row ${seenIds.get(idKey)}, duplicated at row ${rowNumber}).`,
        });
      } else {
        seenIds.set(idKey, rowNumber);
      }
    }

    const qStep = normalizeStep(q.step || normalizedStep);
    if (!qStep) {
      errors.push({
        code: 'INVALID_QUESTION_STEP',
        questionId: labelId,
        rowNumber,
        field: 'step',
        message: `${labelId}: invalid "step" ("${q.step || ''}"). Expected: ${VALID_STEPS.join(', ')}.`,
      });
    } else if (normalizedStep && qStep !== normalizedStep) {
      warnings.push({
        code: 'STEP_MISMATCH_WITH_META',
        questionId: labelId,
        rowNumber,
        field: 'step',
        message: `${labelId}: question step "${qStep}" differs from QBank metadata step "${normalizedStep}".`,
      });
    }

    const canonicalSubject = matchCanonical(q.subject, VALID_SUBJECTS);
    if (!canonicalSubject) {
      errors.push({
        code: 'INVALID_SUBJECT',
        questionId: labelId,
        rowNumber,
        field: 'subject',
        message: `${labelId}: invalid subject "${q.subject || ''}". Allowed: ${VALID_SUBJECTS.join(', ')}.`,
      });
    }

    const canonicalSystem = matchCanonical(q.system, VALID_SYSTEMS);
    if (!canonicalSystem) {
      errors.push({
        code: 'INVALID_SYSTEM',
        questionId: labelId,
        rowNumber,
        field: 'system',
        message: `${labelId}: invalid system "${q.system || ''}". Allowed: ${VALID_SYSTEMS.join(', ')}.`,
      });
    }

    const canonicalDifficulty = matchCanonical(q.difficulty, VALID_DIFFICULTIES);
    if (!canonicalDifficulty) {
      errors.push({
        code: 'INVALID_DIFFICULTY',
        questionId: labelId,
        rowNumber,
        field: 'difficulty',
        message: `${labelId}: invalid difficulty "${q.difficulty || ''}". Allowed: ${VALID_DIFFICULTIES.join(', ')}.`,
      });
    }

    const topic = String(q.topic ?? q.high_yield_topic ?? '').trim();
    if (!topic) {
      errors.push({
        code: 'MISSING_TOPIC',
        questionId: labelId,
        rowNumber,
        field: 'topic',
        message: `${labelId}: missing required "topic".`,
      });
    }

    const stem = String(q.stem ?? q.vignette ?? '').trim();
    if (!stem) {
      errors.push({
        code: 'MISSING_VIGNETTE',
        questionId: labelId,
        rowNumber,
        field: 'vignette',
        message: `${labelId}: missing required clinical "vignette" / stem.`,
      });
    }

    // Dynamic options parsing: options_json > q.options > dynamic option_<label> spreadsheet columns
    let rawOptionCandidates = [];
    const optionsJsonCheck = parseJsonField(q.options_json, 'options_json');
    if (optionsJsonCheck.error) {
      errors.push({
        code: 'INVALID_OPTIONS_JSON',
        questionId: labelId,
        rowNumber,
        field: 'options_json',
        message: `${labelId}: ${optionsJsonCheck.error}`,
      });
    } else if (optionsJsonCheck.value != null) {
      if (!Array.isArray(optionsJsonCheck.value)) {
        errors.push({
          code: 'INVALID_OPTIONS_JSON',
          questionId: labelId,
          rowNumber,
          field: 'options_json',
          message: `${labelId}: options_json must be a JSON array.`,
        });
      } else {
        rawOptionCandidates = optionsJsonCheck.value;
      }
    } else if (Array.isArray(q.options) && q.options.length > 0) {
      rawOptionCandidates = q.options;
    } else {
      const columnOpts = [];
      for (const [k, v] of Object.entries(q)) {
        const m = k.match(/^option_([a-z]+)$/i);
        if (!m) continue;
        const optIdx = parseOptionLabelToIndex(m[1]);
        if (optIdx < 0) continue;
        const textVal = String(v ?? '').trim();
        if (textVal) {
          columnOpts.push({ optIdx, id: getOptionLabel(optIdx), text: textVal, peerPercentage: null });
        }
      }
      columnOpts.sort((a, b) => a.optIdx - b.optIdx);
      rawOptionCandidates = columnOpts.map(({ id, text, peerPercentage }) => ({
        id,
        text,
        peerPercentage,
      }));
    }

    const normalizedOptions = [];
    const seenOptionIds = new Set();
    const seenOptionText = new Map();

    if (rawOptionCandidates.length < 2) {
      errors.push({
        code: 'MISSING_OPTION',
        questionId: labelId,
        rowNumber,
        field: 'options',
        message: `${labelId}: at least 2 non-empty answer options are required (found ${rawOptionCandidates.length}).`,
      });
    }

    for (let oIdx = 0; oIdx < rawOptionCandidates.length; oIdx++) {
      const item = rawOptionCandidates[oIdx];
      const rawOptId =
        item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim()
          : generateStableOptionId(oIdx);
      const optText =
        typeof item === 'string'
          ? item.trim()
          : item && typeof item === 'object'
          ? String(item.text ?? '').trim()
          : '';

      if (seenOptionIds.has(rawOptId)) {
        errors.push({
          code: 'DUPLICATE_OPTION_ID',
          questionId: labelId,
          rowNumber,
          field: 'options',
          message: `${labelId}: duplicate option ID "${rawOptId}". Option IDs must be unique.`,
        });
      } else {
        seenOptionIds.add(rawOptId);
      }

      if (!optText) {
        errors.push({
          code: 'MISSING_OPTION',
          questionId: labelId,
          rowNumber,
          field: 'options',
          message: `${labelId}: option "${rawOptId}" has empty text.`,
        });
      } else {
        const normOpt = optText.toLowerCase();
        if (seenOptionText.has(normOpt)) {
          warnings.push({
            code: 'DUPLICATE_OPTION_TEXT',
            questionId: labelId,
            rowNumber,
            field: 'options',
            message: `${labelId}: option ${rawOptId} has identical text to option ${seenOptionText.get(normOpt)}.`,
          });
        } else {
          seenOptionText.set(normOpt, rawOptId);
        }
      }

      // Preserve nullable peer percentages without inventing values
      let peerPct = null;
      if (item && typeof item === 'object' && item.peerPercentage !== undefined && item.peerPercentage !== null && item.peerPercentage !== '') {
        const numeric = Number(item.peerPercentage);
        if (!Number.isFinite(numeric) || numeric < 0 || numeric > 100) {
          errors.push({
            code: 'INVALID_PEER_PERCENTAGE',
            questionId: labelId,
            rowNumber,
            field: 'options',
            message: `${labelId}: option "${rawOptId}" has invalid peerPercentage (${String(item.peerPercentage)}). Expected null or a number between 0 and 100.`,
          });
        } else {
          peerPct = numeric;
        }
      }

      const optEntry = {
        id: rawOptId,
        text: optText,
        peerPercentage: peerPct,
      };
      if (item && typeof item === 'object' && typeof item.label === 'string' && item.label.trim()) {
        optEntry.label = item.label.trim();
      }
      if (item && typeof item === 'object' && Array.isArray(item.media) && item.media.length > 0) {
        optEntry.media = item.media;
      }
      if (item && typeof item === 'object' && item.metadata && typeof item.metadata === 'object') {
        optEntry.metadata = item.metadata;
      }
      normalizedOptions.push(optEntry);
    }

    // Check gaps when legacy option_a.. columns had blanks between filled letters (e.g. A,B,C,D populated and E missing when intended)
    if (!q.options_json && !Array.isArray(q.options)) {
      let highestIdx = -1;
      for (const [k, v] of Object.entries(q)) {
        const m = k.match(/^option_([a-z]+)$/i);
        if (!m) continue;
        const optIdx = parseOptionLabelToIndex(m[1]);
        if (optIdx >= 0 && String(v ?? '').trim()) {
          highestIdx = Math.max(highestIdx, optIdx);
        }
      }
      for (let expectedIdx = 0; expectedIdx <= highestIdx; expectedIdx++) {
        const lbl = getOptionLabel(expectedIdx);
        const colKey = `option_${lbl.toLowerCase()}`;
        if (!String(q[colKey] ?? '').trim()) {
          errors.push({
            code: 'MISSING_OPTION',
            questionId: labelId,
            rowNumber,
            field: colKey,
            message: `${labelId}: option ${lbl} (${colKey}) is empty while later option ${getOptionLabel(highestIdx)} is populated.`,
          });
        }
      }
    }

    const rawCorrectOpt = String(q.correct_answer ?? q.correct_option_id ?? '').trim();
    const matchedCorrectOpt = resolveOptionLookup(normalizedOptions, rawCorrectOpt);
    const correctOpt = matchedCorrectOpt ? matchedCorrectOpt.id : rawCorrectOpt;

    if (!matchedCorrectOpt) {
      errors.push({
        code: 'INVALID_CORRECT_ANSWER',
        questionId: labelId,
        rowNumber,
        field: 'correct_answer',
        message: `${labelId}: invalid "correct_answer" ("${rawCorrectOpt}"). Must match one of the question's option IDs (${normalizedOptions.map((o) => o.id).join(', ')}).`,
      });
    }

    const explanation = String(q.detailed_explanation ?? q.explanation ?? '').trim();
    if (!explanation) {
      errors.push({
        code: 'MISSING_EXPLANATION',
        questionId: labelId,
        rowNumber,
        field: 'detailed_explanation',
        message: `${labelId}: missing required "detailed_explanation".`,
      });
    }

    const learningObjective = String(q.learning_objective ?? q.educational_objective ?? '').trim();
    if (!learningObjective) {
      errors.push({
        code: 'MISSING_LEARNING_OBJECTIVE',
        questionId: labelId,
        rowNumber,
        field: 'learning_objective',
        message: `${labelId}: missing required "learning_objective".`,
      });
    }

    // Incorrect options rationale validation (maps cleanly to arbitrary option counts & case-sensitive IDs)
    const rawIncorrect = q.incorrect_options_explanation ?? q.incorrect_explanations;
    const parsedInc = parseIncorrectExplanationsInput(rawIncorrect);
    for (const uLine of parsedInc.unparsedLines) {
      errors.push({
        code: 'AMBIGUOUS_INCORRECT_EXPLANATION',
        questionId: labelId,
        rowNumber,
        field: 'incorrect_options_explanation',
        message: `${labelId}: ${uLine}`,
      });
    }

    const filteredIncorrect = {};
    for (const [k, v] of Object.entries(parsedInc.map)) {
      const matchedOpt = resolveOptionLookup(normalizedOptions, k);
      if (!matchedOpt) {
        errors.push({
          code: 'INVALID_INCORRECT_OPTION_KEY',
          questionId: labelId,
          rowNumber,
          field: 'incorrect_options_explanation',
          message: `${labelId}: unexpected option key "${k}" in incorrect explanations.`,
        });
      } else if (matchedCorrectOpt && matchedOpt.id === matchedCorrectOpt.id && v.trim()) {
        errors.push({
          code: 'INCORRECT_RATIONALE_FOR_CORRECT_OPTION',
          questionId: labelId,
          rowNumber,
          field: 'incorrect_options_explanation',
          message: `${labelId}: contains an incorrect-option rationale for "${matchedCorrectOpt.id}", which is marked as the correct answer.`,
        });
      } else {
        filteredIncorrect[matchedOpt.id] = v;
      }
    }

    if (matchedCorrectOpt) {
      for (const opt of normalizedOptions) {
        if (opt.id !== matchedCorrectOpt.id && !String(filteredIncorrect[opt.id] || '').trim()) {
          errors.push({
            code: 'MISSING_INCORRECT_RATIONALE',
            questionId: labelId,
            rowNumber,
            field: 'incorrect_options_explanation',
            message: `${labelId}: missing incorrect-option explanation for option "${opt.id}".`,
          });
        }
      }
    }

    // Optional Clinical Vitals
    const vitalsCheck = parseClinicalVitalsInput(q.clinical_vitals_json ?? q.clinical_vitals);
    for (const vErr of vitalsCheck.errors) {
      errors.push({
        code: 'INVALID_CLINICAL_VITALS',
        questionId: labelId,
        rowNumber,
        field: 'clinical_vitals_json',
        message: `${labelId}: ${vErr}`,
      });
    }

    // Optional Lab Table
    const labCheck = parseJsonField(q.lab_table_json ?? q.lab_table, 'lab_table_json');
    let normalizedLabTable = null;
    if (labCheck.error) {
      errors.push({
        code: 'INVALID_LAB_TABLE',
        questionId: labelId,
        rowNumber,
        field: 'lab_table_json',
        message: `${labelId}: ${labCheck.error}`,
      });
    } else if (labCheck.value != null) {
      if (!Array.isArray(labCheck.value) || labCheck.value.length === 0) {
        errors.push({
          code: 'INVALID_LAB_TABLE',
          questionId: labelId,
          rowNumber,
          field: 'lab_table_json',
          message: `${labelId}: lab_table_json must be a non-empty JSON array of { test, value, reference }.`,
        });
      } else {
        for (let rIdx = 0; rIdx < labCheck.value.length; rIdx++) {
          const row = labCheck.value[rIdx];
          if (
            !row ||
            typeof row !== 'object' ||
            !String(row.test || '').trim() ||
            !String(row.value || '').trim()
          ) {
            errors.push({
              code: 'INVALID_LAB_TABLE_ROW',
              questionId: labelId,
              rowNumber,
              field: 'lab_table_json',
              message: `${labelId}: lab table row #${rIdx + 1} must include non-empty "test" and "value".`,
            });
          }
        }
        normalizedLabTable = labCheck.value.map((row) => ({
          test: String(row.test || '').trim(),
          value: String(row.value || '').trim(),
          reference: String(row.reference ?? '').trim(),
        }));
      }
    }

    // Optional Comparison Table
    const compCheck = parseJsonField(
      q.comparison_table_json ?? q.comparison_table,
      'comparison_table_json'
    );
    let normalizedCompTable = null;
    if (compCheck.error) {
      errors.push({
        code: 'INVALID_COMPARISON_TABLE',
        questionId: labelId,
        rowNumber,
        field: 'comparison_table_json',
        message: `${labelId}: ${compCheck.error}`,
      });
    } else if (compCheck.value != null) {
      const ct = compCheck.value;
      if (
        !ct ||
        typeof ct !== 'object' ||
        !Array.isArray(ct.headers) ||
        ct.headers.length === 0 ||
        !Array.isArray(ct.rows) ||
        ct.rows.length === 0
      ) {
        errors.push({
          code: 'INVALID_COMPARISON_TABLE',
          questionId: labelId,
          rowNumber,
          field: 'comparison_table_json',
          message: `${labelId}: comparison_table_json must have non-empty "headers" and "rows" arrays.`,
        });
      } else {
        const expectedCols = ct.headers.length;
        for (let rIdx = 0; rIdx < ct.rows.length; rIdx++) {
          if (!Array.isArray(ct.rows[rIdx]) || ct.rows[rIdx].length !== expectedCols) {
            errors.push({
              code: 'INVALID_COMPARISON_TABLE_ROW',
              questionId: labelId,
              rowNumber,
              field: 'comparison_table_json',
              message: `${labelId}: comparison table row #${rIdx + 1} has ${Array.isArray(ct.rows[rIdx]) ? ct.rows[rIdx].length : 0} columns, expected ${expectedCols}.`,
            });
          }
        }
        normalizedCompTable = {
          ...(ct.title ? { title: String(ct.title).trim() } : {}),
          headers: ct.headers.map((h) => String(h ?? '').trim()),
          rows: ct.rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : [])),
        };
      }
    }

    // Media attachments validation (legacy single image_filename/image_url + structured media_json/media array)
    const rawImage = String(q.image_filename ?? q.image_url ?? '').trim();
    const imageCaption = String(q.image_caption ?? '').trim() || null;
    const mediaCheck = parseJsonField(q.media_json ?? q.media, 'media_json');
    const resolvedMediaList = [];

    const validateAndRegisterMediaAsset = async ({
      rawRef,
      rawUrl,
      placement = 'stem',
      optionId = null,
      caption = null,
      altText = null,
      transcript = null,
      sortOrder = 0,
      durationSeconds = null,
      mediaId = null,
      fieldName = 'media_json',
    }) => {
      if (!VALID_MEDIA_PLACEMENTS.has(placement)) {
        errors.push({
          code: 'INVALID_MEDIA_PLACEMENT',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: unsupported media placement "${placement}". Allowed: stem, option, explanation, reference.`,
        });
        return null;
      }

      let resolvedOptionId = optionId ? String(optionId).trim() : null;
      if (placement === 'option') {
        const matchedOpt = resolveOptionLookup(normalizedOptions, resolvedOptionId || '');
        if (!matchedOpt) {
          errors.push({
            code: 'INVALID_MEDIA_OPTION_ID',
            questionId: labelId,
            rowNumber,
            field: fieldName,
            message: `${labelId}: option media references unknown optionId "${resolvedOptionId || ''}".`,
          });
          return null;
        }
        resolvedOptionId = matchedOpt.id;
      } else {
        resolvedOptionId = null;
      }

      const refStr = String(rawUrl || rawRef || '').trim();
      if (!refStr) {
        errors.push({
          code: 'MISSING_MEDIA_FILENAME',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: media entry is missing filename or url.`,
        });
        return null;
      }

      if (/^(javascript|vbscript|data:text\/html)/i.test(refStr)) {
        errors.push({
          code: 'UNSAFE_MEDIA_URL',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: unsafe URL protocol in media "${refStr.slice(0, 60)}".`,
        });
        return null;
      }

      if (/^https?:\/\//i.test(refStr) || refStr.startsWith('/images/')) {
        const fname = refStr.split('/').pop() || 'remote-media';
        const mime = getMimeTypeFromFilename(fname) || 'image/jpeg';
        const mType = inferMediaType(mime, fname);
        return {
          mediaId: mediaId || `med_${sanitizeSlug(labelId)}_${resolvedMediaList.length + 1}`,
          filename: fname,
          mimeType: mime,
          mediaType: mType,
          placement,
          optionId: resolvedOptionId,
          caption: caption || undefined,
          altText: altText || caption || undefined,
          transcript: transcript || undefined,
          durationSeconds: durationSeconds ?? undefined,
          sortOrder,
          url: refStr,
          isLocalBlob: false,
        };
      }

      const cleanFile = refStr.replace(/^media:\/\//i, '');
      if (cleanFile.includes('..') || cleanFile.includes('/') || cleanFile.includes('\\')) {
        errors.push({
          code: 'INVALID_IMAGE_FILENAME',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: local media filename "${refStr}" must be a plain filename inside the media directory (no slashes or "..").`,
        });
        return null;
      }

      const mime = getMimeTypeFromFilename(cleanFile);
      if (!mime) {
        errors.push({
          code: 'UNSUPPORTED_MEDIA_FORMAT',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: unsupported media extension for "${cleanFile}". Allowed: images (.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp), audio (.mp3,.wav,.m4a,.aac,.ogg), video (.mp4,.webm,.mov), or .pdf.`,
        });
        return null;
      }

      if (!mediaDir) {
        errors.push({
          code: 'MISSING_MEDIA_DIRECTORY',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: references local media "${cleanFile}" but no media directory was provided or resolved.`,
        });
        return null;
      }

      const candidatePath = path.resolve(mediaDir, cleanFile);
      try {
        const stat = await fs.stat(candidatePath);
        if (!stat.isFile() || stat.size === 0) {
          throw new Error('empty or not a file');
        }
        referencedMediaFiles.set(cleanFile, candidatePath);
        const mType = inferMediaType(mime, cleanFile);
        return {
          mediaId: mediaId || `med_${sanitizeSlug(cleanFile)}`,
          filename: cleanFile,
          mimeType: mime,
          mediaType: mType,
          placement,
          optionId: resolvedOptionId,
          caption: caption || undefined,
          altText: altText || caption || undefined,
          transcript: transcript || undefined,
          durationSeconds: durationSeconds ?? undefined,
          sortOrder,
          fileSize: stat.size,
          url: `media://${cleanFile}`,
          isLocalBlob: true,
        };
      } catch {
        errors.push({
          code: 'MISSING_IMAGE_ASSET',
          questionId: labelId,
          rowNumber,
          field: fieldName,
          message: `${labelId}: referenced media file "${cleanFile}" was not found in "${mediaDir}".`,
        });
        return null;
      }
    };

    if (mediaCheck.error) {
      errors.push({
        code: 'INVALID_MEDIA_JSON',
        questionId: labelId,
        rowNumber,
        field: 'media_json',
        message: `${labelId}: ${mediaCheck.error}`,
      });
    } else if (mediaCheck.value != null) {
      if (!Array.isArray(mediaCheck.value)) {
        errors.push({
          code: 'INVALID_MEDIA_JSON',
          questionId: labelId,
          rowNumber,
          field: 'media_json',
          message: `${labelId}: media_json must be a JSON array.`,
        });
      } else {
        for (let mIdx = 0; mIdx < mediaCheck.value.length; mIdx++) {
          const item = mediaCheck.value[mIdx];
          if (!item || typeof item !== 'object') {
            errors.push({
              code: 'INVALID_MEDIA_JSON',
              questionId: labelId,
              rowNumber,
              field: 'media_json',
              message: `${labelId}: media_json[${mIdx}] must be an object.`,
            });
            continue;
          }
          const validated = await validateAndRegisterMediaAsset({
            rawRef: item.filename || item.url || '',
            rawUrl: item.url || '',
            placement: String(item.placement || 'stem').trim().toLowerCase(),
            optionId: item.optionId ?? item.option_id ?? null,
            caption: item.caption ? String(item.caption).trim() : null,
            altText: item.altText ?? item.alt_text ?? null,
            transcript: item.transcript ? String(item.transcript).trim() : null,
            sortOrder: Number.isFinite(Number(item.sortOrder ?? item.sort_order))
              ? Number(item.sortOrder ?? item.sort_order)
              : mIdx,
            durationSeconds:
              item.durationSeconds != null || item.duration != null
                ? Number(item.durationSeconds ?? item.duration)
                : null,
            mediaId: item.mediaId ?? item.media_id ?? null,
            fieldName: 'media_json',
          });
          if (validated) {
            if (typeof item.mediaType === 'string' && VALID_MEDIA_TYPES.has(item.mediaType)) {
              validated.mediaType = item.mediaType;
            }
            resolvedMediaList.push(validated);
          }
        }
      }
    }

    let resolvedImageUrl = null;
    if (rawImage) {
      const legacyValidated = await validateAndRegisterMediaAsset({
        rawRef: rawImage,
        rawUrl: /^https?:\/\//i.test(rawImage) || rawImage.startsWith('/images/') ? rawImage : '',
        placement: 'stem',
        caption: imageCaption,
        altText: imageCaption || topic,
        sortOrder: 0,
        fieldName: 'image_filename',
      });
      if (legacyValidated) {
        resolvedImageUrl = legacyValidated.url;
        if (!resolvedMediaList.some((m) => m.filename === legacyValidated.filename && m.placement === 'stem')) {
          resolvedMediaList.unshift(legacyValidated);
        }
      }
    } else if (imageCaption && resolvedMediaList.length === 0) {
      warnings.push({
        code: 'CAPTION_WITHOUT_IMAGE',
        questionId: labelId,
        rowNumber,
        field: 'image_caption',
        message: `${labelId}: image_caption provided without an image_filename or stem media.`,
      });
    } else if (!resolvedImageUrl) {
      const firstStemImg = resolvedMediaList.find(
        (m) => m.placement === 'stem' && (m.mediaType === 'image' || m.mediaType === 'diagram')
      );
      if (firstStemImg) {
        resolvedImageUrl = firstStemImg.url;
      }
    }

    const effectiveCaption =
      imageCaption ||
      resolvedMediaList.find((m) => m.placement === 'stem' && m.caption)?.caption ||
      null;

    // Tags, question_type, randomize_options
    const tagsCheck = parseTagsInput(q.tags_json ?? q.tags);
    if (tagsCheck.error) {
      errors.push({
        code: 'INVALID_TAGS',
        questionId: labelId,
        rowNumber,
        field: 'tags_json',
        message: `${labelId}: ${tagsCheck.error}`,
      });
    }

    const questionType =
      String(q.question_type || q.questionType || '').trim() ||
      (resolvedMediaList.length > 0 ? 'multimedia' : 'single_best_answer');

    const rawRand = q.randomize_options ?? q.randomizeOptions;
    const randomizeOptions =
      rawRand === true ||
      rawRand === 1 ||
      String(rawRand || '').trim().toLowerCase() === 'true' ||
      String(rawRand || '').trim() === '1';

    // Optional Educational References
    const refCheck = parseReferencesInput(q.references ?? q.references_json);
    if (refCheck.error) {
      errors.push({
        code: 'INVALID_REFERENCE',
        questionId: labelId,
        rowNumber,
        field: 'references',
        message: `${labelId}: ${refCheck.error}`,
      });
    }

    // Mirror option-level media back into normalizedOptions[i].media if helpful
    for (const opt of normalizedOptions) {
      const optAttachments = resolvedMediaList.filter(
        (m) => m.placement === 'option' && m.optionId === opt.id
      );
      if (optAttachments.length > 0) {
        opt.media = optAttachments.map((m) => ({
          mediaId: m.mediaId,
          filename: m.filename,
          mimeType: m.mimeType,
          mediaType: m.mediaType,
          placement: 'option',
          optionId: opt.id,
          caption: m.caption,
          altText: m.altText,
          transcript: m.transcript,
          sortOrder: m.sortOrder,
          durationSeconds: m.durationSeconds,
          url: m.url,
        }));
      }
    }

    normalizedQuestions.push({
      id: rawId,
      qbank_slug: cleanSlug,
      question_type: questionType,
      step: qStep || normalizedStep || 'Step 1',
      stem,
      clinical_vitals: vitalsCheck.vitals,
      lab_table: normalizedLabTable,
      image_url: resolvedImageUrl,
      image_filename_raw: rawImage || null,
      image_caption: effectiveCaption,
      media: resolvedMediaList,
      media_in_stem: resolvedMediaList.some((m) => m.placement === 'stem'),
      randomize_options: randomizeOptions,
      tags: tagsCheck.tags,
      options: normalizedOptions,
      correct_option_id: correctOpt,
      educational_objective: learningObjective,
      explanation,
      incorrect_explanations: filteredIncorrect,
      comparison_table: normalizedCompTable,
      references: refCheck.references,
      system: canonicalSystem || '',
      subject: canonicalSubject || '',
      difficulty: canonicalDifficulty || 'Medium',
      high_yield_topic: topic,
    });
  }

  const valid = errors.length === 0;
  return {
    valid,
    generatedAt: new Date().toISOString(),
    summary: {
      slug: cleanSlug || rawSlug || null,
      name: name || null,
      step: normalizedStep || meta?.step || null,
      version: version || null,
      schemaVersion: 2,
      totalQuestions: normalizedQuestions.length,
      errorCount: errors.length,
      warningCount: warnings.length,
      embeddedMediaCount: referencedMediaFiles.size,
      totalMediaAttachments: normalizedQuestions.reduce(
        (sum, item) => sum + (item.media?.length || 0),
        0
      ),
      optionCountRange:
        normalizedQuestions.length > 0
          ? {
              min: Math.min(...normalizedQuestions.map((q) => q.options.length)),
              max: Math.max(...normalizedQuestions.map((q) => q.options.length)),
            }
          : { min: 0, max: 0 },
      peerPercentagePolicy:
        'nullable (null when unavailable; preserves explicit 0-100 percentages without inventing values)',
      status: valid ? 'PASS' : 'FAIL',
    },
    errors,
    warnings,
    normalizedMeta: {
      slug: cleanSlug,
      name,
      step: normalizedStep || 'Step 1',
      version: version || '1.0.0',
      description,
    },
    normalizedQuestions,
    referencedMediaFiles,
  };
}

export function formatValidationReportMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# QBank Conversion Validation Report`,
    ``,
    `- **Status**: **${s.status}**`,
    `- **Schema Version**: v${s.schemaVersion || 2}`,
    `- **Generated At**: ${report.generatedAt}`,
    `- **QBank Slug**: \`${s.slug || '(missing)'}\``,
    `- **QBank Name**: ${s.name || '(missing)'}`,
    `- **Step**: ${s.step || '(missing)'}`,
    `- **Version**: ${s.version || '(missing)'}`,
    `- **Questions Checked**: ${s.totalQuestions}`,
    `- **Option Count Range**: ${s.optionCountRange?.min ?? 0}–${s.optionCountRange?.max ?? 0} options`,
    `- **Blocking Errors**: ${s.errorCount}`,
    `- **Warnings**: ${s.warningCount}`,
    `- **Embedded Media Assets**: ${s.embeddedMediaCount}`,
    `- **Peer Percentage Policy**: ${s.peerPercentagePolicy}`,
    ``,
  ];

  if (report.errors.length > 0) {
    lines.push(`## Blocking Errors (${report.errors.length})`, ``);
    report.errors.forEach((e, idx) => {
      const loc = [
        e.questionId ? `ID=${e.questionId}` : null,
        e.rowNumber ? `Row=${e.rowNumber}` : null,
        e.field ? `Field=${e.field}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      lines.push(`${idx + 1}. **[${e.code}]**${loc ? ` (${loc})` : ''}: ${e.message}`);
    });
    lines.push(``);
  } else {
    lines.push(`## Blocking Errors`, ``, `None — all validation checks passed.`, ``);
  }

  if (report.warnings.length > 0) {
    lines.push(`## Warnings / Manual Review Notes (${report.warnings.length})`, ``);
    report.warnings.forEach((w, idx) => {
      const loc = [
        w.questionId ? `ID=${w.questionId}` : null,
        w.rowNumber ? `Row=${w.rowNumber}` : null,
        w.field ? `Field=${w.field}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      lines.push(`${idx + 1}. **[${w.code}]**${loc ? ` (${loc})` : ''}: ${w.message}`);
    });
    lines.push(``);
  }

  if (report.sqliteVerification) {
    const v = report.sqliteVerification;
    lines.push(
      `## SQLite Verification`,
      ``,
      `- **Output File**: \`${v.outputPath}\``,
      `- **Schema Version**: v${v.schemaVersion || 2}`,
      `- **Size**: ${v.sizeBytes} bytes`,
      `- **PRAGMA integrity_check**: \`${v.integrityCheck}\``,
      `- **PRAGMA foreign_key_check issues**: ${v.foreignKeyIssues ?? 0}`,
      `- **Meta Question Count**: ${v.metaQuestionCount}`,
      `- **Rows Read Back**: ${v.readbackQuestionCount}`,
      `- **Required Fields Check**: ${v.requiredFieldsValid ? 'PASS' : 'FAIL'}`,
      `- **JSON Validity Check**: ${v.jsonValid ? 'PASS' : 'FAIL'}`,
      `- **Embedded Media Readback**: ${v.mediaVerifiedCount} / ${v.expectedMediaCount} verified`,
      ``
    );
  }

  return lines.join('\n');
}

export async function writeValidationReport(report, basePathWithoutExt) {
  await fs.mkdir(path.dirname(basePathWithoutExt), { recursive: true });
  const jsonPath = `${basePathWithoutExt}.validation.json`;
  const mdPath = `${basePathWithoutExt}.validation.md`;

  const serializable = {
    generatedAt: report.generatedAt,
    valid: report.valid,
    summary: report.summary,
    errors: report.errors,
    warnings: report.warnings,
    ...(report.sqliteVerification ? { sqliteVerification: report.sqliteVerification } : {}),
  };

  await fs.writeFile(jsonPath, JSON.stringify(serializable, null, 2), 'utf8');
  await fs.writeFile(mdPath, formatValidationReportMarkdown(report), 'utf8');
  return { jsonPath, mdPath };
}

export async function buildAndVerifySqlite({
  meta,
  questions,
  referencedMediaFiles,
  outputPath,
  overwrite = false,
}) {
  const absOut = path.resolve(outputPath);
  if (PROTECTED_DB_PATHS.has(absOut)) {
    throw new Error(`Refusing to write to protected existing database: ${absOut}`);
  }
  if (PROTECTED_SLUGS.has(meta.slug)) {
    throw new Error(`Refusing to generate database with protected slug "${meta.slug}".`);
  }

  if (!overwrite) {
    try {
      await fs.access(absOut);
      throw new Error(
        `Output SQLite database already exists at "${absOut}". Pass --force to overwrite explicitly.`
      );
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        // Safe: file does not exist yet
      } else {
        throw err;
      }
    }
  }

  const SQL = await initSqlJs({
    locateFile: (file) => path.join(ROOT_DIR, 'node_modules/sql.js/dist', file),
  });

  const db = new SQL.Database();
  let exportedBytes;

  try {
    db.run(CREATE_SCHEMA_V2_SQL);
    const nowIso = new Date().toISOString();

    const mediaIdByFilename = new Map();
    if (referencedMediaFiles && referencedMediaFiles.size > 0) {
      const mStmt = db.prepare(`
        INSERT OR REPLACE INTO media (
          media_id, filename, media_type, mime_type, data, file_size, sha256, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let mediaIdx = 0;
      for (const [filename, filePath] of referencedMediaFiles.entries()) {
        mediaIdx += 1;
        const buf = await fs.readFile(filePath);
        const bytes = new Uint8Array(buf);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        const mime = getMimeTypeFromFilename(filename) || 'application/octet-stream';
        const mType = inferMediaType(mime, filename);
        const mediaId = `med_${sha.slice(0, 12)}_${mediaIdx}`;
        mediaIdByFilename.set(filename, mediaId);
        mStmt.run([mediaId, filename, mType, mime, bytes, bytes.byteLength, sha, nowIso]);
      }
      mStmt.free();
    }

    const metaStmt = db.prepare(`
      INSERT OR REPLACE INTO qbank_meta (
        slug, name, step, description, version, schema_version, question_count, media_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    metaStmt.run([
      meta.slug,
      meta.name,
      meta.step,
      meta.description || '',
      meta.version || '1.0.0',
      2,
      questions.length,
      mediaIdByFilename.size,
      nowIso,
      nowIso,
    ]);
    metaStmt.free();

    const qStmt = db.prepare(`
      INSERT OR REPLACE INTO questions (
        id, qbank_slug, question_type, stem, clinical_vitals_json, lab_table_json,
        image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json,
        comparison_table_json, references_json, tags_json,
        system, subject, difficulty, high_yield_topic,
        media_in_stem, randomize_options, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const qmStmt = db.prepare(`
      INSERT OR REPLACE INTO question_media (
        id, question_id, media_id, placement, option_id, caption, alt_text, transcript, sort_order, duration, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let qmCounter = 0;
    for (const q of questions) {
      const stripMediaUrlOpts = q.options.map((opt) => {
        const cleanOpt = {
          id: opt.id,
          text: opt.text,
          peerPercentage: opt.peerPercentage ?? null,
        };
        if (opt.label) cleanOpt.label = opt.label;
        if (opt.metadata) cleanOpt.metadata = opt.metadata;
        return cleanOpt;
      });

      qStmt.run([
        q.id,
        meta.slug,
        q.question_type || 'single_best_answer',
        q.stem,
        q.clinical_vitals ? JSON.stringify(q.clinical_vitals) : null,
        q.lab_table ? JSON.stringify(q.lab_table) : null,
        q.image_url || null,
        q.image_caption || null,
        JSON.stringify(stripMediaUrlOpts),
        q.correct_option_id,
        q.educational_objective,
        q.explanation,
        JSON.stringify(q.incorrect_explanations),
        q.comparison_table ? JSON.stringify(q.comparison_table) : null,
        q.references ? JSON.stringify(q.references) : null,
        q.tags && q.tags.length > 0 ? JSON.stringify(q.tags) : null,
        q.system,
        q.subject,
        q.difficulty,
        q.high_yield_topic,
        q.media_in_stem ? 1 : 0,
        q.randomize_options ? 1 : 0,
        nowIso,
        nowIso,
      ]);

      for (let mIdx = 0; mIdx < (q.media || []).length; mIdx++) {
        const att = q.media[mIdx];
        let mediaId = att.filename ? mediaIdByFilename.get(att.filename) : null;
        if (!mediaId && att.url && !att.isLocalBlob) {
          // Remote media URL still needs a media catalog row if linked via question_media,
          // OR skip FK insert when no local binary BLOB is present if remote-only URL isn't in media table.
          // To preserve FK + round-trip remote attachments cleanly, store a metadata placeholder only when needed?
          // Wait: media.data is BLOB NOT NULL; store empty Uint8Array with sha256='' and metadata_json { remoteUrl }!
          mediaId = `remote_${crypto
            .createHash('sha256')
            .update(att.url)
            .digest('hex')
            .slice(0, 12)}`;
          const rStmt = db.prepare(`
            INSERT OR IGNORE INTO media (
              media_id, filename, media_type, mime_type, data, file_size, sha256, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          rStmt.run([
            mediaId,
            att.filename || `remote_${mediaId}`,
            att.mediaType || 'image',
            att.mimeType || 'image/jpeg',
            new Uint8Array(0),
            0,
            '',
            nowIso,
          ]);
          rStmt.free();
        }
        if (!mediaId) continue;
        qmCounter += 1;
        const metaJson =
          att.url && !att.url.startsWith('media://')
            ? JSON.stringify({ url: att.url })
            : null;
        qmStmt.run([
          `qm_${qmCounter}`,
          q.id,
          mediaId,
          att.placement || 'stem',
          att.optionId || null,
          att.caption || null,
          att.altText || null,
          att.transcript || null,
          att.sortOrder ?? mIdx,
          att.durationSeconds ?? null,
          metaJson,
        ]);
      }
    }
    qStmt.free();
    qmStmt.free();

    exportedBytes = db.export();
  } finally {
    db.close();
  }

  // Independent readback verification on exported bytes
  const verifyDb = new SQL.Database(exportedBytes);
  let verification;
  try {
    verifyDb.run('PRAGMA foreign_keys = ON;');
    const integrityRes = verifyDb.exec('PRAGMA integrity_check');
    const integrityCheck = String(integrityRes?.[0]?.values?.[0]?.[0] ?? '');
    if (integrityCheck !== 'ok') {
      throw new Error(`PRAGMA integrity_check failed: ${integrityCheck}`);
    }

    const fkRes = verifyDb.exec('PRAGMA foreign_key_check');
    const fkIssues = fkRes?.[0]?.values?.length ?? 0;
    if (fkIssues > 0) {
      throw new Error(`PRAGMA foreign_key_check detected ${fkIssues} violation(s).`);
    }

    const metaRows = verifyDb.exec(
      'SELECT slug, name, step, version, question_count, schema_version FROM qbank_meta'
    );
    if (metaRows.length === 0 || metaRows[0].values.length !== 1) {
      throw new Error('Verification failed: qbank_meta row missing.');
    }
    const metaRow = metaRows[0].values[0];
    const metaQuestionCount = Number(metaRow[4]);
    const schemaVersion = Number(metaRow[5] || 2);

    const qRows = verifyDb.exec('SELECT * FROM questions');
    const cols = qRows[0]?.columns || [];
    const values = qRows[0]?.values || [];
    const readbackQuestionCount = values.length;

    if (readbackQuestionCount !== questions.length || metaQuestionCount !== questions.length) {
      throw new Error(
        `Question count mismatch: input=${questions.length}, meta=${metaQuestionCount}, readback=${readbackQuestionCount}`
      );
    }

    const mediaMap = new Map();
    const mRes = verifyDb.exec('SELECT filename, mime_type, length(data), media_id FROM media');
    if (mRes.length > 0) {
      for (const mRow of mRes[0].values) {
        mediaMap.set(String(mRow[0]), {
          mimeType: String(mRow[1]),
          byteLength: Number(mRow[2]),
          mediaId: String(mRow[3]),
        });
      }
    }

    let requiredFieldsValid = true;
    let jsonValid = true;

    for (const rowVals of values) {
      const row = Object.fromEntries(cols.map((c, i) => [c, rowVals[i]]));
      const reqTextCols = [
        'id',
        'qbank_slug',
        'stem',
        'options_json',
        'correct_option_id',
        'educational_objective',
        'explanation',
        'incorrect_explanations_json',
        'system',
        'subject',
        'difficulty',
        'high_yield_topic',
      ];
      for (const col of reqTextCols) {
        if (typeof row[col] !== 'string' || !row[col].trim()) {
          requiredFieldsValid = false;
          throw new Error(`Verification failed: empty required field "${col}" in question "${row.id}"`);
        }
      }

      try {
        const opts = JSON.parse(row.options_json);
        if (!Array.isArray(opts) || opts.length < 2) {
          throw new Error('options_json must contain at least 2 options');
        }
        const seenOpt = new Set();
        for (const o of opts) {
          if (!o || typeof o.id !== 'string' || !o.id) {
            throw new Error(`Invalid option id in ${row.id}`);
          }
          if (seenOpt.has(o.id)) {
            throw new Error(`Duplicate option id ${o.id} in ${row.id}`);
          }
          seenOpt.add(o.id);
          if (o.peerPercentage !== null && o.peerPercentage !== undefined) {
            if (typeof o.peerPercentage !== 'number' || !Number.isFinite(o.peerPercentage) || o.peerPercentage < 0 || o.peerPercentage > 100) {
              throw new Error(`Invalid peerPercentage=${o.peerPercentage} in ${row.id}`);
            }
          }
        }
        if (!opts.some((o) => o.id === row.correct_option_id)) {
          throw new Error(`correct_option_id "${row.correct_option_id}" not found in options of ${row.id}`);
        }
        const inc = JSON.parse(row.incorrect_explanations_json);
        if (!inc || typeof inc !== 'object' || Array.isArray(inc)) {
          throw new Error('incorrect_explanations_json is not an object');
        }
        if (row.clinical_vitals_json != null) JSON.parse(row.clinical_vitals_json);
        if (row.lab_table_json != null) JSON.parse(row.lab_table_json);
        if (row.comparison_table_json != null) JSON.parse(row.comparison_table_json);
        if (row.references_json != null) JSON.parse(row.references_json);
        if (row.tags_json != null) JSON.parse(row.tags_json);
      } catch (err) {
        jsonValid = false;
        throw new Error(
          `JSON verification failed on question "${row.id}": ${err instanceof Error ? err.message : String(err)}`
        );
      }

      if (typeof row.image_url === 'string' && row.image_url.startsWith('media://')) {
        const fname = row.image_url.slice('media://'.length);
        const mediaEntry = mediaMap.get(fname);
        if (!mediaEntry || mediaEntry.byteLength <= 0) {
          throw new Error(`Embedded media verification failed for "${fname}" in question "${row.id}"`);
        }
      }
    }

    verification = {
      outputPath: path.relative(ROOT_DIR, absOut) || absOut,
      schemaVersion,
      sizeBytes: exportedBytes.byteLength,
      integrityCheck,
      foreignKeyIssues: fkIssues,
      metaQuestionCount,
      readbackQuestionCount,
      requiredFieldsValid,
      jsonValid,
      expectedMediaCount: referencedMediaFiles ? referencedMediaFiles.size : 0,
      mediaVerifiedCount: Array.from(mediaMap.values()).filter((m) => m.byteLength > 0).length,
    };
  } finally {
    verifyDb.close();
  }

  await fs.mkdir(path.dirname(absOut), { recursive: true });
  await fs.writeFile(absOut, Buffer.from(exportedBytes));

  return verification;
}
