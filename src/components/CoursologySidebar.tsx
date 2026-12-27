/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Home,
  Calendar,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Edit,
  ClipboardList,
  BarChart2,
  Gauge,
  PieChart,
  TrendingUp,
  Search,
  FileEdit,
  Zap,
  Layers,
  Archive,
  BookMarked,
  HelpCircle,
  Settings,
  RotateCcw,
  Database,
  CreditCard,
  Scale,
  KeyRound,
  ClipboardCheck,
  ShieldCheck,
  Power,
} from 'lucide-react';
import { AuthUser } from '../types';

interface CoursologySidebarProps {
  currentView: string;
  onSelectView: (view: string) => void;
  selectedStep: 'Step 1' | 'Step 2 CK' | 'Step 3';
  onChangeStep: (step: 'Step 1' | 'Step 2 CK' | 'Step 3') => void;
  onClose?: () => void;
  onResetQBank?: () => void;
  authUser?: AuthUser | null;
  onOpenAuth?: () => void;
  isDark?: boolean;
}

export const CoursologySidebar: React.FC<CoursologySidebarProps> = ({
  currentView,
  onSelectView,
  selectedStep,
  onChangeStep,
  onClose,
  onResetQBank,
  authUser,
  onOpenAuth,
}) => {
  const [qbankGroupOpen, setQbankGroupOpen] = useState(true);
  const [performanceOpen, setPerformanceOpen] = useState(true);
  const [toolsGroupOpen, setToolsGroupOpen] = useState(true);
  const [flashcardsOpen, setFlashcardsOpen] = useState(false);
  const [helpGroupOpen, setHelpGroupOpen] = useState(true);
  const [accountGroupOpen, setAccountGroupOpen] = useState(true);
  const [ownerGroupOpen, setOwnerGroupOpen] = useState(true);

  const statusLine = authUser?.isOwner
    ? 'OWNER ACCESS · ALL QBANKS'
    : authUser?.isStaff
    ? 'STAFF CONSOLE ACTIVE'
    : authUser?.expiresAt
    ? `${authUser.subscription?.isActive ? 'EXPIRES ' : 'EXPIRED '}${new Date(
        authUser.expiresAt
      ).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}`
    : authUser
    ? `${authUser.subscription?.planName || 'FREE'} PLAN`
    : 'OFFLINE LOCAL QBank';

  const navItemClass = (active: boolean) =>
    `w-full flex items-center gap-3 px-4 py-3 text-[15px] leading-snug transition-colors cursor-pointer text-left ${
      active
        ? 'bg-white/18 text-white font-semibold border-l-[3px] border-white'
        : 'text-white/90 hover:bg-white/10 font-normal border-l-[3px] border-transparent'
    }`;

  const subNavItemClass = (active: boolean) =>
    `w-full flex items-center gap-3 pl-10 pr-4 py-2.5 text-[14px] leading-snug transition-colors cursor-pointer text-left ${
      active
        ? 'bg-white/15 text-white font-semibold'
        : 'text-white/85 hover:bg-white/10 font-normal'
    }`;

  const selectAndClose = (view: string) => {
    onSelectView(view);
    if (onClose) onClose();
  };

  return (
    <aside className="w-68 sm:w-72 h-full flex flex-col justify-between bg-[#324991] dark:bg-[#223266] border-r border-[#273a75] dark:border-[#2e4282] text-white font-arial-greek select-none shadow-2xl overflow-y-auto scrollbar-none z-50">
      {/* 1. UWORLD-STYLE TOP BRAND SWIRL & ACTIVE TRACK */}
      <div className="px-4 pt-5 pb-4 border-b border-white/15 bg-[#324991] dark:bg-[#223266]">
        <div className="flex items-start justify-between">
          <div className="w-8 shrink-0" />

          {/* Centered UWorld Swirl Emblem + Step Title */}
          <div className="flex-1 flex flex-col items-center text-center">
            <svg
              className="w-16 h-16 text-white drop-shadow-xs"
              viewBox="0 0 80 80"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <circle cx="40" cy="40" r="34" fill="white" />
              <path
                d="M17 44C23 26 42 15 62 24C50 22 36 28 29 42C24 52 27 62 34 67C21 64 13 54 17 44Z"
                className="fill-[#324991] dark:fill-[#223266]"
              />
              <path
                d="M27 49C31 35 45 27 62 32C51 32 40 37 35 47C32 54 35 62 41 67C32 65 25 58 27 49Z"
                className="fill-[#324991] dark:fill-[#223266]"
                opacity="0.92"
              />
              <path
                d="M38 52C41 42 50 37 63 40C54 41 46 45 43 52C41 57 44 62 49 66C42 64 36 59 38 52Z"
                className="fill-[#324991] dark:fill-[#223266]"
                opacity="0.85"
              />
            </svg>

            <div className="mt-2.5 text-[18px] font-bold tracking-wide text-white leading-tight">
              StepFlow
            </div>

            <div className="mt-1.5 text-[10px] uppercase tracking-wider text-white/75 font-medium">
              {statusLine}
            </div>

            {/* Subtle Step Track Switcher */}
            <div className="mt-2.5 inline-flex items-center border border-white/25 rounded-sm overflow-hidden text-[11.5px] font-semibold">
              {(['Step 1', 'Step 2 CK', 'Step 3'] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => onChangeStep(step)}
                  className={`px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    selectedStep === step
                      ? 'bg-white text-[#324991] dark:text-[#223266]'
                      : 'text-white/85 hover:bg-white/15'
                  }`}
                >
                  {step === 'Step 2 CK' ? 'Step 2' : step}
                </button>
              ))}
            </div>
          </div>

          {/* Top-right account/power or mobile close trigger */}
          <div className="w-8 flex justify-end shrink-0">
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-white/90 hover:bg-white/15 rounded transition-colors cursor-pointer md:hidden"
                title="Close Menu"
                aria-label="Close navigation menu"
              >
                <Power className="w-4 h-4" />
              </button>
            ) : (
              onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="p-1.5 text-white/90 hover:bg-white/15 rounded transition-colors cursor-pointer"
                  title={authUser ? 'Account Settings' : 'Sign In'}
                  aria-label={authUser ? 'Account Settings' : 'Sign In'}
                >
                  <Power className="w-4 h-4" />
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* 2. UWORLD SECTIONED NAVIGATION */}
      <nav className="flex-1 py-2 overflow-y-auto scrollbar-none divide-y divide-white/10">
        {/* QBANK SECTION */}
        <div className="py-1">
          <button
            type="button"
            onClick={() => setQbankGroupOpen(!qbankGroupOpen)}
            className="w-full flex items-center justify-between px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
          >
            <span>QBANK</span>
            {qbankGroupOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {qbankGroupOpen && (
            <div className="pb-1">
              <button
                type="button"
                onClick={() => selectAndClose('dashboard')}
                className={navItemClass(currentView === 'dashboard')}
              >
                <Home className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Dashboard</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('create')}
                className={navItemClass(currentView === 'create')}
              >
                <Edit className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Create Test</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('history')}
                className={navItemClass(
                  currentView === 'history' || currentView === 'pending-tests'
                )}
              >
                <ClipboardList className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Previous Tests</span>
              </button>

              {/* Performance expandable submenu */}
              <div>
                <button
                  type="button"
                  onClick={() => setPerformanceOpen(!performanceOpen)}
                  className="w-full flex items-center justify-between px-4 py-3 text-[15px] text-white/90 hover:bg-white/10 border-l-[3px] border-transparent cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <BarChart2 className="w-4 h-4 shrink-0 stroke-[1.8]" />
                    <span>Performance</span>
                  </div>
                  {performanceOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-white/80" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-white/80" />
                  )}
                </button>

                {performanceOpen && (
                  <div className="bg-black/10 py-0.5">
                    <button
                      type="button"
                      onClick={() => selectAndClose('performance-overall')}
                      className={subNavItemClass(
                        currentView === 'performance-overall' ||
                          currentView === 'performance'
                      )}
                    >
                      <Gauge className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" />
                      <span>Overall</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => selectAndClose('performance-reports')}
                      className={subNavItemClass(
                        currentView === 'performance-reports'
                      )}
                    >
                      <PieChart className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" />
                      <span>Reports</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => selectAndClose('performance-graphs')}
                      className={subNavItemClass(
                        currentView === 'performance-graphs'
                      )}
                    >
                      <TrendingUp className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" />
                      <span>Graphs</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* OWNER TOOLS SECTION (Owner Only) */}
        {authUser?.isOwner && (
          <div className="py-1">
            <button
              type="button"
              onClick={() => setOwnerGroupOpen(!ownerGroupOpen)}
              className="w-full flex items-center justify-between px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-amber-200/90 hover:text-white cursor-pointer"
            >
              <span>OWNER TOOLS</span>
              {ownerGroupOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            {ownerGroupOpen && (
              <div className="pb-1">
                <button
                  type="button"
                  onClick={() => selectAndClose('owner-tools')}
                  className={navItemClass(currentView === 'owner-tools')}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 stroke-[1.8]" />
                  <span>Owner Tools</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectAndClose('generate-serials')}
                  className={navItemClass(currentView === 'generate-serials')}
                >
                  <KeyRound className="w-4 h-4 shrink-0 stroke-[1.8]" />
                  <span>Generate Serials</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectAndClose('qbank-vault')}
                  className={navItemClass(currentView === 'qbank-vault')}
                >
                  <Database className="w-4 h-4 shrink-0 stroke-[1.8]" />
                  <span>QBank Sync</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* TOOLS SECTION */}
        <div className="py-1">
          <button
            type="button"
            onClick={() => setToolsGroupOpen(!toolsGroupOpen)}
            className="w-full flex items-center justify-between px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
          >
            <span>TOOLS</span>
            {toolsGroupOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {toolsGroupOpen && (
            <div className="pb-1">
              <button
                type="button"
                onClick={() => selectAndClose('qbanks')}
                className={navItemClass(currentView === 'qbanks')}
              >
                <Database className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>QBanks</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('search')}
                className={navItemClass(currentView === 'search')}
              >
                <Search className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Search</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('planner')}
                className={navItemClass(currentView === 'planner')}
              >
                <Calendar className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Study Planner</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('library')}
                className={navItemClass(currentView === 'library')}
              >
                <BookOpen className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Medical Library</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('notes')}
                className={navItemClass(
                  currentView === 'notes' || currentView === 'notebook'
                )}
              >
                <FileEdit className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>My Notebook</span>
              </button>

              <div>
                <button
                  type="button"
                  onClick={() => setFlashcardsOpen(!flashcardsOpen)}
                  className="w-full flex items-center justify-between px-4 py-3 text-[15px] text-white/90 hover:bg-white/10 border-l-[3px] border-transparent cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <Zap className="w-4 h-4 shrink-0 stroke-[1.8]" />
                    <span>Flashcards</span>
                  </div>
                  {flashcardsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-white/80" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-white/80" />
                  )}
                </button>

                {flashcardsOpen && (
                  <div className="bg-black/10 py-0.5">
                    <button
                      type="button"
                      onClick={() => selectAndClose('flashcards-my-decks')}
                      className={subNavItemClass(
                        currentView === 'flashcards-my-decks' ||
                          currentView === 'flashcards'
                      )}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" />
                      <span>My Decks</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAndClose('flashcards-ready-decks')}
                      className={subNavItemClass(
                        currentView === 'flashcards-ready-decks'
                      )}
                    >
                      <Archive className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" />
                      <span>Ready Decks</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* HELP & SUPPORT SECTION */}
        <div className="py-1">
          <button
            type="button"
            onClick={() => setHelpGroupOpen(!helpGroupOpen)}
            className="w-full flex items-center justify-between px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
          >
            <span>HELP &amp; SUPPORT</span>
            {helpGroupOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {helpGroupOpen && (
            <div className="pb-1">
              <button
                type="button"
                onClick={() => selectAndClose('help')}
                className={navItemClass(currentView === 'help')}
              >
                <HelpCircle className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Help</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('preferences')}
                className={navItemClass(currentView === 'preferences')}
              >
                <Settings className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => selectAndClose('legal')}
                className={navItemClass(currentView === 'legal')}
              >
                <Scale className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Legal &amp; Support</span>
              </button>
            </div>
          )}
        </div>

        {/* SUBSCRIPTION & ACCOUNT SECTION */}
        <div className="py-1">
          <button
            type="button"
            onClick={() => setAccountGroupOpen(!accountGroupOpen)}
            className="w-full flex items-center justify-between px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
          >
            <span>SUBSCRIPTION</span>
            {accountGroupOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {accountGroupOpen && (
            <div className="pb-1">
              <button
                type="button"
                onClick={() => selectAndClose('billing')}
                className={navItemClass(currentView === 'billing')}
              >
                <CreditCard className="w-4 h-4 shrink-0 stroke-[1.8]" />
                <span>Plans &amp; Billing</span>
              </button>

              {!(
                authUser?.isOwner ||
                (authUser?.subscription?.isActive &&
                  (() => {
                    const key = String(
                      authUser.subscription.planTier || authUser.subscription.planName || ''
                    )
                      .trim()
                      .toLowerCase();
                    return (
                      key === 'pro' ||
                      key === 'king' ||
                      key === 'plus' ||
                      key === 'premium' ||
                      key.includes('pro') ||
                      key.includes('king')
                    );
                  })())
              ) && (
                <button
                  type="button"
                  onClick={() => selectAndClose('activate')}
                  className={navItemClass(currentView === 'activate')}
                >
                  <KeyRound className="w-4 h-4 shrink-0 stroke-[1.8]" />
                  <span>Activate Serial</span>
                </button>
              )}

              {(authUser?.isStaff || authUser?.isOwner) && (
                <button
                  type="button"
                  onClick={() => selectAndClose('staff')}
                  className={navItemClass(currentView === 'staff')}
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0 stroke-[1.8]" />
                  <span>Payment Verification</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* RESET QBANK ACTION */}
        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              if (onResetQBank) onResetQBank();
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-white/12 hover:bg-white/20 border border-white/25 text-white font-semibold text-sm rounded-sm transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset QBank</span>
          </button>
        </div>
      </nav>

      {/* 3. BOTTOM USER ACCOUNT STRIP */}
      <button
        type="button"
        onClick={() => {
          if (onOpenAuth) onOpenAuth();
        }}
        className="w-full bg-[#273a75] hover:bg-[#1f2f61] dark:bg-[#1a2750] dark:hover:bg-[#141e3e] px-4 py-3.5 text-left border-t border-white/15 cursor-pointer transition-colors flex items-center gap-2.5"
      >
        <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center text-sm font-bold shrink-0">
          {(authUser?.name?.[0] || authUser?.email?.[0] || 'G').toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white truncate">
            {authUser ? authUser.name || authUser.email : 'Guest Student'}
          </div>
          <div className="text-xs text-white/75 truncate">
            {authUser ? authUser.email : 'Sign in to sync progress'}
          </div>
        </div>
        <BookMarked className="w-4 h-4 text-white/60 shrink-0" />
      </button>
    </aside>
  );
};
