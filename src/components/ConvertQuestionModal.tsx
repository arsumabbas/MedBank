/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Eye,
  FolderPlus,
  Layers,
  Plus,
  X,
} from 'lucide-react';
import type {
  ExamQuestion,
  Flashcard,
  FlashcardDeck,
  FlashcardSourceQuestion,
  FlashcardType,
} from '../types';
import {
  loadStoredFlashcardDecks,
  saveStoredFlashcardDecks,
} from '../data/mockFlashcards';
import { QuestionFlashcardView } from './QuestionFlashcardView';
import { RichFlashcardContent } from './RichFlashcardContent';

const LAST_QUESTION_DECK_KEY = 'coursology_last_q_flashcard_deck_v1';

export type ConvertCardStyle = 'question' | 'concept' | 'cloze';

interface ConvertQuestionModalProps {
  isOpen: boolean;
  question: ExamQuestion;
  optionsWithLabels: Array<{
    id: string;
    label: string;
    text: string;
    peerPercentage: number | null;
    isCorrect: boolean;
  }>;
  correctOptionLabel: string;
  correctOptionText: string;
  selectedOptionLabel?: string;
  questionNote?: string;
  imageUrl?: string;
  imageCaption?: string;
  initialStyle?: ConvertCardStyle;
  initialHighlightText?: string;
  existingFlashcards?: Flashcard[];
  onSaveFlashcard: (card: {
    questionId?: string;
    sourceQuestion?: FlashcardSourceQuestion;
    front: string;
    back: string;
    topic: string;
    deckId?: string;
    deckName?: string;
    tags?: string[];
    cardType?: FlashcardType;
    extra?: string;
    imageUrl?: string;
    tableData?: { headers: string[]; rows: string[][] };
  }) => void;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

function pickInitialDeckId(
  decks: FlashcardDeck[],
  question: ExamQuestion
): string {
  try {
    const saved = window.localStorage.getItem(LAST_QUESTION_DECK_KEY);
    if (saved && decks.some((d) => d.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }

  const haystack = `${question.system || ''} ${question.subject || ''} ${question.highYieldTopic || ''}`.toLowerCase();
  const matched = decks.find((d) => {
    const cat = d.category.toLowerCase();
    const name = d.name.toLowerCase();
    return (
      (cat && haystack.includes(cat)) ||
      (name.split(/\s+/)[0] && name.split(/\s+/)[0].length > 3 && haystack.includes(name.split(/\s+/)[0]))
    );
  });
  return matched?.id || decks[0]?.id || 'deck-saved-questions';
}

function buildStarterCloze(objective: string): string {
  const clean = (objective || '').trim();
  if (!clean) return 'Key concept: {{c1::answer}}.';
  return clean;
}

export const ConvertQuestionModal: React.FC<ConvertQuestionModalProps> = ({
  isOpen,
  question,
  optionsWithLabels,
  correctOptionLabel,
  correctOptionText,
  selectedOptionLabel,
  questionNote = '',
  imageUrl,
  imageCaption,
  initialStyle = 'question',
  initialHighlightText = '',
  existingFlashcards = [],
  onSaveFlashcard,
  onClose,
  onNotify,
}) => {
  const [decks, setDecks] = useState<FlashcardDeck[]>(() => loadStoredFlashcardDecks());
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [showNewDeckForm, setShowNewDeckForm] = useState(false);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckCategory, setNewDeckCategory] = useState('');

  const [style, setStyle] = useState<ConvertCardStyle>(initialStyle);
  const [mobileTab, setMobileTab] = useState<'configure' | 'preview'>('configure');
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [previewSelectedOpt, setPreviewSelectedOpt] = useState<string | null>(null);

  // Full Question inclusion toggles
  const [includeOptions, setIncludeOptions] = useState(true);
  const [includeVitalsLabs, setIncludeVitalsLabs] = useState(true);
  const [includeImage, setIncludeImage] = useState(true);
  const [includeComparisonTable, setIncludeComparisonTable] = useState(true);
  const [includeExplanation, setIncludeExplanation] = useState(true);
  const [personalNote, setPersonalNote] = useState('');

  // Concept / Cloze editable text
  const [conceptFront, setConceptFront] = useState('');
  const [conceptBack, setConceptBack] = useState('');
  const [clozeText, setClozeText] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [deckFilter, setDeckFilter] = useState('');
  const clozeRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const loadedDecks = loadStoredFlashcardDecks();
    setDecks(loadedDecks);
    setSelectedDeckId(pickInitialDeckId(loadedDecks, question));
    setStyle(initialStyle);
    setShowNewDeckForm(false);
    setNewDeckName('');
    setNewDeckCategory(question.system || question.subject || 'Questions');
    setDeckFilter('');
    setMobileTab('configure');
    setPreviewSide('front');
    setPreviewSelectedOpt(null);

    const hasImage = Boolean(imageUrl || question.imageUrl);
    setIncludeOptions(true);
    setIncludeVitalsLabs(true);
    setIncludeImage(hasImage);
    setIncludeComparisonTable(Boolean(question.comparisonTable));
    setIncludeExplanation(Boolean(question.explanation));
    setPersonalNote(questionNote.trim());

    if (initialHighlightText.trim()) {
      setConceptFront(`Key takeaway from **${question.highYieldTopic || question.system}**:`);
      setConceptBack(initialHighlightText.trim());
    } else {
      setConceptFront(
        question.stem.length > 260
          ? `${question.stem.slice(0, 260).trim()}…`
          : question.stem
      );
      setConceptBack(
        `**${correctOptionLabel}. ${correctOptionText}**${
          question.educationalObjective
            ? `\n\n${question.educationalObjective}`
            : ''
        }`
      );
    }

    setClozeText(
      buildStarterCloze(
        initialHighlightText.trim() ||
          question.educationalObjective ||
          `${question.highYieldTopic}: ${correctOptionText}`
      )
    );

    const defaultTags = [
      question.system,
      question.subject,
      question.difficulty,
    ]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.indexOf(v) === idx);
    setTagsInput(defaultTags.join(', '));
  }, [
    isOpen,
    question,
    initialStyle,
    initialHighlightText,
    questionNote,
    imageUrl,
    correctOptionLabel,
    correctOptionText,
  ]);

  // Body scroll lock & Escape handler
  useEffect(() => {
    if (!isOpen) return;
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
  }, [isOpen, onClose]);

  const deckCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of existingFlashcards) {
      const id = c.deckId || 'deck-custom';
      map.set(id, (map.get(id) || 0) + 1);
    }
    return map;
  }, [existingFlashcards]);

  const existingDecksForQuestion = useMemo(() => {
    const names = new Set<string>();
    for (const c of existingFlashcards) {
      if (c.questionId === question.id || c.sourceQuestion?.questionId === question.id) {
        if (c.deckName) names.add(c.deckName);
      }
    }
    return Array.from(names);
  }, [existingFlashcards, question.id]);

  const filteredDecks = useMemo(() => {
    const q = deckFilter.trim().toLowerCase();
    if (!q) return decks;
    return decks.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
    );
  }, [decks, deckFilter]);

  const resolvedImageUrl = includeImage ? imageUrl || question.imageUrl : undefined;

  const resolvedIncorrectExplanations = useMemo(
    () =>
      optionsWithLabels
        .filter((o) => !o.isCorrect && question.incorrectExplanations?.[o.id]?.trim())
        .map((o) => ({
          label: o.label,
          text: o.text,
          explanation: question.incorrectExplanations[o.id].trim(),
        })),
    [optionsWithLabels, question.incorrectExplanations]
  );

  const builtSourceQuestion: FlashcardSourceQuestion = useMemo(
    () => ({
      questionId: question.id,
      stem: question.stem,
      options: includeOptions
        ? optionsWithLabels.map((o) => ({
            label: o.label,
            text: o.text,
            isCorrect: o.isCorrect,
            peerPercentage: o.peerPercentage,
            incorrectExplanation:
              includeExplanation && !o.isCorrect
                ? question.incorrectExplanations?.[o.id]?.trim() || undefined
                : undefined,
          }))
        : [],
      correctOptionLabel,
      correctOptionText,
      selectedOptionLabel,
      vitals: includeVitalsLabs ? question.clinicalVitals : undefined,
      labTable: includeVitalsLabs ? question.labTable : undefined,
      imageUrl: resolvedImageUrl,
      imageCaption: resolvedImageUrl ? imageCaption || question.imageCaption : undefined,
      educationalObjective: question.educationalObjective || undefined,
      explanation: includeExplanation ? question.explanation || undefined : undefined,
      incorrectExplanations:
        includeExplanation && resolvedIncorrectExplanations.length > 0
          ? resolvedIncorrectExplanations
          : undefined,
      comparisonTable: includeComparisonTable ? question.comparisonTable : undefined,
      system: question.system,
      subject: question.subject,
      difficulty: question.difficulty,
      highYieldTopic: question.highYieldTopic,
    }),
    [
      question,
      optionsWithLabels,
      resolvedIncorrectExplanations,
      correctOptionLabel,
      correctOptionText,
      selectedOptionLabel,
      includeOptions,
      includeVitalsLabs,
      resolvedImageUrl,
      imageCaption,
      includeExplanation,
      includeComparisonTable,
    ]
  );

  if (!isOpen) return null;

  const handleCreateDeckInline = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDeckName.trim();
    if (!trimmed) return;
    const created: FlashcardDeck = {
      id: `deck-${Date.now()}`,
      name: trimmed,
      description: `Saved questions & flashcards for ${trimmed}.`,
      category: newDeckCategory.trim() || 'Saved Questions',
      isPrebuilt: false,
      createdAt: new Date().toISOString(),
    };
    const next = [created, ...decks];
    setDecks(next);
    saveStoredFlashcardDecks(next);
    setSelectedDeckId(created.id);
    setNewDeckName('');
    setShowNewDeckForm(false);
    onNotify?.(`Created deck "${created.name}".`);
  };

  const handleWrapCloze = () => {
    const el = clozeRef.current;
    const count = (clozeText.match(/\{\{c\d+::/g) || []).length + 1;
    if (!el) {
      setClozeText((prev) => `${prev}${prev ? ' ' : ''}{{c${count}::key term}}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = clozeText.slice(start, end) || 'key term';
    const inserted = `{{c${count}::${selected}}}`;
    const next = clozeText.slice(0, start) + inserted + clozeText.slice(end);
    setClozeText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + inserted.length, start + inserted.length);
    });
  };

  const handleSave = () => {
    const targetDeck = decks.find((d) => d.id === selectedDeckId) || decks[0];
    const deckId = targetDeck?.id || 'deck-custom';
    const deckName = targetDeck?.name || 'Saved Questions';

    try {
      window.localStorage.setItem(LAST_QUESTION_DECK_KEY, deckId);
    } catch {
      // ignore storage errors
    }

    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const topic = question.highYieldTopic || question.system || 'Saved Question';

    if (style === 'question') {
      const fullBackSections = [
        `**${correctOptionLabel}. ${correctOptionText}**`,
        includeExplanation && question.explanation
          ? `**Explanation**\n${question.explanation}`
          : '',
        includeExplanation && resolvedIncorrectExplanations.length > 0
          ? `**Incorrect Choice Rationales**\n${resolvedIncorrectExplanations
              .map((ie) => `- **Choice ${ie.label} (${ie.text}):** ${ie.explanation}`)
              .join('\n')}`
          : '',
        question.educationalObjective
          ? `**Educational Objective**\n${question.educationalObjective}`
          : '',
      ].filter(Boolean);

      onSaveFlashcard({
        questionId: question.id,
        sourceQuestion: builtSourceQuestion,
        cardType: 'basic',
        deckId,
        deckName,
        topic,
        tags: parsedTags,
        front: question.stem,
        back: fullBackSections.join('\n\n'),
        extra: personalNote.trim() || undefined,
        imageUrl: resolvedImageUrl,
        tableData: includeComparisonTable && question.comparisonTable
          ? {
              headers: question.comparisonTable.headers,
              rows: question.comparisonTable.rows,
            }
          : undefined,
      });
    } else if (style === 'concept') {
      onSaveFlashcard({
        questionId: question.id,
        cardType: 'basic',
        deckId,
        deckName,
        topic,
        tags: parsedTags,
        front: conceptFront.trim() || question.stem,
        back: conceptBack.trim() || `${correctOptionLabel}. ${correctOptionText}`,
        extra: personalNote.trim() || undefined,
        imageUrl: includeImage ? resolvedImageUrl : undefined,
        tableData: includeComparisonTable && question.comparisonTable
          ? {
              headers: question.comparisonTable.headers,
              rows: question.comparisonTable.rows,
            }
          : undefined,
      });
    } else {
      const cleanPlain = clozeText.replace(/\{\{c\d+::([^:}]+)(?:::[^}]+)?\}\}/g, '$1').trim();
      onSaveFlashcard({
        questionId: question.id,
        cardType: 'cloze',
        deckId,
        deckName,
        topic,
        tags: parsedTags,
        front: clozeText.trim() || buildStarterCloze(question.educationalObjective),
        back: cleanPlain,
        extra: personalNote.trim() || `Correct answer: ${correctOptionLabel}. ${correctOptionText}`,
        imageUrl: includeImage ? resolvedImageUrl : undefined,
      });
    }

    onNotify?.(`Saved to "${deckName}" deck.`);
    onClose();
  };

  const selectedDeckObj = decks.find((d) => d.id === selectedDeckId);

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[130] flex items-center justify-center p-2 sm:p-5 bg-black/65 backdrop-blur-xs font-arial-greek antialiased"
      role="dialog"
      aria-modal="true"
      aria-labelledby="convert-question-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        {/* Top Modal Header */}
        <header className="px-4 sm:px-5 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-4.5 h-4.5 shrink-0" />
            <h2
              id="convert-question-title"
              className="text-[15.5px] font-bold tracking-tight truncate"
            >
              Convert Question to Flashcard
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close converter"
            className="p-1.5 rounded-sm hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </header>

        {/* Mobile Segmented Switch */}
        <div className="lg:hidden flex items-center gap-1 p-2 bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab('configure')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
              mobileTab === 'configure'
                ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Configure & Deck
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('preview')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
              mobileTab === 'preview'
                ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Live Preview</span>
          </button>
        </div>

        {/* Main 2-Pane Split Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[390px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {/* LEFT PANE: Configuration & Deck Sorting */}
          <div
            className={`overflow-y-auto p-4 sm:p-5 space-y-5 ${
              mobileTab === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* Existing save reminder */}
            {existingDecksForQuestion.length > 0 && (
              <div className="rounded-sm border border-sky-200 dark:border-sky-900 bg-sky-50/80 dark:bg-sky-950/30 px-3 py-2 text-xs text-sky-900 dark:text-sky-200">
                Already saved in <span className="font-semibold">{existingDecksForQuestion.join(', ')}</span>. You can save another copy to a different deck or format.
              </div>
            )}

            {/* Format / Style Selector */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Card Format
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'question', label: 'Full Question' },
                    { id: 'concept', label: 'Concept Q&A' },
                    { id: 'cloze', label: 'Cloze' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStyle(item.id)}
                    className={`py-2 px-2 rounded-sm text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      style === item.id
                        ? 'bg-white dark:bg-slate-900 text-[#324991] dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {style === 'question'
                  ? 'Presents the full vignette, vitals, labs, and interactive answer choices on a clean study card.'
                  : style === 'concept'
                  ? 'Saves a streamlined prompt and answer for rapid active recall.'
                  : 'Turns the educational objective into a fill-in-the-blank card.'}
              </p>
            </div>

            {/* Deck Selection + Inline New Deck */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Save to Deck
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewDeckForm((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{showNewDeckForm ? 'Cancel' : 'New Deck'}</span>
                </button>
              </div>

              {showNewDeckForm && (
                <form
                  onSubmit={handleCreateDeckInline}
                  className="p-3 rounded-sm border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2"
                >
                  <input
                    type="text"
                    required
                    value={newDeckName}
                    onChange={(e) => setNewDeckName(e.target.value)}
                    placeholder="Deck name (e.g. Missed Questions)"
                    className="w-full h-9 px-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus:outline-hidden focus:border-[#324991]"
                    autoFocus
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newDeckCategory}
                      onChange={(e) => setNewDeckCategory(e.target.value)}
                      placeholder="Category"
                      className="flex-1 h-9 px-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus:outline-hidden focus:border-[#324991]"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Create
                    </button>
                  </div>
                </form>
              )}

              {decks.length > 5 && (
                <input
                  type="text"
                  value={deckFilter}
                  onChange={(e) => setDeckFilter(e.target.value)}
                  placeholder="Filter decks..."
                  className="w-full h-9 px-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-[#324991]"
                />
              )}

              <div className="max-h-44 overflow-y-auto rounded-sm border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-950/40">
                {filteredDecks.length === 0 ? (
                  <div className="px-3 py-4 text-xs text-slate-500 text-center">
                    No matching decks. Create a new one above.
                  </div>
                ) : (
                  filteredDecks.map((deck) => {
                    const isSelected = deck.id === selectedDeckId;
                    const count = deckCounts.get(deck.id) || 0;
                    return (
                      <button
                        key={deck.id}
                        type="button"
                        onClick={() => setSelectedDeckId(deck.id)}
                        className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#324991]/8 dark:bg-blue-500/15 text-[#213163] dark:text-blue-200'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold truncate">
                            {deck.name}
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                            {deck.category} · <span className="font-mono-tabular tabular-nums">{count}</span> cards
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-[#324991] dark:text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Style-Specific Controls */}
            {style === 'question' && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Include on Card
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 text-[13.5px]">
                  <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeOptions}
                      onChange={(e) => setIncludeOptions(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                    />
                    <span>Answer choices (interactive self-test)</span>
                  </label>
                  {(question.clinicalVitals || (question.labTable && question.labTable.length > 0)) && (
                    <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeVitalsLabs}
                        onChange={(e) => setIncludeVitalsLabs(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                      />
                      <span>Vital signs & lab values</span>
                    </label>
                  )}
                  {(imageUrl || question.imageUrl) && (
                    <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeImage}
                        onChange={(e) => setIncludeImage(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                      />
                      <span>Attached image</span>
                    </label>
                  )}
                  {question.comparisonTable && (
                    <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeComparisonTable}
                        onChange={(e) => setIncludeComparisonTable(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                      />
                      <span>Comparison table</span>
                    </label>
                  )}
                  {(question.explanation || resolvedIncorrectExplanations.length > 0) && (
                    <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeExplanation}
                        onChange={(e) => setIncludeExplanation(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#324991] focus:ring-0"
                      />
                      <span>Explanation &amp; incorrect option rationales</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            {style === 'concept' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Front Prompt
                  </label>
                  <textarea
                    rows={3}
                    value={conceptFront}
                    onChange={(e) => setConceptFront(e.target.value)}
                    className="w-full p-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Back Answer
                  </label>
                  <textarea
                    rows={4}
                    value={conceptBack}
                    onChange={(e) => setConceptBack(e.target.value)}
                    className="w-full p-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y"
                  />
                </div>
              </div>
            )}

            {style === 'cloze' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Cloze Text
                  </label>
                  <button
                    type="button"
                    onClick={handleWrapCloze}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[#324991]/10 dark:bg-blue-400/20 text-[#324991] dark:text-blue-300 text-xs font-semibold cursor-pointer hover:bg-[#324991]/15"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Hide Selection</span>
                  </button>
                </div>
                <textarea
                  ref={clozeRef}
                  rows={4}
                  value={clozeText}
                  onChange={(e) => setClozeText(e.target.value)}
                  placeholder="Select a phrase and click Hide Selection to turn it into a blank."
                  className="w-full p-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Highlight any key term above and tap <span className="font-semibold">Hide Selection</span> to create a fill-in-the-blank.
                </p>
              </div>
            )}

            {/* Personal Note / Pearl */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Personal Note (optional)
              </label>
              <textarea
                rows={2}
                value={personalNote}
                onChange={(e) => setPersonalNote(e.target.value)}
                placeholder="Add a memory cue or takeaway why you saved this question..."
                className="w-full p-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y"
              />
            </div>

            {/* Tags */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tags
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Cardiology, Pharmacology, Hard"
                className="w-full h-10 px-2.5 text-sm rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          {/* RIGHT PANE: Live Presentable Flashcard Preview */}
          <div
            className={`flex flex-col min-h-0 bg-slate-50 dark:bg-slate-950/60 overflow-hidden ${
              mobileTab === 'configure' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white/70 dark:bg-slate-900/50">
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Preview in{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {selectedDeckObj?.name || 'Deck'}
                </span>
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-sm bg-slate-200/80 dark:bg-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewSide('front')}
                  className={`px-3 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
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
                  className={`px-3 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
                    previewSide === 'back'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Back
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-8 bg-white dark:bg-slate-950 font-question-card">
              <div className="min-h-[300px] flex flex-col justify-center">
                {style === 'question' ? (
                  <QuestionFlashcardView
                    sourceQuestion={builtSourceQuestion}
                    showAnswer={previewSide === 'back'}
                    extraNote={personalNote}
                    selectedOptionLabel={previewSelectedOpt}
                    onSelectOption={setPreviewSelectedOpt}
                    compact
                  />
                ) : style === 'concept' ? (
                  <div className="space-y-4">
                    <div className="text-[13px] text-slate-500 dark:text-slate-400">
                      {question.highYieldTopic || question.system}
                    </div>
                    {previewSide === 'front' ? (
                      <RichFlashcardContent
                        text={conceptFront || 'Your question prompt appears here.'}
                        align="left"
                        size="front"
                      />
                    ) : (
                      <div className="space-y-4">
                        <RichFlashcardContent
                          text={conceptBack || 'Your answer appears here.'}
                          size="back"
                          tableData={
                            includeComparisonTable && question.comparisonTable
                              ? {
                                  headers: question.comparisonTable.headers,
                                  rows: question.comparisonTable.rows,
                                }
                              : undefined
                          }
                        />
                        {personalNote.trim() && (
                          <div className="pt-2 space-y-1">
                            <div className="text-[13px] font-semibold text-amber-800 dark:text-amber-300">
                              My Note
                            </div>
                            <RichFlashcardContent text={personalNote} size="compact" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400 text-center">
                      {question.highYieldTopic || question.system}
                    </div>
                    <RichFlashcardContent
                      text={clozeText || 'Your cloze deletion card appears here.'}
                      revealCloze={previewSide === 'back'}
                      align="center"
                      size="front"
                    />
                    {previewSide === 'back' && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center text-sm text-slate-600 dark:text-slate-300">
                        Correct answer: <span className="font-semibold text-slate-900 dark:text-white">{correctOptionLabel}. {correctOptionText}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Footer Actions */}
        <footer className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
          <div className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
            Destination:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {selectedDeckObj?.name || 'Saved Questions'}
            </span>
          </div>
          <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              Save to Deck
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
};
