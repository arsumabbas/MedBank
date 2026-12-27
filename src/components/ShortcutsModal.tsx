/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { X, Keyboard } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose, isDark }) => {
  if (!isOpen) return null;

  const shortcuts = [
    { key: 'Alt + N', description: 'Next question' },
    { key: 'Alt + P', description: 'Previous question' },
    { key: 'Alt + M', description: 'Mark / un-mark question' },
    { key: 'Alt + L', description: 'Open Lab Reference Values' },
    { key: 'Alt + C', description: 'Open on-screen Calculator' },
    { key: 'Alt + O', description: 'Open question Notes' },
    { key: 'Alt + H', description: 'Toggle Suggested Highlights' },
    { key: 'Esc', description: 'Close any active modal or menu' },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-md border shadow-2xl flex flex-col overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-300 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#2d62a3] text-white">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-blue-200" />
            <span className="text-xs font-bold tracking-wide">Keyboard Shortcuts</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-blue-200 hover:text-white rounded hover:bg-blue-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Use these Prometric keyboard shortcuts to navigate through questions and trigger tools quickly:
          </p>

          <div className="space-y-1.5 text-xs">
            {shortcuts.map((s) => (
              <div
                key={s.key}
                className="flex items-center justify-between p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
              >
                <kbd className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">
                  {s.key}
                </kbd>
                <span className="text-slate-700 dark:text-slate-300">{s.description}</span>
              </div>
            ))}
          </div>

          <div className="pt-3 flex justify-end">
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-[#2d62a3] hover:bg-blue-700 text-white rounded text-xs font-bold transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
