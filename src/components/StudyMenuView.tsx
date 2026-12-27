/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  BookOpen,
  ChevronRight,
  Gamepad2,
  Layers,
  Sparkles,
  Video,
} from 'lucide-react';
import type { BottomMoreTarget } from './BottomNavBar';

interface StudyMenuViewProps {
  onOpenRoute: (route: BottomMoreTarget) => void;
  flashcardCount?: number;
}

const MENU_ITEMS: Array<{
  id: BottomMoreTarget;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  iconTone: string;
}> = [
  {
    id: 'flashcards',
    label: 'Flashcards',
    subtitle: 'Decks, Cloze & Image cards',
    icon: Layers,
    iconTone: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'lectures',
    label: 'Video Lectures',
    subtitle: 'BNB, Kaplan & Ninja Nerd',
    icon: Video,
    iconTone: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'books-notes',
    label: 'Books & Notes',
    subtitle: 'PDFs & clinical notes',
    icon: BookOpen,
    iconTone: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'nuggets',
    label: 'Nuggets',
    subtitle: 'Topic-wise pearls',
    icon: Sparkles,
    iconTone: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'drills',
    label: 'Drills',
    subtitle: 'Interactive recall mini-games',
    icon: Gamepad2,
    iconTone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
];

/**
 * Full-screen Study Menu listing reached by swiping right from Performance
 * (matching the 6th Hamburger Menu widget in the bottom navigation bar).
 */
export const StudyMenuView: React.FC<StudyMenuViewProps> = ({
  onOpenRoute,
  flashcardCount,
}) => {
  return (
    <div className="max-w-3xl mx-auto space-y-4 font-arial-greek antialiased pb-24">
      <div className="px-1">
        <h2 className="text-xl sm:text-[22px] font-bold tracking-[-0.015em] text-slate-900 dark:text-slate-50">
          Menu
        </h2>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden divide-y divide-slate-200 dark:divide-slate-800 shadow-2xs">
        {MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpenRoute(item.id)}
              className="w-full px-4 py-4 sm:px-5 sm:py-5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
            >
              <span
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${item.iconTone}`}
              >
                <Icon className="w-6 h-6" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-[16.5px] font-bold tracking-[-0.01em] text-slate-900 dark:text-slate-50 leading-snug">
                  {item.label}
                </span>
                <span className="block text-[13.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {item.subtitle}
                </span>
              </span>

              {item.id === 'flashcards' && typeof flashcardCount === 'number' && flashcardCount > 0 && (
                <span className="text-[13px] font-semibold font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0 mr-1">
                  {flashcardCount}
                </span>
              )}

              <ChevronRight className="w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
};
