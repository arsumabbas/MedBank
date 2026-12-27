/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Flashcard, NotebookEntry, StudyPreferences, TestSession } from '../types.ts';
import type { ParsedSQLiteQBank, QuestionProgressEntry } from './sqliteEngine.ts';

export function getUserStorageScope(userId?: string | null): string {
  const trimmed = typeof userId === 'string' ? userId.trim() : '';
  return trimmed ? `user:${trimmed}` : 'guest';
}

function keyFor(scope: string, suffix: string): string {
  return `coursology:${scope}:${suffix}`;
}

export const DEFAULT_STUDY_PREFERENCES: StudyPreferences = {
  showTimer: true,
  autoAdvanceOnSubmit: false,
  soundCues: false,
};

export interface ScopedStudyState {
  sessions: TestSession[];
  activeSession: TestSession | null;
  sqliteProgress: ParsedSQLiteQBank['progress'];
  notebook: NotebookEntry[];
  flashcards: Flashcard[];
  preferences: StudyPreferences;
  pendingSync: boolean;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore QuotaExceededError
  }
}

export function loadScopedStudyState(scope: string): ScopedStudyState {
  const sessions = readJson<TestSession[]>(keyFor(scope, 'sessions'), []);
  const activeRaw = (() => {
    try {
      return localStorage.getItem(keyFor(scope, 'active_session'));
    } catch {
      return null;
    }
  })();

  let activeSession: TestSession | null = null;
  if (activeRaw && activeRaw !== 'none') {
    try {
      const parsed = JSON.parse(activeRaw) as TestSession;
      if (
        parsed &&
        typeof parsed.id === 'string' &&
        Array.isArray(parsed.questions) &&
        parsed.questions.length > 0
      ) {
        activeSession = parsed;
      }
    } catch {
      activeSession = null;
    }
  }

  const sqliteProgress = readJson<ParsedSQLiteQBank['progress']>(
    keyFor(scope, 'sqlite_progress'),
    {}
  );
  const notebook = readJson<NotebookEntry[]>(keyFor(scope, 'notebook'), []);
  const flashcards = readJson<Flashcard[]>(keyFor(scope, 'flashcards'), []);
  const preferences = {
    ...DEFAULT_STUDY_PREFERENCES,
    ...readJson<Partial<StudyPreferences>>(keyFor(scope, 'preferences'), {}),
  };
  let pendingSync = false;
  try {
    pendingSync = localStorage.getItem(keyFor(scope, 'pending_sync')) === '1';
  } catch {
    pendingSync = false;
  }

  return {
    sessions: Array.isArray(sessions) ? sessions : [],
    activeSession,
    sqliteProgress:
      sqliteProgress && typeof sqliteProgress === 'object' ? sqliteProgress : {},
    notebook: Array.isArray(notebook) ? notebook : [],
    flashcards: Array.isArray(flashcards) ? flashcards : [],
    preferences,
    pendingSync,
  };
}

export function saveScopedSessions(scope: string, sessions: TestSession[]): void {
  writeJson(keyFor(scope, 'sessions'), sessions);
}

export function saveScopedActiveSession(
  scope: string,
  session: TestSession | null
): void {
  try {
    localStorage.setItem(
      keyFor(scope, 'active_session'),
      session ? JSON.stringify(session) : 'none'
    );
  } catch {
    // ignore QuotaExceededError
  }
}

export function saveScopedSqliteProgress(
  scope: string,
  progress: ParsedSQLiteQBank['progress']
): void {
  writeJson(keyFor(scope, 'sqlite_progress'), progress);
}

export function saveScopedNotebook(scope: string, entries: NotebookEntry[]): void {
  writeJson(keyFor(scope, 'notebook'), entries);
}

export function saveScopedFlashcards(scope: string, cards: Flashcard[]): void {
  writeJson(keyFor(scope, 'flashcards'), cards);
}

export function saveScopedPreferences(
  scope: string,
  prefs: StudyPreferences
): void {
  writeJson(keyFor(scope, 'preferences'), prefs);
}

export function setScopedPendingSync(scope: string, pending: boolean): void {
  try {
    const key = keyFor(scope, 'pending_sync');
    if (pending) {
      localStorage.setItem(key, '1');
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function clearScopedQBankProgress(scope: string): void {
  writeJson(keyFor(scope, 'sessions'), []);
  saveScopedActiveSession(scope, null);
  writeJson(keyFor(scope, 'sqlite_progress'), {});
  try {
    localStorage.removeItem(keyFor(scope, 'session_durations'));
  } catch {
    // ignore
  }
}

export function saveScopedSessionDuration(
  scope: string,
  sessionId: string,
  data: {
    totalTimeSpent: number;
    timeRemaining: number;
    questionTimes: Record<string, number>;
    updatedAt: string;
  }
): void {
  const key = keyFor(scope, 'session_durations');
  const existing = readJson<Record<string, unknown>>(key, {});
  writeJson(key, {
    ...existing,
    [sessionId]: data,
  });
}

function toTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Deterministic timestamped conflict resolution between local and remote question progress.
 * - For each questionId, newer `updatedAt` wins.
 * - Dated entries win over undated entries.
 * - Ties prefer local state so active offline edits are never clobbered.
 */
export function mergeProgressRecords(
  local: Record<string, QuestionProgressEntry>,
  remote: Record<string, QuestionProgressEntry>
): Record<string, QuestionProgressEntry> {
  const merged: Record<string, QuestionProgressEntry> = {};
  const allIds = new Set([...Object.keys(remote || {}), ...Object.keys(local || {})]);

  for (const qId of allIds) {
    const loc = local?.[qId];
    const rem = remote?.[qId];
    if (loc && !rem) {
      merged[qId] = loc;
      continue;
    }
    if (rem && !loc) {
      merged[qId] = rem;
      continue;
    }
    if (!loc || !rem) continue;

    const locTs = toTimestampMs(loc.updatedAt);
    const remTs = toTimestampMs(rem.updatedAt);

    if (remTs > locTs) {
      merged[qId] = {
        ...loc,
        ...rem,
        isFlagged: Boolean(rem.isFlagged ?? loc.isFlagged),
        isCompleted: Boolean(rem.isCompleted ?? rem.isSubmitted ?? loc.isCompleted),
      };
    } else {
      merged[qId] = {
        ...rem,
        ...loc,
        isFlagged: Boolean(loc.isFlagged ?? rem.isFlagged),
        isCompleted: Boolean(loc.isCompleted ?? loc.isSubmitted ?? rem.isCompleted),
      };
    }
  }

  return merged;
}

export interface RemoteSessionSummary {
  id: string;
  title?: string;
  mode?: 'tutor' | 'timed' | 'untimed';
  step?: 'Step 1' | 'Step 2 CK' | 'Step 3';
  isFinished?: boolean;
  score?: {
    correct: number;
    total: number;
    percentage: number;
  };
  totalTimeSpent?: number;
  createdAt?: string;
  updatedAt?: string;
}

export function mergeSessionSummaries(
  localSessions: TestSession[],
  remoteSummaries: RemoteSessionSummary[]
): TestSession[] {
  const byId = new Map<string, TestSession>();
  for (const s of localSessions) {
    byId.set(s.id, s);
  }
  for (const r of remoteSummaries || []) {
    if (!r || typeof r.id !== 'string') continue;
    const existing = byId.get(r.id);
    if (existing) {
      const locTs = toTimestampMs(existing.updatedAt || existing.createdAt);
      const remTs = toTimestampMs(r.updatedAt || r.createdAt);
      if (remTs > locTs && r.isFinished && !existing.isFinished) {
        byId.set(r.id, {
          ...existing,
          isFinished: true,
          score: r.score || existing.score,
          totalTimeSpent: r.totalTimeSpent ?? existing.totalTimeSpent,
          updatedAt: r.updatedAt || r.createdAt,
        });
      }
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      toTimestampMs(b.updatedAt || b.createdAt) -
      toTimestampMs(a.updatedAt || a.createdAt)
  );
}
