/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findDuplicateOptionIds,
  findOptionById,
  formatOptionLabel,
  generateStableOptionId,
  getDisplayOptions,
  getOptionLabel,
  getOrderedOptions,
  getQuestionMediaByPlacement,
  isLegacyOptionId,
  preserveStableOptionId,
  resolveOptionLabelMap,
  validateQuestionOptions,
} from '../src/lib/questionHelpers.ts';
import {
  formatPeerPercentage,
  getCorrectPeerPercentage,
  hasValidPeerStatistics,
  normalizePeerPercentage,
} from '../src/lib/peerStats.ts';
import type { ExamQuestion, QuestionOption } from '../src/types.ts';

function makeOpt(
  id: string,
  text: string,
  peerPercentage: number | null = null
): QuestionOption {
  return { id, text, peerPercentage };
}

function makeQuestion(
  overrides: Partial<ExamQuestion> = {}
): ExamQuestion {
  return {
    id: 'Q-TEST-1',
    stem: 'Clinical vignette stem.',
    options: [
      makeOpt('opt_01', 'First choice', null),
      makeOpt('opt_02', 'Second choice', null),
      makeOpt('opt_03', 'Third choice', null),
      makeOpt('opt_04', 'Fourth choice', null),
      makeOpt('opt_05', 'Fifth choice', null),
    ],
    correctOptionId: 'opt_03',
    educationalObjective: 'Objective.',
    explanation: 'Explanation.',
    incorrectExplanations: {},
    system: 'Cardiovascular System',
    subject: 'Pathology',
    difficulty: 'Medium',
    highYieldTopic: 'Test Topic',
    ...overrides,
  };
}

test('getOptionLabel generates A-Z, AA, AB, AZ, BA, and larger dynamic labels', () => {
  assert.equal(getOptionLabel(0), 'A');
  assert.equal(getOptionLabel(1), 'B');
  assert.equal(getOptionLabel(5), 'F');
  assert.equal(getOptionLabel(9), 'J');
  assert.equal(getOptionLabel(25), 'Z');
  assert.equal(getOptionLabel(26), 'AA');
  assert.equal(getOptionLabel(27), 'AB');
  assert.equal(getOptionLabel(51), 'AZ');
  assert.equal(getOptionLabel(52), 'BA');
  assert.equal(getOptionLabel(77), 'BZ');
  assert.equal(getOptionLabel(78), 'CA');
  assert.equal(getOptionLabel(701), 'ZZ');
  assert.equal(getOptionLabel(702), 'AAA');

  assert.throws(() => getOptionLabel(-1), RangeError);
  assert.throws(() => getOptionLabel(1.5), RangeError);
  assert.throws(() => getOptionLabel(Number.NaN), RangeError);
});

test('Legacy A-F IDs are preserved untouched and resolve cleanly without auto-conversion', () => {
  const legacyIds = ['A', 'B', 'C', 'D', 'E', 'F'];
  legacyIds.forEach((id, idx) => {
    assert.equal(isLegacyOptionId(id), true);
    assert.equal(preserveStableOptionId(id, idx), id);
  });
  assert.equal(isLegacyOptionId('opt_01'), false);
  assert.equal(preserveStableOptionId('', 0), 'opt_01');
  assert.equal(preserveStableOptionId(undefined, 9), 'opt_10');

  const legacyQuestion = makeQuestion({
    id: 'LEGACY-01',
    options: [
      makeOpt('A', 'Option A', 10),
      makeOpt('B', 'Option B', 75),
      makeOpt('C', 'Option C', 8),
      makeOpt('D', 'Option D', 4),
      makeOpt('E', 'Option E', 2),
      makeOpt('F', 'Option F', 1),
    ],
    correctOptionId: 'B',
  });

  const labelMap = resolveOptionLabelMap(legacyQuestion);
  assert.deepEqual(labelMap, {
    A: 'A',
    B: 'B',
    C: 'C',
    D: 'D',
    E: 'E',
    F: 'F',
  });
  assert.equal(formatOptionLabel(legacyQuestion, 'B'), 'B');
  assert.equal(formatOptionLabel(legacyQuestion, 'F'), 'F');

  const validation = validateQuestionOptions(legacyQuestion);
  assert.equal(validation.valid, true);
  assert.equal(validation.correctOptionId, 'B');
  assert.equal(validation.correctOptionLabel, 'B');
});

test('New opt_01-style IDs support 4, 7, 10, 15, and 55+ options with dynamic label resolution', () => {
  const count = 55;
  const manyOptions = Array.from({ length: count }, (_, idx) =>
    makeOpt(generateStableOptionId(idx), `Choice ${idx + 1}`, null)
  );
  assert.equal(manyOptions[0].id, 'opt_01');
  assert.equal(manyOptions[25].id, 'opt_26');
  assert.equal(manyOptions[26].id, 'opt_27');
  assert.equal(manyOptions[52].id, 'opt_53');

  const q = makeQuestion({
    options: manyOptions,
    correctOptionId: 'opt_53',
  });

  const labelMap = resolveOptionLabelMap(q);
  assert.equal(labelMap.opt_01, 'A');
  assert.equal(labelMap.opt_26, 'Z');
  assert.equal(labelMap.opt_27, 'AA');
  assert.equal(labelMap.opt_28, 'AB');
  assert.equal(labelMap.opt_52, 'AZ');
  assert.equal(labelMap.opt_53, 'BA');
  assert.equal(labelMap.opt_55, 'BC');

  assert.equal(formatOptionLabel(q, 'opt_27'), 'AA');
  assert.equal(formatOptionLabel(q, 'opt_53'), 'BA');
  assert.equal(formatOptionLabel(q, 'missing_id', 'N/A'), 'N/A');

  const display = getDisplayOptions(q);
  assert.equal(display.length, 55);
  assert.equal(display[26].label, 'AA');
  assert.equal(display[52].label, 'BA');

  const validation = validateQuestionOptions(q);
  assert.equal(validation.valid, true);
  assert.equal(validation.optionCount, 55);
  assert.equal(validation.correctOptionId, 'opt_53');
  assert.equal(validation.correctOptionLabel, 'BA');
});

test('Duplicate option IDs are detected and flagged by validateQuestionOptions', () => {
  const dupOptions = [
    makeOpt('opt_01', 'Choice 1', null),
    makeOpt('opt_02', 'Choice 2', null),
    makeOpt('opt_02', 'Duplicate ID choice', null),
    makeOpt('opt_03', 'Choice 4', null),
  ];

  assert.deepEqual(findDuplicateOptionIds(dupOptions), ['opt_02']);

  const q = makeQuestion({
    options: dupOptions,
    correctOptionId: 'opt_03',
  });

  const validation = validateQuestionOptions(q);
  assert.equal(validation.valid, false);
  assert.deepEqual(validation.duplicateIds, ['opt_02']);

  // First-wins deterministic map for label lookup
  const labelMap = resolveOptionLabelMap(q);
  assert.equal(labelMap.opt_02, 'B');
  assert.equal(labelMap.opt_03, 'D');
});

test('Correct option lookup matches exact internal IDs without corrupting casing', () => {
  const q = makeQuestion({
    options: [
      makeOpt('opt_01', 'Alpha', null),
      makeOpt('OPT_01', 'Uppercase Alpha (distinct case ID)', null),
      makeOpt('opt_02', 'Beta', null),
    ],
    correctOptionId: 'opt_01',
  });

  const exactMatch = findOptionById(q, 'opt_01');
  assert.equal(exactMatch?.text, 'Alpha');

  const upperMatch = findOptionById(q, 'OPT_01');
  assert.equal(upperMatch?.text, 'Uppercase Alpha (distinct case ID)');

  const missingQuestion = makeQuestion({
    options: [makeOpt('opt_01', 'Only A'), makeOpt('opt_02', 'Only B')],
    correctOptionId: 'opt_99',
  });
  const missingValidation = validateQuestionOptions(missingQuestion);
  assert.equal(missingValidation.valid, false);
  assert.equal(missingValidation.hasCorrectOption, false);
  assert.equal(missingValidation.correctOptionLabel, null);
});

test('Nullable, partial, and missing peer statistics are handled without inventing percentages', () => {
  // All null -> unavailable
  const allNull = [
    makeOpt('opt_01', 'A', null),
    makeOpt('opt_02', 'B', null),
    makeOpt('opt_03', 'C', null),
  ];
  assert.equal(hasValidPeerStatistics(allNull), false);
  assert.equal(getCorrectPeerPercentage(allNull, 'opt_02'), null);
  assert.equal(formatPeerPercentage(null), null);
  assert.equal(formatPeerPercentage(undefined), null);
  assert.equal(normalizePeerPercentage(null), null);

  // All 0 -> neutral placeholder, unavailable
  const allZero = [
    makeOpt('opt_01', 'A', 0),
    makeOpt('opt_02', 'B', 0),
    makeOpt('opt_03', 'C', 0),
  ];
  assert.equal(hasValidPeerStatistics(allZero), false);
  assert.equal(getCorrectPeerPercentage(allZero, 'opt_01'), null);

  // Partial peer statistics (do NOT sum to 100 and some options are null) -> usable!
  const partial = [
    makeOpt('opt_01', 'A', 62),
    makeOpt('opt_02', 'B', null),
    makeOpt('opt_03', 'C', 11),
    makeOpt('opt_04', 'D', null),
    makeOpt('opt_05', 'E', 0),
    makeOpt('opt_06', 'F', null),
  ];
  assert.equal(hasValidPeerStatistics(partial), true);
  assert.equal(getCorrectPeerPercentage(partial, 'opt_01'), 62);
  // Correct option itself is null -> returns null, never invents 0
  assert.equal(getCorrectPeerPercentage(partial, 'opt_02'), null);
  assert.equal(formatPeerPercentage(62), '62%');
  assert.equal(formatPeerPercentage(0), '0%');

  // Missing/empty/corrupt peer statistics
  assert.equal(hasValidPeerStatistics([]), false);
  assert.equal(hasValidPeerStatistics(null), false);
  assert.equal(hasValidPeerStatistics(undefined), false);
  const corrupt = [
    makeOpt('opt_01', 'A', 75),
    makeOpt('opt_02', 'B', -5),
  ];
  assert.equal(hasValidPeerStatistics(corrupt), false);
  const overHundred = [
    makeOpt('opt_01', 'A', 120),
    makeOpt('opt_02', 'B', null),
  ];
  assert.equal(hasValidPeerStatistics(overHundred), false);
});

test('Default non-randomized option ordering preserves original sequence unless explicitly enabled', () => {
  const original = [
    makeOpt('opt_01', '10 mg', null),
    makeOpt('opt_02', '20 mg', null),
    makeOpt('opt_03', '40 mg', null),
    makeOpt('opt_04', '80 mg', null),
    makeOpt('opt_05', '160 mg', null),
  ];

  // Default (randomizeOptions omitted or false)
  const nonRandomQ = makeQuestion({
    id: 'DOSAGE-1',
    options: original,
    correctOptionId: 'opt_03',
  });
  const orderedDefault = getOrderedOptions(nonRandomQ, 'session-abc');
  assert.deepEqual(
    orderedDefault.map((o) => o.id),
    ['opt_01', 'opt_02', 'opt_03', 'opt_04', 'opt_05']
  );

  // Explicit false also preserves order
  const explicitFalseQ = makeQuestion({
    id: 'DOSAGE-2',
    options: original,
    randomizeOptions: false,
    correctOptionId: 'opt_03',
  });
  assert.deepEqual(
    getOrderedOptions(explicitFalseQ, 'session-abc').map((o) => o.id),
    ['opt_01', 'opt_02', 'opt_03', 'opt_04', 'opt_05']
  );

  // Explicit true shuffles deterministically for the same seed without mutating source
  const randomizedQ = makeQuestion({
    id: 'RAND-1',
    options: [
      makeOpt('opt_01', 'First'),
      makeOpt('opt_02', 'Second'),
      makeOpt('opt_03', 'Third'),
      makeOpt('opt_04', 'Fourth'),
      makeOpt('opt_05', 'Fifth'),
      makeOpt('opt_06', 'Sixth'),
    ],
    randomizeOptions: true,
    correctOptionId: 'opt_03',
  });

  const runA = getOrderedOptions(randomizedQ, 'session-123');
  const runB = getOrderedOptions(randomizedQ, 'session-123');
  assert.deepEqual(
    runA.map((o) => o.id),
    runB.map((o) => o.id)
  );
  assert.equal(runA.length, 6);
  assert.deepEqual(
    new Set(runA.map((o) => o.id)),
    new Set(['opt_01', 'opt_02', 'opt_03', 'opt_04', 'opt_05', 'opt_06'])
  );
  // Source array remains untouched
  assert.deepEqual(
    randomizedQ.options.map((o) => o.id),
    ['opt_01', 'opt_02', 'opt_03', 'opt_04', 'opt_05', 'opt_06']
  );

  // Correct option label dynamically follows displayed order while keeping opt_03 as ID
  const displayedCorrectLabel = formatOptionLabel(
    randomizedQ,
    'opt_03',
    undefined,
    'session-123'
  );
  const idxInShuffled = runA.findIndex((o) => o.id === 'opt_03');
  assert.equal(displayedCorrectLabel, getOptionLabel(idxInShuffled));
});

test('getQuestionMediaByPlacement groups v2 media and synthesizes legacy stem image compatibility', () => {
  const legacyQ = makeQuestion({
    id: 'LEGACY-IMG',
    imageUrl: '/images/ecg.png',
    imageCaption: '12-lead ECG',
  });
  const legacyStemMedia = getQuestionMediaByPlacement(legacyQ, 'stem');
  assert.equal(legacyStemMedia.length, 1);
  assert.equal(legacyStemMedia[0].url, '/images/ecg.png');
  assert.equal(legacyStemMedia[0].caption, '12-lead ECG');

  const richQ = makeQuestion({
    id: 'RICH-1',
    media: [
      {
        mediaId: 'm_02',
        filename: 'ecg2.png',
        mimeType: 'image/png',
        mediaType: 'image',
        placement: 'stem',
        sortOrder: 2,
      },
      {
        mediaId: 'm_01',
        filename: 'heart_murmur.mp3',
        mimeType: 'audio/mpeg',
        mediaType: 'audio',
        placement: 'stem',
        sortOrder: 1,
        durationSeconds: 18,
      },
      {
        mediaId: 'm_03',
        filename: 'diagram.svg',
        mimeType: 'image/svg+xml',
        mediaType: 'diagram',
        placement: 'explanation',
        sortOrder: 0,
      },
      {
        mediaId: 'm_04',
        filename: 'opt_xray.png',
        mimeType: 'image/png',
        mediaType: 'image',
        placement: 'option',
        optionId: 'opt_02',
        sortOrder: 0,
      },
    ],
  });

  const stemAttachments = getQuestionMediaByPlacement(richQ, 'stem');
  assert.deepEqual(
    stemAttachments.map((m) => m.mediaId),
    ['m_01', 'm_02']
  );
  assert.equal(getQuestionMediaByPlacement(richQ, 'explanation').length, 1);
  assert.equal(getQuestionMediaByPlacement(richQ, 'option', 'opt_02').length, 1);
  assert.equal(getQuestionMediaByPlacement(richQ, 'option', 'opt_01').length, 0);
});
