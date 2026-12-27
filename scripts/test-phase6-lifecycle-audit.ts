/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phase 6 — Full Integration, Lifecycle, Compatibility & Security Audit Suite.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import initSqlJs from 'sql.js';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExamQuestion, QuestionMediaAttachment, TestSession } from '../src/types';
import {
  buildQBankSqliteBytes,
  exportSharedQBankSqliteBytes,
  getManagedObjectUrlCount,
  parseQBankSqliteBytes,
  revokeQBankObjectUrls,
  stripUserProgressFromSqliteBytes,
  updateLocalSqliteProgress,
} from '../src/lib/sqliteEngine';
import { inspectAndValidateSqliteBuffer } from '../server/sqliteValidator';
import { buildDynamicFallbackQuestion } from '../src/components/AIQuestionGenerator';
import { ExamSimulator } from '../src/components/ExamSimulator';
import { ScoreReportModal } from '../src/components/ScoreReportModal';
import { SearchModal, getQuestionMediaBadges } from '../src/components/SearchModal';
import { QBankVaultView } from '../src/components/QBankVaultView';
import { validateQuestionOptions } from '../src/lib/questionHelpers';
// @ts-ignore JS converter modules in scripts/qbank-converter
import { convertDocxToXlsx } from './qbank-converter/docx-to-xlsx.mjs';
// @ts-ignore JS converter modules in scripts/qbank-converter
import { convertXlsxToSqlite } from './qbank-converter/xlsx-to-sqlite.mjs';
import { Document, Packer, Paragraph, TextRun, ImageRun } from 'docx';

const OWNER_EMAIL = 'owner-phase6@coursology-test.example';
const OWNER_UUID = '66666666-6666-4666-8666-666666666666';
const STUDENT_UUID = '77777777-7777-4777-8777-777777777777';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+f1sAAAAASUVORK5CYII=',
  'base64'
);
const TINY_MP3 = Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, 0, 10, 0xff, 0xfb]);
const TINY_MP4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

function createMockServiceRoleJwt(): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ role: 'service_role', iss: 'supabase' })).toString('base64url');
  return `${h}.${p}.sig`;
}

async function createSample28OptionDocx(docxPath: string): Promise<void> {
  const p = (txt: string) => new Paragraph({ children: [new TextRun(txt)] });
  const optionLines = Array.from({ length: 28 }, (_, i) => {
    const id = `opt_${String(i + 1).padStart(2, '0')}`;
    return p(`${id}. Agent Mechanism #${i + 1}`);
  });
  const incorrectLines = Array.from({ length: 27 }, (_, i) => {
    const id = `opt_${String(i + 1).padStart(2, '0')}`;
    return p(`${id}: Mechanism #${i + 1} does not explain Torsades.`);
  });

  const doc = new Document({
    sections: [
      {
        children: [
          p('QBank Name: Phase 6 DOCX Bank'),
          p('Slug: p6-docx-bank'),
          p('Step: Step 1'),
          p('Version: 2.0.0'),
          p('---'),
          p('ID: P6-DOCX-28'),
          p('Subject: Pharmacology'),
          p('System: Cardiovascular System'),
          p('Topic: Antiarrhythmic Channels'),
          p('Difficulty: Hard'),
          p('Tags: ecg; arrhythmia; phase6'),
          p('Question Type: multimedia'),
          p('Vignette:'),
          p('A 68-year-old man develops polymorphic ventricular tachycardia after starting a class III agent.'),
          new Paragraph({
            children: [
              new ImageRun({ data: TINY_PNG, transformation: { width: 64, height: 64 }, type: 'png' }),
            ],
          }),
          p('Image Caption: DOCX Baseline ECG'),
          p('Options:'),
          ...optionLines,
          p('Correct Answer: opt_28'),
          p('Explanation:'),
          p('QT prolongation triggers early afterdepolarizations.'),
          p('Incorrect Options:'),
          ...incorrectLines,
          p('Learning Objective: Ibutilide/dofetilide prolong QT via IKr blockade.'),
          p('---'),
        ],
      },
    ],
  });
  await fs.writeFile(docxPath, await Packer.toBuffer(doc));
}

test('Phase 6 Complete 15-Step QBank Lifecycle + Round-Trip Supabase Verification', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'coursology-p6-'));
  const uploadedStorage = new Map<string, { bytes: Buffer; contentType: string }>();
  const catalogStore = new Map<string, Record<string, unknown>>();
  const versionsStore = new Map<string, Record<string, unknown>>();
  const questionsStore = new Map<string, Record<string, unknown>>();
  let currentAuthRole: 'owner' | 'student' = 'owner';

  const mockSbServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bodyBuf = Buffer.concat(chunks);
    const bodyText = bodyBuf.toString('utf8');
    const wantsObject = String(req.headers.accept || '').includes('vnd.pgrst.object');

    const json = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    const sendFiltered = (rows: Array<Record<string, unknown>>) => {
      const filters: Array<[string, string]> = [];
      for (const [k, v] of reqUrl.searchParams.entries()) {
        if (v.startsWith('eq.')) filters.push([k, v.slice(3)]);
      }
      const matched = rows.filter((r) => filters.every(([k, v]) => String(r[k] ?? '') === v));
      if (wantsObject) {
        if (matched.length === 0) return json(406, { code: 'PGRST116', message: '0 rows' });
        return json(200, matched[0]);
      }
      return json(200, matched);
    };

    if (reqUrl.pathname === '/auth/v1/user') {
      return json(200, {
        id: currentAuthRole === 'owner' ? OWNER_UUID : STUDENT_UUID,
        aud: 'authenticated',
        role: 'authenticated',
        email: currentAuthRole === 'owner' ? OWNER_EMAIL : 'student@coursology-test.example',
        email_confirmed_at: '2026-01-01T00:00:00Z',
        confirmed_at: '2026-01-01T00:00:00Z',
      });
    }
    if (reqUrl.pathname === '/rest/v1/user_subscriptions') {
      return sendFiltered([
        {
          user_id: currentAuthRole === 'owner' ? OWNER_UUID : STUDENT_UUID,
          email: currentAuthRole === 'owner' ? OWNER_EMAIL : 'student@coursology-test.example',
          plan_name: 'Pro',
          status: 'active',
          allowed_qbanks: [],
          expires_at: new Date(Date.now() + 86400_000 * 30).toISOString(),
        },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/staff_roles') return sendFiltered([]);
    if (reqUrl.pathname === '/rest/v1/qbank_versions') {
      if (req.method === 'GET') return sendFiltered(Array.from(versionsStore.values()));
      const items = JSON.parse(bodyText || '[]');
      const arr = Array.isArray(items) ? items : [items];
      for (const it of arr) versionsStore.set(`${it.qbank_slug}:${it.version}`, it);
      return json(200, wantsObject ? arr[0] ?? null : arr);
    }
    if (reqUrl.pathname === '/rest/v1/qbank_catalog') {
      if (req.method === 'GET') return sendFiltered(Array.from(catalogStore.values()));
      const items = JSON.parse(bodyText || '[]');
      const arr = Array.isArray(items) ? items : [items];
      for (const it of arr) catalogStore.set(String(it.slug), it);
      return json(200, wantsObject ? arr[0] ?? null : arr);
    }
    if (reqUrl.pathname === '/rest/v1/questions') {
      if (req.method === 'GET') return sendFiltered(Array.from(questionsStore.values()));
      const items = JSON.parse(bodyText || '[]');
      const arr = Array.isArray(items) ? items : [items];
      for (const q of arr) questionsStore.set(String(q.id), q);
      return json(200, wantsObject ? arr[0] ?? null : arr);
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
  process.env.SUPABASE_ANON_KEY = 'anon-p6-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = createMockServiceRoleJwt();
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';

  const { createApiApp } = await import('../server.ts');
  const apiApp = createApiApp();
  const apiServer = http.createServer(apiApp);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const apiBase = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;

  try {
    // 1. Generate a variable-option question (10 options)
    const generatedQ = buildDynamicFallbackQuestion({
      topic: 'Torsades de Pointes',
      system: 'Cardiovascular System',
      subject: 'Pharmacology',
      difficulty: 'Hard',
      optionCount: 10,
      tags: ['qt', 'emergency'],
      includeDiagram: true,
    });
    assert.equal(validateQuestionOptions(generatedQ).valid, true);
    assert.equal(generatedQ.options.length, 10);

    // 2. Convert 28-option DOCX fixture -> XLSX -> Schema v2 SQLite
    const docxPath = path.join(tmpDir, 'phase6-28opt.docx');
    const xlsxOut = path.join(tmpDir, 'phase6-28opt.xlsx');
    const mediaDir = path.join(tmpDir, 'assets');
    const sqliteFromDocxPath = path.join(tmpDir, 'phase6-docx.sqlite');
    await createSample28OptionDocx(docxPath);
    const stage1 = await convertDocxToXlsx({
      docxPath,
      xlsxPath: xlsxOut,
      mediaDir,
      reportBasePath: path.join(tmpDir, 'stage1-report'),
    });
    assert.equal(stage1.report.valid, true, JSON.stringify(stage1.report.errors));
    assert.equal(stage1.extractedImagesCount, 1);

    const stage2 = await convertXlsxToSqlite({
      xlsxPath: xlsxOut,
      sqlitePath: sqliteFromDocxPath,
      mediaDir,
      reportBasePath: path.join(tmpDir, 'stage2-report'),
      overwrite: true,
    });
    assert.equal(stage2.success, true, JSON.stringify(stage2.report.errors));
    assert.equal(stage2.verification?.schemaVersion, 2);

    // 3. Build a comprehensive Schema v2 SQLite combining DOCX-converted + 10-opt generated + case-sensitive rich media question
    const parsedFromDocx = await parseQBankSqliteBytes(
      new Uint8Array(await fs.readFile(sqliteFromDocxPath)),
      'p6-docx-bank'
    );
    const caseRichQ: ExamQuestion = {
      id: 'P6-CASE-MEDIA',
      questionType: 'single_best_answer',
      stem: 'Auscultation + echo + guideline review with case-sensitive options.',
      options: [
        { id: 'Opt_Exact_A', text: 'Upper-first correct mechanism', peerPercentage: 72 },
        { id: 'opt_exact_a', text: 'Lower-second distractor', peerPercentage: null },
        { id: 'opt_03', text: 'Third distractor', peerPercentage: 18 },
        { id: 'opt_04', text: 'Fourth distractor', peerPercentage: 10 },
      ],
      correctOptionId: 'Opt_Exact_A',
      randomizeOptions: true,
      educationalObjective: 'Exact case-sensitive option ID stability across shuffle and round-trip.',
      explanation: 'Mitral regurgitation produces holosystolic blowing murmur radiating to axilla.',
      incorrectExplanations: {
        opt_exact_a: 'Lowercase distractor explanation.',
        opt_03: 'Third distractor explanation.',
        opt_04: 'Fourth distractor explanation.',
      },
      tags: ['valvular', 'echocardiography'],
      system: 'Cardiovascular System',
      subject: 'Pathology',
      difficulty: 'Medium',
      highYieldTopic: 'Mitral Regurgitation',
      media: [
        {
          mediaId: 'med_p6_img',
          filename: 'echo_still.png',
          mimeType: 'image/png',
          mediaType: 'image',
          placement: 'stem',
          caption: 'Apical 4-chamber still',
          binaryData: new Uint8Array(TINY_PNG),
        } as QuestionMediaAttachment & { binaryData: Uint8Array },
        {
          mediaId: 'med_p6_opt',
          filename: 'opt_trace.png',
          mimeType: 'image/png',
          mediaType: 'image',
          placement: 'option',
          optionId: 'Opt_Exact_A',
          caption: 'Doppler jet option image',
          binaryData: new Uint8Array(TINY_PNG),
        } as QuestionMediaAttachment & { binaryData: Uint8Array },
        {
          mediaId: 'med_p6_aud',
          filename: 'holosystolic.mp3',
          mimeType: 'audio/mpeg',
          mediaType: 'audio',
          placement: 'stem',
          caption: 'Apex auscultation',
          durationSeconds: 14,
          transcript: 'Holosystolic high-pitched murmur.',
          binaryData: new Uint8Array(TINY_MP3),
        } as QuestionMediaAttachment & { binaryData: Uint8Array },
        {
          mediaId: 'med_p6_vid',
          filename: 'doppler_loop.mp4',
          mimeType: 'video/mp4',
          mediaType: 'video',
          placement: 'explanation',
          caption: 'Color Doppler cine',
          binaryData: new Uint8Array(TINY_MP4),
        } as QuestionMediaAttachment & { binaryData: Uint8Array },
        {
          mediaId: 'med_p6_pdf',
          filename: 'valvular_guideline.pdf',
          mimeType: 'application/pdf',
          mediaType: 'pdf',
          placement: 'reference',
          caption: 'ACC/AHA Valvular Guideline',
          binaryData: new Uint8Array(TINY_PDF),
        } as QuestionMediaAttachment & { binaryData: Uint8Array },
      ],
    };

    const allQuestions = [
      ...parsedFromDocx.questions.map((q) => ({
        ...q,
        media: q.media?.map((m) => ({ ...m, binaryData: new Uint8Array(TINY_PNG) })),
      })),
      generatedQ,
      caseRichQ,
    ];
    const combinedV2Bytes = await buildQBankSqliteBytes(
      {
        slug: 'phase6-lifecycle-bank',
        name: 'Phase 6 Full Lifecycle Bank',
        step: 'Step 1',
        description: 'End-to-end verification QBank',
        version: '2.1.0',
      },
      allQuestions
    );

    // 4. Validate SQLite v2 file
    const SQL = await initSqlJs({
      locateFile: (f: string) => path.resolve(process.cwd(), 'node_modules/sql.js/dist', f),
    });
    const inspectReport = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(combinedV2Bytes));
    assert.equal(inspectReport.valid, true, inspectReport.errors.join('; '));
    assert.equal(inspectReport.schemaVersion, 2);
    assert.equal(inspectReport.integrityCheck, 'ok');
    assert.equal(inspectReport.foreignKeyIssues, 0);
    assert.equal(inspectReport.stats.checksumMismatches, 0);
    assert.equal(inspectReport.stats.minOptionsPerQuestion, 4);
    assert.equal(inspectReport.stats.maxOptionsPerQuestion, 28);

    // 5. Save & restore student progress inside SQLite
    const withProgressBytes = await updateLocalSqliteProgress(combinedV2Bytes, 'P6-CASE-MEDIA', {
      selectedOptionId: 'Opt_Exact_A',
      isSubmitted: true,
      isMarked: true,
      isFlagged: false,
      isCompleted: true,
      struckOptions: ['opt_exact_a'],
      note: 'Remember holosystolic murmur',
      timeSpentSeconds: 45,
      sessionTotalTimeSpent: 90,
      updatedAt: '2026-12-16T04:00:00.000Z',
    });

    // 6. Import/parse into app & restore progress
    const imported = await parseQBankSqliteBytes(withProgressBytes, 'phase6-lifecycle-bank');
    assert.equal(imported.questions.length, 3);
    assert.equal(imported.progress['P6-CASE-MEDIA']?.selectedOptionId, 'Opt_Exact_A');
    assert.deepEqual(imported.progress['P6-CASE-MEDIA']?.struckOptions, ['opt_exact_a']);

    // 7–11. Display question, all media, peer stats (null vs number), rationales, ScoreReport & Search
    const session: TestSession = {
      id: 'p6-session-1',
      title: 'Phase 6 Exam Block',
      createdAt: '2026-12-16T04:00:00.000Z',
      mode: 'tutor',
      step: 'Step 1',
      questions: imported.questions,
      currentQuestionIndex: 2,
      answers: {
        'P6-DOCX-28': 'opt_28',
        [generatedQ.id]: generatedQ.correctOptionId,
        'P6-CASE-MEDIA': 'Opt_Exact_A',
      },
      submittedAnswers: {
        'P6-DOCX-28': true,
        [generatedQ.id]: true,
        'P6-CASE-MEDIA': true,
      },
      marked: { 'P6-CASE-MEDIA': true },
      struckOptions: { 'P6-CASE-MEDIA': ['opt_exact_a'] },
      notes: { 'P6-CASE-MEDIA': 'Remember holosystolic murmur' },
      highlights: {},
      timeRemaining: 3500,
      totalTimeSpent: 90,
      isFinished: false,
    };

    const simHtml = renderToStaticMarkup(
      React.createElement(ExamSimulator, {
        session,
        onUpdateSession: () => {},
        onFinishTest: () => {},
        onSuspendTest: () => {},
      })
    );
    assert.ok(simHtml.includes('Correct'));
    assert.ok(simHtml.includes('(72%)'));
    assert.equal(simHtml.includes('null%'), false);
    assert.ok(simHtml.includes('Apex auscultation'));
    assert.ok(simHtml.includes('<audio'));
    assert.ok(simHtml.includes('<video'));
    assert.ok(simHtml.includes('Open PDF'));
    assert.ok(simHtml.includes('Doppler jet option image'));

    const scoreHtml = renderToStaticMarkup(
      React.createElement(ScoreReportModal, {
        session,
        onReviewTest: () => {},
        onReturnToDashboard: () => {},
      })
    );
    assert.ok(scoreHtml.includes('100%'));
    assert.ok(scoreHtml.includes('3 of 3 correct'));
    assert.equal(scoreHtml.includes('opt_28'), false);
    assert.equal(scoreHtml.includes('Opt_Exact_A'), false);

    const p6Badges = getQuestionMediaBadges(imported.questions[2]);
    assert.ok(p6Badges.some((b) => b.label === '2 Images'));
    assert.ok(p6Badges.some((b) => b.label === 'Audio'));
    assert.ok(p6Badges.some((b) => b.label === 'Video'));
    assert.ok(p6Badges.some((b) => b.label === 'PDF'));
    const searchHtml = renderToStaticMarkup(
      React.createElement(SearchModal, {
        isOpen: true,
        onClose: () => {},
        questions: imported.questions,
        onSelectQuestion: () => {},
      })
    );
    assert.ok(searchHtml.includes('Search QBank'));

    // 12. Export shared QBank (progress must be stripped!)
    const { bytes: exportedCleanBytes, removedRows } = await stripUserProgressFromSqliteBytes(
      withProgressBytes
    );
    assert.equal(removedRows, 1);
    const sharedBytes = await exportSharedQBankSqliteBytes(
      {
        slug: 'phase6-lifecycle-bank',
        name: 'Phase 6 Full Lifecycle Bank',
        step: 'Step 1',
        description: 'End-to-end verification QBank',
        version: '2.1.0',
      },
      imported.questions
    );
    assert.ok(sharedBytes.byteLength > 0);

    // 13–15. Publish to Supabase (passing dirty local buffer with progress!) -> server strips progress -> download as student -> re-import -> verify content & media intact!
    currentAuthRole = 'owner';
    const pubResp = await fetch(`${apiBase}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'phase6-lifecycle-bank',
        name: 'Phase 6 Full Lifecycle Bank',
        step: 'Step 1',
        version: '2.1.0',
        requiredPlan: 'pro',
        sqliteBase64: Buffer.from(withProgressBytes).toString('base64'),
      }),
    });
    assert.equal(pubResp.status, 200);
    const pubJson = (await pubResp.json()) as {
      strippedUserProgressRows: number;
      schemaVersion: number;
      mediaCount: number;
    };
    assert.equal(pubJson.strippedUserProgressRows, 1);
    assert.equal(pubJson.schemaVersion, 2);
    assert.ok(pubJson.mediaCount >= 5);

    // Download as student user (must NOT have owner-only capabilities)
    currentAuthRole = 'student';
    const dlResp = await fetch(`${apiBase}/api/qbanks/phase6-lifecycle-bank/download`, {
      headers: {
        Authorization: 'Bearer tok-student',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    assert.equal(dlResp.status, 200);
    const downloadedBytes = new Uint8Array(await dlResp.arrayBuffer());

    const reimported = await parseQBankSqliteBytes(downloadedBytes, 'phase6-lifecycle-bank');
    assert.equal(reimported.questions.length, 3);
    assert.equal(Object.keys(reimported.progress).length, 0, 'Downloaded shared bank must contain zero student progress');
    const reDocxQ = reimported.questions.find((q) => q.id === 'P6-DOCX-28');
    const reCaseQ = reimported.questions.find((q) => q.id === 'P6-CASE-MEDIA');
    assert.equal(reDocxQ?.options.length, 28);
    assert.equal(reDocxQ?.correctOptionId, 'opt_28');
    assert.equal(reCaseQ?.correctOptionId, 'Opt_Exact_A');
    assert.equal(reCaseQ?.options[1].peerPercentage, null);
    assert.equal(reCaseQ?.media?.length, 5);
    assert.ok(reCaseQ?.media?.every((m) => Boolean(m.objectUrl)));

    revokeQBankObjectUrls('phase6-lifecycle-bank');
    revokeQBankObjectUrls('p6-docx-bank');
    assert.equal(getManagedObjectUrlCount(), 0);

    // Security audit assertions on hardened endpoints
    currentAuthRole = 'owner';
    const dotResp = await fetch(`${apiBase}/api/qbanks/upload-media`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        filename: '..',
        mimeType: 'image/png',
        base64Data: TINY_PNG.toString('base64'),
      }),
    });
    assert.equal(dotResp.status, 400);

    const badSvgResp = await fetch(`${apiBase}/api/qbanks/upload-media`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        filename: 'diagram.svg',
        mimeType: 'image/svg+xml',
        base64Data: Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>').toString('base64'),
      }),
    });
    assert.equal(badSvgResp.status, 400);

    const badOriginGemini = await fetch(`${apiBase}/api/gemini/generate-question`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-site.example',
      },
      body: JSON.stringify({ topic: 'Sepsis' }),
    });
    assert.equal(badOriginGemini.status, 403);

    const regularVaultHtml = renderToStaticMarkup(
      React.createElement(QBankVaultView, {
        authUser: { id: STUDENT_UUID, email: 'student@example.com', isOwner: false },
        supabaseConfigured: true,
        localQBanks: [],
        activeQBankSlug: null,
        currentQuestions: [],
        selectedStep: 'Step 1',
        onOpenAuth: () => {},
        onLogout: () => {},
        onRefreshLocalVault: async () => {},
        onActivateQBank: () => {},
        onNotify: () => {},
      })
    );
    assert.equal(regularVaultHtml.includes('Import .sqlite'), false);
    assert.equal(regularVaultHtml.includes('Save Active Bank as SQLite'), false);

    const cleanCheck = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(exportedCleanBytes));
    assert.equal(cleanCheck.valid, true);
  } finally {
    Object.assign(process.env, prevEnv);
    await new Promise<void>((r) => apiServer.close(() => r()));
    await new Promise<void>((r) => mockSbServer.close(() => r()));
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});
