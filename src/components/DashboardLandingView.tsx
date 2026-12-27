/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CloudDownload,
  CreditCard,
  Edit3,
  FolderOpen,
  GraduationCap,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Play,
  RotateCcw,
  Search,
  Stethoscope,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { AuthUser, TestSession, UnifiedQBankItem } from '../types';
import { authFetch } from '../lib/authClient';
import {
  buildDisplayCatalogWithEditions,
  normalizeStepTrack,
  type StepTrackFilter,
} from '../lib/qbankCatalog';
import { PlanTierBadge } from './PlanTierBadge';

interface DashboardLandingViewProps {
  authUser: AuthUser | null;
  selectedStep: 'Step 1' | 'Step 2 CK' | 'Step 3';
  activeQBankSlug: string | null;
  totalQuestions: number;
  catalogItems: UnifiedQBankItem[];
  lastTestSession: TestSession | null;
  latestPendingSession: TestSession | null;
  pendingSessionsCount: number;
  loadingCatalog: boolean;
  downloadingSlug: string | null;
  isDark?: boolean;
  onChangeStep: (step: 'Step 1' | 'Step 2 CK' | 'Step 3') => void;
  onOpenQBanksTab: () => void;
  onCreateTest: () => void;
  onOpenPendingTests: () => void;
  onResumeSession: (session: TestSession) => void;
  onReviewSession: (session: TestSession) => void;
  onActivateBank: (item: UnifiedQBankItem) => Promise<void> | void;
  onDownloadBank: (item: UnifiedQBankItem) => Promise<void> | void;
  onUnlockBank: (item: UnifiedQBankItem) => void;
  onOwnerPublishEdition?: (item: UnifiedQBankItem) => void;
  onOpenPlans?: () => void;
  onOpenAuth?: () => void;
  onSerialActivated?: (message?: string) => Promise<void> | void;
}

export const DashboardLandingView: React.FC<DashboardLandingViewProps> = ({
  authUser,
  selectedStep,
  activeQBankSlug,
  totalQuestions,
  catalogItems,
  lastTestSession,
  latestPendingSession,
  pendingSessionsCount,
  loadingCatalog,
  downloadingSlug,
  isDark,
  onChangeStep,
  onOpenQBanksTab,
  onCreateTest,
  onOpenPendingTests,
  onResumeSession,
  onReviewSession,
  onActivateBank,
  onDownloadBank,
  onUnlockBank,
  onOwnerPublishEdition,
  onOpenPlans,
  onOpenAuth,
  onSerialActivated,
}) => {
  const [stepFilter, setStepFilter] = useState<StepTrackFilter>('all');
  const [bankFilter, setBankFilter] = useState<'all' | 'free' | 'paid' | 'locked'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [serialCode, setSerialCode] = useState('');
  const [activatingSerial, setActivatingSerial] = useState(false);
  const [serialError, setSerialError] = useState<string | null>(null);

  const sub = authUser?.subscription;
  const subPlanKey = String(sub?.planTier || sub?.planName || '').trim().toLowerCase();
  const hasActivePaidPackage = Boolean(
    sub?.isActive &&
      (subPlanKey === 'pro' ||
        subPlanKey === 'king' ||
        subPlanKey === 'plus' ||
        subPlanKey === 'premium' ||
        subPlanKey.includes('pro') ||
        subPlanKey.includes('king'))
  );
  const showSerialActivationCard = !authUser?.isOwner && !hasActivePaidPackage;

  const handleActivateSerialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSerialError(null);
    const trimmed = serialCode.trim();
    if (!authUser) {
      onOpenAuth?.();
      return;
    }
    if (!trimmed) {
      setSerialError('Please enter your serial number.');
      return;
    }
    setActivatingSerial(true);
    try {
      const resp = await authFetch('/api/serials/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serialCode: trimmed }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setSerialError(data.error || 'Invalid or already-used serial number.');
        return;
      }
      setSerialCode('');
      await onSerialActivated?.(
        data.message || 'Subscription activated! Your unlocked QBanks are ready.'
      );
    } catch {
      setSerialError('Network error while activating serial number. Please try again.');
    } finally {
      setActivatingSerial(false);
    }
  };

  const displayItems = useMemo(
    () => buildDisplayCatalogWithEditions(catalogItems, Boolean(authUser?.isOwner)),
    [catalogItems, authUser?.isOwner]
  );

  const activeBankItem = useMemo(() => {
    if (!activeQBankSlug) return null;
    return (
      catalogItems.find(
        (b) => b.slug.toLowerCase() === activeQBankSlug.toLowerCase()
      ) || null
    );
  }, [activeQBankSlug, catalogItems]);

  const activeBankName =
    activeBankItem?.name || activeQBankSlug || `USMLE ${selectedStep} Sample Bank`;
  const welcomeName =
    authUser?.name?.trim().split(/\s+/)[0] ||
    (authUser?.email ? authUser.email.split('@')[0] : 'Doctor');

  const filteredCatalog = useMemo(() => {
    const q = (appliedQuery || searchInput).trim().toLowerCase();
    return displayItems.filter((item) => {
      if (stepFilter !== 'all' && normalizeStepTrack(item.step) !== stepFilter) {
        return false;
      }
      if (bankFilter === 'free' && !item.isFree) return false;
      if (bankFilter === 'paid' && !item.isPaid) return false;
      if (bankFilter === 'locked' && !item.isLocked) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.step.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.requiredPlan || '').toLowerCase().includes(q)
      );
    });
  }, [displayItems, stepFilter, bankFilter, appliedQuery, searchInput]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
    searchInputRef.current?.focus();
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedQuery('');
    searchInputRef.current?.focus();
  };

  const cardSurface = isDark
    ? 'bg-slate-900 border-slate-800'
    : 'bg-white border-slate-200';

  const stepTabs: Array<{
    id: StepTrackFilter;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'all', label: 'All Steps', icon: Layers },
    { id: 'Step 1', label: 'STEP 1', icon: BookOpen },
    { id: 'Step 2 CK', label: 'STEP 2', icon: Stethoscope },
    { id: 'Step 3', label: 'STEP 3', icon: GraduationCap },
  ];

  const filterTabs = [
    { id: 'all', label: 'All', icon: Layers },
    { id: 'free', label: 'Free', icon: CheckCircle2 },
    { id: 'paid', label: 'Paid', icon: CreditCard },
    { id: 'locked', label: 'Locked', icon: Lock },
  ] as const;

  const handleSelectStepToggle = (nextStep: StepTrackFilter) => {
    setStepFilter(nextStep);
    if (nextStep !== 'all') {
      onChangeStep(nextStep);
    }
  };

  const resumableTarget = latestPendingSession || lastTestSession;
  const isResumableIncomplete = Boolean(latestPendingSession);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Top Welcome Container — clean, simple & calm */}
      <section className="rounded-sm bg-[#324991] dark:bg-[#223266] text-white px-5 py-4 sm:px-6 sm:py-5 border border-[#273a75] dark:border-[#2e4282]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate">
              Welcome, {welcomeName}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/75">
              <span className="truncate">{activeBankName}</span>
              {pendingSessionsCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onOpenPendingTests}
                    className="text-white/90 hover:text-white underline underline-offset-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {pendingSessionsCount} pending {pendingSessionsCount === 1 ? 'test' : 'tests'}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Create Test + Previous Test Buttons */}
          <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onCreateTest}
              className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-sm bg-white text-[#324991] hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>Create Test</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!resumableTarget) {
                  onOpenPendingTests();
                  return;
                }
                if (resumableTarget.isFinished && !isResumableIncomplete) {
                  onReviewSession(resumableTarget);
                } else {
                  onResumeSession(resumableTarget);
                }
              }}
              title={
                latestPendingSession
                  ? `Resume ${latestPendingSession.title}`
                  : lastTestSession
                  ? `Review ${lastTestSession.title}`
                  : 'Open Previous Tests'
              }
              className={`w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-sm text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                resumableTarget
                  ? 'bg-[#0F7F5A] hover:bg-[#0C6B4B] dark:bg-[#128A62] dark:hover:bg-[#16A072] text-white'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
              }`}
            >
              {resumableTarget?.isFinished && !isResumableIncomplete ? (
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Previous Test</span>
            </button>
          </div>
        </div>
      </section>

      {/* Activate Your Serial Number — shown only on Basic (no active Pro/King plan) */}
      {showSerialActivationCard && (
        <section
          className={`rounded-sm border p-4 sm:px-5 sm:py-4 ${
            isDark
              ? 'bg-slate-900 border-amber-700/60'
              : 'bg-amber-50/60 border-amber-200'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
            <div className="space-y-0.5 min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Activate Your Serial Number</span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                You are on the free <strong>Basic</strong> plan. Enter a <strong>Pro</strong> or{' '}
                <strong>King</strong> serial code to unlock all QBanks immediately.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleActivateSerialSubmit(e)}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0"
            >
              <input
                type="text"
                value={serialCode}
                onChange={(e) => {
                  setSerialCode(e.target.value);
                  if (serialError) setSerialError(null);
                }}
                placeholder="Enter serial number"
                aria-label="Serial number"
                disabled={activatingSerial}
                className={`min-h-[38px] px-3 py-1.5 rounded-sm border text-xs font-mono tracking-wide sm:w-60 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400'
                    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                }`}
              />
              <button
                type="submit"
                disabled={activatingSerial}
                className="min-h-[38px] px-4 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {!authUser
                  ? 'Sign In & Activate'
                  : activatingSerial
                  ? 'Activating...'
                  : 'Activate'}
              </button>
              {onOpenPlans && (
                <button
                  type="button"
                  onClick={onOpenPlans}
                  className={`min-h-[38px] px-3 py-1.5 rounded-sm border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    isDark
                      ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  View Plans
                </button>
              )}
            </form>
          </div>

          {serialError && (
            <div className="mt-2.5 flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{serialError}</span>
            </div>
          )}
        </section>
      )}

      {/* STEP 1 / STEP 2 / STEP 3 Toggle + All Question Banks Selection List */}
      <section className={`rounded-sm border overflow-hidden ${cardSurface}`}>
        <div className="p-4 sm:px-5 space-y-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
              Select USMLE Step &amp; QBank
            </h3>

            <button
              type="button"
              onClick={onOpenQBanksTab}
              className="text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              View All
            </button>
          </div>

          {/* Joined Search Bar + Attached Button (~85% input / ~15% button ratio) */}
          <form onSubmit={handleSearchSubmit} className="flex flex-row items-stretch w-full">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim()) setAppliedQuery('');
                }}
                placeholder="Search UWorld, Amboss, PassMedicine, Step 1, Step 2..."
                aria-label="Search Question Banks"
                className={`w-full min-h-[44px] pl-10 pr-9 py-2.5 rounded-l-lg rounded-r-none border border-r-0 text-sm outline-none transition-colors ${
                  isDark
                    ? 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500 focus:border-blue-500'
                    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-500 focus:border-[#324991] focus:bg-white'
                }`}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search query"
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              aria-label="Search"
              className="shrink-0 w-12 sm:w-auto sm:min-w-[108px] min-h-[44px] px-3 sm:px-5 py-2.5 rounded-r-lg rounded-l-none bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Search</span>
            </button>
          </form>

          {/* Step Toggle Buttons (STEP 1, STEP 2, STEP 3) + Access Filter Tabs */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-sm bg-slate-100 dark:bg-slate-800">
              {stepTabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectStepToggle(tab.id)}
                    className={`px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      stepFilter === tab.id
                        ? 'bg-[#324991] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {filterTabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBankFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      bankFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {loadingCatalog && filteredCatalog.length === 0 ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800/50 animate-pulse"
              />
            ))}
          </div>
        ) : filteredCatalog.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            No question banks match this filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredCatalog.map((item) => {
              const isDownloading = downloadingSlug === item.slug;
              return (
                <div
                  key={item.slug}
                  className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    item.isActive
                      ? isDark
                        ? 'bg-blue-950/20'
                        : 'bg-blue-50/40'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                  }`}
                >
                  {/* Title & Step */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </span>
                      {item.isActive && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
                      USMLE {item.step}
                      {item.questionCount > 0
                        ? ` · ${item.questionCount.toLocaleString()} Qs`
                        : item.isComingSoon
                        ? ' · Edition Track'
                        : ''}
                    </div>
                  </div>

                  {/* Unboxed Metadata + Equal-Width Primary Action */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0 w-full sm:w-auto">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                      {item.isFree ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Free
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Paid
                          </span>
                          {item.requiredPlan && (
                            <PlanTierBadge plan={item.requiredPlan} size="xs" />
                          )}
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      {item.isLocked ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Locked</span>
                        </span>
                      ) : !item.isFree && !item.isComingSoon ? (
                        <span className="inline-flex items-center gap-1 text-[#324991] dark:text-blue-400 font-medium">
                          <Unlock className="w-3 h-3 shrink-0" />
                          <span>Unlocked</span>
                        </span>
                      ) : null}
                      {item.isLocalSaved && (
                        <>
                          {(!item.isFree || item.isLocked) && <span aria-hidden="true">·</span>}
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <HardDrive className="w-3 h-3 shrink-0" />
                            <span>Saved Offline</span>
                          </span>
                        </>
                      )}
                    </div>

                    {item.isComingSoon ? (
                      authUser?.isOwner && onOwnerPublishEdition ? (
                        <button
                          type="button"
                          onClick={() => onOwnerPublishEdition(item)}
                          className="shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span>Upload</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onUnlockBank(item)}
                          className="shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Unlock</span>
                        </button>
                      )
                    ) : item.isLocalSaved ? (
                      <button
                        type="button"
                        onClick={() => void onActivateBank(item)}
                        className={`shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          item.isActive
                            ? 'bg-[#0F7F5A] hover:bg-[#0C6B4B] dark:bg-[#128A62] dark:hover:bg-[#16A072]'
                            : 'bg-[#324991] hover:bg-[#273a75]'
                        }`}
                      >
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Open</span>
                      </button>
                    ) : item.isActive ? (
                      <button
                        type="button"
                        onClick={onCreateTest}
                        className="shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm bg-[#0F7F5A] hover:bg-[#0C6B4B] dark:bg-[#128A62] dark:hover:bg-[#16A072] text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Open</span>
                      </button>
                    ) : !item.isLocked ? (
                      <button
                        type="button"
                        disabled={isDownloading}
                        onClick={() => void onDownloadBank(item)}
                        className="shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <CloudDownload className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isDownloading
                            ? 'Loading...'
                            : item.isFree
                            ? 'Load Free'
                            : 'Download'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUnlockBank(item)}
                        className="shrink-0 w-[120px] min-w-[120px] min-h-[36px] px-3 py-1.5 rounded-sm bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Unlock</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
