/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AnkiDeckOptions, Flashcard, FlashcardRating, FlashcardState } from '../types';

/**
 * Faithful implementation of the classic Anki SM-2 spaced-repetition scheduler.
 *
 * Defaults match Anki's built-in preset:
 * - Learning steps: 1m, 10m
 * - Relearning steps: 10m
 * - Graduating interval: 1 day
 * - Easy interval: 4 days
 * - Starting ease: 2.50 (250%), minimum ease: 1.30 (130%)
 * - Hard interval multiplier: 1.20
 * - Easy bonus: 1.30
 * - Lapse ease penalty: -0.20, Hard ease penalty: -0.15, Easy ease bonus: +0.15
 * - Learn-ahead limit: 20 minutes
 */

export const LEARNING_STEPS_MINUTES = [1, 10] as const;
export const RELEARNING_STEPS_MINUTES = [10] as const;
export const GRADUATING_INTERVAL_DAYS = 1;
export const EASY_INTERVAL_DAYS = 4;
export const STARTING_EASE = 2.5;
export const MIN_EASE = 1.3;
export const HARD_MULTIPLIER = 1.2;
export const EASY_BONUS = 1.3;
export const LEARN_AHEAD_MS = 20 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const DEFAULT_DECK_OPTIONS: AnkiDeckOptions = {
  presetName: 'Default',
  newCardsPerDay: 20,
  maxReviewsPerDay: 200,
  learningSteps: [1, 10],
  relearningSteps: [10],
  graduatingIntervalDays: 1,
  easyIntervalDays: 4,
  startingEase: 2.5,
  intervalModifier: 1.0,
  hardMultiplier: 1.2,
  easyBonus: 1.3,
  leechThreshold: 8,
  newCardOrder: 'sequential',
  maxAnswerSeconds: 60,
  autoPlayAudio: true,
  showRemainingCount: true,
};

export const DECK_OPTION_PRESETS: Record<string, AnkiDeckOptions> = {
  Default: { ...DEFAULT_DECK_OPTIONS },
  'Exam Cram': {
    presetName: 'Exam Cram',
    newCardsPerDay: 100,
    maxReviewsPerDay: 999,
    learningSteps: [1, 5, 15],
    relearningSteps: [5],
    graduatingIntervalDays: 1,
    easyIntervalDays: 3,
    startingEase: 2.3,
    intervalModifier: 0.85,
    hardMultiplier: 1.15,
    easyBonus: 1.2,
    leechThreshold: 6,
    newCardOrder: 'random',
    maxAnswerSeconds: 45,
    autoPlayAudio: true,
    showRemainingCount: true,
  },
  'High Retention': {
    presetName: 'High Retention',
    newCardsPerDay: 15,
    maxReviewsPerDay: 300,
    learningSteps: [1, 10, 30],
    relearningSteps: [10],
    graduatingIntervalDays: 1,
    easyIntervalDays: 3,
    startingEase: 2.3,
    intervalModifier: 0.8,
    hardMultiplier: 1.1,
    easyBonus: 1.25,
    leechThreshold: 6,
    newCardOrder: 'sequential',
    maxAnswerSeconds: 60,
    autoPlayAudio: true,
    showRemainingCount: true,
  },
};

export interface DeckQueueCounts {
  newCount: number;
  learningCount: number;
  dueCount: number;
  totalCount: number;
  masteredCount: number;
}

export interface SchedulingPreview {
  rating: FlashcardRating;
  label: string;
  intervalLabel: string;
  nextCard: Flashcard;
}

export function normalizeFlashcard(card: Flashcard): Flashcard {
  const cardState: FlashcardState = card.cardState || 'new';
  return {
    ...card,
    deckId: card.deckId || 'deck-custom',
    deckName: card.deckName || 'My Custom Deck',
    cardState,
    learningStep: typeof card.learningStep === 'number' ? card.learningStep : 0,
    easeFactor:
      typeof card.easeFactor === 'number' && Number.isFinite(card.easeFactor)
        ? Math.max(MIN_EASE, card.easeFactor)
        : STARTING_EASE,
    intervalDays:
      typeof card.intervalDays === 'number' && Number.isFinite(card.intervalDays)
        ? Math.max(0, card.intervalDays)
        : 0,
    repetitions: typeof card.repetitions === 'number' ? Math.max(0, card.repetitions) : 0,
    lapses: typeof card.lapses === 'number' ? Math.max(0, card.lapses) : 0,
    tags: Array.isArray(card.tags) ? card.tags : [],
    createdAt: card.createdAt || new Date().toISOString(),
  };
}

export function formatMinutesLabel(minutes: number): string {
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 24) {
    return `${hours % 1 === 0 ? hours.toFixed(0) : hours.toFixed(1)}h`;
  }
  return formatDaysLabel(minutes / (60 * 24));
}

export function formatDaysLabel(days: number): string {
  if (days < 1) return formatMinutesLabel(Math.max(1, Math.round(days * 24 * 60)));
  if (days < 30) return `${Math.round(days)}d`;
  const months = days / 30;
  if (months < 12) {
    return `${months < 10 ? months.toFixed(1).replace(/\.0$/, '') : Math.round(months)}mo`;
  }
  const years = days / 365;
  return `${years < 10 ? years.toFixed(1).replace(/\.0$/, '') : Math.round(years)}y`;
}

export function formatRelativeDue(card: Flashcard, nowMs = Date.now()): string {
  const c = normalizeFlashcard(card);
  if (c.cardState === 'new') return 'New';
  if (!c.dueAt) return 'Now';
  const diffMs = new Date(c.dueAt).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Due now';
  const mins = diffMs / MINUTE_MS;
  if (mins < 60) return `In ${Math.max(1, Math.round(mins))}m`;
  const hours = mins / 60;
  if (hours < 24) return `In ${Math.round(hours)}h`;
  const days = hours / 24;
  return `In ${formatDaysLabel(days)}`;
}

function addMinutesIso(nowMs: number, minutes: number): string {
  return new Date(nowMs + minutes * MINUTE_MS).toISOString();
}

function addDaysIso(nowMs: number, days: number): string {
  return new Date(nowMs + days * DAY_MS).toISOString();
}

export function computeNextCardState(
  rawCard: Flashcard,
  rating: FlashcardRating,
  nowMs = Date.now(),
  deckOptions?: AnkiDeckOptions
): { nextCard: Flashcard; intervalLabel: string } {
  const card = normalizeFlashcard(rawCard);
  const state = card.cardState || 'new';
  const step = card.learningStep || 0;
  const startingEase = deckOptions?.startingEase ?? STARTING_EASE;
  const learningSteps =
    deckOptions?.learningSteps && deckOptions.learningSteps.length > 0
      ? deckOptions.learningSteps
      : LEARNING_STEPS_MINUTES;
  const relearningSteps =
    deckOptions?.relearningSteps && deckOptions.relearningSteps.length > 0
      ? deckOptions.relearningSteps
      : RELEARNING_STEPS_MINUTES;
  const graduatingDays = Math.max(1, deckOptions?.graduatingIntervalDays ?? GRADUATING_INTERVAL_DAYS);
  const easyGradDays = Math.max(1, deckOptions?.easyIntervalDays ?? EASY_INTERVAL_DAYS);
  const intervalModifier = Math.max(0.2, deckOptions?.intervalModifier ?? 1.0);
  const hardMultiplier = Math.max(1.0, deckOptions?.hardMultiplier ?? HARD_MULTIPLIER);
  const easyBonus = Math.max(1.0, deckOptions?.easyBonus ?? EASY_BONUS);

  let ease = card.easeFactor || startingEase;
  const currInterval = Math.max(0, card.intervalDays || 0);
  const reps = card.repetitions || 0;
  const lapses = card.lapses || 0;
  const reviewedAt = new Date(nowMs).toISOString();

  // Difficulty tag kept in sync for backward compatibility
  const difficultyTag: Flashcard['difficulty'] =
    rating === 'again' || rating === 'hard'
      ? 'hard'
      : rating === 'easy'
      ? 'easy'
      : 'medium';

  // 1. NEW or LEARNING cards
  if (state === 'new' || state === 'learning') {
    const steps = learningSteps;

    if (rating === 'again') {
      const waitMin = steps[0];
      return {
        intervalLabel: formatMinutesLabel(waitMin),
        nextCard: {
          ...card,
          cardState: 'learning',
          learningStep: 0,
          dueAt: addMinutesIso(nowMs, waitMin),
          lastReviewed: reviewedAt,
          difficulty: 'hard',
        },
      };
    }

    if (rating === 'hard') {
      // Exact Anki rule: on step 0 of >=2 steps, Hard is average of step 0 and step 1 (6m for [1, 10])
      let waitMin: number;
      if (state === 'new' || step === 0) {
        waitMin = steps.length >= 2 ? Math.round((steps[0] + steps[1]) / 2) : Math.round(steps[0] * 1.5);
      } else {
        waitMin = steps[Math.min(step, steps.length - 1)];
      }
      return {
        intervalLabel: formatMinutesLabel(waitMin),
        nextCard: {
          ...card,
          cardState: 'learning',
          learningStep: state === 'new' ? 0 : step,
          dueAt: addMinutesIso(nowMs, waitMin),
          lastReviewed: reviewedAt,
          difficulty: 'hard',
        },
      };
    }

    if (rating === 'good') {
      const nextStep = state === 'new' ? 1 : step + 1;
      if (nextStep < steps.length) {
        const waitMin = steps[nextStep];
        return {
          intervalLabel: formatMinutesLabel(waitMin),
          nextCard: {
            ...card,
            cardState: 'learning',
            learningStep: nextStep,
            dueAt: addMinutesIso(nowMs, waitMin),
            lastReviewed: reviewedAt,
            difficulty: 'medium',
          },
        };
      }
      // Graduate to Review
      return {
        intervalLabel: formatDaysLabel(graduatingDays),
        nextCard: {
          ...card,
          cardState: 'review',
          learningStep: 0,
          intervalDays: graduatingDays,
          repetitions: reps + 1,
          dueAt: addDaysIso(nowMs, graduatingDays),
          lastReviewed: reviewedAt,
          difficulty: 'medium',
        },
      };
    }

    // Easy -> immediately graduate to Review
    return {
      intervalLabel: formatDaysLabel(easyGradDays),
      nextCard: {
        ...card,
        cardState: 'review',
        learningStep: 0,
        intervalDays: easyGradDays,
        repetitions: reps + 1,
        dueAt: addDaysIso(nowMs, easyGradDays),
        lastReviewed: reviewedAt,
        difficulty: 'easy',
      },
    };
  }

  // 2. RELEARNING cards (lapsed review cards)
  if (state === 'relearning') {
    const steps = relearningSteps;
    const postRelearnDays = Math.max(1, currInterval || 1);

    if (rating === 'again') {
      const waitMin = steps[0];
      return {
        intervalLabel: formatMinutesLabel(waitMin),
        nextCard: {
          ...card,
          cardState: 'relearning',
          learningStep: 0,
          dueAt: addMinutesIso(nowMs, waitMin),
          lastReviewed: reviewedAt,
          difficulty: 'hard',
        },
      };
    }

    if (rating === 'hard') {
      const waitMin = Math.round(steps[Math.min(step, steps.length - 1)] * 1.5);
      return {
        intervalLabel: formatMinutesLabel(waitMin),
        nextCard: {
          ...card,
          cardState: 'relearning',
          learningStep: step,
          dueAt: addMinutesIso(nowMs, waitMin),
          lastReviewed: reviewedAt,
          difficulty: 'hard',
        },
      };
    }

    if (rating === 'good') {
      const nextStep = step + 1;
      if (nextStep < steps.length) {
        const waitMin = steps[nextStep];
        return {
          intervalLabel: formatMinutesLabel(waitMin),
          nextCard: {
            ...card,
            cardState: 'relearning',
            learningStep: nextStep,
            dueAt: addMinutesIso(nowMs, waitMin),
            lastReviewed: reviewedAt,
            difficulty: 'medium',
          },
        };
      }
      return {
        intervalLabel: formatDaysLabel(postRelearnDays),
        nextCard: {
          ...card,
          cardState: 'review',
          learningStep: 0,
          intervalDays: postRelearnDays,
          repetitions: reps + 1,
          dueAt: addDaysIso(nowMs, postRelearnDays),
          lastReviewed: reviewedAt,
          difficulty: 'medium',
        },
      };
    }

    // Easy from relearning
    const easyDays = Math.max(EASY_INTERVAL_DAYS, postRelearnDays + 1);
    return {
      intervalLabel: formatDaysLabel(easyDays),
      nextCard: {
        ...card,
        cardState: 'review',
        learningStep: 0,
        intervalDays: easyDays,
        repetitions: reps + 1,
        dueAt: addDaysIso(nowMs, easyDays),
        lastReviewed: reviewedAt,
        difficulty: 'easy',
      },
    };
  }

  // 3. REVIEW cards (graduated SM-2 cards)
  const baseDays = Math.max(1, currInterval || 1);
  // Overdue bonus (Anki SM-2 accounts for days overdue when computing next interval)
  const overdueDays = card.dueAt
    ? Math.max(0, Math.floor((nowMs - new Date(card.dueAt).getTime()) / DAY_MS))
    : 0;

  if (rating === 'again') {
    ease = Math.max(MIN_EASE, Number((ease - 0.2).toFixed(2)));
    const waitMin = relearningSteps[0];
    return {
      intervalLabel: formatMinutesLabel(waitMin),
      nextCard: {
        ...card,
        cardState: 'relearning',
        learningStep: 0,
        easeFactor: ease,
        intervalDays: 1,
        lapses: lapses + 1,
        dueAt: addMinutesIso(nowMs, waitMin),
        lastReviewed: reviewedAt,
        difficulty: 'hard',
      },
    };
  }

  const hardDays = Math.max(
    baseDays + 1,
    Math.round((baseDays + overdueDays / 4) * hardMultiplier * intervalModifier)
  );
  const goodDays = Math.max(
    hardDays + 1,
    Math.round((baseDays + overdueDays / 2) * ease * intervalModifier)
  );
  const easyDays = Math.max(
    goodDays + 1,
    Math.round((baseDays + overdueDays) * ease * easyBonus * intervalModifier)
  );

  if (rating === 'hard') {
    ease = Math.max(MIN_EASE, Number((ease - 0.15).toFixed(2)));
    return {
      intervalLabel: formatDaysLabel(hardDays),
      nextCard: {
        ...card,
        cardState: 'review',
        easeFactor: ease,
        intervalDays: hardDays,
        repetitions: reps + 1,
        dueAt: addDaysIso(nowMs, hardDays),
        lastReviewed: reviewedAt,
        difficulty: difficultyTag,
      },
    };
  }

  if (rating === 'good') {
    return {
      intervalLabel: formatDaysLabel(goodDays),
      nextCard: {
        ...card,
        cardState: 'review',
        easeFactor: ease,
        intervalDays: goodDays,
        repetitions: reps + 1,
        dueAt: addDaysIso(nowMs, goodDays),
        lastReviewed: reviewedAt,
        difficulty: difficultyTag,
      },
    };
  }

  // Easy
  ease = Number((ease + 0.15).toFixed(2));
  return {
    intervalLabel: formatDaysLabel(easyDays),
    nextCard: {
      ...card,
      cardState: 'review',
      easeFactor: ease,
      intervalDays: easyDays,
      repetitions: reps + 1,
      dueAt: addDaysIso(nowMs, easyDays),
      lastReviewed: reviewedAt,
      difficulty: difficultyTag,
    },
  };
}

export function getSchedulingPreviews(
  card: Flashcard,
  nowMs = Date.now(),
  deckOptions?: AnkiDeckOptions
): SchedulingPreview[] {
  const specs: Array<{ rating: FlashcardRating; label: string }> = [
    { rating: 'again', label: 'Again' },
    { rating: 'hard', label: 'Hard' },
    { rating: 'good', label: 'Good' },
    { rating: 'easy', label: 'Easy' },
  ];
  return specs.map(({ rating, label }) => {
    const { nextCard, intervalLabel } = computeNextCardState(card, rating, nowMs, deckOptions);
    return { rating, label, intervalLabel, nextCard };
  });
}

export function applyAnkiRating(
  card: Flashcard,
  rating: FlashcardRating,
  nowMs = Date.now(),
  deckOptions?: AnkiDeckOptions
): Flashcard {
  return computeNextCardState(card, rating, nowMs, deckOptions).nextCard;
}

export function isCardDueNow(card: Flashcard, nowMs = Date.now()): boolean {
  const c = normalizeFlashcard(card);
  if (c.cardState === 'new') return false;
  if (!c.dueAt) return true;
  const dueMs = new Date(c.dueAt).getTime();
  return !Number.isFinite(dueMs) || dueMs <= nowMs;
}

export function getDeckCounts(cards: Flashcard[], nowMs = Date.now()): DeckQueueCounts {
  let newCount = 0;
  let learningCount = 0;
  let dueCount = 0;
  let masteredCount = 0;

  for (const raw of cards) {
    const c = normalizeFlashcard(raw);
    if (c.cardState === 'new') {
      newCount += 1;
    } else if (c.cardState === 'learning' || c.cardState === 'relearning') {
      learningCount += 1;
    } else {
      // review
      if ((c.intervalDays || 0) >= 21) masteredCount += 1;
      if (isCardDueNow(c, nowMs)) dueCount += 1;
    }
  }

  return {
    newCount,
    learningCount,
    dueCount,
    totalCount: cards.length,
    masteredCount,
  };
}

/**
 * Picks the next card to study using Anki's exact queue priority:
 * 1. Due learning / relearning cards (soonest first)
 * 2. Due review cards (most overdue first)
 * 3. New cards
 * 4. Learning / relearning cards within the 20-min learn-ahead window
 */
export function pickNextStudyCard(
  cards: Flashcard[],
  nowMs = Date.now(),
  options?: {
    practiceAll?: boolean;
    excludeId?: string | null;
    newCardOrder?: 'sequential' | 'random';
  }
): Flashcard | null {
  if (cards.length === 0) return null;
  const normalized = cards.map(normalizeFlashcard);

  const dueLearning = normalized
    .filter(
      (c) =>
        (c.cardState === 'learning' || c.cardState === 'relearning') &&
        (!c.dueAt || new Date(c.dueAt).getTime() <= nowMs)
    )
    .sort((a, b) => new Date(a.dueAt || 0).getTime() - new Date(b.dueAt || 0).getTime());

  if (dueLearning.length > 0) return dueLearning[0];

  const dueReviews = normalized
    .filter((c) => c.cardState === 'review' && isCardDueNow(c, nowMs))
    .sort((a, b) => new Date(a.dueAt || 0).getTime() - new Date(b.dueAt || 0).getTime());

  if (dueReviews.length > 0) return dueReviews[0];

  const newCards = normalized.filter((c) => c.cardState === 'new');
  if (newCards.length > 0) {
    if (options?.newCardOrder === 'random') {
      const idx = Math.floor(Math.random() * newCards.length);
      return newCards[idx];
    }
    return newCards[0];
  }

  const learnAhead = normalized
    .filter(
      (c) =>
        (c.cardState === 'learning' || c.cardState === 'relearning') &&
        c.dueAt &&
        new Date(c.dueAt).getTime() <= nowMs + LEARN_AHEAD_MS
    )
    .sort((a, b) => new Date(a.dueAt || 0).getTime() - new Date(b.dueAt || 0).getTime());

  if (learnAhead.length > 0) return learnAhead[0];

  if (options?.practiceAll) {
    const pool = options.excludeId
      ? normalized.filter((c) => c.id !== options.excludeId)
      : normalized;
    const sorted = (pool.length > 0 ? pool : normalized).sort(
      (a, b) => new Date(a.dueAt || 0).getTime() - new Date(b.dueAt || 0).getTime()
    );
    return sorted[0];
  }

  return null;
}
