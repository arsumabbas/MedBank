/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { QuestionOption } from '../types.ts';

/**
 * Determines whether a question's options contain genuine peer-response statistics
 * rather than neutral placeholders (all 0% or all null).
 * Supports nullable and partial peer statistics without inventing missing values
 * or requiring defined percentages to sum to 100.
 */
export function hasValidPeerStatistics(
  options: QuestionOption[] | undefined | null
): boolean {
  if (!Array.isArray(options) || options.length === 0) {
    return false;
  }

  let hasPositive = false;

  for (const option of options) {
    const pct = option?.peerPercentage;
    if (pct === null || pct === undefined) {
      continue;
    }
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      return false;
    }
    if (pct > 0) {
      hasPositive = true;
    }
  }

  return hasPositive;
}

/**
 * Returns a normalized finite percentage in [0, 100], or null when unavailable.
 */
export function normalizePeerPercentage(
  value: number | null | undefined
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    return null;
  }
  return value;
}

/**
 * Formats an option's peer percentage string (e.g. '74%'), or returns null if unavailable.
 */
export function formatPeerPercentage(
  value: number | null | undefined
): string | null {
  const normalized = normalizePeerPercentage(value);
  return normalized === null ? null : `${normalized}%`;
}

/**
 * Returns the correct option's genuine peer percentage when real statistics exist,
 * or null when peer statistics are unavailable, null, or neutral placeholders.
 */
export function getCorrectPeerPercentage(
  options: QuestionOption[] | undefined | null,
  correctOptionId: string | undefined | null
): number | null {
  if (!hasValidPeerStatistics(options) || !correctOptionId || !Array.isArray(options)) {
    return null;
  }

  const correctOption = options.find((o) => o.id === correctOptionId);
  if (
    !correctOption ||
    correctOption.peerPercentage === null ||
    correctOption.peerPercentage === undefined ||
    typeof correctOption.peerPercentage !== 'number' ||
    !Number.isFinite(correctOption.peerPercentage) ||
    correctOption.peerPercentage <= 0 ||
    correctOption.peerPercentage > 100
  ) {
    return null;
  }

  return correctOption.peerPercentage;
}
