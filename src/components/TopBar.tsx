/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Sun, Moon, Menu, ArrowLeft, LogIn, Palette } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  currentTab: string;
  totalQuestions: number;
  unusedCount?: number;
  incorrectCount?: number;
  markedCount?: number;
  onQuickStart?: () => void;
  onToggleTheme: () => void;
  isDark?: boolean;
  onOpenMobileMenu?: () => void;
  onOpenAuth?: () => void;
  onBack?: () => void;
  backLabel?: string;
  titleOverride?: string;
  onOpenDrillsTheme?: () => void;
  onOpenFlashcardsMenu?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentTab,
  totalQuestions,
  unusedCount,
  incorrectCount,
  markedCount,
  onToggleTheme,
  isDark,
  onOpenMobileMenu,
  onOpenAuth,
  onBack,
  backLabel,
  titleOverride,
  onOpenDrillsTheme,
  onOpenFlashcardsMenu,
}) => {
  const getTabTitle = () => {
    if (titleOverride) return titleOverride;
    switch (currentTab) {
      case 'create':
        return 'New Test';
      case 'history':
        return 'Previous Tests';
      case 'pending-tests':
        return 'Pending Tests';
      case 'performance':
      case 'performance-overall':
        return 'Overall Performance';
      case 'performance-reports':
        return 'Performance Reports';
      case 'performance-graphs':
        return 'Performance Graphs';
      case 'flashcards':
      case 'flashcards-my-decks':
      case 'flashcards-ready-decks':
        return 'Flashcards';
      case 'notebook':
      case 'notes':
        return 'My Notebook';
      case 'qbanks':
        return 'Question Banks';
      case 'qbank-vault':
        return 'QBank Library Sync';
      case 'planner':
        return 'Study Planner';
      case 'library':
        return 'Medical Library';
      case 'dashboard':
        return 'StepFlow';
      case 'generator':
        return 'QBank Item Generator';
      case 'billing':
        return 'Plans & Subscription';
      case 'activate':
        return 'Activate Serial Number';
      case 'owner-tools':
        return 'Owner Tools';
      case 'generate-serials':
        return 'Generate Serials';
      case 'staff':
        return 'Payment Verification';
      case 'legal':
        return 'Legal & Support';
      case 'preferences':
        return 'Settings';
      case 'lectures':
        return 'Video Lectures';
      case 'books-notes':
        return 'Books & Notes';
      case 'nuggets':
        return 'High-Yield Nuggets';
      case 'drills':
        return 'Drills';
      case 'menu':
        return 'Menu';
      default:
        return 'New Test';
    }
  };

  return (
    <header className="min-h-13 bg-[#324991] dark:bg-[#223266] text-white border-b border-[#273a75] dark:border-[#2e4282] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 select-none font-arial-greek sticky top-0 z-30 shadow-none transition-colors">
      {/* Left: Back Button (focused flows) or Mobile Menu Trigger & Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onBack ? (
          <>
            <button
              type="button"
              onClick={onBack}
              aria-label={backLabel ? `Back to ${backLabel}` : 'Go back'}
              title={backLabel ? `Back to ${backLabel}` : 'Go back'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 -ml-1 rounded-sm bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors shrink-0 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {backLabel ? `Back to ${backLabel}` : 'Back'}
              </span>
              <span className="sm:hidden">Back</span>
            </button>
            <span aria-hidden="true" className="h-4 w-px bg-white/25 shrink-0" />
          </>
        ) : (
          onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-1 rounded-sm hover:bg-white/15 text-white shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          )
        )}
        <h1 className="text-[15px] sm:text-base font-semibold text-white tracking-wide truncate">
          {getTabTitle()}
        </h1>
      </div>

      {/* Right: Clean Unboxed Metric Summary & Quick Actions */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="hidden lg:flex items-center gap-2.5 text-xs text-white/85 border-r pr-3.5 border-white/20 font-mono-tabular">
          <span>
            All <strong className="text-white font-semibold">[{totalQuestions}]</strong>
          </span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span>
            Unused{' '}
            <strong className="text-white font-semibold">
              [{unusedCount ?? totalQuestions}]
            </strong>
          </span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span>
            Incorrect <strong className="text-white font-semibold">[{incorrectCount ?? 0}]</strong>
          </span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span>
            Marked <strong className="text-white font-semibold">[{markedCount ?? 0}]</strong>
          </span>
        </div>

        <PWAInstallButton compact />

        {onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-2.5 sm:px-3 py-1.5 rounded-sm bg-white text-[#324991] hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Sign In</span>
          </button>
        )}

        {onOpenDrillsTheme && (
          <button
            type="button"
            onClick={onOpenDrillsTheme}
            aria-label="Themes and typography"
            title="Theme & Font"
            className="p-2 rounded-sm text-white/85 hover:text-white hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          >
            <Palette className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="p-2 rounded-sm text-white/85 hover:text-white hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
        </button>

        {onOpenFlashcardsMenu && (
          <button
            type="button"
            onClick={onOpenFlashcardsMenu}
            aria-label="Flashcards settings menu"
            title="Study Settings & Tools"
            className="p-2 rounded-sm text-white/85 hover:text-white hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          >
            <Menu className="w-4.5 h-4.5" />
          </button>
        )}
      </div>
    </header>
  );
};
