/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type { FlashcardSourceQuestion } from '../types';
import { RichFlashcardContent } from './RichFlashcardContent';

export type QuestionCardFontSize = 'sm' | 'md' | 'lg' | 'xl';

interface QuestionFlashcardViewProps {
  sourceQuestion: FlashcardSourceQuestion;
  showAnswer: boolean;
  extraNote?: string;
  selectedOptionLabel?: string | null;
  onSelectOption?: (label: string) => void;
  onZoomImage?: (url: string) => void;
  compact?: boolean;
  fontSize?: QuestionCardFontSize;
}

const VITAL_ENTRIES: Array<{
  key: keyof NonNullable<FlashcardSourceQuestion['vitals']>;
  label: string;
}> = [
  { key: 'temp', label: 'Temp' },
  { key: 'bp', label: 'BP' },
  { key: 'hr', label: 'HR' },
  { key: 'rr', label: 'RR' },
  { key: 'spo2', label: 'SpO₂' },
];

const FONT_SCALE: Record<
  QuestionCardFontSize,
  {
    stem: string;
    option: string;
    verdict: string;
    objective: string;
    body: string;
    vitals: string;
    meta: string;
  }
> = {
  sm: {
    stem: 'text-[16.5px] leading-[1.65]',
    option: 'text-[15px] leading-[1.52]',
    verdict: 'text-[16.5px] leading-[1.45]',
    objective: 'text-[15.5px] leading-[1.62]',
    body: 'text-[14.5px] leading-[1.6]',
    vitals: 'text-[13.5px]',
    meta: 'text-[12.5px]',
  },
  md: {
    stem: 'text-[18.5px] sm:text-[20px] leading-[1.68]',
    option: 'text-[16.5px] sm:text-[17px] leading-[1.55]',
    verdict: 'text-[18px] sm:text-[19.5px] leading-[1.45]',
    objective: 'text-[16.5px] sm:text-[17.5px] leading-[1.65]',
    body: 'text-[15.5px] leading-[1.65]',
    vitals: 'text-[14.5px]',
    meta: 'text-[13px]',
  },
  lg: {
    stem: 'text-[20.5px] sm:text-[22px] leading-[1.7]',
    option: 'text-[18px] sm:text-[19px] leading-[1.58]',
    verdict: 'text-[20px] sm:text-[21.5px] leading-[1.45]',
    objective: 'text-[18.5px] sm:text-[19.5px] leading-[1.66]',
    body: 'text-[17px] leading-[1.66]',
    vitals: 'text-[15.5px]',
    meta: 'text-[13.5px]',
  },
  xl: {
    stem: 'text-[23px] sm:text-[25px] leading-[1.7]',
    option: 'text-[20px] sm:text-[21px] leading-[1.58]',
    verdict: 'text-[22px] sm:text-[24px] leading-[1.42]',
    objective: 'text-[20.5px] sm:text-[21.5px] leading-[1.66]',
    body: 'text-[18.5px] leading-[1.66]',
    vitals: 'text-[16.5px]',
    meta: 'text-[14px]',
  },
};

export const QuestionFlashcardView: React.FC<QuestionFlashcardViewProps> = ({
  sourceQuestion,
  showAnswer,
  extraNote,
  selectedOptionLabel,
  onSelectOption,
  onZoomImage,
  compact = false,
  fontSize = 'md',
}) => {
  const [explanationExpanded, setExplanationExpanded] = useState(true);
  const [imageError, setImageError] = useState(false);

  const effectiveFontSize: QuestionCardFontSize = compact ? 'sm' : fontSize;
  const scale = FONT_SCALE[effectiveFontSize];

  const metaParts = [
    sourceQuestion.system,
    sourceQuestion.subject,
    sourceQuestion.difficulty,
  ].filter(Boolean);

  const activeVitals = sourceQuestion.vitals
    ? VITAL_ENTRIES.filter((entry) => Boolean(sourceQuestion.vitals?.[entry.key]))
    : [];

  const userPickLabel = selectedOptionLabel ?? sourceQuestion.selectedOptionLabel ?? null;
  const userPickedCorrect =
    userPickLabel != null && userPickLabel === sourceQuestion.correctOptionLabel;
  const userPickedWrong =
    userPickLabel != null && userPickLabel !== sourceQuestion.correctOptionLabel;

  const hasRichStem = /(\*\*|__|~~|==|`|\{\{c\d+::|^\s*#{1,3}\s|^\s*>\s|^\s*[-•]\s|^\s*\d+[.)]\s|```flow)/m.test(
    sourceQuestion.stem || ''
  );

  return (
    <div
      className={`font-question-card w-full max-w-none text-slate-900 dark:text-slate-100 antialiased ${
        compact ? 'space-y-5' : 'space-y-6'
      }`}
    >
      {/* Quiet Unboxed Metadata Line */}
      {metaParts.length > 0 && (
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500 dark:text-slate-400 ${scale.meta}`}>
          {metaParts.map((part, idx) => (
            <React.Fragment key={`${part}-${idx}`}>
              {idx > 0 && (
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
              )}
              <span className={idx === 0 ? 'font-semibold text-slate-700 dark:text-slate-300' : ''}>
                {part}
              </span>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Clinical Vignette / Question Stem — directly on background, zero border */}
      {hasRichStem ? (
        <div className="w-full text-slate-900 dark:text-slate-50">
          <RichFlashcardContent
            text={sourceQuestion.stem}
            revealCloze={true}
            size="back"
            fontScale={effectiveFontSize}
          />
        </div>
      ) : (
        <div
          className={`font-normal text-slate-900 dark:text-slate-50 whitespace-pre-line break-words w-full tracking-[-0.008em] ${scale.stem}`}
        >
          {sourceQuestion.stem}
        </div>
      )}

      {/* Vital Signs — clean borderless inline strip */}
      {activeVitals.length > 0 && (
        <div className={`flex flex-wrap items-baseline gap-x-6 gap-y-2 py-1 ${scale.vitals}`}>
          {activeVitals.map((v) => (
            <div key={v.key} className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-[0.88em] font-medium text-slate-500 dark:text-slate-400">
                {v.label}
              </span>
              <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {sourceQuestion.vitals?.[v.key]}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Laboratory Values — clean borderless table with subtle row rules only */}
      {sourceQuestion.labTable && sourceQuestion.labTable.length > 0 && (
        <div className="overflow-x-auto">
          <table className={`w-full text-left border-collapse ${scale.body}`}>
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-semibold">Laboratory Test</th>
                <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">Result</th>
                <th className="py-2 pl-3 font-semibold text-right whitespace-nowrap">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
              {sourceQuestion.labTable.map((row, idx) => (
                <tr key={`${row.test}-${idx}`}>
                  <td className="py-2 pr-4 text-slate-800 dark:text-slate-200 font-medium">
                    {row.test}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-50 whitespace-nowrap">
                    {row.value}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {row.reference}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Attached Clinical Image — borderless on background */}
      {sourceQuestion.imageUrl && !imageError && (
        <figure className="space-y-1.5">
          <div className="relative inline-block max-w-full rounded-sm overflow-hidden">
            <img
              src={sourceQuestion.imageUrl}
              alt={sourceQuestion.imageCaption || sourceQuestion.highYieldTopic || 'Question media'}
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              onClick={() => onZoomImage?.(sourceQuestion.imageUrl!)}
              className={`block w-auto object-contain ${
                compact ? 'max-h-44' : 'max-h-[34vh]'
              } ${onZoomImage ? 'cursor-zoom-in' : ''}`}
            />
            {onZoomImage && (
              <button
                type="button"
                onClick={() => onZoomImage(sourceQuestion.imageUrl!)}
                aria-label="Zoom image"
                className="absolute bottom-2 right-2 p-1.5 rounded-sm bg-black/60 hover:bg-black/80 text-white cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            )}
          </div>
          {sourceQuestion.imageCaption && (
            <figcaption className={`text-slate-500 dark:text-slate-400 ${scale.meta}`}>
              {sourceQuestion.imageCaption}
            </figcaption>
          )}
        </figure>
      )}

      {/* Interactive Multiple-Choice Options — crisp hairline borders around each option */}
      {sourceQuestion.options && sourceQuestion.options.length > 0 && (
        <div className="space-y-2.5">
          {!showAnswer && onSelectOption && (
            <div className={`text-slate-500 dark:text-slate-400 pb-0.5 ${scale.meta}`}>
              Select an option to test yourself before revealing the answer.
            </div>
          )}
          <div className="space-y-2.5">
            {sourceQuestion.options.map((opt) => {
              const isSelected = selectedOptionLabel === opt.label;
              const isOrigPick =
                !selectedOptionLabel && sourceQuestion.selectedOptionLabel === opt.label;
              const isCorrect = opt.isCorrect || opt.label === sourceQuestion.correctOptionLabel;
              const isUserWrongChoice = showAnswer && (isSelected || isOrigPick) && !isCorrect;

              let rowClass =
                'border border-slate-300/90 dark:border-slate-700 bg-transparent hover:border-[#324991]/55 dark:hover:border-blue-400/55 hover:bg-slate-100/60 dark:hover:bg-slate-900/60 text-slate-900 dark:text-slate-100';
              if (!showAnswer && isSelected) {
                rowClass =
                  'border border-[#324991] dark:border-blue-400 bg-[#324991]/8 dark:bg-blue-500/15 text-slate-950 dark:text-slate-50';
              } else if (showAnswer && isCorrect) {
                rowClass =
                  'border border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50/85 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100';
              } else if (isUserWrongChoice) {
                rowClass =
                  'border border-rose-400/80 dark:border-rose-700/80 bg-rose-50/80 dark:bg-rose-950/30 text-rose-950 dark:text-rose-100';
              }

              return (
                <button
                  key={opt.label}
                  type="button"
                  disabled={showAnswer || !onSelectOption}
                  onClick={() => onSelectOption?.(opt.label)}
                  className={`w-full text-left px-4 py-3 rounded-sm flex items-start gap-3 transition-colors ${rowClass} ${
                    !showAnswer && onSelectOption ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  <span
                    className={`shrink-0 font-bold text-[0.95em] leading-snug pt-0.5 min-w-[22px] tabular-nums ${
                      showAnswer && isCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : isUserWrongChoice
                        ? 'text-rose-700 dark:text-rose-400'
                        : !showAnswer && isSelected
                        ? 'text-[#324991] dark:text-blue-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}.
                  </span>

                  <span
                    className={`flex-1 min-w-0 pt-0.5 ${scale.option} ${
                      (showAnswer && isCorrect) || (!showAnswer && isSelected)
                        ? 'font-semibold'
                        : 'font-normal'
                    }`}
                  >
                    {opt.text}
                  </span>

                  {showAnswer && (
                    <span className="shrink-0 flex items-center gap-2 pt-0.5">
                      {isCorrect && (
                        <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Correct</span>
                        </span>
                      )}
                      {isUserWrongChoice && (
                        <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap">
                          <XCircle className="w-4 h-4" />
                          <span>Your pick</span>
                        </span>
                      )}
                      {typeof opt.peerPercentage === 'number' && (
                        <span className="text-[12.5px] tabular-nums text-slate-500 dark:text-slate-400 min-w-[34px] text-right">
                          {Math.round(opt.peerPercentage)}%
                        </span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* REVEALED ANSWER SECTION — directly on background screen, zero card borders */}
      {showAnswer && (
        <div className="pt-6 border-t border-slate-200/80 dark:border-slate-800/80 space-y-6">
          {/* Answer Verdict Summary */}
          <div className="flex items-start gap-2.5">
            {userPickedWrong ? (
              <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div
                className={`font-semibold ${scale.meta} ${
                  userPickedWrong
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {userPickedCorrect
                  ? `You answered ${userPickLabel} · Correct`
                  : userPickedWrong
                  ? `You picked ${userPickLabel} · Correct answer is ${sourceQuestion.correctOptionLabel}`
                  : `Correct Answer · Choice ${sourceQuestion.correctOptionLabel}`}
              </div>
              <div className={`font-semibold text-slate-900 dark:text-slate-50 ${scale.verdict}`}>
                {sourceQuestion.correctOptionLabel}. {sourceQuestion.correctOptionText}
              </div>
            </div>
          </div>

          {/* Complete Explanation — expanded by default, borderless directly on background */}
          {sourceQuestion.explanation && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setExplanationExpanded((v) => !v)}
                className={`inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200 hover:text-[#324991] dark:hover:text-blue-300 transition-colors cursor-pointer ${scale.meta}`}
              >
                <span>Explanation</span>
                {explanationExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {explanationExpanded && (
                <div className="w-full text-slate-800 dark:text-slate-200">
                  <RichFlashcardContent
                    text={sourceQuestion.explanation}
                    revealCloze={true}
                    size="back"
                    fontScale={effectiveFontSize}
                  />
                </div>
              )}
            </div>
          )}

          {/* Comparison Table — clean horizontal rules, no outer border box */}
          {sourceQuestion.comparisonTable && (
            <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              {sourceQuestion.comparisonTable.title && (
                <div className={`font-semibold text-slate-600 dark:text-slate-300 ${scale.meta}`}>
                  {sourceQuestion.comparisonTable.title}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className={`w-full text-left border-collapse ${scale.body}`}>
                  {sourceQuestion.comparisonTable.headers.length > 0 && (
                    <thead>
                      <tr className="border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                        {sourceQuestion.comparisonTable.headers.map((h, i) => (
                          <th key={`ct-h-${i}`} className="py-2 pr-4 font-semibold whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                    {sourceQuestion.comparisonTable.rows.map((row, rIdx) => (
                      <tr key={`ct-r-${rIdx}`}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={`ct-c-${rIdx}-${cIdx}`}
                            className={`py-2 pr-4 leading-snug align-top ${
                              cIdx === 0
                                ? 'font-semibold text-slate-900 dark:text-slate-100'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Incorrect Options Explanations — all distractors listed borderless */}
          {(() => {
            const incorrectItems =
              sourceQuestion.incorrectExplanations &&
              sourceQuestion.incorrectExplanations.length > 0
                ? sourceQuestion.incorrectExplanations
                : (sourceQuestion.options || [])
                    .filter((o) => !o.isCorrect && Boolean(o.incorrectExplanation?.trim()))
                    .map((o) => ({
                      label: o.label,
                      text: o.text,
                      explanation: o.incorrectExplanation!.trim(),
                    }));

            if (incorrectItems.length === 0) return null;

            return (
              <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-slate-800/70">
                <div className={`font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300 ${scale.meta}`}>
                  Incorrect Choice Rationales
                </div>
                <div className="space-y-3 w-full">
                  {incorrectItems.map((item) => (
                    <div
                      key={`inc-${item.label}`}
                      className={`text-slate-800 dark:text-slate-200 leading-relaxed ${scale.body}`}
                    >
                      <span className="font-semibold text-rose-700 dark:text-rose-300 mr-1.5">
                        Choice {item.label} ({item.text}):
                      </span>
                      <span className="whitespace-pre-line">{item.explanation}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* High-Yield Educational Objective — borderless */}
          {sourceQuestion.educationalObjective && (
            <div className="space-y-1.5 pt-4 border-t border-slate-200/70 dark:border-slate-800/70">
              <div className={`font-semibold uppercase tracking-wide text-[#324991] dark:text-blue-300 ${scale.meta}`}>
                Educational Objective
              </div>
              <div className={`font-medium text-slate-900 dark:text-slate-100 w-full ${scale.objective}`}>
                <RichFlashcardContent
                  text={sourceQuestion.educationalObjective}
                  revealCloze={true}
                  size="back"
                  fontScale={effectiveFontSize}
                />
              </div>
            </div>
          )}

          {/* Personal Note / Extra Pearl — borderless directly on background */}
          {extraNote && extraNote.trim() && (
            <div className="space-y-1">
              <div className={`font-semibold text-amber-800 dark:text-amber-300 ${scale.meta}`}>
                My Note
              </div>
              <div className="w-full text-slate-800 dark:text-slate-200">
                <RichFlashcardContent
                  text={extraNote}
                  revealCloze={true}
                  size="compact"
                  fontScale={effectiveFontSize}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
