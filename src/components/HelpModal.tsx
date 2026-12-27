/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, BookOpen, Calculator, StickyNote, Bookmark, Eye, CheckCircle2 } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose, isDark }) => {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-md border shadow-2xl flex flex-col overflow-hidden max-h-[85vh] ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#1b4e89] text-white">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-200" />
            <h2 className="text-sm font-bold tracking-wide">
              UWorld Exam Simulator & QBank Tutorial
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-blue-100 hover:text-white rounded hover:bg-blue-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto text-xs leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-bold text-sm text-[#0066cc] dark:text-blue-400">
              Examination Interface Overview
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              The test interface is designed to simulate the official USMLE Prometric testing software, providing authentic exam conditions, toolbars, and pacing mechanics.
            </p>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <Bookmark className="w-4 h-4 text-amber-500" />
                <span>Marking Questions</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Flag questions for later review by clicking the "Mark" button in the top navigation bar.
              </p>
            </div>

            <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <Calculator className="w-4 h-4 text-blue-500" />
                <span>On-Screen Calculator</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Access standard arithmetic, memory store (MS, MR, MC), square root (√), and reciprocal (1/x) functions.
              </p>
            </div>

            <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <BookOpen className="w-4 h-4 text-emerald-500" />
                <span>Lab Reference Values</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Search standard USMLE reference values in conventional and SI units across electrolytes, hematology, and CSF.
              </p>
            </div>

            <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <StickyNote className="w-4 h-4 text-purple-500" />
                <span>Question Notes & Notebook</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Type question notes directly. Notes automatically synchronize with "My Notebook" organized by system.
              </p>
            </div>
          </div>

          <section className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h4 className="font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Strike-Through Option Elimination
            </h4>
            <p className="text-slate-600 dark:text-slate-300">
              To eliminate an answer choice, click the <span className="font-bold">"Strike"</span> button on the right side of the option row. The text will be struck through and dimmed.
            </p>
          </section>

          <section className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h4 className="font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Keyboard Shortcuts
            </h4>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 bg-slate-100 dark:bg-slate-800 rounded">
                <span className="font-bold text-blue-600 dark:text-blue-400">Alt + N</span>: Next Question
              </div>
              <div className="p-2 bg-slate-100 dark:bg-slate-800 rounded">
                <span className="font-bold text-blue-600 dark:text-blue-400">Alt + P</span>: Previous Question
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-100 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-1.5 bg-[#0066cc] hover:bg-blue-700 text-white rounded text-xs font-bold transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
