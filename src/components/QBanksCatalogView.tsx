/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CloudDownload,
  CreditCard,
  FolderOpen,
  GraduationCap,
  HardDrive,
  Layers,
  Lock,
  RefreshCw,
  Search,
  Stethoscope,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { AuthUser, UnifiedQBankItem } from '../types';
import {
  buildDisplayCatalogWithEditions,
  getPlanLabel,
  normalizeStepTrack,
  type StepTrackFilter,
} from '../lib/qbankCatalog';

export type QBankCatalogFilter = 'all' | 'free' | 'paid' | 'unlocked' | 'locked';

interface QBanksCatalogViewProps {
  items: UnifiedQBankItem[];
  loading: boolean;
  error: string | null;
  downloadingSlug: string | null;
  authUser: AuthUser | null;
  isDark?: boolean;
  onChangeStep?: (step: 'Step 1' | 'Step 2 CK' | 'Step 3') => void;
  onRefresh: () => Promise<void> | void;
  onActivateBank: (item: UnifiedQBankItem) => Promise<void> | void;
  onDownloadBank: (item: UnifiedQBankItem) => Promise<void> | void;
  onStartStudying: () => void;
  onUnlockBank: (item: UnifiedQBankItem) => void;
  onOwnerPublishEdition?: (item: UnifiedQBankItem) => void;
}

export const QBanksCatalogView: React.FC<QBanksCatalogViewProps> = ({
  items,
  loading,
  error,
  downloadingSlug,
  authUser,
  isDark,
  onChangeStep,
  onRefresh,
  onActivateBank,
  onDownloadBank,
  onStartStudying,
  onUnlockBank,
  onOwnerPublishEdition,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [accessFilter, setAccessFilter] = useState<QBankCatalogFilter>('all');
  const [stepFilter, setStepFilter] = useState<StepTrackFilter>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  const displayItems = useMemo(
    () => buildDisplayCatalogWithEditions(items, Boolean(authUser?.isOwner)),
    [items, authUser?.isOwner]
  );

  const filteredItems = useMemo(() => {
    const q = (appliedQuery || searchInput).trim().toLowerCase();
    return displayItems.filter((item) => {
      if (accessFilter === 'free' && !item.isFree) return false;
      if (accessFilter === 'paid' && !item.isPaid) return false;
      if (accessFilter === 'unlocked' && item.isLocked) return false;
      if (accessFilter === 'locked' && !item.isLocked) return false;
      if (stepFilter !== 'all' && normalizeStepTrack(item.step) !== stepFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.step.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.requiredPlan || '').toLowerCase().includes(q)
      );
    });
  }, [displayItems, appliedQuery, searchInput, accessFilter, stepFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
    inputRef.current?.focus();
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedQuery('');
    inputRef.current?.focus();
  };

  const handleSelectStepToggle = (nextStep: StepTrackFilter) => {
    setStepFilter(nextStep);
    if (nextStep !== 'all' && onChangeStep) {
      onChangeStep(nextStep);
    }
  };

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

  const renderPrimaryAction = (item: UnifiedQBankItem) => {
    const isDownloading = downloadingSlug === item.slug;

    if (item.isComingSoon) {
      if (authUser?.isOwner && onOwnerPublishEdition) {
        return (
          <button
            type="button"
            onClick={() => onOwnerPublishEdition(item)}
            className="flex-1 min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>Upload Package</span>
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={() => onUnlockBank(item)}
          className="flex-1 min-h-[40px] px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{authUser ? 'Unlock QBank' : 'Sign In to Unlock'}</span>
        </button>
      );
    }

    if (item.isActive || item.isLocalSaved) {
      return (
        <button
          type="button"
          onClick={() => {
            if (item.isActive) {
              onStartStudying();
            } else {
              void onActivateBank(item);
            }
          }}
          className={`flex-1 min-h-[40px] px-4 py-2 rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
            item.isActive
              ? 'bg-emerald-600 hover:bg-emerald-700'
              : 'bg-[#324991] hover:bg-[#273a75]'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
          <span>Open Questions</span>
        </button>
      );
    }

    if (!item.isLocked) {
      return (
        <button
          type="button"
          disabled={isDownloading}
          onClick={() => void onDownloadBank(item)}
          className="flex-1 min-h-[40px] px-4 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
        >
          <CloudDownload className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isDownloading
              ? 'Loading...'
              : item.isFree
              ? 'Load Free QBank'
              : 'Download & Study'}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => onUnlockBank(item)}
        className="flex-1 min-h-[40px] px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
      >
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>{authUser ? 'Unlock QBank' : 'Sign In to Unlock'}</span>
      </button>
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Top Search & Step / Access Controls */}
      <section
        className={`rounded-xl border p-5 sm:p-6 space-y-4 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
            USMLE Question Banks
          </h2>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            aria-label="Refresh question banks"
            title="Refresh question banks"
            className="shrink-0 min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Joined Search Bar + Attached Button (~85% input / ~15% button ratio) */}
        <form onSubmit={handleSearchSubmit} className="flex flex-row items-stretch w-full">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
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

        {/* STEP 1 / STEP 2 / STEP 3 Toggle Buttons + Access Filter Tabs */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {stepTabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectStepToggle(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stepFilter === tab.id
                      ? 'bg-[#324991] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                { id: 'all', label: 'All', icon: Layers },
                { id: 'free', label: 'Free', icon: CheckCircle2 },
                { id: 'paid', label: 'Paid', icon: CreditCard },
                { id: 'unlocked', label: 'Unlocked', icon: Unlock },
                { id: 'locked', label: 'Locked', icon: Lock },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAccessFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    accessFilter === tab.id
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
      </section>

      {error && (
        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* QBanks Grid */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div
          className={`rounded-xl border p-10 text-center space-y-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="font-display text-base font-bold text-slate-900 dark:text-white">
            No matching question banks found
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Try clearing your search or switching Steps to view all free, paid, and locked QBanks.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setAppliedQuery('');
              setAccessFilter('all');
              setStepFilter('all');
            }}
            className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
            <article
              key={item.slug}
              className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                item.isActive
                  ? isDark
                    ? 'bg-slate-900 border-blue-500/70'
                    : 'bg-white border-[#324991]'
                  : isDark
                  ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="space-y-3">
                {/* Explicit Free / Paid / Locked Tag Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.isFree ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold whitespace-nowrap">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>Free</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[11px] font-semibold whitespace-nowrap">
                        <CreditCard className="w-3 h-3 shrink-0" />
                        <span>Paid</span>
                        {item.requiredPlan && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{getPlanLabel(item.requiredPlan)}</span>
                          </>
                        )}
                      </span>
                    )}

                    {item.isLocked ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-semibold whitespace-nowrap">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Locked</span>
                      </span>
                    ) : (
                      !item.isFree &&
                      !item.isComingSoon && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-[#324991] dark:text-blue-300 text-[11px] font-semibold whitespace-nowrap">
                          <Unlock className="w-3 h-3 shrink-0" />
                          <span>Unlocked</span>
                        </span>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {item.isLocalSaved && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold whitespace-nowrap">
                        <HardDrive className="w-3 h-3 shrink-0" />
                        <span>Downloaded</span>
                      </span>
                    )}
                    {item.isActive && (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        Active
                      </span>
                    )}
                  </div>
                </div>

                {/* Title & Concise 1-Line Metadata */}
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {item.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-tabular">
                    <span>USMLE {item.step}</span>
                    {item.questionCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.questionCount.toLocaleString()} Qs</span>
                      </>
                    )}
                  </div>
                </div>

                {item.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-1">
                    {item.description}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {renderPrimaryAction(item)}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
