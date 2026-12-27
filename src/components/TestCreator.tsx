/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Database, Info, Layers } from 'lucide-react';
import { ExamQuestion, UnifiedQBankItem } from '../types';

export type QuestionPoolFilter = 'unused' | 'incorrect' | 'marked' | 'flagged' | 'all';

interface TestCreatorProps {
  allQuestions: ExamQuestion[];
  unusedCount?: number;
  incorrectCount?: number;
  markedCount?: number;
  flaggedCount?: number;
  poolSets?: {
    usedIds?: Set<string>;
    incorrectIds?: Set<string>;
    markedIds?: Set<string>;
    flaggedIds?: Set<string>;
  };
  onStartTest: (config: {
    mode: 'tutor' | 'timed' | 'untimed';
    questionPool?: QuestionPoolFilter;
    questionCount: number;
    selectedSystems: string[];
    selectedSubjects: string[];
    selectedDifficulties?: Array<'Easy' | 'Medium' | 'Hard'>;
    customTitle?: string;
  }) => void;
  downloadedQBanks?: UnifiedQBankItem[];
  activeQBankSlug?: string | null;
  onSelectQBank?: (item: UnifiedQBankItem) => void;
  onOpenQBanks?: () => void;
  isDark?: boolean;
}

export const TestCreator: React.FC<TestCreatorProps> = ({
  allQuestions,
  unusedCount,
  incorrectCount,
  markedCount,
  flaggedCount,
  poolSets,
  onStartTest,
  downloadedQBanks = [],
  activeQBankSlug = null,
  onSelectQBank,
  onOpenQBanks,
  isDark,
}) => {
  const [testMode, setTestMode] = useState<'tutor' | 'timed' | 'untimed'>('tutor');
  const [questionPool, setQuestionPool] = useState<QuestionPoolFilter>('unused');
  const [questionCount, setQuestionCount] = useState<number>(
    Math.min(40, Math.max(1, allQuestions.length))
  );
  const [selectedDifficulties, setSelectedDifficulties] = useState<
    Array<'Easy' | 'Medium' | 'Hard'>
  >(['Easy', 'Medium', 'Hard']);
  const [customTitle, setCustomTitle] = useState('');

  useEffect(() => {
    const maxAllowed = Math.min(40, Math.max(1, allQuestions.length));
    setQuestionCount((prev) => Math.min(Math.max(1, prev), maxAllowed));
  }, [allQuestions.length]);

  const availableSubjects = [
    'Anatomy',
    'Behavioral Science',
    'Biochemistry',
    'Embryology',
    'Genetics',
    'Immunology',
    'Microbiology',
    'Pathology',
    'Pharmacology',
    'Physiology',
  ];

  const availableSystems = [
    'General Principles',
    'Behavioral Health',
    'Blood & Lymphoreticular',
    'Cardiovascular System',
    'Endocrine System',
    'Gastrointestinal System',
    'Immune System',
    'Multisystem Processes',
    'Musculoskeletal System',
    'Nervous System & Special Senses',
    'Renal & Urinary System',
    'Reproductive System',
    'Respiratory System',
    'Skin & Subcutaneous Tissue',
  ];

  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(availableSubjects);
  const [selectedSystems, setSelectedSystems] = useState<string[]>(availableSystems);

  const toggleSubject = (subj: string) => {
    if (selectedSubjects.includes(subj)) {
      if (selectedSubjects.length > 1) {
        setSelectedSubjects(selectedSubjects.filter((s) => s !== subj));
      }
    } else {
      setSelectedSubjects([...selectedSubjects, subj]);
    }
  };

  const toggleAllSubjects = () => {
    if (selectedSubjects.length === availableSubjects.length) {
      setSelectedSubjects([availableSubjects[0]]);
    } else {
      setSelectedSubjects([...availableSubjects]);
    }
  };

  const toggleSystem = (sys: string) => {
    if (selectedSystems.includes(sys)) {
      if (selectedSystems.length > 1) {
        setSelectedSystems(selectedSystems.filter((s) => s !== sys));
      }
    } else {
      setSelectedSystems([...selectedSystems, sys]);
    }
  };

  const toggleAllSystems = () => {
    if (selectedSystems.length === availableSystems.length) {
      setSelectedSystems([availableSystems[0]]);
    } else {
      setSelectedSystems([...availableSystems]);
    }
  };

  const toggleDifficulty = (diff: 'Easy' | 'Medium' | 'Hard') => {
    if (selectedDifficulties.includes(diff)) {
      if (selectedDifficulties.length > 1) {
        setSelectedDifficulties(selectedDifficulties.filter((d) => d !== diff));
      }
    } else {
      setSelectedDifficulties([...selectedDifficulties, diff]);
    }
  };

  const matchSubject = (qSub: string, selected: string[]) =>
    selected.some(
      (s) =>
        qSub.toLowerCase() === s.toLowerCase() ||
        qSub.toLowerCase().includes(s.toLowerCase().split(' ')[0])
    );

  const matchSystem = (qSys: string, selected: string[]) =>
    selected.some(
      (s) =>
        qSys.toLowerCase() === s.toLowerCase() ||
        qSys.toLowerCase().includes(s.toLowerCase().split(' ')[0])
    );

  const matchPool = (q: ExamQuestion) => {
    if (!poolSets || questionPool === 'all') return true;
    if (questionPool === 'unused') return !poolSets.usedIds?.has(q.id);
    if (questionPool === 'incorrect') return Boolean(poolSets.incorrectIds?.has(q.id));
    if (questionPool === 'marked') return Boolean(poolSets.markedIds?.has(q.id));
    if (questionPool === 'flagged') return Boolean(poolSets.flaggedIds?.has(q.id));
    return true;
  };

  const matchDifficulty = (q: ExamQuestion) =>
    selectedDifficulties.includes((q.difficulty || 'Medium') as 'Easy' | 'Medium' | 'Hard');

  const getSubjectCount = (sub: string) =>
    allQuestions.filter((q) => matchSubject(q.subject, [sub])).length;

  const getSystemCount = (sys: string) =>
    allQuestions.filter((q) => matchSystem(q.system, [sys])).length;

  const getDifficultyCount = (diff: 'Easy' | 'Medium' | 'Hard') =>
    allQuestions.filter((q) => (q.difficulty || 'Medium') === diff).length;

  const exactMatches = allQuestions.filter(
    (q) =>
      matchPool(q) &&
      matchDifficulty(q) &&
      matchSystem(q.system, selectedSystems) &&
      matchSubject(q.subject, selectedSubjects)
  );
  const matchingCount = exactMatches.length;

  const handleStart = () => {
    const effectiveCount = Math.min(
      questionCount,
      matchingCount > 0 ? matchingCount : allQuestions.length
    );
    onStartTest({
      mode: testMode,
      questionPool,
      questionCount: Math.max(1, effectiveCount),
      selectedSystems,
      selectedSubjects,
      selectedDifficulties,
      customTitle: customTitle.trim() || undefined,
    });
  };

  const applyQuickMix = (preset: 'all' | 'core-organ') => {
    if (preset === 'all') {
      setSelectedSubjects([...availableSubjects]);
      setSelectedSystems([...availableSystems]);
      setSelectedDifficulties(['Easy', 'Medium', 'Hard']);
      setQuestionPool('unused');
      setCustomTitle('');
    } else if (preset === 'core-organ') {
      setSelectedSystems([
        'Cardiovascular System',
        'Respiratory System',
        'Renal & Urinary System',
        'Gastrointestinal System',
      ]);
      setSelectedSubjects(['Pathology', 'Pharmacology', 'Physiology']);
      setSelectedDifficulties(['Easy', 'Medium', 'Hard']);
      setQuestionPool('all');
      setCustomTitle('Core Organ Systems Custom Mix');
    }
  };

  const questionModes: Array<{
    id: QuestionPoolFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'All', count: allQuestions.length },
    { id: 'unused', label: 'Unused', count: unusedCount ?? allQuestions.length },
    { id: 'incorrect', label: 'Incorrect', count: incorrectCount ?? 0 },
    { id: 'marked', label: 'Marked', count: markedCount ?? 0 },
    { id: 'flagged', label: 'Flagged', count: flaggedCount ?? 0 },
  ];

  const surfaceClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  return (
    <div className="max-w-6xl mx-auto font-arial-greek space-y-5">
      {/* Top QBank Selector Bar */}
      <div className={`border rounded-sm px-4 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${surfaceClass}`}>
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
          <Database className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
          <label htmlFor="new-test-qbank-select">Question Bank</label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 sm:max-w-md sm:justify-end">
          {downloadedQBanks.length > 0 && onSelectQBank ? (
            <select
              id="new-test-qbank-select"
              value={
                downloadedQBanks.find(
                  (b) =>
                    activeQBankSlug &&
                    b.slug.toLowerCase() === activeQBankSlug.toLowerCase()
                )?.slug || downloadedQBanks[0]?.slug || ''
              }
              onChange={(e) => {
                const selected = downloadedQBanks.find((b) => b.slug === e.target.value);
                if (selected) {
                  onSelectQBank(selected);
                }
              }}
              className={`w-full min-h-[38px] px-3 py-1.5 rounded-sm border text-xs font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#324991]/40 ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              {downloadedQBanks.map((bank) => (
                <option key={bank.slug} value={bank.slug}>
                  {bank.name} — {bank.step} ({bank.questionCount} Qs)
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              No downloaded QBanks available yet.
            </span>
          )}

          {onOpenQBanks && (
            <button
              type="button"
              onClick={onOpenQBanks}
              className="text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer text-left sm:text-right"
            >
              Manage QBanks
            </button>
          )}
        </div>
      </div>

      {/* SECTION 1: UWORLD NEW TEST MODE + QUESTION MODE SHEET */}
      <div className={`border rounded-sm overflow-hidden ${surfaceClass}`}>
        <div className="p-4 sm:p-6 space-y-6">
          {/* Test Mode row with UWorld toggle switches */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
              <span>Test Mode</span>
              <span title="Tutor shows immediate rationales; Timed uses Prometric pacing; Untimed hides the clock pressure.">
                <Info className="w-3.5 h-3.5 text-slate-400" />
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-6 sm:gap-10">
              {(
                [
                  { id: 'tutor', label: 'Tutor' },
                  { id: 'timed', label: 'Timed' },
                  { id: 'untimed', label: 'Untimed' },
                ] as const
              ).map((m) => {
                const isOn = testMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    onClick={() => setTestMode(m.id)}
                    className="inline-flex items-center gap-3 min-h-[40px] cursor-pointer select-none group"
                  >
                    <span className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                      {m.label}
                    </span>
                    <span
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        isOn
                          ? 'bg-[#324991]'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                          isOn ? 'translate-x-5.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {testMode === 'tutor'
                ? 'Tutor Mode: Explanations and peer performance are revealed after each question.'
                : testMode === 'timed'
                ? 'Timed Mode: Standard Prometric timing constraint with explanations after block completion.'
                : 'Untimed Mode: Practice without timer pressure; explanations unlock upon completion.'}
            </p>
          </div>

          {/* Question Mode hairline list matching UWorld Panel 2 */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <span>Question Mode</span>
                <span title="Select which question pool to draw items from.">
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                </span>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                {matchingCount} Matching
              </span>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-sm divide-y divide-slate-100 dark:divide-slate-800">
              {questionModes.map((item) => {
                const selected = questionPool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setQuestionPool(item.id)}
                    className={`w-full flex items-center justify-between px-4 min-h-[46px] text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-blue-50/40 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="text-[13px] font-medium text-slate-800 dark:text-slate-200 font-mono-tabular">
                      {item.label}{' '}
                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                        [{item.count}]
                      </span>
                    </span>

                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        selected
                          ? 'border-[#324991] bg-white dark:bg-slate-900'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {selected && (
                        <span className="w-2.5 h-2.5 rounded-full bg-[#324991]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Difficulty & Custom Block Name inline strip */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 mr-1">
                Difficulty:
              </span>
              {(['Easy', 'Medium', 'Hard'] as const).map((diff) => {
                const active = selectedDifficulties.includes(diff);
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => toggleDifficulty(diff)}
                    className={`px-2.5 py-1 rounded-sm text-xs font-medium border transition-colors cursor-pointer font-mono-tabular whitespace-nowrap ${
                      active
                        ? 'bg-[#324991] border-[#324991] text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {diff} [{getDifficultyCount(diff)}]
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:max-w-lg">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                maxLength={80}
                placeholder="Optional custom test title..."
                className={`flex-1 px-3 py-1.5 rounded-sm border text-xs focus:outline-hidden focus:ring-1 focus:ring-[#324991] ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickMix('core-organ')}
                  className="px-2.5 py-1.5 rounded-sm border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-[#324991]" />
                  <span>Core Mix</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickMix('all')}
                  className="px-2.5 py-1.5 rounded-sm border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: SUBJECTS & SYSTEMS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={`rounded-sm border overflow-hidden flex flex-col ${surfaceClass}`}>
          <div className="bg-[#324991] dark:bg-[#213163] text-white px-4 py-2.5 flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-xs">
              <input
                type="checkbox"
                checked={selectedSubjects.length === availableSubjects.length}
                onChange={toggleAllSubjects}
                className="rounded-xs text-[#324991] focus:ring-0"
              />
              <span>
                Subjects ({selectedSubjects.length}/{availableSubjects.length})
              </span>
            </label>
            <span className="text-[11px] text-white/80">Items</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {availableSubjects.map((sub) => {
              const isSelected = selectedSubjects.includes(sub);
              return (
                <label
                  key={sub}
                  className="flex items-center justify-between py-2.5 px-4 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSubject(sub)}
                      className="rounded-xs text-[#324991] focus:ring-0"
                    />
                    <span
                      className={`font-medium ${
                        isSelected
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      {sub}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    [{getSubjectCount(sub)}]
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className={`rounded-sm border overflow-hidden flex flex-col ${surfaceClass}`}>
          <div className="bg-[#324991] dark:bg-[#213163] text-white px-4 py-2.5 flex items-center justify-between">
            <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-xs">
              <input
                type="checkbox"
                checked={selectedSystems.length === availableSystems.length}
                onChange={toggleAllSystems}
                className="rounded-xs text-[#324991] focus:ring-0"
              />
              <span>
                Systems ({selectedSystems.length}/{availableSystems.length})
              </span>
            </label>
            <span className="text-[11px] text-white/80">Items</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {availableSystems.map((sys) => {
              const isSelected = selectedSystems.includes(sys);
              return (
                <label
                  key={sys}
                  className="flex items-center justify-between py-2.5 px-4 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSystem(sys)}
                      className="rounded-xs text-[#324991] focus:ring-0"
                    />
                    <span
                      className={`font-medium ${
                        isSelected
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      {sys}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    [{getSystemCount(sys)}]
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* SECTION 3: QUESTION COUNT & UWORLD PRIMARY CTA BAR */}
      <div
        className={`p-4 sm:px-6 rounded-sm border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 ${surfaceClass}`}
      >
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            No. of Questions:
          </span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={Math.min(40, allQuestions.length)}
              value={questionCount}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!isNaN(val)) {
                  setQuestionCount(Math.min(Math.min(40, allQuestions.length), Math.max(1, val)));
                }
              }}
              className={`w-16 p-2 text-center font-semibold font-mono-tabular rounded-sm border focus:outline-hidden focus:ring-1 focus:ring-[#324991] ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-200'
              }`}
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
              Max {Math.min(40, allQuestions.length)}
            </span>
          </div>

          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
            · {matchingCount} Available · {allQuestions.length} Total
          </span>
        </div>

        <button
          type="button"
          onClick={handleStart}
          className="w-full sm:w-auto sm:min-w-[200px] flex items-center justify-center gap-2 px-8 py-2.5 bg-[#324991] hover:bg-[#273a75] text-white font-semibold text-xs rounded-sm shadow-xs transition-colors cursor-pointer min-h-[44px]"
        >
          <span>
            Generate Test (
            {Math.min(questionCount, matchingCount > 0 ? matchingCount : allQuestions.length)} Qs)
          </span>
        </button>
      </div>
    </div>
  );
};
