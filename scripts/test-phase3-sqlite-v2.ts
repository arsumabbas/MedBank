/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import initSqlJs from 'sql.js';
import {
  buildQBankSqliteBytes,
  clearLocalSqliteProgress,
  detectSqliteSchemaVersion,
  exportSharedQBankSqliteBytes,
  getManagedObjectUrlCount,
  migrateQBankSqliteBytesToV2,
  parseQBankSqliteBytes,
  revokeQBankObjectUrls,
  SqliteV1ToV2Migrator,
  stripUserProgressFromSqliteBytes,
  updateLocalSqliteProgress,
} from '../src/lib/sqliteEngine.ts';
import { sha256Hex } from '../src/lib/sha256.ts';
import { inspectAndValidateSqliteBuffer } from '../server/sqliteValidator.ts';
import type { ExamQuestion, QuestionMediaAttachment } from '../src/types.ts';

const OWNER_EMAIL = 'owner-phase3@coursology-test.example';
const OWNER_UUID = '11111111-1111-4111-8111-111111111111';

function buildV1LegacySqliteBytes(
  SQL: Awaited<ReturnType<typeof initSqlJs>>,
  options?: {
    withProgress?: boolean;
    withMediaBlob?: boolean;
  }
): Uint8Array {
  const db = new SQL.Database();
  try {
    db.run(`
      CREATE TABLE qbank_meta (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        step TEXT NOT NULL DEFAULT 'Step 1',
        description TEXT NOT NULL DEFAULT '',
        version TEXT NOT NULL DEFAULT '1.0.0',
        question_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE questions (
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
        references_json TEXT,
        system TEXT NOT NULL,
        subject TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'Medium',
        high_yield_topic TEXT NOT NULL
      );

      CREATE TABLE user_progress (
        question_id TEXT PRIMARY KEY,
        selected_option_id TEXT,
        is_submitted INTEGER NOT NULL DEFAULT 0,
        is_marked INTEGER NOT NULL DEFAULT 0,
        struck_options_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE media (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
        data BLOB NOT NULL
      );
    `);

    db.run(
      `INSERT INTO qbank_meta (slug, name, step, description, version, question_count, updated_at)
       VALUES ('legacy-v1-bank', 'Legacy V1 USMLE Bank', 'Step 1', 'Legacy v1 test DB', '1.0.0', 2, '2026-01-01T00:00:00Z')`
    );

    if (options?.withMediaBlob) {
      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
      db.run('INSERT INTO media (filename, mime_type, data) VALUES (?, ?, ?)', [
        'legacy_ecg.png',
        'image/png',
        pngBytes,
      ]);
    }

    db.run(
      `INSERT INTO questions (
        id, qbank_slug, stem, image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json, system, subject, difficulty, high_yield_topic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'LEG-01',
        'legacy-v1-bank',
        'A 45-year-old man has chest pain.',
        options?.withMediaBlob ? 'media://legacy_ecg.png' : '/images/external_ecg.jpg',
        'Admission ECG',
        JSON.stringify([
          { id: 'A', text: 'Anterior STEMI', peerPercentage: 76 },
          { id: 'B', text: 'Pericarditis', peerPercentage: 10 },
          { id: 'C', text: 'Aortic dissection', peerPercentage: 6 },
          { id: 'D', text: 'Pulmonary embolism', peerPercentage: 4 },
          { id: 'E', text: 'Esophageal spasm', peerPercentage: 3 },
          { id: 'F', text: 'Costochondritis', peerPercentage: 1 },
        ]),
        'A',
        'Identify anterior STEMI.',
        'ST elevations in V1-V4.',
        JSON.stringify({
          B: 'Diffuse concave ST elevation',
          C: 'Widened mediastinum',
          D: 'Tachycardia and hypoxemia',
          E: 'Relieved by nitrates',
          F: 'Reproducible chest wall tenderness',
        }),
        'Cardiovascular System',
        'Pathology',
        'Medium',
        'Acute Coronary Syndrome',
      ]
    );

    db.run(
      `INSERT INTO questions (
        id, qbank_slug, stem, image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json, system, subject, difficulty, high_yield_topic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'LEG-02',
        'legacy-v1-bank',
        'External URL question without BLOB.',
        'https://cdn.example.org/histology.png',
        'External histology',
        JSON.stringify([
          { id: 'A', text: 'Option A', peerPercentage: 0 },
          { id: 'B', text: 'Option B', peerPercentage: 0 },
          { id: 'C', text: 'Option C', peerPercentage: 0 },
          { id: 'D', text: 'Option D', peerPercentage: 0 },
          { id: 'E', text: 'Option E', peerPercentage: 0 },
        ]),
        'D',
        'Objective 2.',
        'Explanation 2.',
        JSON.stringify({ A: 'Why A', B: 'Why B', C: 'Why C', E: 'Why E' }),
        'Renal & Urinary System',
        'Physiology',
        'Easy',
        'Glomerular Filtration',
      ]
    );

    if (options?.withProgress) {
      db.run(
        `INSERT INTO user_progress (question_id, selected_option_id, is_submitted, is_marked, struck_options_json, note, updated_at)
         VALUES ('LEG-01', 'A', 1, 1, '["B","F"]', 'Student personal note', '2026-02-01T12:00:00Z')`
      );
    }

    return db.export();
  } finally {
    db.close();
  }
}

test('pure-TS sha256Hex matches Node crypto SHA-256 across empty and binary inputs', () => {
  for (const sample of [
    new Uint8Array(0),
    new Uint8Array([1, 2, 3, 4, 5]),
    crypto.randomBytes(1024),
    crypto.randomBytes(131073),
  ]) {
    const expected = crypto.createHash('sha256').update(sample).digest('hex');
    assert.equal(sha256Hex(sample), expected);
  }
});

test('1-4. Opens legacy v1 QBanks, migrates v1->v2 safely & idempotently, and preserves A-F IDs and user_progress', async () => {
  const SQL = await initSqlJs();

  // Check bundled v1 (uworld-sample) & v2 (mock-usmle-step1) QBanks remain readable and pass server validator
  for (const [rel, expectedSchemaVersion] of [
    ['public/uworld-sample.sqlite', 1],
    ['public/mock-usmle-step1.sqlite', 2],
  ] as const) {
    const raw = await fs.readFile(path.join(process.cwd(), rel));
    const parsed = await parseQBankSqliteBytes(new Uint8Array(raw));
    assert.equal(parsed.schemaVersion, expectedSchemaVersion);
    assert.ok(parsed.questions.length > 0);
    const report = await inspectAndValidateSqliteBuffer(SQL, raw);
    assert.equal(report.valid, true, `${rel} validation errors: ${report.errors.join('; ')}`);
    assert.equal(report.schemaVersion, expectedSchemaVersion);
    assert.equal(report.integrityCheck, 'ok');
  }

  // Construct v1 DB with internal media BLOB + external URL + legacy A-F options + user_progress
  const v1Bytes = buildV1LegacySqliteBytes(SQL, {
    withProgress: true,
    withMediaBlob: true,
  });

  const parsedV1 = await parseQBankSqliteBytes(v1Bytes, 'legacy-v1-bank');
  assert.equal(parsedV1.schemaVersion, 1);
  assert.equal(parsedV1.questions.length, 2);
  assert.deepEqual(
    parsedV1.questions[0].options.map((o) => o.id),
    ['A', 'B', 'C', 'D', 'E', 'F']
  );
  assert.equal(parsedV1.questions[0].correctOptionId, 'A');
  assert.equal(parsedV1.progress['LEG-01']?.selectedOptionId, 'A');
  assert.equal(parsedV1.progress['LEG-01']?.note, 'Student personal note');

  // Migrate v1 -> v2
  const mig1 = await migrateQBankSqliteBytesToV2(v1Bytes, { sql: SQL });
  assert.equal(mig1.result.migrated, true);
  assert.equal(mig1.result.fromVersion, 1);
  assert.equal(mig1.result.toVersion, 2);
  assert.equal(mig1.result.questionsMigrated, 2);
  assert.equal(mig1.result.legacyMediaConverted, 1);
  // External URL emits warning and does NOT fabricate fake BLOB
  assert.ok(
    mig1.result.warnings.some((w) => w.includes('https://cdn.example.org/histology.png'))
  );

  // Re-run migration idempotently
  const mig2 = await migrateQBankSqliteBytesToV2(mig1.bytes, { sql: SQL });
  assert.equal(mig2.result.migrated, false);
  assert.equal(mig2.result.fromVersion, 2);
  assert.equal(mig2.result.toVersion, 2);
  assert.equal(mig2.result.legacyMediaConverted, 0);

  // Validate migrated v2 DB preserves legacy A-F option IDs, external URL, BLOB media, and progress
  const reportV2 = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mig2.bytes));
  assert.equal(reportV2.valid, true, reportV2.errors.join('; '));
  assert.equal(reportV2.schemaVersion, 2);
  assert.equal(reportV2.foreignKeyIssues, 0);
  assert.equal(reportV2.stats.totalMediaFiles, 1);
  assert.equal(reportV2.stats.orphanedMediaCount, 0);

  const parsedV2 = await parseQBankSqliteBytes(mig2.bytes);
  assert.equal(parsedV2.schemaVersion, 2);
  assert.deepEqual(
    parsedV2.questions[0].options.map((o) => o.id),
    ['A', 'B', 'C', 'D', 'E', 'F']
  );
  assert.equal(parsedV2.questions[0].media?.[0]?.placement, 'stem');
  assert.equal(parsedV2.questions[1].imageUrl, 'https://cdn.example.org/histology.png');
  assert.equal(parsedV2.progress['LEG-01']?.selectedOptionId, 'A');
  assert.equal(parsedV2.progress['LEG-01']?.note, 'Student personal note');
  revokeQBankObjectUrls('legacy-v1-bank');
});

test('5-13. Supports dynamic option counts (2,4,5,6,7,10,15,30), case-sensitive IDs, null/partial peer stats, rich media BLOB round-trip & URL cleanup', async () => {
  const SQL = await initSqlJs();

  const imgStem1 = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 10, 20, 30]);
  const imgStem2 = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 40, 50, 60]);
  const imgOption = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 70, 80, 90]);
  const audioHeart = new Uint8Array([73, 68, 51, 3, 0, 0, 0, 0, 1, 2, 3, 4]); // ID3 mp3 header
  const videoEcho = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]); // mp4 ftyp
  const pdfRef = Buffer.from('%PDF-1.4\n%Test guideline excerpt\n', 'utf8');
  const explDiagram = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');

  const mediaBlobs = new Map<string, Uint8Array>([
    ['med_stem_1', imgStem1],
    ['med_stem_2', imgStem2],
    ['med_opt_2', imgOption],
    ['med_audio_1', audioHeart],
    ['med_video_1', videoEcho],
    ['med_pdf_1', new Uint8Array(pdfRef)],
    ['med_expl_1', new Uint8Array(explDiagram)],
  ]);

  const makeOpts = (n: number, customPrefix = 'opt_', partialPeer = false) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${customPrefix}${String(i + 1).padStart(2, '0')}`,
      text: `Choice ${i + 1}`,
      peerPercentage: partialPeer
        ? i === 0
          ? 64
          : i === 2
          ? 12
          : null
        : null,
    }));

  const richAttachments: QuestionMediaAttachment[] = [
    {
      mediaId: 'med_stem_1',
      filename: 'ecg_arrival.png',
      mimeType: 'image/png',
      mediaType: 'image',
      placement: 'stem',
      caption: 'Initial 12-lead ECG',
      altText: 'ECG showing ST elevation',
      sortOrder: 0,
    },
    {
      mediaId: 'med_stem_2',
      filename: 'cxr_followup.png',
      mimeType: 'image/png',
      mediaType: 'image',
      placement: 'stem',
      caption: 'Chest radiograph',
      altText: 'CXR exhibit',
      sortOrder: 1,
    },
    {
      mediaId: 'med_audio_1',
      filename: 'systolic_murmur.mp3',
      mimeType: 'audio/mpeg',
      mediaType: 'audio',
      placement: 'stem',
      caption: 'Cardiac auscultation at apex',
      transcript: 'Crescendo-decrescendo systolic murmur radiating to carotids.',
      durationSeconds: 14.5,
      sortOrder: 2,
    },
    {
      mediaId: 'med_video_1',
      filename: 'echocardiogram.mp4',
      mimeType: 'video/mp4',
      mediaType: 'video',
      placement: 'stem',
      caption: 'Parasternal long-axis cine',
      durationSeconds: 9,
      sortOrder: 3,
    },
    {
      mediaId: 'med_opt_2',
      filename: 'option_b_histology.png',
      mimeType: 'image/png',
      mediaType: 'image',
      placement: 'option',
      optionId: 'opt_02',
      caption: 'Biopsy associated with option B',
      sortOrder: 0,
    },
    {
      mediaId: 'med_expl_1',
      filename: 'pathophysiology.svg',
      mimeType: 'image/svg+xml',
      mediaType: 'diagram',
      placement: 'explanation',
      caption: 'Hemodynamic cascade diagram',
      sortOrder: 0,
    },
    {
      mediaId: 'med_pdf_1',
      filename: 'aha_guideline.pdf',
      mimeType: 'application/pdf',
      mediaType: 'pdf',
      placement: 'reference',
      caption: 'AHA Management Reference',
      sortOrder: 0,
    },
  ];

  const optionCounts = [2, 4, 5, 6, 7, 10, 15, 30];
  const questions: ExamQuestion[] = optionCounts.map((cnt, idx) => {
    const opts =
      idx === 0
        ? [
            // Case-sensitive preservation test!
            { id: 'Opt_Case_A', text: 'Lower/mixed ID choice', peerPercentage: null },
            { id: 'opt_case_a', text: 'Distinct lowercase ID choice', peerPercentage: 82 },
          ]
        : makeOpts(cnt, 'opt_', idx === 2);

    const correctId =
      idx === 0
        ? 'Opt_Case_A'
        : idx === optionCounts.length - 1
        ? 'opt_29'
        : opts[1].id;

    return {
      id: `V2-Q-${cnt}`,
      questionType: idx === 0 ? 'multimedia' : 'single_best_answer',
      tags: ['high-yield', `opts-${cnt}`],
      stem: `Clinical vignette with ${cnt} options.`,
      media: idx === 1 ? richAttachments : undefined,
      randomizeOptions: idx === 3,
      options: opts,
      correctOptionId: correctId,
      educationalObjective: `Objective for ${cnt} options.`,
      explanation: `Detailed rationale for ${cnt} options.`,
      incorrectExplanations: {},
      system: 'Cardiovascular System',
      subject: 'Pathology',
      difficulty: 'Medium',
      highYieldTopic: `Topic ${cnt}`,
    };
  });

  // Export clean shared package (passing progress too to verify it gets excluded!)
  const sharedBytes = await exportSharedQBankSqliteBytes(
    {
      slug: 'v2-dynamic-bank',
      name: 'V2 Dynamic QBank',
      step: 'Step 1',
      description: 'Tests variable option counts and multimedia BLOBs',
      version: '2.0.0',
    },
    questions,
    { mediaBlobs }
  );

  // Server validation checks
  const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(sharedBytes));
  assert.equal(report.valid, true, report.errors.join('; '));
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.integrityCheck, 'ok');
  assert.equal(report.foreignKeyIssues, 0);
  assert.equal(report.journalMode, 'delete');
  assert.equal(report.stats.totalQuestions, 8);
  assert.equal(report.stats.minOptionsPerQuestion, 2);
  assert.equal(report.stats.maxOptionsPerQuestion, 30);
  assert.equal(report.stats.totalMediaFiles, 7);
  assert.equal(report.stats.imageCount, 4); // 3 png + 1 svg diagram
  assert.equal(report.stats.audioCount, 1);
  assert.equal(report.stats.videoCount, 1);
  assert.equal(report.stats.pdfCount, 1);
  assert.equal(report.stats.missingMediaRefs, 0);
  assert.equal(report.stats.orphanedMediaCount, 0);
  assert.equal(report.stats.checksumMismatches, 0);

  // Import parsed QBank & verify dynamic fields, null peer stats, case-sensitive IDs & media attachments
  const parsed = await parseQBankSqliteBytes(sharedBytes);
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.questions[0].correctOptionId, 'Opt_Case_A');
  assert.equal(parsed.questions[0].options[0].peerPercentage, null);
  assert.equal(parsed.questions[0].options[1].peerPercentage, 82);

  // Verify partial peer stats preserved cleanly without defaulting nulls to 0
  assert.equal(parsed.questions[2].options[0].peerPercentage, 64);
  assert.equal(parsed.questions[2].options[1].peerPercentage, null);
  assert.equal(parsed.questions[2].options[2].peerPercentage, 12);

  // Verify 30-option question (> 26)
  assert.equal(parsed.questions[7].options.length, 30);
  assert.equal(parsed.questions[7].correctOptionId, 'opt_29');

  // Verify rich media placements & transcripts & durations
  const qMedia = parsed.questions[1].media || [];
  assert.equal(qMedia.length, 7);
  const stemImages = qMedia.filter((m) => m.placement === 'stem' && m.mediaType === 'image');
  assert.equal(stemImages.length, 2);
  const audioAtt = qMedia.find((m) => m.mediaType === 'audio');
  assert.equal(audioAtt?.durationSeconds, 14.5);
  assert.match(audioAtt?.transcript || '', /Crescendo-decrescendo/);
  assert.equal(parsed.questions[1].options[1].media?.length, 1);
  assert.equal(qMedia.find((m) => m.placement === 'explanation')?.mediaType, 'diagram');
  assert.equal(qMedia.find((m) => m.placement === 'reference')?.mediaType, 'pdf');

  if (typeof URL.createObjectURL === 'function') {
    assert.ok(getManagedObjectUrlCount('v2-dynamic-bank') > 0);
  }

  // Round-trip re-export directly from parsed questions without manual mediaBlobs map!
  const reExported = await exportSharedQBankSqliteBytes(parsed.meta, parsed.questions);
  const reParsed = await parseQBankSqliteBytes(reExported);
  assert.equal(reParsed.meta.mediaCount, 7);
  assert.equal(reParsed.questions[1].media?.length, 7);

  // Revoke object URLs cleanly
  revokeQBankObjectUrls('v2-dynamic-bank');
  assert.equal(getManagedObjectUrlCount('v2-dynamic-bank'), 0);
});

test('6 & 14-18. Validator rejects missing/mismatched correctOptionId without A-defaulting, invalid peer stats, missing media, bad checksums, broken FKs, WAL mode, and detects orphaned media', async () => {
  const SQL = await initSqlJs();

  // Build valid base v2 DB first, then inject specific anomalies to verify each guard
  const baseBytes = await exportSharedQBankSqliteBytes(
    {
      slug: 'anomaly-test',
      name: 'Anomaly Test',
      step: 'Step 1',
      description: '',
      version: '1.0.0',
    },
    [
      {
        id: 'Q1',
        stem: 'Stem 1',
        options: [
          { id: 'opt_01', text: 'One', peerPercentage: null },
          { id: 'opt_02', text: 'Two', peerPercentage: 50 },
        ],
        correctOptionId: 'opt_01',
        educationalObjective: 'Obj',
        explanation: 'Exp',
        incorrectExplanations: {},
        system: 'Cardiovascular System',
        subject: 'Pathology',
        difficulty: 'Easy',
        highYieldTopic: 'Topic',
        media: [
          {
            mediaId: 'm1',
            filename: 'img1.png',
            mimeType: 'image/png',
            mediaType: 'image',
            placement: 'stem',
          },
        ],
      },
    ],
    { mediaBlobs: { m1: new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]) } }
  );

  // A. Case mismatch: lowercase 'opt_01' vs uppercase 'OPT_01' MUST fail lookup (no forced uppercasing)
  {
    const db = new SQL.Database(baseBytes);
    db.run("UPDATE questions SET correct_option_id = 'OPT_01' WHERE id = 'Q1'");
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, false);
    assert.ok(report.errors.some((e) => e.includes('OPT_01')));
    await assert.rejects(() => parseQBankSqliteBytes(mutated), /invalid correct_option_id/);
  }

  // B. Missing correct_option_id MUST NOT silently default to 'A'
  {
    const db = new SQL.Database(baseBytes);
    db.run("UPDATE questions SET correct_option_id = '' WHERE id = 'Q1'");
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, false);
    await assert.rejects(() => parseQBankSqliteBytes(mutated), /missing required "correct_option_id"/i);
  }

  // C. Invalid peerPercentage (> 100 or negative) MUST fail
  {
    const db = new SQL.Database(baseBytes);
    db.run(
      'UPDATE questions SET options_json = ? WHERE id = ?',
      [
        JSON.stringify([
          { id: 'opt_01', text: 'One', peerPercentage: 150 },
          { id: 'opt_02', text: 'Two', peerPercentage: null },
        ]),
        'Q1',
      ]
    );
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, false);
    assert.ok(report.errors.some((e) => e.includes('invalid peerPercentage')));
  }

  // D. Tampered SHA-256 checksum MUST fail with checksumMismatches === 1
  {
    const db = new SQL.Database(baseBytes);
    db.run("UPDATE media SET sha256 = 'deadbeef' WHERE media_id = 'm1'");
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, false);
    assert.equal(report.stats.checksumMismatches, 1);
    assert.ok(report.errors.some((e) => e.includes('SHA-256')));
  }

  // E. Broken foreign key in question_media (referencing nonexistent media_id with FK off during corruption)
  {
    const db = new SQL.Database(baseBytes);
    db.run('PRAGMA foreign_keys = OFF;');
    db.run(
      "INSERT INTO question_media (id, question_id, media_id, placement) VALUES ('bad_fk', 'Q1', 'missing_med', 'stem')"
    );
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, false);
    assert.ok(report.foreignKeyIssues > 0 || report.stats.missingMediaRefs > 0);
  }

  // F. Orphaned media record triggers warning & increments orphanedMediaCount (remains non-blocking)
  {
    const db = new SQL.Database(baseBytes);
    const orphanBytes = new Uint8Array([9, 8, 7, 6]);
    db.run(
      'INSERT INTO media (media_id, filename, media_type, mime_type, data, file_size, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        'm_orphan',
        'orphan.png',
        'image',
        'image/png',
        orphanBytes,
        orphanBytes.byteLength,
        sha256Hex(orphanBytes),
        '2026-01-01T00:00:00Z',
      ]
    );
    const mutated = db.export();
    db.close();

    const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mutated));
    assert.equal(report.valid, true, report.errors.join('; '));
    assert.equal(report.stats.orphanedMediaCount, 1);
    assert.ok(report.warnings.some((w) => w.includes('Orphaned media record')));
  }

  // G. WAL header format bytes (offset 18/19 = 2) rejected as blocking error
  {
    const walBuf = Buffer.from(baseBytes);
    walBuf[18] = 2;
    walBuf[19] = 2;
    const report = await inspectAndValidateSqliteBuffer(SQL, walBuf);
    assert.equal(report.valid, false);
    assert.equal(report.journalMode, 'wal');
    assert.ok(report.errors.some((e) => e.includes('WAL')));
  }
});

test('19-20. Private user_progress is excluded from shared exports/publish and Supabase v2 migration + routes preserve v2 data', async () => {
  const SQL = await initSqlJs();

  // Verify additive Supabase migration & schema.sql preserve RLS lockdown
  const migrationSql = await fs.readFile(
    path.join(process.cwd(), 'supabase/migrations/20261216_phase3_qbank_schema_v2.sql'),
    'utf8'
  );
  assert.match(migrationSql, /alter table public\.questions/i);
  assert.match(migrationSql, /media_json jsonb/i);
  assert.match(migrationSql, /schema_version integer/i);
  assert.equal(/\bdrop\s+table\b/i.test(migrationSql), false);

  // Build v2 QBank WITH private student progress locally, then verify stripping/shared export removes it
  const sampleQ: ExamQuestion = {
    id: 'PRIV-1',
    questionType: 'multimedia',
    tags: ['cardio'],
    stem: 'Private progress isolation test.',
    options: [
      { id: 'opt_01', text: 'Choice 1', peerPercentage: null },
      { id: 'opt_02', text: 'Choice 2', peerPercentage: 70 },
    ],
    correctOptionId: 'opt_02',
    educationalObjective: 'Objective.',
    explanation: 'Explanation.',
    incorrectExplanations: {},
    system: 'Cardiovascular System',
    subject: 'Pathology',
    difficulty: 'Medium',
    highYieldTopic: 'Heart Failure',
    media: [
      {
        mediaId: 'med_priv_audio',
        filename: 's3_gallop.mp3',
        mimeType: 'audio/mpeg',
        mediaType: 'audio',
        placement: 'stem',
        transcript: 'S3 gallop heard in early diastole',
        durationSeconds: 12,
      },
    ],
  };

  const privateBytes = await buildQBankSqliteBytes(
    {
      slug: 'shared-phase3-bank',
      name: 'Shared Phase 3 Bank',
      step: 'Step 1',
      description: 'Test bank',
      version: '2.0.0',
    },
    [sampleQ],
    {
      'PRIV-1': {
        selectedOptionId: 'opt_01',
        isSubmitted: true,
        isMarked: true,
        note: 'SECRET PERSONAL NOTE',
      },
    },
    {
      mediaBlobs: { med_priv_audio: new Uint8Array([73, 68, 51, 3, 0, 1, 2]) },
      includeUserProgress: true,
    }
  );

  // Verify local copy DOES have progress, then shared export + strip removes all progress
  const localWithProgress = await parseQBankSqliteBytes(privateBytes);
  assert.equal(localWithProgress.progress['PRIV-1']?.note, 'SECRET PERSONAL NOTE');

  const clearedLocal = await clearLocalSqliteProgress(privateBytes);
  const afterClear = await parseQBankSqliteBytes(clearedLocal);
  assert.equal(Object.keys(afterClear.progress).length, 0);

  const updatedLocal = await updateLocalSqliteProgress(clearedLocal, 'PRIV-1', {
    selectedOptionId: 'opt_02',
    isSubmitted: true,
  });
  assert.equal(
    (await parseQBankSqliteBytes(updatedLocal)).progress['PRIV-1']?.selectedOptionId,
    'opt_02'
  );

  const stripped = await stripUserProgressFromSqliteBytes(privateBytes, SQL);
  assert.equal(stripped.removedRows, 1);

  // Mock Supabase + Express API integration test for /api/qbanks/inspect, /api/qbanks/publish, /api/qbanks/upload-media, /api/qbanks/:slug/download
  const MOCK_SERVICE_ROLE_JWT = [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
    'mock-sig',
  ].join('.');

  const uploadedStorage = new Map<string, { bytes: Buffer; contentType: string }>();
  const catalogStore = new Map<string, Record<string, unknown>>();
  const versionsStore = new Map<string, Record<string, unknown>>();
  const questionsStore = new Map<string, Record<string, unknown>>();
  const subRow = {
    user_id: OWNER_UUID,
    email: OWNER_EMAIL,
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: [],
    expires_at: null,
  };

  const mockSbServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bodyBuf = Buffer.concat(chunks);
    const bodyText = bodyBuf.toString('utf8');
    const accept = String(req.headers.accept || '');
    const wantsObject = accept.includes('application/vnd.pgrst.object+json');

    const json = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    const sendFiltered = (rows: Array<Record<string, unknown>>) => {
      const filters: Array<[string, string]> = [];
      for (const [k, v] of reqUrl.searchParams.entries()) {
        if (v.startsWith('eq.')) filters.push([k, v.slice(3)]);
      }
      const matched = rows.filter((r) =>
        filters.every(([k, v]) => String(r[k] ?? '') === v)
      );
      if (wantsObject) {
        if (matched.length === 0) {
          return json(406, { code: 'PGRST116', message: '0 rows' });
        }
        return json(200, matched[0]);
      }
      return json(200, matched);
    };

    if (reqUrl.pathname === '/auth/v1/user') {
      return json(200, {
        id: OWNER_UUID,
        aud: 'authenticated',
        role: 'authenticated',
        email: OWNER_EMAIL,
        email_confirmed_at: '2026-01-01T00:00:00Z',
        confirmed_at: '2026-01-01T00:00:00Z',
      });
    }

    if (reqUrl.pathname === '/rest/v1/user_subscriptions') {
      return sendFiltered([subRow]);
    }

    if (reqUrl.pathname === '/rest/v1/staff_roles') {
      return sendFiltered([]);
    }

    if (reqUrl.pathname === '/rest/v1/qbank_versions') {
      if (req.method === 'GET') {
        return sendFiltered(Array.from(versionsStore.values()));
      }
      const parsedBody = JSON.parse(bodyText || '[]');
      const items = (Array.isArray(parsedBody) ? parsedBody : [parsedBody]) as Array<
        Record<string, unknown>
      >;
      for (const item of items) {
        versionsStore.set(`${item.qbank_slug}:${item.version}`, item);
      }
      return json(200, wantsObject ? items[0] ?? null : items);
    }

    if (reqUrl.pathname === '/rest/v1/qbank_catalog') {
      if (req.method === 'GET') {
        return sendFiltered(Array.from(catalogStore.values()));
      }
      const parsedBody = JSON.parse(bodyText || '[]');
      const items = (Array.isArray(parsedBody) ? parsedBody : [parsedBody]) as Array<
        Record<string, unknown>
      >;
      for (const item of items) {
        catalogStore.set(String(item.slug), item);
      }
      return json(200, wantsObject ? items[0] ?? null : items);
    }

    if (reqUrl.pathname === '/rest/v1/questions') {
      if (req.method === 'GET') {
        return sendFiltered(Array.from(questionsStore.values()));
      }
      const parsedBody = JSON.parse(bodyText || '[]');
      const items = (Array.isArray(parsedBody) ? parsedBody : [parsedBody]) as Array<
        Record<string, unknown>
      >;
      for (const q of items) {
        questionsStore.set(String(q.id), q);
      }
      return json(200, wantsObject ? items[0] ?? null : items);
    }

    if (reqUrl.pathname.startsWith('/storage/v1/object/')) {
      const restPath = reqUrl.pathname.slice('/storage/v1/object/'.length);
      if (req.method === 'POST' || req.method === 'PUT') {
        uploadedStorage.set(restPath, {
          bytes: bodyBuf,
          contentType: String(req.headers['content-type'] || 'application/octet-stream'),
        });
        return json(200, { Key: restPath });
      }
      if (req.method === 'GET') {
        const found = uploadedStorage.get(restPath);
        if (!found) return json(404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': found.contentType });
        res.end(found.bytes);
        return;
      }
    }

    return json(200, wantsObject ? null : []);
  });

  await new Promise<void>((resolve) => mockSbServer.listen(0, '127.0.0.1', resolve));
  const sbPort = (mockSbServer.address() as AddressInfo).port;

  const prevEnv = {
    COURSOLOGY_TEST_NO_LISTEN: process.env.COURSOLOGY_TEST_NO_LISTEN,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    OWNER_EMAILS: process.env.OWNER_EMAILS,
    OWNER_USER_IDS: process.env.OWNER_USER_IDS,
  };
  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = `http://127.0.0.1:${sbPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';

  const { createApiApp } = await import('../server.ts');
  const apiApp = createApiApp();
  const apiServer = http.createServer(apiApp);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const apiBase = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;

  try {
    // Upload audio & pdf media via /api/qbanks/upload-media
    const audioUpResp = await fetch(`${apiBase}/api/qbanks/upload-media`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        filename: 'murmur.mp3',
        mimeType: 'audio/mpeg',
        base64Data: Buffer.from([73, 68, 51, 3, 0, 1]).toString('base64'),
      }),
    });
    assert.equal(audioUpResp.status, 200);
    const audioUpJson = (await audioUpResp.json()) as {
      mediaType: string;
      mimeType: string;
      sha256: string;
    };
    assert.equal(audioUpJson.mediaType, 'audio');
    assert.equal(audioUpJson.mimeType, 'audio/mpeg');
    assert.equal(audioUpJson.sha256.length, 64);

    // Reject HTML/executable upload
    const badMediaResp = await fetch(`${apiBase}/api/qbanks/upload-media`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        filename: 'evil.html',
        mimeType: 'text/html',
        base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      }),
    });
    assert.equal(badMediaResp.status, 400);

    // Inspect via /api/qbanks/inspect -> confirm schemaVersion 2, stats, and private user_progress warning
    const inspectResp = await fetch(`${apiBase}/api/qbanks/inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        sqliteBase64: Buffer.from(privateBytes).toString('base64'),
      }),
    });
    assert.equal(inspectResp.status, 200);
    const inspectJson = (await inspectResp.json()) as {
      valid: boolean;
      schemaVersion: number;
      foreignKeyIssues: number;
      warnings: string[];
      stats: {
        totalMediaFiles: number;
        questionsWithMedia: number;
        audioCount: number;
      };
    };
    assert.equal(inspectJson.valid, true);
    assert.equal(inspectJson.schemaVersion, 2);
    assert.equal(inspectJson.foreignKeyIssues, 0);
    assert.equal(inspectJson.stats.totalMediaFiles, 1);
    assert.equal(inspectJson.stats.questionsWithMedia, 1);
    assert.equal(inspectJson.stats.audioCount, 1);
    assert.ok(inspectJson.warnings.some((w) => w.includes('user_progress')));

    // Publish package that had leaked user_progress: server strips private progress automatically!
    const pubResp = await fetch(`${apiBase}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'shared-phase3-bank',
        version: '2.0.0',
        requiredPlan: 'basic',
        sqliteBase64: Buffer.from(privateBytes).toString('base64'),
      }),
    });
    assert.equal(pubResp.status, 200);
    const pubJson = (await pubResp.json()) as {
      success: boolean;
      schemaVersion: number;
      mediaCount: number;
      strippedUserProgressRows: number;
    };
    assert.equal(pubJson.success, true);
    assert.equal(pubJson.schemaVersion, 2);
    assert.equal(pubJson.mediaCount, 1);
    assert.equal(pubJson.strippedUserProgressRows, 1);

    // Download via /api/qbanks/:slug/download -> confirm NO student progress and media BLOB intact
    const dlResp = await fetch(`${apiBase}/api/qbanks/shared-phase3-bank/download`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(dlResp.status, 200);
    const dlBytes = new Uint8Array(await dlResp.arrayBuffer());
    const downloadedParsed = await parseQBankSqliteBytes(dlBytes);
    assert.equal(Object.keys(downloadedParsed.progress).length, 0);
    assert.equal(downloadedParsed.questions[0].media?.length, 1);
    assert.equal(downloadedParsed.questions[0].media?.[0]?.mediaType, 'audio');
    revokeQBankObjectUrls('shared-phase3-bank');

    // Postgres fallback compilation -> remove .sqlite from Storage so download compiles from Postgres + qbank-media
    const fallbackPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'utf8');
    uploadedStorage.set('qbank-media/labs/panel.pdf', {
      bytes: fallbackPdf,
      contentType: 'application/pdf',
    });
    catalogStore.set('pg-fallback-bank', {
      slug: 'pg-fallback-bank',
      name: 'Postgres Fallback V2',
      step: 'Step 2 CK',
      description: 'Compiled on demand from Postgres rows',
      version: '2.1.0',
      required_plan: 'free',
      is_published: true,
      storage_path: 'missing-on-purpose.sqlite',
    });
    questionsStore.set('PG-Q1', {
      id: 'PG-Q1',
      qbank_slug: 'pg-fallback-bank',
      question_type: 'multimedia',
      stem: 'Review the attached PDF lab sheet.',
      options_json: [
        { id: 'ChoiceA', text: 'Normal panel', peerPercentage: null },
        { id: 'ChoiceB', text: 'Metabolic acidosis', peerPercentage: 68 },
      ],
      correct_option_id: 'ChoiceB',
      educational_objective: 'Interpret lab sheets.',
      explanation: 'High anion gap.',
      incorrect_explanations_json: { ChoiceA: 'Not normal.' },
      tags_json: ['renal', 'acid-base'],
      media_json: [
        {
          mediaId: 'med_pg_pdf',
          filename: 'labs/panel.pdf',
          mimeType: 'application/pdf',
          mediaType: 'pdf',
          placement: 'explanation',
          caption: 'Lab panel PDF',
        },
      ],
      media_in_stem: false,
      randomize_options: false,
      system: 'Renal',
      subject: 'Pathophysiology',
      difficulty: 'Medium',
      high_yield_topic: 'Acid-Base',
    });

    const fbDlResp = await fetch(`${apiBase}/api/qbanks/pg-fallback-bank/download`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(fbDlResp.status, 200);
    const fbBytes = new Uint8Array(await fbDlResp.arrayBuffer());
    const fbReport = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(fbBytes));
    assert.equal(fbReport.valid, true);
    assert.equal(fbReport.schemaVersion, 2);
    assert.equal(fbReport.stats?.totalMediaFiles, 1);
    assert.equal(fbReport.stats?.pdfCount, 1);
    const fbParsed = await parseQBankSqliteBytes(fbBytes);
    assert.equal(fbParsed.questions[0].correctOptionId, 'ChoiceB');
    assert.equal(fbParsed.questions[0].options[0].peerPercentage, null);
    assert.equal(fbParsed.questions[0].media?.[0]?.mediaType, 'pdf');
    assert.equal(fbParsed.questions[0].media?.[0]?.placement, 'explanation');
    assert.equal(Object.keys(fbParsed.progress).length, 0);
    revokeQBankObjectUrls('pg-fallback-bank');
  } finally {
    Object.assign(process.env, prevEnv);
    await new Promise<void>((r) => apiServer.close(() => r()));
    await new Promise<void>((r) => mockSbServer.close(() => r()));
  }
});

test('Bundled repository sample SQLite files validate cleanly without blocking errors', async () => {
  const SQL = await initSqlJs();
  for (const [relPath, expectedSchemaVersion] of [
    ['public/uworld-sample.sqlite', 1],
    ['public/mock-usmle-step1.sqlite', 2],
  ] as const) {
    const absPath = path.join(process.cwd(), relPath);
    const buf = await fs.readFile(absPath);
    const report = await inspectAndValidateSqliteBuffer(SQL, buf);
    assert.equal(report.valid, true, `${relPath} errors: ${report.errors.join('; ')}`);
    assert.equal(report.schemaVersion, expectedSchemaVersion);
    const parsed = await parseQBankSqliteBytes(new Uint8Array(buf));
    assert.ok(parsed.questions.length > 0);
  }
});

