/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Crown, Zap } from 'lucide-react';
import { getPlanLabel } from '../lib/qbankCatalog';

export type NormalizedBadgeTier = 'pro' | 'king' | 'basic' | 'free' | 'paid';

export function normalizeBadgeTier(plan?: string | null): NormalizedBadgeTier {
  const key = (plan || '').trim().toLowerCase();
  if (key === 'king' || key === 'premium') return 'king';
  if (key === 'pro' || key === 'plus') return 'pro';
  if (key === 'basic') return 'basic';
  if (key === 'free') return 'free';
  return 'paid';
}

interface PlanTierBadgeProps {
  plan?: string | null;
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

export const PlanTierBadge: React.FC<PlanTierBadgeProps> = ({
  plan,
  label,
  size = 'sm',
  className = '',
}) => {
  const tier = normalizeBadgeTier(plan);
  const text = label ?? getPlanLabel(plan);

  const sizing =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] gap-1 leading-none'
      : 'px-2 py-0.5 text-[10.5px] gap-1 leading-tight';
  const iconSize = size === 'xs' ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0';

  if (tier === 'king') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-[#B45309]/65 dark:border-[#FDE68A]/55 bg-gradient-to-r from-[#F59E0B] via-[#FBBF24] to-[#EAB308] text-[#451A03] font-bold uppercase tracking-[0.04em] shadow-none whitespace-nowrap select-none ${sizing} ${className}`}
      >
        <Crown className={`${iconSize} fill-[#451A03]/20`} aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }

  if (tier === 'pro') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-[#1D4ED8]/45 dark:border-[#93C5FD]/45 bg-gradient-to-r from-[#2563EB] to-[#4F46E5] dark:from-[#3B82F6] dark:to-[#6366F1] text-white font-bold uppercase tracking-[0.04em] shadow-none whitespace-nowrap select-none ${sizing} ${className}`}
      >
        <Zap className={`${iconSize} fill-white/25`} aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }

  if (tier === 'free') {
    return (
      <span
        className={`inline-flex items-center rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold shadow-none whitespace-nowrap ${sizing} ${className}`}
      >
        <span>{text}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded-md border border-[#DCE0E8] dark:border-[#2B3445] bg-[#F3F4F6] dark:bg-[#1C2330] text-slate-700 dark:text-slate-300 font-semibold shadow-none whitespace-nowrap ${sizing} ${className}`}
    >
      <span>{text}</span>
    </span>
  );
};
