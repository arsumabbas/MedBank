/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  BookMarked,
  GraduationCap,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  AuthUser,
  ExamQuestion,
  Flashcard,
  LocalSQLiteQBank,
  NotebookEntry,
} from '../types';
import { FlashcardsWorkspace } from './FlashcardsWorkspace';

interface NotebookFlashcardsProps {
  initialTab?: 'notebook' | 'flashcards';
  initialFlashcardsView?: 'my-decks' | 'ready-decks';
  notebookEntries: NotebookEntry[];
  flashcards: Flashcard[];
  onAddNotebookEntry: (entry: { title: string; content: string; subject: string; system: string }) => void;
  onDeleteNotebookEntry: (id: string) => void;
  onAddFlashcard: (card: {
    questionId?: string;
    sourceQuestion?: Flashcard['sourceQuestion'];
    front: string;
    back: string;
    topic: string;
    deckId?: string;
    deckName?: string;
    tags?: string[];
    cardType?: Flashcard['cardType'];
    extra?: string;
    imageUrl?: string;
    audioUrl?: string;
    audioPreset?: Flashcard['audioPreset'];
    audioLabel?: string;
    tableData?: Flashcard['tableData'];
    flowchart?: Flashcard['flowchart'];
    occlusionRegions?: Flashcard['occlusionRegions'];
  }) => void;
  onAddFlashcardsBatch?: (
    cards: Array<{
      questionId?: string;
      sourceQuestion?: Flashcard['sourceQuestion'];
      front: string;
      back: string;
      topic: string;
      deckId?: string;
      deckName?: string;
      tags?: string[];
      cardType?: Flashcard['cardType'];
      extra?: string;
      imageUrl?: string;
      audioUrl?: string;
      audioPreset?: Flashcard['audioPreset'];
      audioLabel?: string;
      tableData?: Flashcard['tableData'];
      flowchart?: Flashcard['flowchart'];
      occlusionRegions?: Flashcard['occlusionRegions'];
      difficulty?: 'easy' | 'medium' | 'hard';
    }>
  ) => void;
  onUpdateFlashcard?: (card: Flashcard) => void;
  onDeleteFlashcard: (id: string) => void;
  onRestoreStarterCards?: (cards: Flashcard[]) => void;
  allQuestions?: ExamQuestion[];
  activeQBankSlug?: string | null;
  activeQBankName?: string;
  localQBanks?: LocalSQLiteQBank[];
  storageScope?: string;
  authUser?: AuthUser | null;
  onOpenOwnerTools?: () => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
  onNotify?: (msg: string) => void;
  openSettingsSignal?: number;
}

export const NotebookFlashcards: React.FC<NotebookFlashcardsProps> = ({
  initialTab = 'notebook',
  initialFlashcardsView = 'my-decks',
  notebookEntries,
  flashcards,
  onAddNotebookEntry,
  onDeleteNotebookEntry,
  onAddFlashcard,
  onAddFlashcardsBatch,
  onUpdateFlashcard,
  onDeleteFlashcard,
  onRestoreStarterCards,
  allQuestions,
  activeQBankSlug,
  activeQBankName,
  localQBanks,
  storageScope,
  authUser,
  onOpenOwnerTools,
  isDark,
  onToggleTheme,
  onNotify,
  openSettingsSignal,
}) => {
  const [activeTab, setActiveTab] = useState<'notebook' | 'flashcards'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Notebook state
  const [searchNote, setSearchNote] = useState('');
  const [selectedSystemFilter, setSelectedSystemFilter] = useState('All');
  const [showAddNoteModal, setShowAddNoteModal] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNoteSystem, setNewNoteSystem] = useState('Cardiovascular System');
  const [newNoteSubject, setNewNoteSubject] = useState('Pathology');

  // Filtered notes
  const filteredNotes = notebookEntries.filter((entry) => {
    const matchesSearch =
      entry.title.toLowerCase().includes(searchNote.toLowerCase()) ||
      entry.content.toLowerCase().includes(searchNote.toLowerCase());
    const matchesSystem =
      selectedSystemFilter === 'All' || entry.system.includes(selectedSystemFilter);
    return matchesSearch && matchesSystem;
  });

  const handleCreateNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim() || !newNoteContent.trim()) return;

    onAddNotebookEntry({
      title: newNoteTitle.trim(),
      content: newNoteContent.trim(),
      system: newNoteSystem,
      subject: newNoteSubject,
    });

    setNewNoteTitle('');
    setNewNoteContent('');
    setShowAddNoteModal(false);
  };

  return (
    <div
      className={`w-full max-w-[1680px] mx-auto px-1 sm:px-3 lg:px-4 font-arial-greek ${
        activeTab === 'flashcards' ? 'pt-0 pb-4 space-y-4' : 'py-5 space-y-6'
      }`}
    >
      {/* Top Navigation Switcher (hidden on Flashcards screen since My Notebook is in Menu) */}
      {activeTab === 'notebook' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveTab('notebook')}
              className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer bg-[#324991] hover:bg-[#273a75] text-white shadow-xs"
            >
              <BookMarked className="w-4 h-4 shrink-0" />
              <span>My Notebook ({notebookEntries.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('flashcards')}
              className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Flashcards ({flashcards.length})</span>
            </button>
          </div>

          <button
            onClick={() => setShowAddNoteModal(true)}
            className="w-full sm:w-auto min-h-[40px] flex items-center justify-center gap-1.5 px-4 py-2 bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold rounded-sm shadow-xs shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Note</span>
          </button>
        </div>
      )}

      {/* TAB 1: MY NOTEBOOK */}
      {activeTab === 'notebook' && (
        <div className="space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search notes, topics, or mechanisms..."
                value={searchNote}
                onChange={(e) => setSearchNote(e.target.value)}
                className={`w-full pl-9 pr-3 py-1.5 text-xs rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto text-xs">
              {['All', 'Cardiovascular', 'Respiratory', 'Renal', 'Nervous', 'Endocrine'].map(
                (sys) => (
                  <button
                    key={sys}
                    onClick={() => setSelectedSystemFilter(sys)}
                    className={`px-3 py-1 rounded text-xs whitespace-nowrap transition-colors ${
                      selectedSystemFilter === sys
                        ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-900 dark:text-blue-100 font-bold'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {sys}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Notes Grid */}
          {filteredNotes.length === 0 ? (
            <div className="text-center py-16 text-slate-400 text-xs">
              No notes found. You can add notes while reviewing questions or click "New Note".
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredNotes.map((entry) => (
                <div
                  key={entry.id}
                  className={`p-4 rounded-md border shadow-2xs flex flex-col justify-between transition-colors ${
                    isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                          {entry.system}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-[10px] text-slate-400">{entry.subject}</span>
                      </div>
                      <button
                        onClick={() => onDeleteNotebookEntry(entry.id)}
                        className="text-slate-400 hover:text-rose-500 p-0.5"
                        title="Delete note"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                      {entry.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {entry.content}
                    </p>
                  </div>

                  <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800/80 text-[10px] text-slate-400 flex items-center justify-between">
                    <span>Added {new Date(entry.createdAt).toLocaleDateString()}</span>
                    <span>StepFlow Notebook</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ANKI-STYLE FLASHCARDS */}
      {activeTab === 'flashcards' && (
        <FlashcardsWorkspace
          initialView={initialFlashcardsView}
          flashcards={flashcards}
          onAddFlashcard={onAddFlashcard}
          onAddFlashcardsBatch={onAddFlashcardsBatch}
          onUpdateFlashcard={(updated) => {
            onUpdateFlashcard?.(updated);
          }}
          onDeleteFlashcard={onDeleteFlashcard}
          onRestoreStarterCards={(cards) => {
            onRestoreStarterCards?.(cards);
          }}
          allQuestions={allQuestions}
          activeQBankSlug={activeQBankSlug}
          activeQBankName={activeQBankName}
          localQBanks={localQBanks}
          storageScope={storageScope}
          authUser={authUser}
          onOpenOwnerTools={onOpenOwnerTools}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
          onNotify={onNotify}
          openSettingsSignal={openSettingsSignal}
        />
      )}

      {/* CREATE NOTE MODAL */}
      {showAddNoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek">
          <div
            className={`w-full max-w-lg rounded-md border shadow-2xl p-5 ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <h3 className="text-sm font-bold mb-3">Add High-Yield Note to Notebook</h3>
            <form onSubmit={handleCreateNote} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Title / Key Concept</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. LAD occlusion ECG leads vs LCx"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Organ System</label>
                  <select
                    value={newNoteSystem}
                    onChange={(e) => setNewNoteSystem(e.target.value)}
                    className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option>Cardiovascular System</option>
                    <option>Respiratory System</option>
                    <option>Gastrointestinal & Nutrition</option>
                    <option>Renal & Urinary System</option>
                    <option>Nervous System</option>
                    <option>Endocrine & Metabolic</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Discipline</label>
                  <select
                    value={newNoteSubject}
                    onChange={(e) => setNewNoteSubject(e.target.value)}
                    className={`w-full p-2 rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option>Pathology</option>
                    <option>Pharmacology</option>
                    <option>Physiology</option>
                    <option>Microbiology</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Clinical Pearls & Mechanism</label>
                <textarea
                  required
                  rows={5}
                  placeholder="Type notes, mnemonics, or diagnostic criteria..."
                  value={newNoteContent}
                  onChange={(e) => setNewNoteContent(e.target.value)}
                  className={`w-full p-2.5 rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 resize-none ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddNoteModal(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#324991] hover:bg-[#273a75] text-white font-bold cursor-pointer"
                >
                  Save Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
