/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';

export interface RouteBreadcrumb {
  label: string;
  tab?: string;
}

export interface RouteMeta {
  label: string;
  parentTab: string;
  breadcrumbs: RouteBreadcrumb[];
}

export const ROUTE_META_MAP: Record<string, RouteMeta> = {
  dashboard: {
    label: 'Overview',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview' }],
  },
  qbanks: {
    label: 'Question Banks',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Question Banks' }],
  },
  create: {
    label: 'New Test',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'New Test' }],
  },
  history: {
    label: 'Previous Tests',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Previous Tests' }],
  },
  'pending-tests': {
    label: 'Pending Tests',
    parentTab: 'history',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Previous Tests', tab: 'history' },
      { label: 'Pending Tests' },
    ],
  },
  performance: {
    label: 'Overall Performance',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Performance' }],
  },
  'performance-overall': {
    label: 'Overall Performance',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Performance' }],
  },
  'performance-reports': {
    label: 'Performance Reports',
    parentTab: 'performance-overall',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Performance', tab: 'performance-overall' },
      { label: 'Reports' },
    ],
  },
  'performance-graphs': {
    label: 'Performance Graphs',
    parentTab: 'performance-overall',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Performance', tab: 'performance-overall' },
      { label: 'Graphs' },
    ],
  },
  flashcards: {
    label: 'Flashcards',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Flashcards' },
    ],
  },
  'flashcards-my-decks': {
    label: 'My Decks',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Flashcards', tab: 'flashcards' },
      { label: 'My Decks' },
    ],
  },
  'flashcards-ready-decks': {
    label: 'Ready Decks',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Flashcards', tab: 'flashcards' },
      { label: 'Ready Decks' },
    ],
  },
  notebook: {
    label: 'My Notebook',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'My Notebook' }],
  },
  notes: {
    label: 'Notes',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Notes' }],
  },
  planner: {
    label: 'Study Planner',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Study Planner' }],
  },
  library: {
    label: 'Medical Library',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Medical Library' }],
  },
  generator: {
    label: 'Item Generator',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Item Generator' }],
  },
  billing: {
    label: 'Plans & Subscription',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Plans & Subscription' }],
  },
  activate: {
    label: 'Activate Serial',
    parentTab: 'billing',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Plans & Subscription', tab: 'billing' },
      { label: 'Activate Serial' },
    ],
  },
  'owner-tools': {
    label: 'Owner Tools',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Owner Tools' }],
  },
  'qbank-vault': {
    label: 'QBank Sync',
    parentTab: 'owner-tools',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Owner Tools', tab: 'owner-tools' },
      { label: 'QBank Sync' },
    ],
  },
  'generate-serials': {
    label: 'Generate Serials',
    parentTab: 'owner-tools',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Owner Tools', tab: 'owner-tools' },
      { label: 'Generate Serials' },
    ],
  },
  staff: {
    label: 'Payment Verification',
    parentTab: 'owner-tools',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Owner Tools', tab: 'owner-tools' },
      { label: 'Payment Verification' },
    ],
  },
  legal: {
    label: 'Legal & Support',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Legal & Support' }],
  },
  preferences: {
    label: 'Settings',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Settings' }],
  },
  menu: {
    label: 'Menu',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Menu' }],
  },
  lectures: {
    label: 'Video Lectures',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Video Lectures' },
    ],
  },
  'books-notes': {
    label: 'Books & Notes',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Books & Notes' },
    ],
  },
  nuggets: {
    label: 'Nuggets',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'High-Yield Nuggets' },
    ],
  },
  drills: {
    label: 'Drills',
    parentTab: 'menu',
    breadcrumbs: [
      { label: 'Overview', tab: 'dashboard' },
      { label: 'Menu', tab: 'menu' },
      { label: 'Drills' },
    ],
  },
};

interface ContextualBackBarProps {
  currentTab: string;
  previousTab: string | null;
  onBack: () => void;
  onNavigate: (tab: string) => void;
}

/**
 * Combines a contextual Back button (linear history with safe parent fallback)
 * and hierarchical breadcrumbs (location awareness) per NN/g web navigation guidelines.
 * On narrow mobile viewports, collapses multi-level breadcrumbs into the single Back control.
 */
export const ContextualBackBar: React.FC<ContextualBackBarProps> = ({
  currentTab,
  previousTab,
  onBack,
  onNavigate,
}) => {
  if (currentTab === 'dashboard') return null;

  const meta = ROUTE_META_MAP[currentTab] || {
    label: 'Page',
    parentTab: 'dashboard',
    breadcrumbs: [{ label: 'Overview', tab: 'dashboard' }, { label: 'Page' }],
  };

  const backTargetTab =
    previousTab && previousTab !== currentTab ? previousTab : meta.parentTab || 'dashboard';
  const backLabel = ROUTE_META_MAP[backTargetTab]?.label || 'Overview';

  return (
    <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 px-1">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline underline-offset-2 cursor-pointer whitespace-nowrap min-h-[32px]"
      >
        <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
        <span>Back to {backLabel}</span>
      </button>

      {/* Structural breadcrumb trail (hidden on mobile to prevent wrapping clutter) */}
      <nav
        aria-label="Breadcrumb"
        className="hidden sm:flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 min-w-0"
      >
        {meta.breadcrumbs.map((crumb, idx) => {
          const isLast = idx === meta.breadcrumbs.length - 1;
          return (
            <React.Fragment key={`${crumb.label}-${idx}`}>
              {idx > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
              {isLast || !crumb.tab ? (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={
                    isLast
                      ? 'font-semibold text-slate-800 dark:text-slate-200 truncate'
                      : 'truncate'
                  }
                >
                  {crumb.label}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate(crumb.tab!)}
                  className="hover:text-[#324991] dark:hover:text-blue-400 hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  {crumb.label}
                </button>
              )}
            </React.Fragment>
          );
        })}
      </nav>
    </div>
  );
};
