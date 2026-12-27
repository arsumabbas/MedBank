/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Check,
  X as XIcon,
  BookOpen,
  Clock,
  Flag,
  Bookmark,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { TestSession } from '../types';
import { findOptionById, formatOptionLabel } from '../lib/questionHelpers';
import { QuestionMediaGallery } from './QuestionMediaGallery';

interface ScoreReportModalProps {
  session: TestSession;
  onReviewTest: () => void;
  onReturnToDashboard: () => void;
  isDark?: boolean;
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m ${secs}s`;
  }
  return `${mins}m ${secs}s`;
}

export const ScoreReportModal: React.FC<ScoreReportModalProps> = ({
  session,
  onReviewTest,
  onReturnToDashboard,
  isDark,
}) => {
  const [activeTab, setActiveTab] = useState<'results' | 'analysis'>('results');
  const [expandedQuestionId, setExpandedQuestionId] = useState<string | null>(null);

  const total = session.questions.length;
  let correctCount = 0;
  let incorrectCount = 0;
  let omittedCount = 0;
  let markedCount = 0;
  let flaggedCount = 0;

  session.questions.forEach((q) => {
    const ans = session.answers[q.id];
    const matchedAns = ans ? findOptionById(q, ans) : null;
    if (!ans) {
      omittedCount++;
    } else if (matchedAns && matchedAns.id === q.correctOptionId) {
      correctCount++;
    } else {
      incorrectCount++;
    }
    if (session.marked?.[q.id]) markedCount++;
    if (session.flagged?.[q.id]) flaggedCount++;
  });

  const percentage = Math.round((correctCount / (total || 1)) * 100) || 0;
  const avgTimePerQuestion = Math.round(session.totalTimeSpent / (total || 1));
  const estimatedUSMLE = Math.min(270, Math.max(160, Math.round(150 + percentage * 1.35)));

  const breakdownBySubject = useMemo(() => {
    const map = new Map<string, { subject: string; total: number; correct: number }>();
    session.questions.forEach((q) => {
      const subj = q.subject || 'General';
      const entry = map.get(subj) || { subject: subj, total: 0, correct: 0 };
      entry.total += 1;
      const ans = session.answers[q.id];
      const matched = ans ? findOptionById(q, ans) : null;
      if (matched && matched.id === q.correctOptionId) {
        entry.correct += 1;
      }
      map.set(subj, entry);
    });
    return Array.from(map.values());
  }, [session]);

  const breakdownBySystem = useMemo(() => {
    const map = new Map<string, { system: string; total: number; correct: number }>();
    session.questions.forEach((q) => {
      const sys = q.system || 'General';
      const entry = map.get(sys) || { system: sys, total: 0, correct: 0 };
      entry.total += 1;
      const ans = session.answers[q.id];
      const matched = ans ? findOptionById(q, ans) : null;
      if (matched && matched.id === q.correctOptionId) {
        entry.correct += 1;
      }
      map.set(sys, entry);
    });
    return Array.from(map.values());
  }, [session]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-xs font-arial-greek">
      <div
        className={`w-full max-w-4xl max-h-[92dvh] rounded-sm border shadow-2xl overflow-hidden flex flex-col ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        {/* UWorld Royal Blue Header (Panel 4: Test Id) */}
        <div className="bg-[#324991] dark:bg-[#213163] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-wide truncate">
              Test Id: {session.id}
            </h2>
            <div className="text-[11px] text-white/85 truncate">
              {session.title} · {session.step}
            </div>
          </div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/90 shrink-0">
            {session.mode} mode
          </span>
        </div>

        {/* Panel 4 Two-Tab Strip: Test Results | Test Analysis */}
        <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('results')}
            className={`py-3 text-xs sm:text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'results'
                ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Test Results
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analysis')}
            className={`py-3 text-xs sm:text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'analysis'
                ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Test Analysis
          </button>
        </div>

        {/* Centered UWorld KPI Summary Row */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono-tabular">
                {percentage}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Your Score
              </div>
              <div className="text-[11px] text-slate-400 font-mono-tabular">
                {correctCount} of {total} correct
              </div>
            </div>

            <div>
              <div className="text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 font-mono-tabular">
                ~{estimatedUSMLE}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Projected Score
              </div>
              <div className="text-[11px] text-slate-400">3-Digit USMLE</div>
            </div>

            <div>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono-tabular">
                {avgTimePerQuestion}s
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Avg. Time
              </div>
              <div className="text-[11px] text-slate-400 inline-flex items-center justify-center gap-1 font-mono-tabular">
                <Clock className="w-3 h-3" />
                <span>Total {formatDuration(session.totalTimeSpent)}</span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 font-mono-tabular">
            <span className="text-[#558b2f] dark:text-lime-400 font-semibold">
              {correctCount} Correct
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#9e3a38] dark:text-[#d68c89] font-semibold">
              {incorrectCount} Incorrect
            </span>
            <span aria-hidden="true">·</span>
            <span>{omittedCount} Omitted</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Flag className="w-3 h-3 text-amber-500" />
              {markedCount} Marked
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Bookmark className="w-3 h-3 text-[#324991]" />
              {flaggedCount} Flagged
            </span>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto bg-white dark:bg-slate-900">
          {activeTab === 'results' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 sm:px-4">MQ#</th>
                    <th className="py-2.5 px-3">Result</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">System</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Topic</th>
                    <th className="py-2.5 px-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {session.questions.map((q, idx) => {
                    const userAns = session.answers[q.id];
                    const matchedAns = userAns ? findOptionById(q, userAns) : null;
                    const isCorrect = Boolean(
                      matchedAns && matchedAns.id === q.correctOptionId
                    );
                    const userLabel = userAns
                      ? formatOptionLabel(q, userAns, userAns, session.id)
                      : '';
                    const correctLabel = formatOptionLabel(
                      q,
                      q.correctOptionId,
                      q.correctOptionId,
                      session.id
                    );
                    const isExpanded = expandedQuestionId === q.id;
                    const isFlagged = Boolean(session.flagged?.[q.id]);
                    const isMarked = Boolean(session.marked?.[q.id]);
                    const qTime = session.questionTimes?.[q.id] ?? 0;

                    return (
                      <React.Fragment key={`${q.id}-${idx}`}>
                        <tr
                          onClick={() =>
                            setExpandedQuestionId((prev) =>
                              prev === q.id ? null : q.id
                            )
                          }
                          className="odd:bg-white even:bg-slate-50/60 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-blue-50/40 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3 sm:px-4 font-mono-tabular whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {userAns ? (
                                isCorrect ? (
                                  <Check className="w-3.5 h-3.5 text-[#7cb342] stroke-[3] shrink-0" />
                                ) : (
                                  <XIcon className="w-3.5 h-3.5 text-[#9e3a38] dark:text-[#d68c89] stroke-[3] shrink-0" />
                                )
                              ) : (
                                <span className="w-3.5 text-center text-slate-400 shrink-0">
                                  —
                                </span>
                              )}
                              {isFlagged && (
                                <Bookmark className="w-3 h-3 fill-[#324991] text-[#324991] shrink-0" />
                              )}
                              {isMarked && (
                                <Flag className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                              )}
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {idx + 1}.
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                [{q.id}]
                              </span>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                            {userAns ? (
                              isCorrect ? (
                                <span className="text-[#558b2f] dark:text-lime-400 font-semibold">
                                  Correct ({userLabel})
                                </span>
                              ) : (
                                <span className="text-[#9e3a38] dark:text-[#d68c89] font-semibold">
                                  Incorrect ({userLabel}/{correctLabel})
                                </span>
                              )
                            ) : (
                              <span className="text-slate-400 italic">
                                Omitted (Ans: {correctLabel})
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {q.subject}
                          </td>

                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {q.system}
                          </td>

                          <td className="py-2.5 px-3 hidden sm:table-cell text-slate-600 dark:text-slate-300 max-w-[200px] truncate">
                            {q.highYieldTopic}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono-tabular whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                              <span>{qTime}s</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </span>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50 dark:bg-slate-800/40">
                            <td colSpan={6} className="p-4 space-y-2 text-xs">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {q.highYieldTopic}
                              </div>
                              <p className="text-slate-700 dark:text-slate-300">
                                <span className="font-semibold">Objective: </span>
                                {q.educationalObjective}
                              </p>
                              <p className="text-slate-600 dark:text-slate-400 whitespace-pre-line">
                                {q.explanation}
                              </p>
                              <QuestionMediaGallery
                                question={q}
                                placement="explanation"
                                qbankSlug={session.qbankSlug}
                                compact
                                isDark={isDark}
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-6">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                  Performance by Subject
                </h4>
                <div className="space-y-2.5">
                  {breakdownBySubject.map((item) => {
                    const pct = Math.round((item.correct / (item.total || 1)) * 100);
                    return (
                      <div key={item.subject} className="text-xs space-y-1">
                        <div className="flex justify-between">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {item.subject}
                          </span>
                          <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                            {pct}% ({item.correct}/{item.total})
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden">
                          <div
                            className={`h-full ${
                              pct >= 70 ? 'bg-[#7cb342]' : 'bg-[#324991]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                  Performance by Organ System
                </h4>
                <div className="space-y-2.5">
                  {breakdownBySystem.map((item) => {
                    const pct = Math.round((item.correct / (item.total || 1)) * 100);
                    return (
                      <div key={item.system} className="text-xs space-y-1">
                        <div className="flex justify-between">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {item.system}
                          </span>
                          <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                            {pct}% ({item.correct}/{item.total})
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden">
                          <div
                            className={`h-full ${
                              pct >= 70 ? 'bg-[#7cb342]' : 'bg-[#324991]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onReturnToDashboard}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-sm transition-colors cursor-pointer"
          >
            Dashboard / New Test
          </button>

          <button
            type="button"
            onClick={onReviewTest}
            className="flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#324991] hover:bg-[#273a75] rounded-sm transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            <span>Review Test with Explanations</span>
          </button>
        </div>
      </div>
    </div>
  );
};
