/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Database,
  Layers,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ExamQuestion,
  Flashcard,
  FlashcardDeck,
  LocalSQLiteQBank,
} from '../types';
import {
  generateFlashcardsFromQuestions,
  type DeckGrouping,
  type GeneratedFlashcardDraft,
  type ShredIncludeOptions,
  type ShredMode,
} from '../lib/qbankShredder';
import { loadLocalQBankBytes } from '../lib/localVault';
import { parseQBankSqliteBytes } from '../lib/sqliteEngine';
import { RichFlashcardContent } from './RichFlashcardContent';
import { QuestionFlashcardView } from './QuestionFlashcardView';

interface QBankToFlashcardsModalProps {
  isOpen: boolean;
  activeQuestions: ExamQuestion[];
  activeQBankName?: string;
  activeQBankSlug?: string | null;
  localQBanks?: LocalSQLiteQBank[];
  storageScope?: string;
  existingDecks: FlashcardDeck[];
  existingFlashcards: Flashcard[];
  onImportBatch: (drafts: GeneratedFlashcardDraft[], newDecks: FlashcardDeck[]) => void;
  onClose: () => void;
  onNotify?: (msg: string) => void;
  variant?: 'modal' | 'inline';
}

export const QBankToFlashcardsModal: React.FC<QBankToFlashcardsModalProps> = ({
  isOpen,
  activeQuestions,
  activeQBankName = 'Active QBank',
  activeQBankSlug,
  localQBanks = [],
  storageScope,
  existingDecks,
  existingFlashcards,
  onImportBatch,
  onClose,
  onNotify,
  variant = 'modal',
}) => {
  const [selectedSourceSlug, setSelectedSourceSlug] = useState<string>('__active__');
  const [loadedQuestions, setLoadedQuestions] = useState<ExamQuestion[]>(activeQuestions);
  const [isLoadingSource, setIsLoadingSource] = useState(false);

  const [filterBy, setFilterBy] = useState<'system' | 'topic'>('system');
  const [filterSearch, setFilterSearch] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const [mode, setMode] = useState<ShredMode>('shred');
  const [includes, setIncludes] = useState<ShredIncludeOptions>({
    nuggets: true,
    buzzwords: true,
    cloze: true,
    tables: true,
  });

  const [deckGrouping, setDeckGrouping] = useState<DeckGrouping>('by-system');
  const [targetDeckId, setTargetDeckId] = useState<string>(existingDecks[0]?.id || '__new__');
  const [newDeckName, setNewDeckName] = useState('QBank High-Yield');
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [previewIdx, setPreviewIdx] = useState(0);

  // Sync active questions whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedSourceSlug('__active__');
    setLoadedQuestions(activeQuestions);
    setSelectedKeys(new Set());
    setFilterSearch('');
    setPreviewSide('front');
    setPreviewIdx(0);
    setTargetDeckId(existingDecks[0]?.id || '__new__');
  }, [isOpen, activeQuestions, existingDecks]);

  // Body scroll lock & Escape (modal mode only)
  useEffect(() => {
    if (!isOpen || variant === 'inline') return;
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
  }, [isOpen, variant, onClose]);

  const handleSourceChange = async (slug: string) => {
    setSelectedSourceSlug(slug);
    setSelectedKeys(new Set());
    setPreviewIdx(0);

    if (slug === '__active__') {
      setLoadedQuestions(activeQuestions);
      return;
    }

    setIsLoadingSource(true);
    try {
      const bytes = await loadLocalQBankBytes(slug, storageScope);
      if (!bytes) {
        onNotify?.('Could not load that QBank from local storage.');
        setLoadedQuestions([]);
      } else {
        const parsed = await parseQBankSqliteBytes(bytes);
        setLoadedQuestions(parsed.questions || []);
      }
    } catch {
      onNotify?.('Unable to read QBank file.');
      setLoadedQuestions([]);
    } finally {
      setIsLoadingSource(false);
    }
  };

  // Distinct systems/topics with question counts
  const availableGroups = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of loadedQuestions) {
      const key =
        filterBy === 'system'
          ? (q.system || 'General').trim()
          : (q.highYieldTopic || q.subject || q.system || 'General').trim();
      map.set(key, (map.get(key) || 0) + 1);
    }
    const qLower = filterSearch.trim().toLowerCase();
    return Array.from(map.entries())
      .filter(([name]) => !qLower || name.toLowerCase().includes(qLower))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [loadedQuestions, filterBy, filterSearch]);

  const selectedQuestions = useMemo(() => {
    if (selectedKeys.size === 0) return loadedQuestions;
    return loadedQuestions.filter((q) => {
      const key =
        filterBy === 'system'
          ? (q.system || 'General').trim()
          : (q.highYieldTopic || q.subject || q.system || 'General').trim();
      return selectedKeys.has(key);
    });
  }, [loadedQuestions, selectedKeys, filterBy]);

  // Compute live preview batch
  const shredResult = useMemo(() => {
    const sampleCap = selectedQuestions.length > 0 ? selectedQuestions : [];
    const targetName =
      targetDeckId === '__new__'
        ? newDeckName.trim() || 'QBank High-Yield'
        : existingDecks.find((d) => d.id === targetDeckId)?.name;
    const resolvedDeckId =
      targetDeckId === '__new__'
        ? `deck-${(newDeckName.trim() || 'qbank-high-yield')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')}`
        : targetDeckId;

    return generateFlashcardsFromQuestions({
      questions: sampleCap,
      mode,
      includes,
      deckGrouping,
      targetDeckId: resolvedDeckId,
      targetDeckName: targetName,
      existingDecks,
      existingFlashcards,
      skipDuplicates,
    });
  }, [
    selectedQuestions,
    mode,
    includes,
    deckGrouping,
    targetDeckId,
    newDeckName,
    existingDecks,
    existingFlashcards,
    skipDuplicates,
  ]);

  if (!isOpen) return null;

  const otherLocalQBanks = localQBanks.filter(
    (b) => !activeQBankSlug || b.slug.toLowerCase() !== activeQBankSlug.toLowerCase()
  );

  const toggleGroupKey = (name: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
    setPreviewIdx(0);
  };

  const handleConfirm = () => {
    if (shredResult.drafts.length === 0) {
      onNotify?.('No new cards to add. Try selecting another topic or turning off duplicate skipping.');
      return;
    }
    onImportBatch(shredResult.drafts, shredResult.newDecks);
    const deckMsg =
      shredResult.newDecks.length > 0
        ? ` across ${shredResult.newDecks.length} new deck${shredResult.newDecks.length === 1 ? '' : 's'}`
        : '';
    onNotify?.(
      `Added ${shredResult.drafts.length} flashcard${shredResult.drafts.length === 1 ? '' : 's'}${deckMsg}.`
    );
    onClose();
  };

  const safePreviewIdx =
    shredResult.drafts.length > 0
      ? Math.min(previewIdx, shredResult.drafts.length - 1)
      : 0;
  const previewCard = shredResult.drafts[safePreviewIdx] || null;

  const shredEnabledCount =
    (includes.nuggets ? 1 : 0) +
    (includes.buzzwords ? 1 : 0) +
    (includes.cloze ? 1 : 0) +
    (includes.tables ? 1 : 0);

  const panelContent = (
    <div
      onClick={variant === 'modal' ? (e) => e.stopPropagation() : undefined}
      className={
        variant === 'inline'
          ? 'w-full flex flex-col rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-hidden'
          : 'w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden'
      }
    >
      {/* Header */}
      <header
        className={
          variant === 'inline'
            ? 'px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0'
            : 'px-4 sm:px-5 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3 shrink-0'
        }
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Database
            className={`w-4.5 h-4.5 shrink-0 ${
              variant === 'inline' ? 'text-[#324991] dark:text-blue-400' : ''
            }`}
          />
          <h2
            id="qbank-shred-title"
            className={`text-[15px] font-bold tracking-tight truncate ${
              variant === 'inline' ? 'text-slate-900 dark:text-slate-100' : ''
            }`}
          >
            Convert QBank or Topics to Flashcards
          </h2>
        </div>
        {variant === 'modal' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QBank converter"
            className="p-1.5 rounded-sm hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        )}
      </header>

        {/* Main 2-Pane Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[410px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {/* LEFT: Source, Filter, Mode & Deck Organization */}
          <div className="overflow-y-auto p-4 sm:p-5 space-y-5">
            {/* 1. Source QBank */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Source QBank
              </label>
              <select
                value={selectedSourceSlug}
                onChange={(e) => void handleSourceChange(e.target.value)}
                className="w-full h-10 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium"
              >
                <option value="__active__">
                  {activeQBankName} ({activeQuestions.length} questions)
                </option>
                {otherLocalQBanks.map((qb) => (
                  <option key={qb.slug} value={qb.slug}>
                    {qb.name} ({qb.questionCount} questions)
                  </option>
                ))}
              </select>
            </div>

            {/* 2. System / Topic Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-sm bg-slate-100 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterBy('system');
                      setSelectedKeys(new Set());
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-sm cursor-pointer ${
                      filterBy === 'system'
                        ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Systems
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterBy('topic');
                      setSelectedKeys(new Set());
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-sm cursor-pointer ${
                      filterBy === 'topic'
                        ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Topics
                  </button>
                </div>

                {selectedKeys.size > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    All ({loadedQuestions.length})
                  </button>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    All {loadedQuestions.length} selected
                  </span>
                )}
              </div>

              {availableGroups.length > 5 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={filterSearch}
                    onChange={(e) => setFilterSearch(e.target.value)}
                    placeholder={`Filter ${filterBy === 'system' ? 'systems' : 'topics'}...`}
                    className="w-full h-9 pl-8 pr-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              )}

              <div className="max-h-40 overflow-y-auto rounded-sm border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800/80 bg-white dark:bg-slate-950/30">
                {isLoadingSource ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading QBank…</span>
                  </div>
                ) : availableGroups.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    No matching questions found.
                  </div>
                ) : (
                  availableGroups.map(([name, count]) => {
                    const checked = selectedKeys.has(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => toggleGroupKey(name)}
                        className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[13.5px] transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#324991]/8 dark:bg-blue-500/15 text-[#213163] dark:text-blue-200'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span className="truncate font-medium">{name}</span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {count}
                          </span>
                          {checked && (
                            <Check className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400" />
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 3. Conversion Mode */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Conversion Mode
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'shred', label: 'Shred Yield' },
                    { id: 'full-questions', label: 'Full MCQs' },
                    { id: 'both', label: 'Both' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`py-2 px-2 rounded-sm text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      mode === item.id
                        ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {(mode === 'shred' || mode === 'both') && (
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[13px]">
                  <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includes.nuggets}
                      onChange={(e) =>
                        setIncludes((prev) => ({ ...prev, nuggets: e.target.checked }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                    />
                    <span>Nuggets & Pearls</span>
                  </label>
                  <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includes.buzzwords}
                      onChange={(e) =>
                        setIncludes((prev) => ({ ...prev, buzzwords: e.target.checked }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                    />
                    <span>Buzzwords</span>
                  </label>
                  <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includes.cloze}
                      onChange={(e) =>
                        setIncludes((prev) => ({ ...prev, cloze: e.target.checked }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                    />
                    <span>Cloze Blanks</span>
                  </label>
                  <label className="flex items-center gap-2 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includes.tables}
                      onChange={(e) =>
                        setIncludes((prev) => ({ ...prev, tables: e.target.checked }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                    />
                    <span>Tables</span>
                  </label>
                </div>
              )}
            </div>

            {/* 4. Organize into Decks */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Store in Decks
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'by-system', label: 'By System' },
                    { id: 'by-topic', label: 'By Topic' },
                    { id: 'single', label: 'One Deck' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDeckGrouping(item.id)}
                    className={`py-1.5 px-2 rounded-sm text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      deckGrouping === item.id
                        ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {deckGrouping === 'single' && (
                <div className="space-y-2 pt-1">
                  <select
                    value={targetDeckId}
                    onChange={(e) => setTargetDeckId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="__new__">+ Create new deck…</option>
                    {existingDecks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  {targetDeckId === '__new__' && (
                    <input
                      type="text"
                      value={newDeckName}
                      onChange={(e) => setNewDeckName(e.target.value)}
                      placeholder="New deck name"
                      className="w-full h-9 px-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                    />
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 text-[13px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                />
                <span>Skip questions already converted</span>
              </label>
            </div>
          </div>

          {/* RIGHT: Live Preview Directly on Background */}
          <div className="flex flex-col min-h-0 bg-white dark:bg-slate-950 overflow-hidden">
            <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Sparkles className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400" />
                <span>
                  <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                    {shredResult.drafts.length}
                  </strong>{' '}
                  new cards
                  {shredResult.skippedDuplicates > 0 && (
                    <> · <span className="tabular-nums">{shredResult.skippedDuplicates}</span> skipped</>
                  )}
                  {previewCard && (
                    <> · {previewCard.kindLabel}</>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {shredResult.drafts.length > 1 && (
                  <div className="flex items-center gap-1 text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewIdx((i) =>
                          i <= 0 ? shredResult.drafts.length - 1 : i - 1
                        )
                      }
                      className="px-2 py-1 rounded-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Prev
                    </button>
                    <span>
                      {safePreviewIdx + 1}/{shredResult.drafts.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewIdx((i) =>
                          i >= shredResult.drafts.length - 1 ? 0 : i + 1
                        )
                      }
                      className="px-2 py-1 rounded-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                )}

                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-sm bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setPreviewSide('front')}
                    className={`px-2.5 py-1 rounded-sm text-xs font-semibold cursor-pointer ${
                      previewSide === 'front'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewSide('back')}
                    className={`px-2.5 py-1 rounded-sm text-xs font-semibold cursor-pointer ${
                      previewSide === 'back'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Back
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-8 font-question-card">
              {!previewCard ? (
                <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 gap-2">
                  <Layers className="w-7 h-7 opacity-60" />
                  <p className="text-sm max-w-xs">
                    {mode === 'shred' && shredEnabledCount === 0
                      ? 'Select at least one high-yield card type on the left.'
                      : 'No new cards match your current selection.'}
                  </p>
                </div>
              ) : previewCard.sourceQuestion ? (
                <QuestionFlashcardView
                  sourceQuestion={previewCard.sourceQuestion}
                  showAnswer={previewSide === 'back'}
                  compact
                />
              ) : (
                <div className="max-w-2xl mx-auto space-y-5">
                  <div className="text-[13px] text-slate-500 dark:text-slate-400">
                    {previewCard.deckName} · {previewCard.topic} · {previewCard.kindLabel}
                  </div>
                  {previewSide === 'front' ? (
                    <RichFlashcardContent
                      text={previewCard.front}
                      revealCloze={false}
                      align="left"
                      size="front"
                    />
                  ) : (
                    <div className="space-y-4">
                      {previewCard.cardType === 'cloze' ? (
                        <RichFlashcardContent
                          text={previewCard.front}
                          revealCloze={true}
                          align="left"
                          size="front"
                        />
                      ) : (
                        <RichFlashcardContent
                          text={previewCard.back}
                          revealCloze={true}
                          size="back"
                          tableData={previewCard.tableData}
                        />
                      )}
                      {previewCard.extra && (
                        <div className="pt-2 text-slate-600 dark:text-slate-300">
                          <RichFlashcardContent
                            text={previewCard.extra}
                            revealCloze={true}
                            size="compact"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {shredResult.newDecks.length > 0 ? (
              <>
                Creates <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{shredResult.newDecks.length}</strong>{' '}
                new deck{shredResult.newDecks.length === 1 ? '' : 's'}
              </>
            ) : (
              <>
                <span className="tabular-nums">{selectedQuestions.length}</span> source question{selectedQuestions.length === 1 ? '' : 's'}
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={shredResult.drafts.length === 0 || isLoadingSource}
              onClick={handleConfirm}
              className="px-5 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold cursor-pointer whitespace-nowrap tabular-nums"
            >
              Add {shredResult.drafts.length} Cards
            </button>
          </div>
        </footer>
      </div>
  );

  if (variant === 'inline') {
    if (!isOpen) return null;
    return panelContent;
  }

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-5 bg-black/65 backdrop-blur-xs font-arial-greek antialiased"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qbank-shred-title"
    >
      {panelContent}
    </div>,
    document.body
  );
};
