/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { TestSession } from '../types';

interface PendingTestsViewProps {
  mode?: 'pending' | 'history';
  pendingSessions: TestSession[];
  finishedSessions?: TestSession[];
  isDark?: boolean;
  onResumeSession: (session: TestSession) => void;
  onReviewSession?: (session: TestSession) => void;
  onClearSession: (sessionId: string) => void;
  onClearAllPending: () => void;
  onCreateTest: () => void;
  onBackToDashboard: () => void;
}

export const PendingTestsView: React.FC<PendingTestsViewProps> = ({
  mode = 'pending',
  pendingSessions,
  finishedSessions = [],
  isDark,
  onResumeSession,
  onReviewSession,
  onClearSession,
  onClearAllPending,
  onCreateTest,
  onBackToDashboard,
}) => {
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const cardSurface = isDark
    ? 'bg-slate-900 border-slate-800'
    : 'bg-white border-slate-200';

  const isHistoryMode = mode === 'history';

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <section className={`rounded-xl border p-5 sm:p-6 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBackToDashboard}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Back to Dashboard</span>
              </button>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex flex-wrap items-center gap-2.5">
              <span>{isHistoryMode ? 'Previous Tests' : 'Pending Incomplete Tests'}</span>
              <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold font-mono-tabular">
                {pendingSessions.length} Pending
              </span>
              {isHistoryMode && finishedSessions.length > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold font-mono-tabular">
                  {finishedSessions.length} Completed
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isHistoryMode
                ? 'Resume any uncompleted pending block right where you left off, clear old pending blocks, or review completed tests.'
                : 'Resume any unfinished practice block right where you stopped, or clear pending tests you no longer need.'}
            </p>
          </div>

          <div className="w-full sm:w-auto flex flex-row items-center gap-2 shrink-0">
            {pendingSessions.length > 1 && (
              confirmClearAll ? (
                <div className="w-full sm:w-auto flex flex-row items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAllPending();
                      setConfirmClearAll(false);
                    }}
                    className="flex-1 sm:flex-none h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Confirm Clear All
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="h-9 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  title="Clear all pending tests"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Clear All Pending</span>
                </button>
              )
            )}

            {!(pendingSessions.length > 1 && confirmClearAll) && (
              <button
                type="button"
                onClick={onCreateTest}
                className="flex-1 sm:flex-none h-9 px-4 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                <span>Create New Test</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Pending / Uncompleted Tests List */}
      <section className={`rounded-xl border overflow-hidden ${cardSurface}`}>
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-500 shrink-0" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Pending / Uncompleted Tests
            </h3>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            {pendingSessions.length} {pendingSessions.length === 1 ? 'test' : 'tests'}
          </span>
        </div>

        {pendingSessions.length === 0 ? (
          <div className="p-8 text-center space-y-2.5">
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              No pending incomplete tests
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Any test you create or suspend before finishing is saved locally and appears here so you can resume or clear it anytime.
            </p>
            {!isHistoryMode && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onCreateTest}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                  <span>Create New Test</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingSessions.map((session) => {
              const totalQs = session.questions.length || 1;
              const currentQ = Math.min(totalQs, (session.currentQuestionIndex || 0) + 1);
              const answeredCount = Object.keys(session.answers || {}).length;
              const dateStr = new Date(session.updatedAt || session.createdAt).toLocaleDateString(
                undefined,
                { month: 'short', day: 'numeric', year: 'numeric' }
              );

              return (
                <div
                  key={session.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                        {session.title}
                      </h4>
                      <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#324991] dark:text-blue-300 text-[11px] font-semibold capitalize">
                        {session.mode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                        Uncompleted
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{session.qbankName || `USMLE ${session.step}`}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Question {currentQ} of {session.questions.length}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{answeredCount} answered</span>
                      <span aria-hidden="true">·</span>
                      <span>{dateStr}</span>
                    </div>
                  </div>

                  <div className="w-full sm:w-auto flex flex-row items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onClearSession(session.id)}
                      className="h-9 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      title="Clear this pending test"
                      aria-label="Clear pending test"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Clear</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onResumeSession(session)}
                      className="flex-1 sm:flex-none h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 shrink-0" />
                      <span>Resume</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Completed Tests List (shown on Previous Tests screen) */}
      {isHistoryMode && (
        <section className={`rounded-xl border overflow-hidden ${cardSurface}`}>
          <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Completed Tests
              </h3>
            </div>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {finishedSessions.length} {finishedSessions.length === 1 ? 'test' : 'tests'}
            </span>
          </div>

          {finishedSessions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No completed practice tests yet. Finish a test block to inspect scores and explanations here.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {finishedSessions.map((session) => {
                const answered = Object.keys(session.answers || {}).length;
                const correct =
                  session.score?.correct ??
                  Object.entries(session.answers || {}).filter(([qId, ans]) => {
                    const q = session.questions.find((item) => item.id === qId);
                    return q?.correctOptionId === ans;
                  }).length;
                const total = session.score?.total ?? (session.questions.length || 1);
                const pct =
                  session.score?.percentage ?? Math.round((correct / (total || 1)) * 100);
                const dateStr = new Date(session.updatedAt || session.createdAt).toLocaleDateString(
                  undefined,
                  { month: 'short', day: 'numeric', year: 'numeric' }
                );

                return (
                  <div
                    key={session.id}
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                          {session.title}
                        </h4>
                        <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#324991] dark:text-blue-300 text-[11px] font-semibold capitalize">
                          {session.mode}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono-tabular ${
                            pct >= 70
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {pct}% ({correct}/{total})
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                        <span>{session.qbankName || `USMLE ${session.step}`}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {answered}/{session.questions.length} answered
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{dateStr}</span>
                      </div>
                    </div>

                    <div className="w-full sm:w-auto flex flex-row items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onClearSession(session.id)}
                        className="h-9 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                        title="Remove from history"
                        aria-label="Clear test from history"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Clear</span>
                      </button>

                      {onReviewSession && (
                        <button
                          type="button"
                          onClick={() => onReviewSession(session)}
                          className="flex-1 sm:flex-none h-9 px-4 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>Review</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
