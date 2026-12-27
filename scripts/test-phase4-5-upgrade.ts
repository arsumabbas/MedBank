/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Comprehensive Phase 4 + Phase 5 verification suite covering all 20 dynamic-option,
 * multimedia, backward compatibility, inspection, Gemini proxy, and cleanup scenarios.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import initSqlJs from 'sql.js';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExamQuestion, QuestionMediaAttachment, TestSession } from '../src/types';
import {
  findOptionById,
  formatOptionLabel,
  getDisplayOptions,
  getOptionLabel,
  validateQuestionOptions,
} from '../src/lib/questionHelpers';
import { ExamSimulator } from '../src/components/ExamSimulator';
import { QuestionMediaGallery, resolveSafeMediaUrl } from '../src/components/QuestionMediaGallery';
import { ScoreReportModal } from '../src/components/ScoreReportModal';
import { SearchModal, getQuestionMediaBadges } from '../src/components/SearchModal';
import {
  AIQuestionGenerator,
  buildDynamicFallbackQuestion,
} from '../src/components/AIQuestionGenerator';
import { QBankVaultView } from '../src/components/QBankVaultView';
import { parseQBankSqliteBytes, revokeQBankObjectUrls } from '../src/lib/sqliteEngine';
import { inspectAndValidateSqliteBuffer } from '../server/sqliteValidator';

function makeDynamicQuestion(
  optionCount: number,
  overrides: Partial<ExamQuestion> = {}
): ExamQuestion {
  const options = Array.from({ length: optionCount }, (_, i) => ({
    id: `opt_${String(i + 1).padStart(2, '0')}`,
    text: `Choice text #${i + 1}`,
    peerPercentage: null as number | null,
  }));
  const correctOptionId = options[Math.min(1, options.length - 1)].id;
  const incorrectExplanations: Record<string, string> = {};
  options.forEach((o) => {
    if (o.id !== correctOptionId) {
      incorrectExplanations[o.id] = `Rationale explaining why ${o.text} is incorrect.`;
    }
  });
  return {
    id: `Q-DYN-${optionCount}`,
    stem: `Clinical vignette for ${optionCount}-option question.`,
    options,
    correctOptionId,
    educationalObjective: `Objective for ${optionCount} choices.`,
    explanation: `Detailed rationale for ${optionCount} choices.`,
    incorrectExplanations,
    system: 'Cardiovascular System',
    subject: 'Pathology',
    difficulty: 'Medium',
    highYieldTopic: `Topic (${optionCount} options)`,
    ...overrides,
  };
}

function makeSession(
  questions: ExamQuestion[],
  overrides: Partial<TestSession> = {}
): TestSession {
  return {
    id: 'test-sess-v2',
    title: 'Phase 5 Dynamic Session',
    createdAt: '2026-01-01T00:00:00.000Z',
    mode: 'tutor',
    step: 'Step 1',
    questions,
    currentQuestionIndex: 0,
    answers: {},
    submittedAnswers: {},
    marked: {},
    struckOptions: {},
    notes: {},
    highlights: {},
    timeRemaining: 3600,
    totalTimeSpent: 120,
    isFinished: false,
    ...overrides,
  };
}

function renderSimulator(session: TestSession): string {
  return renderToStaticMarkup(
    React.createElement(ExamSimulator, {
      session,
      onUpdateSession: () => {},
      onFinishTest: () => {},
      onSuspendTest: () => {},
    })
  );
}

test('Scenario 1 & 2: ExamSimulator renders 2, 4, 5, 6, 7, 8, 10, 12, and 28 options cleanly with A–Z, AA, AB labels and no raw opt_XX leak', () => {
  for (const count of [2, 4, 5, 6, 7, 8, 10, 12, 28]) {
    const q = makeDynamicQuestion(count);
    const html = renderSimulator(makeSession([q]));

    assert.ok(html.includes('Choice text #1'), `Count ${count}: missing first option text`);
    assert.ok(
      html.includes(`Choice text #${count}`),
      `Count ${count}: missing last option text`
    );

    const firstLabel = getOptionLabel(0);
    const lastLabel = getOptionLabel(count - 1);
    assert.ok(html.includes(`${firstLabel}.`), `Count ${count}: missing label ${firstLabel}`);
    assert.ok(html.includes(`${lastLabel}.`), `Count ${count}: missing label ${lastLabel}`);
    assert.equal(
      html.includes('opt_01.'),
      false,
      `Count ${count}: internal ID opt_01 leaked into option label`
    );
    if (count === 28) {
      assert.ok(html.includes('AA.'), '28 options must render AA.');
      assert.ok(html.includes('AB.'), '28 options must render AB.');
    }
  }
});

test('Scenario 3, 4 & 5: Stable internal IDs, legacy v1 A–F compatibility, and strike-through rendering', () => {
  const legacyQ: ExamQuestion = {
    id: 'LEG-1',
    stem: 'Legacy v1 5-option vignette.',
    options: [
      { id: 'A', text: 'Legacy Choice Alpha', peerPercentage: 10 },
      { id: 'B', text: 'Legacy Choice Beta', peerPercentage: 70 },
      { id: 'C', text: 'Legacy Choice Gamma', peerPercentage: 10 },
      { id: 'D', text: 'Legacy Choice Delta', peerPercentage: 5 },
      { id: 'E', text: 'Legacy Choice Epsilon', peerPercentage: 5 },
    ],
    correctOptionId: 'B',
    educationalObjective: 'Legacy objective.',
    explanation: 'Legacy explanation.',
    incorrectExplanations: {
      A: 'Why A wrong',
      C: 'Why C wrong',
      D: 'Why D wrong',
      E: 'Why E wrong',
    },
    system: 'Cardiovascular System',
    subject: 'Pathology',
    difficulty: 'Easy',
    highYieldTopic: 'Legacy Endocarditis',
  };

  const session = makeSession([legacyQ], {
    answers: { 'LEG-1': 'B' },
    submittedAnswers: { 'LEG-1': true },
    struckOptions: { 'LEG-1': ['D', 'E'] },
  });
  const html = renderSimulator(session);
  assert.ok(html.includes('Correct'), 'Legacy B selection must evaluate Correct');
  assert.ok(html.includes('(70%)'), 'Legacy peer percentage must display when submitted');
  assert.ok(html.includes('opacity-40 line-through'), 'Strike-through style must apply to struck option IDs');
  assert.ok(html.includes('Choice A (Legacy Choice Alpha):'));

  // Dynamic 8-option selection & strike with opt_01..opt_08
  const dyn8 = makeDynamicQuestion(8);
  const dynSession = makeSession([dyn8], {
    answers: { [dyn8.id]: 'opt_02' },
    submittedAnswers: { [dyn8.id]: true },
    struckOptions: { [dyn8.id]: ['opt_07', 'opt_08'] },
  });
  const dynHtml = renderSimulator(dynSession);
  assert.ok(dynHtml.includes('Correct'), 'Dynamic opt_02 selection must evaluate Correct');
  assert.ok(dynHtml.includes('opacity-40 line-through'), 'Strike-through must work with opt_07/opt_08');
  assert.ok(dynHtml.includes('Choice H (Choice text #8):'), 'Incorrect rationale must map opt_08 -> Choice H');
});

test('Scenario 6: Case-sensitive option IDs (Opt_Case_A vs opt_case_a) stay strictly distinct', () => {
  const caseQ: ExamQuestion = {
    id: 'CASE-1',
    stem: 'Case-sensitive option ID test.',
    options: [
      { id: 'Opt_Case_A', text: 'Uppercase Correct Choice', peerPercentage: 65 },
      { id: 'opt_case_a', text: 'Lowercase Distractor Choice', peerPercentage: 35 },
    ],
    correctOptionId: 'Opt_Case_A',
    educationalObjective: 'Exact case sensitivity check.',
    explanation: 'Opt_Case_A is distinct from opt_case_a.',
    incorrectExplanations: {
      opt_case_a: 'Lowercase distractor explanation.',
    },
    system: 'Pharmacology',
    subject: 'Pharmacology',
    difficulty: 'Medium',
    highYieldTopic: 'Case Sensitivity',
  };

  assert.equal(findOptionById(caseQ, 'Opt_Case_A')?.text, 'Uppercase Correct Choice');
  assert.equal(findOptionById(caseQ, 'opt_case_a')?.text, 'Lowercase Distractor Choice');
  assert.equal(formatOptionLabel(caseQ, 'Opt_Case_A'), 'A');
  assert.equal(formatOptionLabel(caseQ, 'opt_case_a'), 'B');

  // Selecting lowercase distractor must be graded Incorrect
  const wrongHtml = renderSimulator(
    makeSession([caseQ], {
      answers: { 'CASE-1': 'opt_case_a' },
      submittedAnswers: { 'CASE-1': true },
    })
  );
  assert.ok(wrongHtml.includes('Incorrect'));
  assert.ok(wrongHtml.includes('Choice B (Lowercase Distractor Choice):'));

  // Selecting exact uppercase ID must be graded Correct
  const rightHtml = renderSimulator(
    makeSession([caseQ], {
      answers: { 'CASE-1': 'Opt_Case_A' },
      submittedAnswers: { 'CASE-1': true },
    })
  );
  assert.ok(rightHtml.includes('Correct'));
});

test('Scenario 7 & 8: Omitted (null) and partial peer percentages never display null% or fabricated 0%', () => {
  const allNullQ = makeDynamicQuestion(5);
  const allNullHtml = renderSimulator(
    makeSession([allNullQ], {
      answers: { [allNullQ.id]: 'opt_02' },
      submittedAnswers: { [allNullQ.id]: true },
    })
  );
  assert.equal(allNullHtml.includes('null%'), false);
  assert.equal(allNullHtml.includes('(0%)'), false);

  const partialQ: ExamQuestion = {
    ...makeDynamicQuestion(4),
    id: 'PARTIAL-PEER',
    options: [
      { id: 'opt_01', text: 'Alpha', peerPercentage: 22 },
      { id: 'opt_02', text: 'Beta', peerPercentage: 78 },
      { id: 'opt_03', text: 'Gamma', peerPercentage: null },
      { id: 'opt_04', text: 'Delta', peerPercentage: 0 },
    ],
    correctOptionId: 'opt_02',
  };
  const partialHtml = renderSimulator(
    makeSession([partialQ], {
      answers: { 'PARTIAL-PEER': 'opt_02' },
      submittedAnswers: { 'PARTIAL-PEER': true },
    })
  );
  assert.ok(partialHtml.includes('(22%)'));
  assert.ok(partialHtml.includes('(78%)'));
  assert.ok(partialHtml.includes('(0%)'), 'Explicit numeric 0 must render when partial peer stats are valid');
  assert.equal(partialHtml.includes('null%'), false);
});

test('Scenario 9 & 11: Non-randomized default order vs deterministic randomizeOptions with attached option media', () => {
  const optionImg: QuestionMediaAttachment = {
    mediaId: 'med_opt_target',
    filename: 'ecgtrip.png',
    mimeType: 'image/png',
    mediaType: 'image',
    placement: 'option',
    optionId: 'opt_01',
    caption: 'Target Option ECG',
    url: 'https://example.org/ecg-opt.png',
  };

  const baseOpts = [
    { id: 'opt_01', text: 'Target First Option', peerPercentage: 70 },
    { id: 'opt_02', text: 'Second Option', peerPercentage: 10 },
    { id: 'opt_03', text: 'Third Option', peerPercentage: 10 },
    { id: 'opt_04', text: 'Fourth Option', peerPercentage: 5 },
    { id: 'opt_05', text: 'Fifth Option', peerPercentage: 5 },
  ];

  const defaultQ: ExamQuestion = {
    ...makeDynamicQuestion(5),
    id: 'ORDER-Q',
    options: baseOpts,
    correctOptionId: 'opt_01',
    media: [optionImg],
  };

  assert.deepEqual(
    getDisplayOptions(defaultQ, 'sess-1').map((d) => d.option.id),
    ['opt_01', 'opt_02', 'opt_03', 'opt_04', 'opt_05'],
    'Default ordering must preserve original array order'
  );

  const randomizedQ: ExamQuestion = { ...defaultQ, randomizeOptions: true };
  const shuffledA = getDisplayOptions(randomizedQ, 'sess-seed-42');
  const shuffledB = getDisplayOptions(randomizedQ, 'sess-seed-42');
  assert.deepEqual(
    shuffledA.map((d) => d.option.id),
    shuffledB.map((d) => d.option.id),
    'Randomization must be deterministic for the same session seed'
  );
  // Labels must always stay A, B, C, D, E in rendered order
  assert.deepEqual(
    shuffledA.map((d) => d.label),
    ['A', 'B', 'C', 'D', 'E']
  );

  // Correct option label matches new display slot while internal ID remains opt_01
  const newLabelForOpt01 = formatOptionLabel(randomizedQ, 'opt_01', undefined, 'sess-seed-42');
  const html = renderSimulator(
    makeSession([randomizedQ], {
      id: 'sess-seed-42',
      answers: { 'ORDER-Q': 'opt_01' },
      submittedAnswers: { 'ORDER-Q': true },
    })
  );
  assert.ok(html.includes('Correct'), 'Grading uses internal ID even when shuffled');
  assert.ok(html.includes(`${newLabelForOpt01}.`), 'Dynamic display label present');
  assert.ok(html.includes('Target Option ECG'), 'Option media remains attached cleanly');
});

test('Scenario 10, 12, 13 & 14: Multiple stem images, explanation/reference media, audio/video/pdf/svg, broken/unsafe fallbacks, and legacy imageUrl compatibility', () => {
  const multiMediaQ: ExamQuestion = {
    ...makeDynamicQuestion(4),
    id: 'MM-FULL',
    media: [
      {
        mediaId: 'm_stem_1',
        filename: 'cxr1.png',
        mimeType: 'image/png',
        mediaType: 'image',
        placement: 'stem',
        caption: 'PA Chest Radiograph',
        url: 'https://example.org/cxr1.png',
        sortOrder: 0,
      },
      {
        mediaId: 'm_stem_2',
        filename: 'ct_chest.png',
        mimeType: 'image/png',
        mediaType: 'image',
        placement: 'stem',
        caption: 'Contrast Chest CT',
        url: 'https://example.org/ct.png',
        sortOrder: 1,
      },
      {
        mediaId: 'm_audio',
        filename: 's3_gallop.mp3',
        mimeType: 'audio/mpeg',
        mediaType: 'audio',
        placement: 'stem',
        caption: 'Apex S3 gallop recording',
        durationSeconds: 18,
        transcript: 'Low-pitched early diastolic sound at apex.',
        url: 'https://example.org/s3.mp3',
        sortOrder: 2,
      },
      {
        mediaId: 'm_video',
        filename: 'tte.mp4',
        mimeType: 'video/mp4',
        mediaType: 'video',
        placement: 'stem',
        caption: 'Parasternal long-axis echo',
        url: 'https://example.org/tte.mp4',
        sortOrder: 3,
      },
      {
        mediaId: 'm_exp_svg',
        filename: 'mechanism.svg',
        mimeType: 'image/svg+xml',
        mediaType: 'diagram',
        placement: 'explanation',
        caption: 'Renin-angiotensin diagram',
        url: 'https://example.org/diagram.svg',
        sortOrder: 0,
      },
      {
        mediaId: 'm_ref_pdf',
        filename: 'aha_hf_2025.pdf',
        mimeType: 'application/pdf',
        mediaType: 'pdf',
        placement: 'reference',
        caption: '2025 Heart Failure Guideline PDF',
        url: 'https://example.org/aha.pdf',
        sortOrder: 0,
      },
      {
        mediaId: 'm_broken',
        filename: 'missing_file.png',
        mimeType: 'image/png',
        mediaType: 'image',
        placement: 'explanation',
        caption: 'Missing asset test',
      },
    ],
  };

  const html = renderSimulator(
    makeSession([multiMediaQ], {
      answers: { 'MM-FULL': 'opt_02' },
      submittedAnswers: { 'MM-FULL': true },
    })
  );
  assert.ok(html.includes('PA Chest Radiograph'));
  assert.ok(html.includes('Contrast Chest CT'));
  assert.ok(html.includes('<audio'));
  assert.ok(html.includes('0:18'));
  assert.ok(html.includes('<video'));
  assert.ok(html.includes('Renin-angiotensin diagram'));
  assert.ok(html.includes('2025 Heart Failure Guideline PDF'));
  assert.ok(html.includes('Open PDF'));
  assert.ok(html.includes('Media asset unavailable (missing_file.png)'));

  // Unsafe URL schemes must always be blocked by resolveSafeMediaUrl
  assert.equal(resolveSafeMediaUrl({ url: 'javascript:alert(1)' }), null);
  assert.equal(resolveSafeMediaUrl({ url: 'data:text/html,<script>1</script>' }), null);
  assert.equal(
    resolveSafeMediaUrl({ objectUrl: 'blob:https://app.local/1234', url: 'media://x.png' }),
    'blob:https://app.local/1234'
  );

  // Legacy single imageUrl / imageCaption still renders identically
  const legacyImgQ = makeDynamicQuestion(5, {
    id: 'LEG-IMG',
    imageUrl: 'https://example.org/legacy.jpg',
    imageCaption: 'Legacy Clinical Exhibit Caption',
  });
  const legacyImgHtml = renderToStaticMarkup(
    React.createElement(QuestionMediaGallery, {
      question: legacyImgQ,
      placement: 'stem',
    })
  );
  assert.ok(legacyImgHtml.includes('https://example.org/legacy.jpg'));
  assert.ok(legacyImgHtml.includes('Legacy Clinical Exhibit Caption'));
});

test('Scenario 15: ScoreReportModal preserves accuracy, computes USMLE estimate, and displays readable dynamic labels', () => {
  const q1 = makeDynamicQuestion(8, { id: 'SR-1', highYieldTopic: '8-Option Topic' }); // correct: opt_02 -> B
  const q2 = makeDynamicQuestion(28, {
    id: 'SR-2',
    correctOptionId: 'opt_28', // AB
    highYieldTopic: '28-Option Topic',
  });
  const session = makeSession([q1, q2], {
    answers: {
      'SR-1': 'opt_02', // Correct -> label B
      'SR-2': 'opt_27', // Incorrect -> label AA / correct AB
    },
    submittedAnswers: { 'SR-1': true, 'SR-2': true },
    totalTimeSpent: 90,
  });

  const html = renderToStaticMarkup(
    React.createElement(ScoreReportModal, {
      session,
      onReviewTest: () => {},
      onReturnToDashboard: () => {},
    })
  );
  assert.ok(html.includes('50%'));
  assert.ok(html.includes('1 of 2 correct'));
  assert.ok(html.includes('Correct (B)'));
  assert.ok(html.includes('Incorrect (AA/AB)'));
  assert.equal(html.includes('opt_02'), false);
  assert.equal(html.includes('opt_28'), false);
});

test('Scenario 16: SearchModal recognizes multi-attachment media types and filters by tags', () => {
  const qAudioVideo: ExamQuestion = {
    ...makeDynamicQuestion(4, { id: 'SRCH-1', tags: ['valvular', 'auscultation'] }),
    media: [
      {
        mediaId: 'a1',
        filename: 'murmur.mp3',
        mimeType: 'audio/mpeg',
        mediaType: 'audio',
        placement: 'stem',
      },
      {
        mediaId: 'v1',
        filename: 'echo.mp4',
        mimeType: 'video/mp4',
        mediaType: 'video',
        placement: 'option',
        optionId: 'opt_01',
      },
      {
        mediaId: 'p1',
        filename: 'guide.pdf',
        mimeType: 'application/pdf',
        mediaType: 'pdf',
        placement: 'reference',
      },
    ],
  };

  const badges = getQuestionMediaBadges(qAudioVideo);
  assert.deepEqual(
    badges.map((b) => b.label),
    ['Audio', 'Video', 'PDF']
  );

  // Verify SearchModal renders clean title & placeholder with tag support
  const searchHtml = renderToStaticMarkup(
    React.createElement(SearchModal, {
      isOpen: true,
      onClose: () => {},
      questions: [qAudioVideo],
      onSelectQuestion: () => {},
    })
  );
  assert.ok(searchHtml.includes('Search QBank'));
  assert.ok(searchHtml.includes('tags'));
});

test('Scenario 17: AIQuestionGenerator dynamic generator produces variable option counts (2, 4, 8, 12) passing validateQuestionOptions', () => {
  for (const count of [2, 4, 8, 12]) {
    const q = buildDynamicFallbackQuestion({
      topic: 'Cardiogenic Shock',
      system: 'Cardiovascular System',
      subject: 'Physiology',
      difficulty: 'Hard',
      optionCount: count,
      tags: ['shock', 'icu'],
      includeDiagram: true,
    });
    const report = validateQuestionOptions(q);
    assert.equal(report.valid, true, `Option count ${count} should validate cleanly`);
    assert.equal(report.optionCount, count);
    assert.ok(q.options.every((o) => o.peerPercentage === null));
    assert.equal(q.media?.length, 1);
  }

  const uiHtml = renderToStaticMarkup(
    React.createElement(AIQuestionGenerator, {
      onAddQuestionToBank: () => {},
    })
  );
  assert.ok(uiHtml.includes('Answer Choices (5)'));
  assert.ok(uiHtml.includes('Generate QBank Question'));
});

test('Scenario 18 & 19: Mock SQLite v2 validation + QBankVaultView Schema v2 inspectReport rendering', async () => {
  const mockBytes = new Uint8Array(
    await fs.readFile(path.resolve(process.cwd(), 'public/mock-usmle-step1.sqlite'))
  );
  const SQL = await initSqlJs({
    locateFile: (file: string) => path.resolve(process.cwd(), 'node_modules/sql.js/dist', file),
  });
  const report = await inspectAndValidateSqliteBuffer(SQL, Buffer.from(mockBytes));
  assert.equal(report.valid, true);
  assert.equal(report.schemaVersion, 2);
  assert.ok(report.stats);
  assert.equal(report.stats.minOptionsPerQuestion, 4);
  assert.equal(report.stats.maxOptionsPerQuestion, 8);
  assert.ok(report.stats.totalMediaFiles >= 2);
  assert.equal(report.foreignKeyIssues, 0);

  const vaultHtml = renderToStaticMarkup(
    React.createElement(QBankVaultView, {
      authUser: { id: 'owner-1', email: 'owner@example.com', isOwner: true },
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
      initialInspectReport: report,
    })
  );
  assert.ok(vaultHtml.includes('Owner Administration Console'));
  assert.ok(vaultHtml.includes('Validation Passed'));
  assert.ok(vaultHtml.includes('Schema v2'));
  assert.ok(vaultHtml.includes('Options / Question'));
  assert.ok(vaultHtml.includes('4–8'));
  assert.ok(vaultHtml.includes('Media Inventory'));
  assert.ok(vaultHtml.includes('Media Types'));
  assert.ok(vaultHtml.includes('Audit &amp; Integrity'));
});

test('Scenario 20: parseQBankSqliteBytes + revokeQBankObjectUrls clean up blob URLs cleanly on switch/unload', async () => {
  const mockBytes = new Uint8Array(
    await fs.readFile(path.resolve(process.cwd(), 'public/mock-usmle-step1.sqlite'))
  );
  const parsed = await parseQBankSqliteBytes(mockBytes, 'mock-usmle-step1');
  assert.equal(parsed.questions.length, 5);
  const q4 = parsed.questions.find((q) => q.id === 'MOCK-1004');
  assert.ok(q4);
  assert.equal(q4.options.length, 8);
  assert.equal(q4.media?.length, 1);

  // Calling revokeQBankObjectUrls by slug and globally must never throw and clears cleanly
  revokeQBankObjectUrls('mock-usmle-step1');
  revokeQBankObjectUrls();
});
