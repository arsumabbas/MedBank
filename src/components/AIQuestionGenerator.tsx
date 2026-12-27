/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import { ExamQuestion } from '../types';
import { formatPeerPercentage, hasValidPeerStatistics } from '../lib/peerStats';
import {
  generateStableOptionId,
  getDisplayOptions,
  validateQuestionOptions,
} from '../lib/questionHelpers';
import { QuestionMediaGallery } from './QuestionMediaGallery';

interface AIQuestionGeneratorProps {
  onAddQuestionToBank: (question: ExamQuestion) => void;
  isDark?: boolean;
}

const FALLBACK_DISTRACTORS = [
  'Rapid infusion of 3 liters 0.9% normal saline',
  'High-dose sublingual nitroglycerin monotherapy',
  'Oral beta-blocker titration with carvedilol',
  'Immediate intravenous hydrocortisone bolus',
  'High-flow loop diuretic infusion without pressure monitoring',
  'Subcutaneous low-molecular-weight heparin prophylaxis only',
  'Oral calcium channel blocker (amlodipine) loading dose',
  'Wait-and-see conservative fluid restriction for 24 hours',
  'Empirical broad-spectrum antifungal monotherapy',
  'Oral alpha-1 selective antagonist (prazosin) initiation',
  'Urgent elective pericardiocentesis without echocardiographic fluid',
];

export function buildDynamicFallbackQuestion(params: {
  topic: string;
  system: string;
  subject: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  optionCount: number;
  tags: string[];
  includeDiagram?: boolean;
}): ExamQuestion {
  const count = Math.min(12, Math.max(2, Math.round(params.optionCount || 5)));
  const correctIdx = count >= 2 ? 1 : 0;
  const options = Array.from({ length: count }, (_, idx) => ({
    id: generateStableOptionId(idx),
    text:
      idx === correctIdx
        ? 'Intravenous inotropic support (e.g., Dobutamine) with cautious vasopressor'
        : FALLBACK_DISTRACTORS[idx % FALLBACK_DISTRACTORS.length],
    peerPercentage: null,
  }));

  const correctOptionId = options[correctIdx].id;
  const incorrectExplanations: Record<string, string> = {};
  options.forEach((opt) => {
    if (opt.id !== correctOptionId) {
      incorrectExplanations[opt.id] =
        `"${opt.text}" fails to address impaired myocardial contractility in acute pump failure with elevated filling pressures.`;
    }
  });

  const diagramSvg =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="160" viewBox="0 0 520 160"><rect width="520" height="160" fill="#f8fafc"/><rect x="16" y="16" width="488" height="128" rx="6" fill="#eff6ff" stroke="#388be3" stroke-width="2"/><text x="32" y="48" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#1d4ed8">Hemodynamic Profile: ${params.system}</text><text x="32" y="78" font-family="Arial, sans-serif" font-size="13" fill="#0f172a">PCWP: 26 mmHg (↑↑)  |  CO: 2.1 L/min (↓↓)  |  SVR: 2200 (↑↑)</text><text x="32" y="110" font-family="Arial, sans-serif" font-size="12" fill="#475569">SvO2: 48% (↓↓) — Consistent with primary pump failure</text></svg>`
    );

  return {
    id: `Q-${Math.floor(10000 + Math.random() * 90000)}`,
    questionType: params.includeDiagram ? 'multimedia' : 'single_best_answer',
    stem: `A 66-year-old man with ischemic cardiomyopathy presents to the cardiac ICU with lethargy, cold extremities, and oliguria. Swan-Ganz catheterization shows MAP 54 mm Hg, PCWP 26 mm Hg, Cardiac Output 2.1 L/min, SVR 2,200 dynes·s·cm⁻⁵, and SvO2 48%.\n\nFocusing on ${params.topic}, which of the following interventions is most appropriate for primary hemodynamic stabilization?`,
    clinicalVitals: {
      bp: '82/50 mm Hg',
      hr: '114/min',
      rr: '24/min',
      temp: '36.4 °C (97.5 °F)',
      spo2: '91% on room air',
    },
    labTable: [
      { test: 'Serum Lactate', value: '4.8 mmol/L', reference: '0.5–2.2 mmol/L' },
      { test: 'Cardiac Index (CI)', value: '1.4 L/min/m²', reference: '2.5–4.0 L/min/m²' },
      { test: 'Systemic Vascular Resistance', value: '2,200 dynes·s·cm⁻⁵', reference: '800–1,200 dynes·s·cm⁻⁵' },
    ],
    ...(params.includeDiagram
      ? {
          media: [
            {
              mediaId: 'med_ai_hemodynamics',
              filename: 'hemodynamic_summary.svg',
              mimeType: 'image/svg+xml',
              mediaType: 'diagram',
              placement: 'stem',
              caption: 'Swan-Ganz catheter hemodynamic summary diagram',
              altText: 'Diagram showing elevated PCWP, low CO, and elevated SVR',
              sortOrder: 0,
              url: diagramSvg,
            },
          ],
          mediaInStem: true,
        }
      : {}),
    options,
    correctOptionId,
    educationalObjective:
      'Cardiogenic shock is characterized by severe pump failure resulting in decreased cardiac output (CO), compensatory elevation of systemic vascular resistance (SVR), elevated preload (PCWP/CVP), and decreased SvO2. Initial management requires inotropes such as dobutamine.',
    explanation:
      '1. Decreased CO (2.1 L/min) and elevated PCWP (26 mm Hg) confirm primary LV pump failure.\n2. High SVR reflects sympathetic and RAAS-mediated vasoconstriction.\n3. Dobutamine stimulates beta-1 receptors to augment stroke volume while avoiding fluid overload.',
    incorrectExplanations,
    comparisonTable: {
      title: 'Swan-Ganz Hemodynamic Profiles of Shock',
      headers: ['Type of Shock', 'PCWP', 'CO / CI', 'SVR', 'SvO2'],
      rows: [
        ['Cardiogenic Shock', '↑↑', '↓↓', '↑↑', '↓↓'],
        ['Hypovolemic Shock', '↓↓', '↓↓', '↑↑', '↓↓'],
        ['Distributive (Septic)', '↓ / ↔', '↑↑ early', '↓↓', '↑↑'],
      ],
    },
    tags: params.tags.length > 0 ? params.tags : [params.subject.toLowerCase(), 'hemodynamics'],
    system: params.system,
    subject: params.subject,
    difficulty: params.difficulty,
    highYieldTopic: params.topic.slice(0, 72),
  };
}

export const AIQuestionGenerator: React.FC<AIQuestionGeneratorProps> = ({
  onAddQuestionToBank,
  isDark,
}) => {
  const [topic, setTopic] = useState('Cardiogenic Shock vs Septic Shock hemodynamics');
  const [system, setSystem] = useState('Cardiovascular System');
  const [subject, setSubject] = useState('Physiology');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Hard');
  const [step, setStep] = useState<'Step 1' | 'Step 2 CK' | 'Step 3'>('Step 1');
  const [optionCount, setOptionCount] = useState<number>(5);
  const [tagsText, setTagsText] = useState('hemodynamics, shock, icu');
  const [includeStemDiagram, setIncludeStemDiagram] = useState<boolean>(true);

  const [isLoading, setIsLoading] = useState(false);
  const [generatedQuestion, setGeneratedQuestion] = useState<ExamQuestion | null>(null);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [isAnswerSubmitted, setIsAnswerSubmitted] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const presets = [
    {
      title: 'Shock Hemodynamics',
      topic: 'Cardiogenic shock vs Hypovolemic vs Septic shock with Swan-Ganz catheter values (PCWP, SVR, CO)',
      system: 'Cardiovascular System',
      subject: 'Physiology',
    },
    {
      title: 'Congenital Adrenal Hyperplasia',
      topic: '21-hydroxylase vs 11-beta-hydroxylase vs 17-alpha-hydroxylase deficiency differential',
      system: 'Endocrine & Metabolic',
      subject: 'Biochemistry',
    },
    {
      title: 'Glomerulonephritis & Complement',
      topic: 'Nephritic syndromes with hypocomplementemia (PSGN, MPGN, Lupus) vs normal complement (IgA nephropathy)',
      system: 'Renal & Urinary System',
      subject: 'Pathology',
    },
    {
      title: 'Myasthenia vs Lambert-Eaton',
      topic: 'Anti-AChR vs Anti-P/Q-type voltage-gated calcium channel antibodies, small cell lung cancer association',
      system: 'Nervous System & Special Senses',
      subject: 'Physiology',
    },
    {
      title: 'Pharmacology: Anticoagulation',
      topic: 'Direct oral anticoagulants (apixaban, dabigatran) vs Heparin vs Warfarin reversal agents',
      system: 'Hematology & Oncology',
      subject: 'Pharmacology',
    },
  ];

  const handleApplyPreset = (p: (typeof presets)[0]) => {
    setTopic(p.topic);
    setSystem(p.system);
    setSubject(p.subject);
  };

  const handleGenerate = async () => {
    const normalizedCount = Math.min(12, Math.max(2, Math.round(optionCount || 5)));
    const parsedTags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setIsLoading(true);
    setStatusMessage('Generating high-yield USMLE clinical vignette...');
    setSelectedAnswer(null);
    setIsAnswerSubmitted(false);

    try {
      const resp = await fetch('/api/gemini/generate-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          system,
          subject,
          difficulty,
          step,
          optionCount: normalizedCount,
          tags: parsedTags,
        }),
      });

      if (resp.ok) {
        const data = (await resp.json()) as { question?: ExamQuestion };
        if (data?.question && validateQuestionOptions(data.question).valid) {
          setGeneratedQuestion(data.question);
          setStatusMessage(null);
          setIsLoading(false);
          return;
        }
      }
    } catch {
      // Fallback gracefully when server Gemini key is not configured or offline
    }

    const fallbackQuestion = buildDynamicFallbackQuestion({
      topic,
      system,
      subject,
      difficulty,
      optionCount: normalizedCount,
      tags: parsedTags,
      includeDiagram: includeStemDiagram,
    });
    setGeneratedQuestion(fallbackQuestion);
    setStatusMessage(null);
    setIsLoading(false);
  };

  const handleAddCurrentToBank = () => {
    if (!generatedQuestion) return;
    const check = validateQuestionOptions(generatedQuestion);
    if (!check.valid) {
      setStatusMessage(
        `Cannot add invalid question (${check.optionCount} options, duplicates: ${check.duplicateIds.length}).`
      );
      return;
    }
    onAddQuestionToBank(generatedQuestion);
    setStatusMessage('Added question to your active practice bank!');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const displayOptions = generatedQuestion ? getDisplayOptions(generatedQuestion) : [];
  const showPeerStats = hasValidPeerStatistics(generatedQuestion?.options);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 font-arial-greek space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI QBank Item Generator
          </h1>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Generate board-style clinical vignettes with customizable choice counts (2–12 options), tags, and multimedia exhibits.
        </p>
      </div>

      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
          High-Yield Presets:
        </span>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
          {presets.map((p) => (
            <button
              key={p.title}
              onClick={() => handleApplyPreset(p)}
              className="px-3 py-1.5 rounded bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900 text-indigo-900 dark:text-indigo-200 font-semibold border border-indigo-200 dark:border-indigo-800 whitespace-nowrap transition-colors"
            >
              {p.title}
            </button>
          ))}
        </div>
      </div>

      <div
        className={`p-5 rounded-md border shadow-xs space-y-4 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div className="md:col-span-2">
            <label className="block font-semibold mb-1">Clinical Topic / Disease Entity</label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Organ System</label>
            <select
              value={system}
              onChange={(e) => setSystem(e.target.value)}
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            >
              <option>Cardiovascular System</option>
              <option>Respiratory System</option>
              <option>Gastrointestinal & Nutrition</option>
              <option>Renal & Urinary System</option>
              <option>Nervous System & Special Senses</option>
              <option>Endocrine & Metabolic</option>
              <option>Hematology & Oncology</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Target Exam Level</label>
            <select
              value={step}
              onChange={(e) => setStep(e.target.value as 'Step 1' | 'Step 2 CK' | 'Step 3')}
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            >
              <option>Step 1</option>
              <option>Step 2 CK</option>
              <option>Step 3</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Discipline / Subject</label>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            >
              <option>Physiology</option>
              <option>Pathology</option>
              <option>Pharmacology</option>
              <option>Biochemistry</option>
              <option>Microbiology</option>
              <option>Immunology</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Answer Choices ({optionCount})</label>
            <div className="flex items-center gap-1.5">
              {[4, 5, 6, 8, 10].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setOptionCount(cnt)}
                  className={`px-2 py-1.5 rounded border text-xs font-bold cursor-pointer ${
                    optionCount === cnt
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : isDark
                      ? 'bg-slate-800 border-slate-700 text-slate-300'
                      : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  {cnt}
                </button>
              ))}
              <input
                type="number"
                min={2}
                max={12}
                value={optionCount}
                onChange={(e) => setOptionCount(Math.min(12, Math.max(2, Number(e.target.value) || 2)))}
                className={`w-14 p-1.5 rounded border text-center ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Tags (comma-separated)</label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="cardiology, icu, pharmacology"
              className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeStemDiagram}
              onChange={(e) => setIncludeStemDiagram(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Include hemodynamic clinical diagram in fallback preview</span>
          </label>

          <button
            onClick={handleGenerate}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Generating Vignette...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate QBank Question</span>
              </>
            )}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs rounded font-medium flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-500" />
          <span>{statusMessage}</span>
        </div>
      )}

      {generatedQuestion && (
        <div
          className={`p-6 rounded-md border shadow-md space-y-6 animate-fade-in ${
            isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                Item Preview: {generatedQuestion.id} ({displayOptions.length} Choices)
              </span>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {generatedQuestion.highYieldTopic}
              </h2>
            </div>

            <button
              onClick={handleAddCurrentToBank}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded shadow-xs transition-colors cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Add to Practice QBank</span>
            </button>
          </div>

          <div className="text-xs sm:text-sm leading-relaxed text-justify whitespace-pre-line text-slate-800 dark:text-slate-200">
            {generatedQuestion.stem}
          </div>

          <QuestionMediaGallery
            question={generatedQuestion}
            placement="stem"
            isDark={isDark}
          />

          <div className="space-y-2">
            {displayOptions.map(({ option: opt, label }) => {
              const isSelected = selectedAnswer === opt.id;
              const isCorrect = opt.id === generatedQuestion.correctOptionId;
              const peerText = formatPeerPercentage(opt.peerPercentage);

              let style = isDark
                ? 'bg-slate-800 border-slate-700'
                : 'bg-white border-slate-200';

              if (isSelected) {
                style = 'bg-blue-50 border-blue-500 text-blue-900 font-medium';
              }
              if (isAnswerSubmitted) {
                if (isCorrect) {
                  style = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold';
                } else if (isSelected && !isCorrect) {
                  style = 'bg-rose-50 border-rose-500 text-rose-950 font-bold';
                }
              }

              return (
                <div
                  key={opt.id}
                  onClick={() => !isAnswerSubmitted && setSelectedAnswer(opt.id)}
                  className={`p-3 rounded border flex items-center justify-between cursor-pointer transition-colors text-xs ${style}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full border border-slate-400 flex items-center justify-center font-bold text-[11px] shrink-0">
                      {label}
                    </span>
                    <span>{opt.text}</span>
                  </div>

                  {isAnswerSubmitted && showPeerStats && peerText !== null && (
                    <span className="font-mono text-xs font-bold text-slate-500">
                      {peerText}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {!isAnswerSubmitted && selectedAnswer && (
            <div className="flex justify-end">
              <button
                onClick={() => setIsAnswerSubmitted(true)}
                className="px-5 py-2 bg-[#1b4e89] hover:bg-blue-800 text-white font-bold text-xs rounded transition-colors cursor-pointer"
              >
                Submit Answer & View AI Rationale
              </button>
            </div>
          )}

          {isAnswerSubmitted && (
            <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="p-4 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs">
                <span className="font-bold text-amber-900 dark:text-amber-300 block mb-1">
                  Educational Objective:
                </span>
                <p className="font-semibold text-slate-800 dark:text-amber-100">
                  {generatedQuestion.educationalObjective}
                </p>
              </div>

              <div className="text-xs leading-relaxed whitespace-pre-line text-slate-700 dark:text-slate-300">
                {generatedQuestion.explanation}
              </div>

              <QuestionMediaGallery
                question={generatedQuestion}
                placement="explanation"
                isDark={isDark}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
