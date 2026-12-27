/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ExamQuestion,
  QuestionMediaAttachment,
  QuestionMediaPlacement,
  QuestionOption,
} from '../types.ts';

export interface OptionDisplayItem {
  option: QuestionOption;
  index: number;
  label: string;
}

export interface OptionValidationSummary {
  valid: boolean;
  optionCount: number;
  duplicateIds: string[];
  emptyTextIds: string[];
  hasCorrectOption: boolean;
  correctOptionId: string | null;
  correctOptionLabel: string | null;
}

/**
 * Generates Excel-style dynamic display labels for arbitrary option counts:
 * 0 -> A, 25 -> Z, 26 -> AA, 27 -> AB, 51 -> AZ, 52 -> BA, 701 -> ZZ, 702 -> AAA...
 */
export function getOptionLabel(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(
      `Option index must be a non-negative integer, received: ${String(index)}`
    );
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
 * Generates a stable internal option identifier for newly authored questions
 * (e.g., index 0 -> 'opt_01', index 9 -> 'opt_10', index 27 -> 'opt_28').
 */
export function generateStableOptionId(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(
      `Option index must be a non-negative integer, received: ${String(index)}`
    );
  }
  return `opt_${String(index + 1).padStart(2, '0')}`;
}

/**
 * Checks whether an ID follows the legacy single-letter A-F convention.
 */
export function isLegacyOptionId(optionId: string | null | undefined): boolean {
  if (typeof optionId !== 'string') return false;
  return /^[A-F]$/i.test(optionId.trim());
}

/**
 * Preserves existing option IDs without mutating legacy A-F identifiers into opt_XX.
 * Only generates a new stable opt_XX ID when the incoming option ID is blank/missing.
 */
export function preserveStableOptionId(
  rawId: unknown,
  index: number
): string {
  if (typeof rawId === 'string') {
    const trimmed = rawId.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return generateStableOptionId(index);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns question options in their original display order by default.
 * Only randomizes option order when `question.randomizeOptions === true` is explicitly configured.
 */
export function getOrderedOptions(
  question: Pick<ExamQuestion, 'options' | 'randomizeOptions'> & { id?: string },
  seedInput?: string | number
): QuestionOption[] {
  const options = Array.isArray(question?.options) ? question.options : [];
  if (options.length <= 1 || question?.randomizeOptions !== true) {
    return options.slice();
  }

  const seedStr = `${question.id ?? 'question'}:${String(seedInput ?? 'default')}`;
  const rng = mulberry32(hashSeed(seedStr));
  const copy = options.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

/**
 * Builds a map from internal option ID -> display label ('A', 'B', ..., 'Z', 'AA', 'AB'...).
 * Accepts either a full question object or a raw options array.
 * Preserves first-occurrence mapping deterministically if duplicate IDs are encountered.
 */
export function resolveOptionLabelMap(
  questionOrOptions:
    | Pick<ExamQuestion, 'options' | 'randomizeOptions'>
    | QuestionOption[]
    | null
    | undefined,
  seedInput?: string | number
): Record<string, string> {
  const options = Array.isArray(questionOrOptions)
    ? questionOrOptions
    : questionOrOptions
    ? getOrderedOptions(questionOrOptions, seedInput)
    : [];

  const map: Record<string, string> = {};
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    if (!opt || typeof opt.id !== 'string' || !opt.id) continue;
    if (!(opt.id in map)) {
      const explicitLabel =
        typeof opt.label === 'string' && opt.label.trim().length > 0
          ? opt.label.trim()
          : null;
      map[opt.id] = explicitLabel ?? getOptionLabel(i);
    }
  }
  return map;
}

/**
 * Returns ordered display entries pairing each option with its index and dynamic label.
 */
export function getDisplayOptions(
  questionOrOptions:
    | Pick<ExamQuestion, 'options' | 'randomizeOptions'>
    | QuestionOption[]
    | null
    | undefined,
  seedInput?: string | number
): OptionDisplayItem[] {
  const options = Array.isArray(questionOrOptions)
    ? questionOrOptions
    : questionOrOptions
    ? getOrderedOptions(questionOrOptions, seedInput)
    : [];

  return options.map((option, index) => ({
    option,
    index,
    label:
      typeof option.label === 'string' && option.label.trim().length > 0
        ? option.label.trim()
        : getOptionLabel(index),
  }));
}

/**
 * Formats an internal option ID (e.g. 'opt_03' or legacy 'C') into its display label ('C').
 * Falls back cleanly if the option ID does not match any option in the question.
 */
export function formatOptionLabel(
  questionOrOptions:
    | Pick<ExamQuestion, 'options' | 'randomizeOptions'>
    | QuestionOption[]
    | null
    | undefined,
  optionId: string | null | undefined,
  fallback?: string,
  seedInput?: string | number
): string {
  if (typeof optionId !== 'string' || optionId.trim().length === 0) {
    return fallback ?? '';
  }

  const labelMap = resolveOptionLabelMap(questionOrOptions, seedInput);
  if (optionId in labelMap) {
    return labelMap[optionId];
  }

  const trimmed = optionId.trim();
  if (trimmed in labelMap) {
    return labelMap[trimmed];
  }

  // Legacy case-insensitive lookup only when unambiguous and exact match did not exist
  if (isLegacyOptionId(trimmed)) {
    const upper = trimmed.toUpperCase();
    for (const [key, val] of Object.entries(labelMap)) {
      if (key.toUpperCase() === upper) {
        return val;
      }
    }
  }

  return fallback ?? optionId;
}

/**
 * Finds an option by its stable internal ID (exact match primary; unambiguous legacy A-F fallback).
 */
export function findOptionById(
  questionOrOptions:
    | Pick<ExamQuestion, 'options'>
    | QuestionOption[]
    | null
    | undefined,
  optionId: string | null | undefined
): QuestionOption | null {
  if (typeof optionId !== 'string' || optionId.length === 0) return null;
  const options = Array.isArray(questionOrOptions)
    ? questionOrOptions
    : questionOrOptions?.options ?? [];

  const exact = options.find((opt) => opt.id === optionId);
  if (exact) return exact;

  const trimmed = optionId.trim();
  if (trimmed !== optionId) {
    const trimmedMatch = options.find((opt) => opt.id === trimmed);
    if (trimmedMatch) return trimmedMatch;
  }

  if (isLegacyOptionId(trimmed)) {
    const upper = trimmed.toUpperCase();
    const matches = options.filter((opt) => opt.id.toUpperCase() === upper);
    if (matches.length === 1) return matches[0];
  }

  return null;
}

/**
 * Detects duplicate option IDs in an option list.
 */
export function findDuplicateOptionIds(
  options: QuestionOption[] | null | undefined
): string[] {
  if (!Array.isArray(options)) return [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const opt of options) {
    if (!opt || typeof opt.id !== 'string') continue;
    if (seen.has(opt.id)) {
      duplicates.add(opt.id);
    } else {
      seen.add(opt.id);
    }
  }
  return Array.from(duplicates);
}

/**
 * Validates an options array and correctOptionId integrity without mutating IDs.
 */
export function validateQuestionOptions(
  question: Pick<ExamQuestion, 'options' | 'correctOptionId'>
): OptionValidationSummary {
  const options = Array.isArray(question?.options) ? question.options : [];
  const duplicateIds = findDuplicateOptionIds(options);
  const emptyTextIds = options
    .filter((o) => !o || typeof o.text !== 'string' || o.text.trim().length === 0)
    .map((o, idx) => o?.id || `index:${idx}`);

  const correctId =
    typeof question?.correctOptionId === 'string' &&
    question.correctOptionId.trim().length > 0
      ? question.correctOptionId
      : null;

  const matchedCorrect = correctId ? findOptionById(options, correctId) : null;
  const hasCorrectOption = Boolean(matchedCorrect);
  const correctOptionLabel =
    hasCorrectOption && correctId
      ? formatOptionLabel(options, matchedCorrect!.id)
      : null;

  const valid =
    options.length >= 2 &&
    duplicateIds.length === 0 &&
    emptyTextIds.length === 0 &&
    hasCorrectOption;

  return {
    valid,
    optionCount: options.length,
    duplicateIds,
    emptyTextIds,
    hasCorrectOption,
    correctOptionId: matchedCorrect?.id ?? correctId,
    correctOptionLabel,
  };
}

/**
 * Collects media attachments for a specific placement (or specific optionId) while
 * seamlessly synthesizing a stem attachment from legacy imageUrl/imageCaption when needed.
 */
export function getQuestionMediaByPlacement(
  question: Pick<
    ExamQuestion,
    'id' | 'media' | 'imageUrl' | 'imageCaption' | 'options'
  >,
  placement: QuestionMediaPlacement,
  optionId?: string
): QuestionMediaAttachment[] {
  const list: QuestionMediaAttachment[] = [];

  if (Array.isArray(question.media)) {
    for (const item of question.media) {
      if (!item || item.placement !== placement) continue;
      if (placement === 'option' && optionId && item.optionId !== optionId) {
        continue;
      }
      list.push(item);
    }
  }

  if (placement === 'option' && optionId && Array.isArray(question.options)) {
    const opt = question.options.find((o) => o.id === optionId);
    if (Array.isArray(opt?.media)) {
      for (const optMedia of opt.media) {
        if (!optMedia) continue;
        if (!list.some((existing) => existing.mediaId === optMedia.mediaId)) {
          list.push({
            ...optMedia,
            placement: 'option',
            optionId: opt.id,
          });
        }
      }
    }
  }

  if (
    placement === 'stem' &&
    list.length === 0 &&
    typeof question.imageUrl === 'string' &&
    question.imageUrl.trim().length > 0
  ) {
    const rawUrl = question.imageUrl.trim();
    const cleanedPath = rawUrl.replace(/^media:\/\//i, '').split(/[?#]/)[0];
    const filename = cleanedPath.split('/').pop() || 'stem-image';
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const inferredMime =
      ext === 'svg'
        ? 'image/svg+xml'
        : ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : ext === 'gif'
        ? 'image/gif'
        : ext === 'mp3'
        ? 'audio/mpeg'
        : ext === 'wav'
        ? 'audio/wav'
        : ext === 'm4a'
        ? 'audio/mp4'
        : ext === 'mp4'
        ? 'video/mp4'
        : ext === 'webm'
        ? 'video/webm'
        : ext === 'pdf'
        ? 'application/pdf'
        : 'image/jpeg';
    const inferredType: QuestionMediaAttachment['mediaType'] =
      ext === 'svg'
        ? 'diagram'
        : ext === 'mp3' || ext === 'wav' || ext === 'm4a' || ext === 'aac' || ext === 'ogg'
        ? 'audio'
        : ext === 'mp4' || ext === 'webm' || ext === 'mov'
        ? 'video'
        : ext === 'pdf'
        ? 'pdf'
        : 'image';

    list.push({
      mediaId: `legacy_stem_${question.id}`,
      filename,
      mimeType: inferredMime,
      mediaType: inferredType,
      placement: 'stem',
      caption: question.imageCaption,
      altText: question.imageCaption || 'Clinical exhibit',
      sortOrder: 0,
      ...(rawUrl.startsWith('blob:') ? { objectUrl: rawUrl } : {}),
      url: rawUrl,
    });
  }

  return list
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}
