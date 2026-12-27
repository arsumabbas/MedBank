#!/usr/bin/env node
/**
 * Generates public/uworld-sample.sqlite with 32 UWorld-style USMLE Step 1 vignettes
 * across all 10 Subjects and 14 Organ Systems (including clinical images).
 *
 * Run: npx tsx scripts/generate-uworld-sample.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { SAMPLE_QUESTIONS } from '../src/data/sampleQuestions.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'uworld-sample.sqlite');

const SLUG = 'uworld-sample';
const NAME = 'UWorld Sample QBank (Step 1)';
const STEP = 'Step 1';
const VERSION = '1.0.0';

function toUWorldSampleId(rawId, index) {
  const digits = String(rawId || '').replace(/[^0-9]/g, '');
  return digits ? `UW-${digits}` : `UW-${1001 + index}`;
}

async function main() {
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(ROOT_DIR, 'node_modules/sql.js/dist', file),
  });
  const db = new SQL.Database();

  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS qbank_meta (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        step TEXT NOT NULL DEFAULT 'Step 1',
        description TEXT NOT NULL DEFAULT '',
        version TEXT NOT NULL DEFAULT '1.0.0',
        question_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        qbank_slug TEXT NOT NULL,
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
        system TEXT NOT NULL,
        subject TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'Medium',
        high_yield_topic TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_progress (
        question_id TEXT PRIMARY KEY,
        selected_option_id TEXT,
        is_submitted INTEGER NOT NULL DEFAULT 0,
        is_marked INTEGER NOT NULL DEFAULT 0,
        struck_options_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        time_spent_seconds INTEGER NOT NULL DEFAULT 0,
        session_total_time_spent INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
        data BLOB NOT NULL
      );
    `);

    const nowIso = new Date().toISOString();
    const description = `UWorld-style USMLE Step 1 sample SQLite QBank (${SAMPLE_QUESTIONS.length} clinical vignettes across all 10 Subjects & 14 Organ Systems)`;

    const metaStmt = db.prepare(`
      INSERT OR REPLACE INTO qbank_meta (slug, name, step, description, version, question_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    metaStmt.run([
      SLUG,
      NAME,
      STEP,
      description,
      VERSION,
      SAMPLE_QUESTIONS.length,
      nowIso,
    ]);
    metaStmt.free();

    const qStmt = db.prepare(`
      INSERT OR REPLACE INTO questions (
        id, qbank_slug, stem, clinical_vitals_json, lab_table_json,
        image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json,
        comparison_table_json, system, subject, difficulty, high_yield_topic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    SAMPLE_QUESTIONS.forEach((q, idx) => {
      qStmt.run([
        toUWorldSampleId(q.id, idx),
        SLUG,
        q.stem,
        q.clinicalVitals ? JSON.stringify(q.clinicalVitals) : null,
        q.labTable ? JSON.stringify(q.labTable) : null,
        q.imageUrl || null,
        q.imageCaption || null,
        JSON.stringify(q.options || []),
        q.correctOptionId,
        q.educationalObjective || '',
        q.explanation || '',
        JSON.stringify(q.incorrectExplanations || {}),
        q.comparisonTable ? JSON.stringify(q.comparisonTable) : null,
        q.system || 'General Principles',
        q.subject || 'Pathology',
        q.difficulty || 'Medium',
        q.highYieldTopic || 'Clinical Medicine',
      ]);
    });
    qStmt.free();

    const bytes = db.export();
    await fs.writeFile(OUTPUT_PATH, Buffer.from(bytes));
    console.log(
      `Generated ${OUTPUT_PATH} (${(bytes.byteLength / 1024).toFixed(1)} KB, ${SAMPLE_QUESTIONS.length} questions)`
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
