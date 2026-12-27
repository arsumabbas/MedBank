/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, Save, Check } from 'lucide-react';

interface QuestionNotesModalProps {
  isOpen: boolean;
  questionId: string;
  initialNote: string;
  onSave: (note: string) => void;
  onClose: () => void;
  isDark?: boolean;
}

export const QuestionNotesModal: React.FC<QuestionNotesModalProps> = ({
  isOpen,
  questionId,
  initialNote,
  onSave,
  onClose,
  isDark,
}) => {
  const [noteText, setNoteText] = useState(initialNote);
  const [savedMessage, setSavedMessage] = useState(false);

  useEffect(() => {
    setNoteText(initialNote);
  }, [initialNote, questionId]);

  if (!isOpen) return null;

  const handleSave = () => {
    onSave(noteText);
    setSavedMessage(true);
    setTimeout(() => {
      setSavedMessage(false);
      onClose();
    }, 600);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-md border shadow-2xl flex flex-col overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#1b4e89] text-white">
          <span className="text-sm font-bold tracking-wide">
            Question Notes — {questionId}
          </span>
          <button
            onClick={onClose}
            className="p-1 text-blue-200 hover:text-white rounded hover:bg-blue-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Jot down clinical pearls, mnemonics, or key differentiators for this question. Notes are saved to your test session and synced to My Notebook.
          </p>

          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={7}
            placeholder="Type your study notes here..."
            className={`w-full p-3 text-xs rounded border focus:outline-hidden focus:ring-1 focus:ring-blue-500 resize-none font-arial-greek ${
              isDark
                ? 'bg-slate-950 border-slate-700 text-slate-100'
                : 'bg-amber-50/40 border-amber-200 text-slate-900'
            }`}
            autoFocus
          />

          <div className="flex items-center justify-between pt-2">
            <span className="text-[11px] text-slate-400">
              {noteText.length} characters
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#1b4e89] hover:bg-blue-800 rounded transition-colors"
              >
                {savedMessage ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Saved!</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Note</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
