/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Target,
  Plus,
  BookOpen,
  Award,
  TrendingUp,
  AlertCircle,
} from 'lucide-react';

interface StudyPlannerViewProps {
  onStartBlock: () => void;
  isDark?: boolean;
}

export const StudyPlannerView: React.FC<StudyPlannerViewProps> = ({
  onStartBlock,
  isDark,
}) => {
  const [selectedWeek, setSelectedWeek] = useState<number>(1);
  const [tasks, setTasks] = useState([
    { id: 't1', title: 'Cardiovascular Pathology Block (40 Qs)', done: true, day: 'Mon' },
    { id: 't2', title: 'Renal & Acid-Base Physiology Block (40 Qs)', done: true, day: 'Tue' },
    { id: 't3', title: 'Pulmonary & Critical Care Tutor Block (38 Qs)', done: true, day: 'Wed' },
    { id: 't4', title: 'BRCA & Oncogenes Genetics Review (20 Qs)', done: false, day: 'Thu' },
    { id: 't5', title: 'Pharmacology Autonomics & Antibiotics (40 Qs)', done: false, day: 'Fri' },
    { id: 't6', title: 'Full Comprehensive Sim Block (40 Qs Timed)', done: false, day: 'Sat' },
    { id: 't7', title: 'Weekly Incorrects & Notes Review', done: false, day: 'Sun' },
  ]);

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    );
  };

  const completedCount = tasks.filter((t) => t.done).length;
  const progressPct = Math.round((completedCount / tasks.length) * 100);

  return (
    <div className="space-y-6 max-w-6xl mx-auto font-arial-greek select-none">
      {/* Top Banner Header */}
      <div className="bg-gradient-to-r from-[#1963b3] to-[#124b89] text-white rounded-xl p-6 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-blue-200 text-xs font-bold uppercase tracking-wider mb-1">
            <Calendar className="w-4 h-4" />
            <span>USMLE Step 1 Study Schedule</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">Structured Study Planner</h1>
          <p className="text-xs text-blue-100 mt-1 max-w-xl">
            Target Exam Date: <strong>13 November, 2026</strong>. Recommended pace: 80 questions per day + daily flashcard retention.
          </p>
        </div>

        <button
          onClick={onStartBlock}
          className="w-full md:w-auto min-h-[40px] px-5 py-2.5 bg-white text-[#1963b3] font-bold text-xs rounded-lg shadow-md hover:bg-blue-50 flex items-center justify-center transition-transform active:scale-95 cursor-pointer whitespace-nowrap"
        >
          Launch Scheduled Block
        </button>
      </div>

      {/* Progress Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`p-4 rounded-xl border shadow-xs ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>Weekly Target</span>
            <Target className="w-4 h-4 text-[#1963b3]" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {completedCount * 40} / {tasks.length * 40} <span className="text-xs font-normal text-slate-500">Qs</span>
          </div>
          <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full mt-3 overflow-hidden">
            <div
              className="bg-[#1963b3] h-full rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 flex justify-between">
            <span>{progressPct}% Completed</span>
            <span>{tasks.length - completedCount} Days Left</span>
          </div>
        </div>

        <div
          className={`p-4 rounded-xl border shadow-xs ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>Current Pass</span>
            <Award className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">1st Pass</div>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-2 font-medium">
            1,248 of 3,840 Questions completed (32.5%)
          </p>
        </div>

        <div
          className={`p-4 rounded-xl border shadow-xs ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>Projected Step Score</span>
            <TrendingUp className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">Pass (94%)</div>
          <p className="text-[11px] text-slate-500 mt-2">
            Based on recent 68% average score across 12 blocks
          </p>
        </div>

        <div
          className={`p-4 rounded-xl border shadow-xs ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>Avg Time / Question</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            68 <span className="text-xs font-normal text-slate-500">secs</span>
          </div>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-2 font-medium">
            22s under the 90-sec exam limit
          </p>
        </div>
      </div>

      {/* Week Tabs & Daily Schedule */}
      <div
        className={`p-5 rounded-xl border shadow-xs ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Weekly Question Schedule
            </h2>
            <p className="text-xs text-slate-500">
              Check off tasks as you finish blocks or review incorrects.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-bold overflow-x-auto max-w-full">
            {[1, 2, 3, 4, 5, 6].map((wk) => (
              <button
                key={wk}
                onClick={() => setSelectedWeek(wk)}
                className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedWeek === wk
                    ? 'bg-[#1963b3] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Week {wk}
              </button>
            ))}
          </div>
        </div>

        {/* Task List */}
        <div className="mt-4 space-y-2.5">
          {tasks.map((t) => (
            <div
              key={t.id}
              onClick={() => toggleTask(t.id)}
              className={`p-3.5 rounded-lg border flex items-center justify-between cursor-pointer transition-colors ${
                t.done
                  ? isDark
                    ? 'bg-slate-950/60 border-slate-800 opacity-60'
                    : 'bg-slate-50 border-slate-200 opacity-75'
                  : isDark
                  ? 'bg-slate-800/60 border-slate-700 hover:border-blue-500'
                  : 'bg-white border-slate-200 hover:border-blue-400'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors ${
                    t.done
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {t.done && <CheckCircle2 className="w-3.5 h-3.5 stroke-[3]" />}
                </div>

                <div>
                  <span
                    className={`text-xs font-bold ${
                      t.done ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {t.title}
                  </span>
                  <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                    <span className="font-semibold text-[#1963b3] dark:text-blue-400">{t.day}</span>
                    <span>•</span>
                    <span>High Yield Topics</span>
                  </div>
                </div>
              </div>

              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                  t.done
                    ? 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                }`}
              >
                {t.done ? 'Done' : 'Pending'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
