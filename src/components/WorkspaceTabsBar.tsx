/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  BarChart2,
  ClipboardList,
  CreditCard,
  Database,
  Edit3,
  Home,
  KeyRound,
  LogIn,
} from 'lucide-react';
import type { AuthUser } from '../types';

export type WorkspaceTabTarget =
  | 'dashboard'
  | 'qbanks'
  | 'create'
  | 'history'
  | 'performance-overall'
  | 'billing'
  | 'activate';

interface WorkspaceTabsBarProps {
  currentTab: string;
  authUser: AuthUser | null;
  pendingCount?: number;
  isDark?: boolean;
  onSelectTab: (tab: WorkspaceTabTarget) => void;
  onOpenAuth: () => void;
}

export const WorkspaceTabsBar: React.FC<WorkspaceTabsBarProps> = ({
  currentTab,
  authUser,
  pendingCount = 0,
  onSelectTab,
  onOpenAuth,
}) => {
  const isPerformanceTab =
    currentTab === 'performance' ||
    currentTab === 'performance-overall' ||
    currentTab === 'performance-reports' ||
    currentTab === 'performance-graphs';

  const isHistoryTab = currentTab === 'history' || currentTab === 'pending-tests';

  const planKey = String(
    authUser?.subscription?.planTier || authUser?.subscription?.planName || ''
  )
    .trim()
    .toLowerCase();
  const hideActivateTab = Boolean(
    authUser?.isOwner ||
      (authUser?.subscription?.isActive &&
        (planKey === 'pro' ||
          planKey === 'king' ||
          planKey === 'plus' ||
          planKey === 'premium' ||
          planKey.includes('pro') ||
          planKey.includes('king')))
  );

  const tabs: Array<{
    id: WorkspaceTabTarget;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'Overview',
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
      label: 'Previous Tests',
      icon: ClipboardList,
      active: isHistoryTab,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    {
      id: 'performance-overall',
      label: 'Performance',
      icon: BarChart2,
      active: isPerformanceTab,
    },
    {
      id: 'billing',
      label: 'Plans',
      icon: CreditCard,
      active: currentTab === 'billing' || (hideActivateTab && currentTab === 'activate'),
    },
    ...(!hideActivateTab
      ? [
          {
            id: 'activate' as WorkspaceTabTarget,
            label: 'Activate',
            icon: KeyRound,
            active: currentTab === 'activate',
          },
        ]
      : []),
  ];

  return (
    <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-t-sm px-2 sm:px-4">
      <nav
        aria-label="Workspace tabs"
        className="flex items-center gap-1 overflow-x-auto scrollbar-none"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={tab.active ? 'page' : undefined}
              className={`min-h-[42px] px-3 sm:px-3.5 py-2 text-xs font-medium flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab.active
                  ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && (
                <span className="ml-0.5 text-[11px] font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                  [{tab.badge}]
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {!authUser && (
        <button
          type="button"
          onClick={onOpenAuth}
          className="w-full sm:w-auto my-1.5 sm:my-0 min-h-[34px] px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5 shrink-0" />
          <span>Sign In</span>
        </button>
      )}
    </div>
  );
};
