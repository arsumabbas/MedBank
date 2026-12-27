/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  BarChart3,
  Check,
  Download,
  FolderPlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AnkiDeckOptions, Flashcard, FlashcardDeck, FlashcardType } from '../types';
import {
  DECK_OPTION_PRESETS,
  DEFAULT_DECK_OPTIONS,
  getDeckCounts,
  normalizeFlashcard,
} from '../lib/ankiScheduler';

export interface DeckMenuTarget {
  key: string;
  label: string;
  fullPath: string;
  deck?: FlashcardDeck;
  leafDeckIds: string[];
  cards: Flashcard[];
  hasChildren: boolean;
  canDelete: boolean;
  canRename: boolean;
}

const NOTE_TYPE_LIST: Array<{ value: FlashcardType; label: string; desc: string }> = [
  { value: 'basic', label: 'Basic', desc: 'Standard front and back recall.' },
  {
    value: 'basic-reversed',
    label: 'Basic (and Reversed)',
    desc: 'Study both directions (Front ⇄ Back).',
  },
  {
    value: 'cloze',
    label: 'Cloze Deletion',
    desc: 'Fill in blanks with {{c1::answer}}.',
  },
  {
    value: 'type-answer',
    label: 'Type in the Answer',
    desc: 'Type your answer to check accuracy.',
  },
  {
    value: 'image-occlusion',
    label: 'Image Occlusion',
    desc: 'Hide regions on diagrams, X-rays, or ECGs.',
  },
];

function getEffectiveType(card: Flashcard): FlashcardType {
  if (card.cardType) return card.cardType;
  if (/\{\{c\d+::/.test(card.front)) return 'cloze';
  return 'basic';
}

/* =========================================================================
   1. LONG-PRESS / CONTEXT MENU (Mobile Bottom Sheet + Desktop Popover)
   ========================================================================= */

interface DeckContextMenuProps {
  target: DeckMenuTarget | null;
  anchorPoint?: { x: number; y: number } | null;
  onClose: () => void;
  onAddNewCard: (target: DeckMenuTarget) => void;
  onOpenOptions: (target: DeckMenuTarget) => void;
  onChangeNoteType: (target: DeckMenuTarget) => void;
  onCustomStudy: (target: DeckMenuTarget) => void;
  onBrowseCards: (target: DeckMenuTarget) => void;
  onCreateSubdeck: (target: DeckMenuTarget) => void;
  onRenameDeck: (target: DeckMenuTarget) => void;
  onExportDeck: (target: DeckMenuTarget, format: 'anki-tsv' | 'json') => void;
  onShowStats: (target: DeckMenuTarget) => void;
  onResetProgress: (target: DeckMenuTarget) => void;
  onDeleteDeck: (target: DeckMenuTarget) => void;
}

export const DeckContextMenu: React.FC<DeckContextMenuProps> = ({
  target,
  onClose,
  onAddNewCard,
  onOpenOptions,
  onChangeNoteType,
  onCustomStudy,
  onBrowseCards,
  onCreateSubdeck,
  onRenameDeck,
  onExportDeck,
  onShowStats,
  onResetProgress,
  onDeleteDeck,
}) => {
  const [confirmAction, setConfirmAction] = useState<'none' | 'reset' | 'delete' | 'export'>('none');

  useEffect(() => {
    setConfirmAction('none');
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [target, onClose]);

  if (!target) return null;

  const counts = getDeckCounts(target.cards);
  const displayName = target.fullPath.replace(/::/g, ' › ');

  const menuItemClass =
    'w-full flex items-center gap-3 px-4 py-2.5 text-left text-[14px] font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 active:bg-slate-200/70 dark:active:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center sm:p-4 bg-black/55 backdrop-blur-[2px] font-arial-greek antialiased"
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${target.label}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[380px] max-h-[88dvh] flex flex-col rounded-t-xl sm:rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[15.5px] font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
              {target.label}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-mono-tabular text-slate-500 dark:text-slate-400">
              {target.fullPath.includes('::') && (
                <span className="truncate max-w-[230px] font-sans">{displayName}</span>
              )}
              <span>{counts.totalCount.toLocaleString()} cards</span>
              <span className="text-sky-600 dark:text-sky-400">{counts.newCount} new</span>
              <span className="text-orange-600 dark:text-orange-400">{counts.learningCount} learn</span>
              <span className="text-emerald-600 dark:text-emerald-400">{counts.dueCount} due</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="p-1.5 -mr-1 rounded-sm text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Menu Items */}
        <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {/* Primary Create & Study Actions */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onAddNewCard(target);
              }}
              className={menuItemClass}
            >
              <Plus className="w-4.5 h-4.5 text-[#324991] dark:text-blue-400 shrink-0" />
              <span className="flex-1 font-semibold">Add New Card</span>
            </button>

            <button
              type="button"
              disabled={counts.totalCount === 0}
              onClick={() => {
                onClose();
                onCustomStudy(target);
              }}
              className={menuItemClass}
            >
              <Sparkles className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Custom Study (All Cards)</span>
            </button>

            <button
              type="button"
              disabled={counts.totalCount === 0}
              onClick={() => {
                onClose();
                onBrowseCards(target);
              }}
              className={menuItemClass}
            >
              <Search className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Browse Cards</span>
              <span className="text-xs font-mono-tabular text-slate-400">
                {counts.totalCount.toLocaleString()}
              </span>
            </button>
          </div>

          {/* Anki Deck Settings & Note Management */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenOptions(target);
              }}
              className={menuItemClass}
            >
              <SlidersHorizontal className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Deck Options</span>
              <span className="text-[11px] text-slate-400">
                {target.deck?.deckOptions?.presetName || 'Default'}
              </span>
            </button>

            <button
              type="button"
              disabled={counts.totalCount === 0}
              onClick={() => {
                onClose();
                onChangeNoteType(target);
              }}
              className={menuItemClass}
            >
              <ArrowLeftRight className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Change Note Type</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onCreateSubdeck(target);
              }}
              className={menuItemClass}
            >
              <FolderPlus className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Create Subdeck</span>
            </button>

            {target.canRename && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRenameDeck(target);
                }}
                className={menuItemClass}
              >
                <Pencil className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="flex-1">Rename Deck</span>
              </button>
            )}
          </div>

          {/* Stats & Export */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onShowStats(target);
              }}
              className={menuItemClass}
            >
              <BarChart3 className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="flex-1">Deck Statistics</span>
            </button>

            {confirmAction === 'export' ? (
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Choose export format
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onExportDeck(target, 'anki-tsv');
                      onClose();
                    }}
                    className="h-8 px-2.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer"
                  >
                    Anki Text (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onExportDeck(target, 'json');
                      onClose();
                    }}
                    className="h-8 px-2.5 rounded-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Backup (.json)
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={counts.totalCount === 0}
                onClick={() => setConfirmAction('export')}
                className={menuItemClass}
              >
                <Download className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="flex-1">Export Deck</span>
              </button>
            )}
          </div>

          {/* Destructive Maintenance Actions */}
          <div className="py-1.5">
            {confirmAction === 'reset' ? (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  Reset all {counts.totalCount} cards to New?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmAction('none')}
                    className="h-7 px-2.5 rounded-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetProgress(target);
                      onClose();
                    }}
                    className="h-7 px-2.5 rounded-sm bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={counts.totalCount === 0}
                onClick={() => setConfirmAction('reset')}
                className={menuItemClass}
              >
                <RotateCcw className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="flex-1 text-amber-700 dark:text-amber-300">
                  Reset Scheduling Progress
                </span>
              </button>
            )}

            {target.canDelete &&
              (confirmAction === 'delete' ? (
                <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/35 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                    Delete deck &amp; all its cards?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction('none')}
                      className="h-7 px-2.5 rounded-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteDeck(target);
                        onClose();
                      }}
                      className="h-7 px-2.5 rounded-sm bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAction('delete')}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-[14px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4.5 h-4.5 shrink-0" />
                  <span className="flex-1">Delete Deck</span>
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/* =========================================================================
   2. ANKI DECK OPTIONS MODAL
   ========================================================================= */

interface DeckOptionsModalProps {
  target: DeckMenuTarget | null;
  initialOptions: AnkiDeckOptions;
  onSave: (target: DeckMenuTarget, options: AnkiDeckOptions, applyToSubdecks: boolean) => void;
  onClose: () => void;
}

function parseStepsInput(raw: string, fallback: number[]): number[] {
  const parts = raw
    .split(/[\s,]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 10080);
  return parts.length > 0 ? parts : fallback;
}

export const DeckOptionsModal: React.FC<DeckOptionsModalProps> = ({
  target,
  initialOptions,
  onSave,
  onClose,
}) => {
  const [opts, setOpts] = useState<AnkiDeckOptions>(initialOptions);
  const [learningStepsText, setLearningStepsText] = useState(
    initialOptions.learningSteps.join(' ')
  );
  const [relearningStepsText, setRelearningStepsText] = useState(
    initialOptions.relearningSteps.join(' ')
  );
  const [applyToSubdecks, setApplyToSubdecks] = useState(target?.hasChildren ?? false);

  useEffect(() => {
    setOpts(initialOptions);
    setLearningStepsText(initialOptions.learningSteps.join(' '));
    setRelearningStepsText(initialOptions.relearningSteps.join(' '));
    setApplyToSubdecks(target?.hasChildren ?? false);
  }, [initialOptions, target]);

  if (!target) return null;

  const applyPreset = (name: string) => {
    const preset = DECK_OPTION_PRESETS[name];
    if (!preset) return;
    setOpts({ ...preset });
    setLearningStepsText(preset.learningSteps.join(' '));
    setRelearningStepsText(preset.relearningSteps.join(' '));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: AnkiDeckOptions = {
      ...opts,
      newCardsPerDay: Math.max(0, Math.min(9999, Math.round(opts.newCardsPerDay))),
      maxReviewsPerDay: Math.max(0, Math.min(9999, Math.round(opts.maxReviewsPerDay))),
      learningSteps: parseStepsInput(learningStepsText, DEFAULT_DECK_OPTIONS.learningSteps),
      relearningSteps: parseStepsInput(relearningStepsText, DEFAULT_DECK_OPTIONS.relearningSteps),
      graduatingIntervalDays: Math.max(1, Math.min(365, Math.round(opts.graduatingIntervalDays))),
      easyIntervalDays: Math.max(1, Math.min(365, Math.round(opts.easyIntervalDays))),
      startingEase: Math.max(1.3, Math.min(5.0, Number(opts.startingEase.toFixed(2)))),
      intervalModifier: Math.max(0.2, Math.min(5.0, Number(opts.intervalModifier.toFixed(2)))),
      hardMultiplier: Math.max(1.0, Math.min(3.0, Number(opts.hardMultiplier.toFixed(2)))),
      easyBonus: Math.max(1.0, Math.min(3.0, Number(opts.easyBonus.toFixed(2)))),
      leechThreshold: Math.max(2, Math.min(50, Math.round(opts.leechThreshold))),
      maxAnswerSeconds: Math.max(10, Math.min(600, Math.round(opts.maxAnswerSeconds))),
    };
    onSave(target, cleaned, applyToSubdecks);
    onClose();
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[155] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs font-arial-greek antialiased"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight">Deck Options</div>
            <div className="text-xs text-white/75 truncate">{target.label}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close options"
            className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 p-4 sm:p-5 space-y-5 text-sm">
          {/* Presets */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Preset
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.keys(DECK_OPTION_PRESETS).map((name) => {
                const active = opts.presetName === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => applyPreset(name)}
                    className={`h-8 px-3 rounded-sm text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#324991] text-white border-[#324991]'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily Limits */}
          <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Daily Limits
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  New cards / day
                </span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={opts.newCardsPerDay}
                  onChange={(e) =>
                    setOpts({ ...opts, presetName: 'Custom', newCardsPerDay: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Maximum reviews / day
                </span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={opts.maxReviewsPerDay}
                  onChange={(e) =>
                    setOpts({ ...opts, presetName: 'Custom', maxReviewsPerDay: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
            </div>
          </section>

          {/* New Cards & Learning */}
          <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              New Cards
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Learning steps (minutes)
                </span>
                <input
                  type="text"
                  value={learningStepsText}
                  onChange={(e) => {
                    setLearningStepsText(e.target.value);
                    setOpts((prev) => ({ ...prev, presetName: 'Custom' }));
                  }}
                  placeholder="1 10"
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  New card order
                </span>
                <select
                  value={opts.newCardOrder}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      newCardOrder: e.target.value === 'random' ? 'random' : 'sequential',
                    })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="sequential">Show in order added</option>
                  <option value="random">Show in random order</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Graduating interval (days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={opts.graduatingIntervalDays}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      graduatingIntervalDays: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Easy interval (days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={opts.easyIntervalDays}
                  onChange={(e) =>
                    setOpts({ ...opts, presetName: 'Custom', easyIntervalDays: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
            </div>
          </section>

          {/* Lapses */}
          <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Lapses
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Relearning steps (minutes)
                </span>
                <input
                  type="text"
                  value={relearningStepsText}
                  onChange={(e) => {
                    setRelearningStepsText(e.target.value);
                    setOpts((prev) => ({ ...prev, presetName: 'Custom' }));
                  }}
                  placeholder="10"
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Leech threshold (lapses)
                </span>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={opts.leechThreshold}
                  onChange={(e) =>
                    setOpts({ ...opts, presetName: 'Custom', leechThreshold: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
            </div>
          </section>

          {/* Advanced SM-2 */}
          <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Advanced
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Starting ease (%)
                </span>
                <input
                  type="number"
                  min={130}
                  max={500}
                  value={Math.round(opts.startingEase * 100)}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      startingEase: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Interval mod (%)
                </span>
                <input
                  type="number"
                  min={20}
                  max={500}
                  value={Math.round(opts.intervalModifier * 100)}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      intervalModifier: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Hard interval (%)
                </span>
                <input
                  type="number"
                  min={100}
                  max={300}
                  value={Math.round(opts.hardMultiplier * 100)}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      hardMultiplier: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Easy bonus (%)
                </span>
                <input
                  type="number"
                  min={100}
                  max={300}
                  value={Math.round(opts.easyBonus * 100)}
                  onChange={(e) =>
                    setOpts({
                      ...opts,
                      presetName: 'Custom',
                      easyBonus: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
            </div>
          </section>

          {/* Timer & Audio */}
          <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Timer &amp; Audio
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Max answer seconds
                </span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={opts.maxAnswerSeconds}
                  onChange={(e) =>
                    setOpts({ ...opts, maxAnswerSeconds: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </label>
              <div className="space-y-2 pt-2 sm:pt-4">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opts.autoPlayAudio}
                    onChange={(e) => setOpts({ ...opts, autoPlayAudio: e.target.checked })}
                    className="w-4 h-4 accent-[#324991]"
                  />
                  <span>Auto-play audio</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opts.showRemainingCount}
                    onChange={(e) =>
                      setOpts({ ...opts, showRemainingCount: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#324991]"
                  />
                  <span>Show remaining card counts</span>
                </label>
              </div>
            </div>
          </section>

          {target.leafDeckIds.length > 1 && (
            <label className="flex items-center gap-2 pt-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToSubdecks}
                onChange={(e) => setApplyToSubdecks(e.target.checked)}
                className="w-4 h-4 accent-[#324991]"
              />
              <span>Save these options to all {target.leafDeckIds.length} subdecks</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-sm border border-slate-300 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer"
            >
              Save Options
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

/* =========================================================================
   3. CHANGE NOTE TYPE MODAL
   ========================================================================= */

interface ChangeNoteTypeModalProps {
  target: DeckMenuTarget | null;
  onApply: (
    target: DeckMenuTarget,
    newType: FlashcardType,
    onlyFromType: 'all' | FlashcardType
  ) => void;
  onClose: () => void;
}

export const ChangeNoteTypeModal: React.FC<ChangeNoteTypeModalProps> = ({
  target,
  onApply,
  onClose,
}) => {
  const [newType, setNewType] = useState<FlashcardType>('basic');
  const [onlyFrom, setOnlyFrom] = useState<'all' | FlashcardType>('all');

  useEffect(() => {
    setNewType('basic');
    setOnlyFrom('all');
  }, [target]);

  const countsByType = useMemo(() => {
    const map: Record<FlashcardType, number> = {
      basic: 0,
      'basic-reversed': 0,
      cloze: 0,
      'type-answer': 0,
      'image-occlusion': 0,
    };
    if (!target) return map;
    for (const c of target.cards) {
      map[getEffectiveType(c)] += 1;
    }
    return map;
  }, [target]);

  if (!target) return null;

  const affectedCount =
    onlyFrom === 'all' ? target.cards.length : countsByType[onlyFrom] || 0;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[155] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs font-arial-greek antialiased"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight">Change Note Type</div>
            <div className="text-xs text-white/75 truncate">{target.label}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-sm">
          <label className="block space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Apply to cards
            </span>
            <select
              value={onlyFrom}
              onChange={(e) => setOnlyFrom(e.target.value as 'all' | FlashcardType)}
              className="w-full h-9 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="all">All cards ({target.cards.length})</option>
              {NOTE_TYPE_LIST.map((nt) => (
                <option key={nt.value} value={nt.value}>
                  Only {nt.label} ({countsByType[nt.value]})
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              New note type
            </div>
            <div className="space-y-1.5">
              {NOTE_TYPE_LIST.map((nt) => {
                const selected = newType === nt.value;
                return (
                  <button
                    key={nt.value}
                    type="button"
                    onClick={() => setNewType(nt.value)}
                    className={`w-full px-3 py-2.5 rounded-sm border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#324991] bg-[#324991]/8 dark:bg-blue-500/15'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[13.5px]">{nt.label}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{nt.desc}</div>
                    </div>
                    {selected && <Check className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={affectedCount === 0}
              onClick={() => {
                onApply(target, newType, onlyFrom);
                onClose();
              }}
              className="h-9 px-4 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-40 text-white font-semibold cursor-pointer"
            >
              Convert {affectedCount} {affectedCount === 1 ? 'Card' : 'Cards'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/* =========================================================================
   4. DECK STATISTICS MODAL
   ========================================================================= */

interface DeckStatsModalProps {
  target: DeckMenuTarget | null;
  onClose: () => void;
}

export const DeckStatsModal: React.FC<DeckStatsModalProps> = ({ target, onClose }) => {
  const stats = useMemo(() => {
    if (!target) return null;
    const normalized = target.cards.map(normalizeFlashcard);
    const counts = getDeckCounts(normalized);
    let young = 0;
    let mature = 0;
    let easeSum = 0;
    let easeCount = 0;
    let totalLapses = 0;
    const types: Record<FlashcardType, number> = {
      basic: 0,
      'basic-reversed': 0,
      cloze: 0,
      'type-answer': 0,
      'image-occlusion': 0,
    };

    for (const c of normalized) {
      types[getEffectiveType(c)] += 1;
      totalLapses += c.lapses || 0;
      if (c.cardState === 'review') {
        if ((c.intervalDays || 0) >= 21) mature += 1;
        else young += 1;
        easeSum += c.easeFactor || 2.5;
        easeCount += 1;
      }
    }

    return {
      counts,
      young,
      mature,
      avgEase: easeCount > 0 ? Math.round((easeSum / easeCount) * 100) : 250,
      totalLapses,
      types,
    };
  }, [target]);

  if (!target || !stats) return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[155] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs font-arial-greek antialiased"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight">Deck Statistics</div>
            <div className="text-xs text-white/75 truncate">{target.label}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-sm">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-sm border border-slate-200 dark:border-slate-800 bg-sky-50/50 dark:bg-sky-950/20">
              <div className="text-lg font-bold font-mono-tabular text-sky-600 dark:text-sky-400">
                {stats.counts.newCount}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">New</div>
            </div>
            <div className="p-2.5 rounded-sm border border-slate-200 dark:border-slate-800 bg-orange-50/50 dark:bg-orange-950/20">
              <div className="text-lg font-bold font-mono-tabular text-orange-600 dark:text-orange-400">
                {stats.counts.learningCount}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Learning</div>
            </div>
            <div className="p-2.5 rounded-sm border border-slate-200 dark:border-slate-800 bg-emerald-50/50 dark:bg-emerald-950/20">
              <div className="text-lg font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                {stats.counts.dueCount}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Due Now</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="px-3 py-2 rounded-sm border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Young (&lt;21d)</span>
              <span className="font-bold font-mono-tabular">{stats.young}</span>
            </div>
            <div className="px-3 py-2 rounded-sm border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Mature (≥21d)</span>
              <span className="font-bold font-mono-tabular">{stats.mature}</span>
            </div>
            <div className="px-3 py-2 rounded-sm border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Average Ease</span>
              <span className="font-bold font-mono-tabular">{stats.avgEase}%</span>
            </div>
            <div className="px-3 py-2 rounded-sm border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Total Lapses</span>
              <span className="font-bold font-mono-tabular">{stats.totalLapses}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Note Types
            </div>
            {NOTE_TYPE_LIST.filter((nt) => stats.types[nt.value] > 0).map((nt) => (
              <div key={nt.value} className="flex items-center justify-between text-xs py-0.5">
                <span className="text-slate-700 dark:text-slate-300">{nt.label}</span>
                <span className="font-semibold font-mono-tabular text-slate-600 dark:text-slate-400">
                  {stats.types[nt.value].toLocaleString()}
                </span>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/* =========================================================================
   5. RENAME DECK MODAL
   ========================================================================= */

interface DeckRenameModalProps {
  target: DeckMenuTarget | null;
  onRename: (deck: FlashcardDeck, newName: string) => void;
  onClose: () => void;
}

export const DeckRenameModal: React.FC<DeckRenameModalProps> = ({
  target,
  onRename,
  onClose,
}) => {
  const [name, setName] = useState('');

  useEffect(() => {
    setName(target?.deck?.name || '');
  }, [target]);

  if (!target || !target.deck) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onRename(target.deck!, trimmed);
    onClose();
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[155] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs font-arial-greek antialiased"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3">
          <span className="text-[15px] font-bold tracking-tight">Rename Deck</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-sm">
          <div>
            <label className="block font-semibold mb-1">Deck Name</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Medicine::Cardiology"
              className="w-full h-10 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Use double colons (<span className="font-mono">::</span>) to nest subdecks, like in Anki.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-4 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
            >
              Rename
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
