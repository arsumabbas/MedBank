/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  TrendingUp,
  Clock,
  Target,
  Award,
  BookOpen,
  Play,
} from 'lucide-react';
import { ExamQuestion, TestSession } from '../types';

interface PerformanceDashboardProps {
  testSessions: TestSession[];
  allQuestions?: ExamQuestion[];
  sqliteProgress?: Record<
    string,
    {
      selectedOptionId?: string;
      isSubmitted?: boolean;
      isMarked?: boolean;
      timeSpentSeconds?: number;
    }
  >;
  onReviewSession: (session: TestSession) => void;
  onResumeSession: (session: TestSession) => void;
  onNewTest: () => void;
  isDark?: boolean;
}

export const PerformanceDashboard: React.FC<PerformanceDashboardProps> = ({
  testSessions,
  allQuestions = [],
  sqliteProgress = {},
  onReviewSession,
  onResumeSession,
  onNewTest,
  isDark,
}) => {
  const finishedSessions = testSessions.filter((s) => s.isFinished);

  let totalQuestionsAnswered = 0;
  let totalCorrect = 0;
  let totalSecondsSpent = 0;

  const systemStatsMap = new Map<string, { correct: number; answered: number }>();
  const seenQuestionOutcomes = new Map<string, { system: string; isCorrect: boolean }>();

  testSessions.forEach((s) => {
    totalSecondsSpent += s.totalTimeSpent;
    s.questions.forEach((q) => {
      const ans = s.answers[q.id];
      if (ans) {
        seenQuestionOutcomes.set(q.id, {
          system: q.system,
          isCorrect: ans === q.correctOptionId,
        });
      }
    });
  });

  Object.entries(sqliteProgress).forEach(([qId, prog]) => {
    if (prog.isSubmitted && prog.selectedOptionId) {
      const q = allQuestions.find((item) => item.id === qId);
      if (q) {
        seenQuestionOutcomes.set(qId, {
          system: q.system,
          isCorrect: prog.selectedOptionId === q.correctOptionId,
        });
        if (typeof prog.timeSpentSeconds === 'number' && !testSessions.some((s) => s.answers[qId])) {
          totalSecondsSpent += prog.timeSpentSeconds;
        }
      }
    }
  });

  seenQuestionOutcomes.forEach(({ system, isCorrect }) => {
    totalQuestionsAnswered++;
    if (isCorrect) totalCorrect++;
    const cur = systemStatsMap.get(system) || { correct: 0, answered: 0 };
    cur.answered++;
    if (isCorrect) cur.correct++;
    systemStatsMap.set(system, cur);
  });

  const overallAccuracy =
    totalQuestionsAnswered > 0
      ? Math.round((totalCorrect / totalQuestionsAnswered) * 100)
      : 0;

  const percentileRank =
    totalQuestionsAnswered > 0
      ? Math.min(99, Math.max(15, Math.round(overallAccuracy * 1.08 + 3)))
      : 0;

  const avgSeconds =
    totalQuestionsAnswered > 0
      ? Math.round(totalSecondsSpent / totalQuestionsAnswered)
      : 0;

  const canonicalSystems = [
    'Cardiovascular System',
    'Respiratory System',
    'Gastrointestinal System',
    'Renal & Urinary System',
    'Nervous System & Special Senses',
    'Endocrine System',
    'Reproductive System',
    'Musculoskeletal System',
    'Blood & Lymphoreticular',
    'Immune System',
    'General Principles',
    'Behavioral Health',
    'Multisystem Processes',
    'Skin & Subcutaneous Tissue',
  ];

  const systems = canonicalSystems
    .map((name) => {
      const stat = systemStatsMap.get(name);
      const bankCount = allQuestions.filter((q) =>
        q.system.toLowerCase().includes(name.toLowerCase().split(' ')[0])
      ).length;
      const accuracy =
        stat && stat.answered > 0
          ? Math.round((stat.correct / stat.answered) * 100)
          : 0;
      return {
        name,
        accuracy,
        answered: stat?.answered || 0,
        correct: stat?.correct || 0,
        bankCount,
      };
    })
    .filter((s) => s.answered > 0 || s.bankCount > 0)
    .slice(0, 10);

  const surfaceClass = isDark
    ? 'bg-slate-900 border-slate-800'
    : 'bg-white border-slate-200';

  return (
    <div className="max-w-6xl mx-auto font-arial-greek space-y-5">
      {/* Top UWorld Performance Header & Summary Strip */}
      <div className={`border rounded-sm overflow-hidden ${surfaceClass}`}>
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Overall Performance &amp; Reports
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Diagnostic accuracy, organ system mastery, and completed block records.
            </p>
          </div>

          <button
            type="button"
            onClick={onNewTest}
            className="w-full sm:w-auto min-h-[40px] flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#324991] hover:bg-[#273a75] rounded-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            <span>New Test</span>
          </button>
        </div>

        {/* Clean UWorld Panel 4 KPI Strip (centered metrics with subtle dividers) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 text-center">
          <div className="p-4">
            <div className="text-2xl sm:text-3xl font-bold text-[#324991] dark:text-blue-400 font-mono-tabular">
              {totalQuestionsAnswered > 0 ? `${overallAccuracy}%` : '—'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-center gap-1">
              <Target className="w-3.5 h-3.5 text-[#324991]" />
              <span>Your Score</span>
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center justify-center gap-1">
              <TrendingUp className="w-3 h-3" />
              <span>Pass target &ge; 68%</span>
            </div>
          </div>

          <div className="p-4">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono-tabular">
              {totalQuestionsAnswered > 0 ? `${percentileRank}th` : '—'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-center gap-1">
              <Award className="w-3.5 h-3.5 text-amber-500" />
              <span>Percentile Rank</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">USMLE cohort estimate</div>
          </div>

          <div className="p-4">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono-tabular">
              {totalQuestionsAnswered}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-center gap-1">
              <BookOpen className="w-3.5 h-3.5 text-[#324991]" />
              <span>Questions Used</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {finishedSessions.length} completed tests
            </div>
          </div>

          <div className="p-4">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-mono-tabular">
              {totalQuestionsAnswered > 0 ? `${avgSeconds}s` : '—'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-center gap-1">
              <Clock className="w-3.5 h-3.5 text-emerald-600" />
              <span>Avg. Time / Question</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">&le; 90s target pace</div>
          </div>
        </div>
      </div>

      {/* Systems Mastery Table */}
      <div className={`border rounded-sm overflow-hidden ${surfaceClass}`}>
        <div className="bg-[#324991] dark:bg-[#213163] text-white px-4 py-2.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider">
            Performance by Organ System
          </h3>
          <span className="text-xs font-mono-tabular text-white/90">
            Average: {totalQuestionsAnswered > 0 ? `${overallAccuracy}%` : '—'}
          </span>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {systems.map((sys) => (
            <div key={sys.name} className="text-xs space-y-1">
              <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
                <span className="font-medium">{sys.name}</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {sys.answered > 0
                    ? `${sys.accuracy}% (${sys.correct}/${sys.answered})`
                    : `0/${sys.bankCount} used`}
                </span>
              </div>
              <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    sys.answered === 0
                      ? 'bg-slate-300 dark:bg-slate-700'
                      : sys.accuracy >= 80
                      ? 'bg-[#7cb342]'
                      : sys.accuracy >= 65
                      ? 'bg-[#324991]'
                      : 'bg-amber-500'
                  }`}
                  style={{ width: `${sys.answered > 0 ? sys.accuracy : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* UWorld Style Test History Table */}
      <div className={`border rounded-sm overflow-hidden ${surfaceClass}`}>
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Previous Tests History
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {testSessions.length} Total
          </span>
        </div>

        {testSessions.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400">
            No practice blocks recorded yet. Start a new test to track performance.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[10px] font-semibold">
                  <th className="py-2.5 px-4">Score</th>
                  <th className="py-2.5 px-4">Name / Test ID</th>
                  <th className="py-2.5 px-4">Mode</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Questions</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {testSessions.map((session) => {
                  const answered = Object.keys(session.answers).length;
                  const correct = Object.entries(session.answers).filter(([qId, ans]) => {
                    const q = session.questions.find((item) => item.id === qId);
                    return q?.correctOptionId === ans;
                  }).length;
                  const pct = Math.round((correct / (session.questions.length || 1)) * 100);

                  return (
                    <tr
                      key={session.id}
                      className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono-tabular font-bold">
                        {session.isFinished ? (
                          <span
                            className={
                              pct >= 70
                                ? 'text-[#558b2f] dark:text-lime-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {pct}%
                          </span>
                        ) : (
                          <span className="text-[#324991] dark:text-blue-400">
                            {Math.round((answered / (session.questions.length || 1)) * 100)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {session.title}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-tabular">
                          ID: {session.id}
                        </div>
                      </td>
                      <td className="py-3 px-4 capitalize text-slate-700 dark:text-slate-300">
                        {session.mode}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 font-mono-tabular">
                        {new Date(session.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-mono-tabular">
                        {session.questions.length} Qs ({answered} answered)
                      </td>
                      <td className="py-3 px-4 text-right">
                        {session.isFinished ? (
                          <button
                            type="button"
                            onClick={() => onReviewSession(session)}
                            className="min-h-[34px] px-3.5 py-1.5 bg-[#324991] hover:bg-[#273a75] text-white font-semibold rounded-sm text-xs inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Review
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onResumeSession(session)}
                            className="min-h-[34px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-sm text-xs inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Resume
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
