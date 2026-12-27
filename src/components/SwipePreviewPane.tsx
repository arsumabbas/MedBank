/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ArrowLeft,
  BarChart2,
  BookOpen,
  ClipboardList,
  Database,
  Edit3,
  Gamepad2,
  Home,
  Layers,
  Search,
  Settings,
  Sparkles,
  Video,
} from 'lucide-react';
import type { SwipePreviewState } from '../hooks/useSwipeNavigation';

interface SwipePreviewPaneProps {
  preview: SwipePreviewState;
  paneRef: React.RefObject<HTMLDivElement | null>;
}

const BarLine: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`rounded-sm bg-slate-200/90 dark:bg-slate-800 ${className}`} />
);

const CardShell: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    className={`bg-white dark:bg-slate-900 border border-slate-300/80 dark:border-slate-800 rounded-sm p-4 ${className}`}
  >
    {children}
  </div>
);

const SearchBarPreview: React.FC = () => (
  <div className="flex w-full h-10 overflow-hidden rounded-sm border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900">
    <div className="flex-1 flex items-center gap-2 px-3">
      <Search className="w-4 h-4 text-slate-400 shrink-0" />
      <BarLine className="h-2.5 w-32" />
    </div>
    <div className="w-[84px] sm:w-[96px] bg-[#324991] dark:bg-[#213163]" />
  </div>
);

function renderScreenSkeleton(tab: string, label: string, isBack: boolean) {
  switch (tab) {
    case 'dashboard':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <SearchBarPreview />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <CardShell key={i} className="space-y-2 py-3.5">
                <BarLine className="h-2.5 w-16" />
                <BarLine className="h-6 w-12" />
              </CardShell>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <CardShell key={i} className="flex items-center justify-between gap-3">
                <div className="space-y-2 flex-1 min-w-0">
                  <BarLine className="h-3.5 w-44 max-w-full" />
                  <BarLine className="h-2.5 w-28" />
                </div>
                <div className="w-[104px] h-9 rounded-sm bg-[#324991]/90 dark:bg-[#213163] shrink-0" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'qbanks':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
              <Database className="w-4 h-4" />
              <span>Question Banks</span>
            </div>
            <div className="h-8 w-20 rounded-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700" />
          </div>
          <SearchBarPreview />
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <CardShell key={i} className="flex items-center justify-between gap-3">
                <div className="space-y-2 flex-1 min-w-0">
                  <BarLine className="h-3.5 w-52 max-w-full" />
                  <BarLine className="h-2.5 w-36" />
                </div>
                <div className="w-[110px] h-9 rounded-sm bg-[#324991]/90 dark:bg-[#213163] shrink-0" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'create':
      return (
        <div className="max-w-4xl mx-auto space-y-4">
          <CardShell className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
              <Edit3 className="w-4 h-4" />
              <span>New Test</span>
            </div>
            <BarLine className="h-10 w-full" />
            <div className="grid grid-cols-3 gap-2">
              <BarLine className="h-9" />
              <BarLine className="h-9" />
              <BarLine className="h-9" />
            </div>
          </CardShell>
          <CardShell className="space-y-3">
            <BarLine className="h-3.5 w-36" />
            <div className="grid grid-cols-2 gap-2.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <BarLine key={i} className="h-9" />
              ))}
            </div>
          </CardShell>
          <div className="h-11 rounded-sm bg-[#324991] dark:bg-[#213163] w-full" />
        </div>
      );

    case 'history':
    case 'pending-tests':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <ClipboardList className="w-4 h-4" />
            <span>{tab === 'pending-tests' ? 'Pending Tests' : 'Previous Tests'}</span>
          </div>
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <CardShell key={i} className="flex items-center justify-between gap-3 py-3.5">
                <div className="space-y-2 flex-1">
                  <BarLine className="h-3.5 w-48 max-w-full" />
                  <BarLine className="h-2.5 w-32" />
                </div>
                <BarLine className="h-8 w-20 shrink-0" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'performance':
    case 'performance-overall':
    case 'performance-reports':
    case 'performance-graphs':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <BarChart2 className="w-4 h-4" />
            <span>Performance</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <CardShell key={i} className="space-y-2 py-3.5">
                <BarLine className="h-2.5 w-14" />
                <BarLine className="h-6 w-16" />
              </CardShell>
            ))}
          </div>
          <CardShell className="space-y-3 h-44 flex flex-col justify-end">
            <div className="flex items-end gap-3 h-28 px-2">
              <div className="flex-1 h-16 rounded-t-sm bg-emerald-500/35" />
              <div className="flex-1 h-24 rounded-t-sm bg-[#324991]/40 dark:bg-blue-400/35" />
              <div className="flex-1 h-20 rounded-t-sm bg-sky-500/35" />
              <div className="flex-1 h-28 rounded-t-sm bg-emerald-500/45" />
              <div className="flex-1 h-14 rounded-t-sm bg-amber-500/35" />
            </div>
          </CardShell>
        </div>
      );

    case 'menu':
      return (
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="px-1 text-xl font-bold text-slate-900 dark:text-slate-50">
            Menu
          </div>
          <CardShell className="p-0 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
            {[
              { label: 'Flashcards', sub: 'Decks, Cloze & Image cards', Icon: Layers, tone: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300' },
              { label: 'Video Lectures', sub: 'BNB, Kaplan & Ninja Nerd', Icon: Video, tone: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300' },
              { label: 'Books & Notes', sub: 'PDFs & clinical notes', Icon: BookOpen, tone: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' },
              { label: 'Nuggets', sub: 'Topic-wise pearls', Icon: Sparkles, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' },
              { label: 'Drills', sub: 'Interactive recall mini-games', Icon: Gamepad2, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' },
            ].map(({ label, sub, Icon, tone }) => (
              <div key={label} className="px-4 py-4 sm:px-5 sm:py-5 flex items-center gap-4">
                <span className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
                  <Icon className="w-6 h-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-bold text-slate-900 dark:text-slate-50">{label}</div>
                  <div className="text-[13px] text-slate-500 dark:text-slate-400 truncate">{sub}</div>
                </div>
              </div>
            ))}
          </CardShell>
        </div>
      );

    case 'flashcards':
    case 'flashcards-my-decks':
    case 'flashcards-ready-decks':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {['text-sky-600 dark:text-sky-400', 'text-orange-600 dark:text-orange-400', 'text-emerald-600 dark:text-emerald-400', 'text-slate-600 dark:text-slate-300'].map(
              (tone, idx) => (
                <CardShell key={idx} className="space-y-1.5 py-3.5">
                  <BarLine className="h-2.5 w-16" />
                  <div className={`text-lg font-bold font-mono-tabular ${tone}`}>—</div>
                </CardShell>
              )
            )}
          </div>
          <SearchBarPreview />
          <CardShell className="p-0 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="space-y-2 flex-1">
                  <div className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400 shrink-0" />
                    <BarLine className="h-3.5 w-40 max-w-full" />
                  </div>
                  <BarLine className="h-2.5 w-52 max-w-full" />
                </div>
                <div className="w-[100px] h-9 rounded-sm bg-[#324991]/90 dark:bg-[#213163] shrink-0" />
              </div>
            ))}
          </CardShell>
        </div>
      );

    case 'lectures':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <Video className="w-4 h-4" />
            <span>Video Lectures</span>
          </div>
          <SearchBarPreview />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <CardShell key={i} className="p-0 overflow-hidden">
                <div className="h-28 bg-[#324991]/15 dark:bg-blue-400/15" />
                <div className="p-3.5 space-y-2">
                  <BarLine className="h-3.5 w-3/4" />
                  <BarLine className="h-2.5 w-1/2" />
                </div>
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'books-notes':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <BookOpen className="w-4 h-4" />
            <span>Books &amp; Notes</span>
          </div>
          <SearchBarPreview />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <CardShell key={i} className="space-y-2.5">
                <BarLine className="h-3.5 w-44 max-w-full" />
                <BarLine className="h-2.5 w-full" />
                <BarLine className="h-2.5 w-2/3" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'nuggets':
      return (
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <Sparkles className="w-4 h-4" />
            <span>High-Yield Nuggets</span>
          </div>
          <SearchBarPreview />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <CardShell key={i} className="space-y-3 p-5">
                <BarLine className="h-3 w-28" />
                <BarLine className="h-4 w-5/6" />
                <BarLine className="h-3 w-full" />
                <div className="h-8 rounded-sm bg-amber-50 dark:bg-amber-950/35 border border-amber-200/70 dark:border-amber-900/50" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'drills':
      return (
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <Gamepad2 className="w-4 h-4" />
            <span>Drills</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <CardShell key={i} className="space-y-3 p-5">
                <BarLine className="h-9 w-9 rounded-lg" />
                <BarLine className="h-4 w-32" />
                <BarLine className="h-3 w-full" />
              </CardShell>
            ))}
          </div>
        </div>
      );

    case 'preferences':
      return (
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            <Settings className="w-4 h-4" />
            <span>Settings</span>
          </div>
          <CardShell className="space-y-3">
            <BarLine className="h-3.5 w-36" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-20 rounded-sm bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
              ))}
            </div>
          </CardShell>
        </div>
      );

    default:
      return (
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[#324991] dark:text-blue-300">
            {isBack ? <ArrowLeft className="w-4 h-4" /> : <Home className="w-4 h-4" />}
            <span>{label || 'Screen'}</span>
          </div>
          {[0, 1, 2].map((i) => (
            <CardShell key={i} className="space-y-2.5">
              <BarLine className="h-3.5 w-48 max-w-full" />
              <BarLine className="h-2.5 w-full" />
              <BarLine className="h-2.5 w-3/4" />
            </CardShell>
          ))}
        </div>
      );
  }
}

/**
 * Full-height adjacent screen sheet drawn/pushed directly from the left or right
 * edge during horizontal swipe navigation — no small floating pill hint.
 */
export const SwipePreviewPane: React.FC<SwipePreviewPaneProps> = ({ preview, paneRef }) => {
  const isPrev = preview.direction === 'prev';

  return (
    <div
      ref={paneRef}
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-x-0 top-[52px] bottom-0 z-20 overflow-hidden bg-[#F3F4F6] dark:bg-[#0D1117] ${
        isPrev
          ? 'border-r border-[#DDE2EB] dark:border-[#232B38] shadow-md'
          : 'border-l border-[#DDE2EB] dark:border-[#232B38] shadow-md'
      }`}
      style={{
        visibility: 'hidden',
        transform: 'translate3d(100%, 0px, 0px)',
        backfaceVisibility: 'hidden',
      }}
    >
      <div className="p-3 sm:p-5 pb-20 h-full overflow-hidden">
        {preview.active && renderScreenSkeleton(preview.tab, preview.label, preview.isBack)}
      </div>
    </div>
  );
};
