/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  BookOpen,
  ClipboardList,
  Database,
  Edit3,
  Gamepad2,
  Home,
  Layers,
  Menu,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { WorkspaceTabTarget } from './WorkspaceTabsBar';

export type BottomMoreTarget = 'flashcards' | 'lectures' | 'books-notes' | 'nuggets' | 'drills';

interface BottomNavBarProps {
  currentTab: string;
  pendingCount?: number;
  onSelectTab: (tab: WorkspaceTabTarget) => void;
  onSelectMoreRoute?: (route: BottomMoreTarget) => void;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableElement(el: EventTarget | Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return !(el as HTMLTextAreaElement).readOnly;
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.readOnly || input.disabled) return false;
    return !NON_TEXT_INPUT_TYPES.has((input.type || 'text').toLowerCase());
  }
  return false;
}

/**
 * Fixed edge-to-edge bottom navigation bar with 6 icons:
 * Home, QBanks, New Test, Tests, Stats, and Menu (Flashcards, Video Lectures,
 * Books/Notes, and High-Yield Nuggets).
 * Automatically hides when an on-screen software keyboard is active.
 */
export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  currentTab,
  pendingCount = 0,
  onSelectTab,
  onSelectMoreRoute,
}) => {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let baselineHeight = Math.max(
      window.innerHeight,
      window.visualViewport?.height || 0
    );
    let blurTimer: number | null = null;

    const isTouchOrNarrow = () =>
      window.innerWidth < 768 ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches);

    const evaluateKeyboardState = () => {
      const vv = window.visualViewport;
      const currentHeight = vv ? vv.height : window.innerHeight;

      if (!isEditableElement(document.activeElement) && currentHeight >= baselineHeight - 40) {
        baselineHeight = Math.max(window.innerHeight, currentHeight);
      }

      const heightShrunk = baselineHeight - currentHeight > 120;
      const focusedEditableOnMobile =
        isTouchOrNarrow() && isEditableElement(document.activeElement);

      const nextOpen = heightShrunk || focusedEditableOnMobile;
      setIsKeyboardOpen(nextOpen);
      if (nextOpen) setMoreOpen(false);
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isEditableElement(e.target) && isTouchOrNarrow()) {
        setIsKeyboardOpen(true);
        setMoreOpen(false);
      } else {
        evaluateKeyboardState();
      }
    };

    const handleFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        evaluateKeyboardState();
      }, 90);
    };

    const handleResize = () => {
      evaluateKeyboardState();
    };

    evaluateKeyboardState();

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  // Close popup on Escape or route change
  useEffect(() => {
    setMoreOpen(false);
  }, [currentTab]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  if (isKeyboardOpen) return null;

  const isPerformanceTab =
    currentTab === 'performance' ||
    currentTab === 'performance-overall' ||
    currentTab === 'performance-reports' ||
    currentTab === 'performance-graphs';

  const isHistoryTab = currentTab === 'history' || currentTab === 'pending-tests';

  const isFlashcardsScreen =
    currentTab === 'flashcards' ||
    currentTab === 'flashcards-my-decks' ||
    currentTab === 'flashcards-ready-decks';

  const isMoreRouteActive =
    currentTab === 'menu' ||
    isFlashcardsScreen ||
    currentTab === 'lectures' ||
    currentTab === 'books-notes' ||
    currentTab === 'nuggets' ||
    currentTab === 'drills';

  const items: Array<{
    id: WorkspaceTabTarget;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'Home',
      icon: Home,
      active: currentTab === 'dashboard',
    },
    {
      id: 'qbanks',
      label: 'QBanks',
      icon: Database,
      active: currentTab === 'qbanks',
    },
    {
      id: 'create',
      label: 'New Test',
      icon: Edit3,
      active: currentTab === 'create',
    },
    {
      id: 'history',
      label: 'Tests',
      icon: ClipboardList,
      active: isHistoryTab,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    {
      id: 'performance-overall',
      label: 'Stats',
      icon: BarChart2,
      active: isPerformanceTab,
    },
  ];

  const moreItems: Array<{
    id: BottomMoreTarget;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    iconTone: string;
  }> = [
    {
      id: 'flashcards',
      label: 'Flashcards',
      subtitle: 'Decks, Cloze & Image cards',
      icon: Layers,
      active:
        currentTab === 'flashcards' ||
        currentTab === 'flashcards-my-decks' ||
        currentTab === 'flashcards-ready-decks',
      iconTone: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    },
    {
      id: 'lectures',
      label: 'Video Lectures',
      subtitle: 'BNB, Kaplan & Ninja Nerd',
      icon: Video,
      active: currentTab === 'lectures',
      iconTone: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    },
    {
      id: 'books-notes',
      label: 'Books & Notes',
      subtitle: 'PDFs & clinical notes',
      icon: BookOpen,
      active: currentTab === 'books-notes',
      iconTone: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    },
    {
      id: 'nuggets',
      label: 'Nuggets',
      subtitle: 'Topic-wise pearls',
      icon: Sparkles,
      active: currentTab === 'nuggets',
      iconTone: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    },
    {
      id: 'drills',
      label: 'Drills',
      subtitle: 'Interactive recall mini-games',
      icon: Gamepad2,
      active: currentTab === 'drills',
      iconTone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    },
  ];

  const handleMoreSelect = (route: BottomMoreTarget) => {
    setMoreOpen(false);
    if (onSelectMoreRoute) {
      onSelectMoreRoute(route);
    }
  };

  return (
    <>
      {moreOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMoreOpen(false)}
          className="fixed inset-0 z-20 bg-black/25 dark:bg-black/45 backdrop-blur-[1px]"
        />
      )}

      <div ref={containerRef} className="select-none">
        {/* Study Resources Menu Sheet anchored above the fixed bottom bar */}
        {moreOpen && (
          <div
            className={`fixed ${
              isFlashcardsScreen
                ? 'bottom-[calc(3.25rem+env(safe-area-inset-bottom))]'
                : 'bottom-[calc(3.75rem+env(safe-area-inset-bottom))]'
            } left-0 right-0 z-30 px-2.5 sm:px-4 pb-2 pointer-events-none`}
          >
            <div
              role="menu"
              aria-label="Study resources menu"
              className="pointer-events-auto mx-auto w-full max-w-lg sm:max-w-xl rounded-xl bg-white dark:bg-[#131822] border border-[#DDE2EB] dark:border-[#232B38] shadow-lg p-3"
            >
              <div className="flex items-center justify-between px-2 pt-0.5 pb-2 mb-1.5 border-b border-slate-200/80 dark:border-slate-700/70">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Study Menu
                </span>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  aria-label="Close menu"
                  className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {moreItems.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="menuitem"
                      onClick={() => handleMoreSelect(m.id)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-all cursor-pointer ${
                        m.active
                          ? 'bg-[#324991]/12 dark:bg-blue-400/20 text-[#324991] dark:text-blue-200 ring-1 ring-[#324991]/20 dark:ring-blue-300/25'
                          : 'hover:bg-slate-100 dark:hover:bg-white/8 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <span
                        className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${m.iconTone}`}
                      >
                        <Icon className="w-[19px] h-[19px]" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-bold leading-snug">{m.label}</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">
                          {m.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Fixed Edge-to-Edge 6-Icon Bottom Navigation Bar */}
        <nav
          aria-label="Primary bottom navigation"
          className="fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-[#131822] border-t border-[#E2E5EB] dark:border-[#232B38] shadow-none pb-[env(safe-area-inset-bottom)]"
        >
          <div className="mx-auto w-full max-w-3xl grid grid-cols-6">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onSelectTab(item.id);
                  }}
                  aria-label={item.label}
                  title={isFlashcardsScreen ? item.label : undefined}
                  aria-current={item.active ? 'page' : undefined}
                  className={`relative ${
                    isFlashcardsScreen ? 'h-[52px]' : 'h-[60px] gap-1'
                  } px-1 flex flex-col items-center justify-center transition-colors active:bg-slate-100/80 dark:active:bg-white/5 cursor-pointer ${
                    item.active
                      ? 'text-[#324991] dark:text-blue-300'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-3 right-3 h-[2.5px] rounded-b-full bg-[#324991] dark:bg-blue-400"
                    />
                  )}
                  <span className="relative flex items-center justify-center">
                    <Icon
                      className={
                        isFlashcardsScreen
                          ? item.active
                            ? 'w-[22px] h-[22px] stroke-[2.2]'
                            : 'w-[21px] h-[21px] stroke-[1.75]'
                          : item.active
                            ? 'w-[21px] h-[21px] stroke-[2.2]'
                            : 'w-[20px] h-[20px] stroke-[1.75]'
                      }
                    />
                    {typeof item.badge === 'number' && (
                      <span
                        aria-label={`${item.badge} pending`}
                        className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9.5px] font-bold leading-none flex items-center justify-center font-mono-tabular ring-2 ring-white dark:ring-slate-900"
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </span>

                  {!isFlashcardsScreen && (
                    <span
                      className={`text-[10.5px] leading-none tracking-tight whitespace-nowrap ${
                        item.active ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {item.label}
                    </span>
                  )}
                </button>
              );
            })}

            {/* 6th Widget: Hamburger Menu */}
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              aria-label="Open study resources menu"
              title={isFlashcardsScreen ? 'Menu' : undefined}
              className={`relative ${
                isFlashcardsScreen ? 'h-[52px]' : 'h-[60px] gap-1'
              } px-1 flex flex-col items-center justify-center transition-colors active:bg-slate-100/80 dark:active:bg-white/5 cursor-pointer ${
                moreOpen || isMoreRouteActive
                  ? 'text-[#324991] dark:text-blue-300'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {(moreOpen || isMoreRouteActive) && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-3 right-3 h-[2.5px] rounded-b-full bg-[#324991] dark:bg-blue-400"
                />
              )}
              {moreOpen ? (
                <X className="w-[22px] h-[22px] stroke-[2.2]" />
              ) : (
                <Menu
                  className={
                    isFlashcardsScreen
                      ? isMoreRouteActive
                        ? 'w-[22px] h-[22px] stroke-[2.2]'
                        : 'w-[21px] h-[21px] stroke-[1.8]'
                      : isMoreRouteActive
                        ? 'w-[21px] h-[21px] stroke-[2.2]'
                        : 'w-[20px] h-[20px] stroke-[1.8]'
                  }
                />
              )}
              {!isFlashcardsScreen && (
                <span
                  className={`text-[10.5px] leading-none tracking-tight whitespace-nowrap ${
                    moreOpen || isMoreRouteActive ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  Menu
                </span>
              )}
            </button>
          </div>
        </nav>
      </div>
    </>
  );
};
