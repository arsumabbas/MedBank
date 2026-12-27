/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  AlertCircle,
  Clock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Bell,
  FileText,
} from 'lucide-react';
import type {
  AuthUser,
  PaymentConfigResponse,
  PaymentPlanInfo,
  PaymentTransactionItem,
} from '../types';
import { authFetch } from '../lib/authClient';

interface PricingBillingViewProps {
  authUser: AuthUser | null;
  onOpenAuth: () => void;
  onRefreshSession?: () => Promise<void> | void;
  onOpenLegal?: (tab?: string) => void;
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

function formatPriceLabel(plan: PaymentPlanInfo): string {
  if (plan.tier === 'free') return 'Free';
  const activeCents =
    plan.promotionalPriceCents !== null && plan.promotionalPriceCents !== undefined
      ? plan.promotionalPriceCents
      : plan.priceCents;
  if (activeCents === null || activeCents === undefined || !plan.isActive) {
    return 'Pending Launch Pricing';
  }
  const amount = activeCents / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: (plan.currency || 'USD').toUpperCase(),
      maximumFractionDigits: plan.currency?.toUpperCase() === 'PKR' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${plan.currency || 'USD'} ${amount.toFixed(2)}`;
  }
}

export const PricingBillingView: React.FC<PricingBillingViewProps> = ({
  authUser,
  onOpenAuth,
  onRefreshSession,
  onOpenLegal,
  onNotify,
  isDark,
}) => {
  const [config, setConfig] = useState<PaymentConfigResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [checkoutLoadingTier, setCheckoutLoadingTier] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'info' | 'warn' | 'ok' | 'err';
    text: string;
  } | null>(null);

  const [transactions, setTransactions] = useState<PaymentTransactionItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [renewalState, setRenewalState] = useState<{
    planName: string;
    status: string;
    startsAt: string | null;
    expiresAt: string | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: string | null;
    autoRenew: boolean;
    emailUnsubscribed: boolean;
    emailPreferences: { reminders: boolean; billing: boolean; security: boolean };
  } | null>(null);
  const [cancelingSub, setCancelingSub] = useState(false);
  const [savingEmailPref, setSavingEmailPref] = useState(false);

  const loadPricing = async () => {
    setLoadingConfig(true);
    try {
      const resp = await fetch('/api/pricing');
      if (resp.ok) {
        const data = (await resp.json()) as PaymentConfigResponse;
        setConfig(data);
      }
    } catch {
      // keep silent offline
    } finally {
      setLoadingConfig(false);
    }
  };

  const loadHistory = async () => {
    if (!authUser) {
      setTransactions([]);
      setRenewalState(null);
      return;
    }
    setLoadingHistory(true);
    try {
      const resp = await authFetch('/api/payments/history');
      if (resp.ok) {
        const data = (await resp.json()) as {
          transactions?: PaymentTransactionItem[];
          renewalState?: typeof renewalState;
        };
        setTransactions(data.transactions || []);
        setRenewalState(data.renewalState || null);
      }
    } catch {
      // ignore offline
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadPricing();
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [authUser?.id]);

  // Handle checkout redirect callback (?checkout=success&tx=...) strictly via server check
  useEffect(() => {
    if (typeof window === 'undefined' || !authUser) return;
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const txOrSession = params.get('tx') || params.get('session_id');
    if (!checkoutParam) return;

    if (checkoutParam === 'canceled') {
      setStatusBanner({
        kind: 'warn',
        text: 'Checkout was canceled before payment completion. Your existing plan has not changed.',
      });
      return;
    }

    if (checkoutParam === 'success' && txOrSession) {
      void (async () => {
        try {
          const resp = await authFetch('/api/payments/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: txOrSession }),
          });
          const data = (await resp.json()) as {
            verified?: boolean;
            message?: string;
          };
          if (resp.ok && data.verified) {
            setStatusBanner({
              kind: 'ok',
              text: 'Payment confirmed by webhook verification. Your subscription access is now active.',
            });
            await onRefreshSession?.();
            await loadHistory();
          } else {
            setStatusBanner({
              kind: 'info',
              text:
                data.message ||
                'Payment confirmation is pending webhook verification. Access activates automatically once confirmed.',
            });
          }
        } catch {
          setStatusBanner({
            kind: 'warn',
            text: 'Unable to verify transaction status right now. Refresh in a moment.',
          });
        }
      })();
    }
  }, [authUser?.id]);

  const handleStartCheckout = async (tier: string) => {
    if (!authUser) {
      onOpenAuth();
      return;
    }
    setStatusBanner(null);
    setCheckoutLoadingTier(tier);
    try {
      const resp = await authFetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planTier: tier }),
      });
      const data = (await resp.json()) as {
        configured?: boolean;
        checkoutUrl?: string;
        message?: string;
        error?: string;
      };
      if (!resp.ok) {
        setStatusBanner({
          kind: 'warn',
          text:
            data.message ||
            data.error ||
            'Online checkout is not available right now.',
        });
        return;
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      } else {
        setStatusBanner({
          kind: 'info',
          text:
            data.message ||
            'Checkout session created. Follow provider instructions to complete payment.',
        });
        await loadHistory();
      }
    } catch {
      setStatusBanner({
        kind: 'err',
        text: 'Network error communicating with billing service.',
      });
    } finally {
      setCheckoutLoadingTier(null);
    }
  };

  const handleCancelRenewal = async () => {
    if (!authUser || cancelingSub) return;
    setCancelingSub(true);
    try {
      const resp = await authFetch('/api/payments/cancel', {
        method: 'POST',
      });
      const data = (await resp.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };
      if (!resp.ok) {
        setStatusBanner({
          kind: 'err',
          text: data.error || 'Could not cancel recurring billing.',
        });
      } else {
        setStatusBanner({
          kind: 'ok',
          text: data.message || 'Subscription marked to end after current period.',
        });
        onNotify?.('Subscription renewal updated.');
        await loadHistory();
        await onRefreshSession?.();
      }
    } catch {
      setStatusBanner({
        kind: 'err',
        text: 'Network error while updating cancellation preference.',
      });
    } finally {
      setCancelingSub(false);
    }
  };

  const handleToggleReminderEmails = async (enabled: boolean) => {
    if (!authUser || savingEmailPref) return;
    setSavingEmailPref(true);
    try {
      const resp = await authFetch('/api/notifications/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reminders: enabled,
          emailUnsubscribed: !enabled,
        }),
      });
      if (resp.ok) {
        await loadHistory();
        onNotify?.(
          enabled
            ? 'Subscription expiry reminder emails enabled.'
            : 'Unsubscribed from expiry reminder emails.'
        );
      }
    } catch {
      // ignore
    } finally {
      setSavingEmailPref(false);
    }
  };

  const currentTier = authUser?.subscription?.planTier?.toLowerCase() || 'free';
  const checkoutEnabled = Boolean(
    config?.configured && config?.mode && config.mode !== 'disabled'
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6 select-none font-arial-greek">
      {/* Header Banner */}
      <div className="rounded-lg bg-[#1963b3] text-white p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-blue-200">
            Plans · Subscription Status · Billing History
          </div>
          <h1 className="text-xl sm:text-2xl font-black mt-1">
            Plans &amp; Billing Management
          </h1>
          <p className="text-xs text-blue-100 mt-1 max-w-2xl">
            {checkoutEnabled
              ? `Payment gateway active (${config?.provider} · ${config?.mode} mode). Access activates automatically upon verified payment webhook confirmation.`
              : 'Online card/checkout billing is not active yet. Paid plan pricing and checkout will enable once the owner completes payment provider setup.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenLegal && (
            <button
              type="button"
              onClick={() => onOpenLegal('refund')}
              className="px-3 py-2 rounded border border-white/30 bg-white/10 hover:bg-white/20 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Renewal &amp; Refund Terms</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void loadPricing();
              if (authUser) void loadHistory();
            }}
            className="px-3 py-2 rounded bg-white text-[#1963b3] hover:bg-blue-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
            statusBanner.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : statusBanner.kind === 'warn'
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              : statusBanner.kind === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Current Subscription Summary Strip */}
      <div
        className={`p-4 sm:p-5 rounded-lg border grid grid-cols-1 md:grid-cols-3 gap-4 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Active Account Plan
          </div>
          <div className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <span>
              {authUser
                ? authUser.isOwner
                  ? 'Owner Administrator'
                  : authUser.subscription?.planName || 'Free'
                : 'Guest Study Mode'}
            </span>
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {authUser ? (
              <>
                Status:{' '}
                <strong className="capitalize text-slate-800 dark:text-slate-200">
                  {authUser.subscription?.status || 'active'}
                </strong>
                {authUser.subscription?.expiresAt && (
                  <>
                    {' · '}Expires{' '}
                    {new Date(authUser.subscription.expiresAt).toLocaleDateString()}
                  </>
                )}
              </>
            ) : (
              'Sign in to bind cloud QBanks and billing history to your account.'
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Renewal &amp; Cancellation Status
          </div>
          <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {!authUser ? (
              'No active billing profile in guest mode.'
            ) : currentTier === 'free' ? (
              'Free tier has no recurring charges or expiration date.'
            ) : renewalState?.cancelAtPeriodEnd ? (
              <span className="text-amber-700 dark:text-amber-300 font-semibold">
                Cancellation scheduled — access remains active until period end
                {renewalState.expiresAt
                  ? ` (${new Date(renewalState.expiresAt).toLocaleDateString()})`
                  : ''}
                .
              </span>
            ) : (
              <span>
                Auto-renewal:{' '}
                <strong>{renewalState?.autoRenew ? 'Enabled' : 'Manual renewal'}</strong>
              </span>
            )}
          </div>
          {authUser &&
            currentTier !== 'free' &&
            !authUser.isOwner &&
            !renewalState?.cancelAtPeriodEnd && (
              <button
                type="button"
                onClick={handleCancelRenewal}
                disabled={cancelingSub}
                className="mt-1.5 px-3 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-bold hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                {cancelingSub ? 'Updating...' : 'Cancel Auto-Renewal'}
              </button>
            )}
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Bell className="w-3.5 h-3.5" />
            <span>Expiry &amp; Study Reminder Emails</span>
          </div>
          {authUser ? (
            <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-0.5">
              <span>Receive 7d / 3d / 1d expiry reminders</span>
              <input
                type="checkbox"
                disabled={savingEmailPref}
                checked={
                  renewalState
                    ? !renewalState.emailUnsubscribed &&
                      renewalState.emailPreferences?.reminders !== false
                    : true
                }
                onChange={(e) => void handleToggleReminderEmails(e.target.checked)}
              />
            </label>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3 py-1.5 rounded bg-[#1963b3] text-white text-xs font-bold cursor-pointer"
            >
              Sign In to Manage Account
            </button>
          )}
          <div className="text-[11px] text-slate-500">
            Essential payment receipts &amp; security notices are always delivered.
          </div>
        </div>
      </div>

      {/* Pricing Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {loadingConfig && !config ? (
          <div className="col-span-full py-10 text-center text-xs text-slate-500">
            Loading plan catalog...
          </div>
        ) : (
          (config?.plans || []).map((plan) => {
            const isCurrent = authUser && currentTier === plan.tier;
            const hasActivePromo =
              plan.promotionalPriceCents !== null &&
              plan.promotionalPriceCents !== undefined &&
              plan.priceCents !== null &&
              plan.promotionalPriceCents < plan.priceCents;

            return (
              <div
                key={plan.tier}
                className={`rounded-lg border p-4 flex flex-col justify-between gap-4 ${
                  isCurrent
                    ? 'border-[#1963b3] ring-1 ring-[#1963b3] bg-blue-50/30 dark:bg-blue-950/15'
                    : isDark
                    ? 'bg-slate-900 border-slate-800'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white">
                        {plan.planName}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        {plan.tagline}
                      </p>
                    </div>
                    {isCurrent && (
                      <span className="text-[10px] font-bold uppercase text-[#1963b3] dark:text-blue-300 shrink-0">
                        Current
                      </span>
                    )}
                  </div>

                  <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                      {formatPriceLabel(plan)}
                    </div>
                    {hasActivePromo && (
                      <div className="text-[11px] text-slate-500 line-through tabular-nums">
                        {new Intl.NumberFormat('en-US', {
                          style: 'currency',
                          currency: (plan.currency || 'USD').toUpperCase(),
                        }).format((plan.priceCents || 0) / 100)}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {plan.tier === 'free'
                        ? 'No card required'
                        : plan.isActive && plan.priceCents
                        ? `Billed ${plan.billingInterval} · ${plan.durationDays} days access`
                        : 'Awaiting owner pricing setup'}
                    </div>
                  </div>

                  <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    {plan.features.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                    {plan.includedQbanks.length > 0 && (
                      <li className="text-[11px] text-slate-500 pt-1">
                        Included QBanks: {plan.includedQbanks.join(', ')}
                      </li>
                    )}
                  </ul>
                </div>

                <div className="pt-2">
                  {plan.tier === 'free' ? (
                    <button
                      type="button"
                      onClick={() => (!authUser ? onOpenAuth() : undefined)}
                      disabled={Boolean(authUser)}
                      className="w-full py-2 px-3 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-60 cursor-pointer"
                    >
                      {authUser ? 'Included with Account' : 'Create Free Account'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        !plan.billingAvailable ||
                        checkoutLoadingTier === plan.tier
                      }
                      onClick={() => void handleStartCheckout(plan.tier)}
                      className={`w-full py-2 px-3 rounded text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        plan.billingAvailable
                          ? 'bg-[#1963b3] hover:bg-blue-700 text-white cursor-pointer'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>
                        {checkoutLoadingTier === plan.tier
                          ? 'Preparing Checkout...'
                          : plan.billingAvailable
                          ? `Select ${plan.planName}`
                          : 'Checkout Not Yet Active'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Billing & Transaction History Table */}
      <div
        className={`rounded-lg border p-5 space-y-3 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#1963b3]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Your Billing &amp; Transaction History
            </h2>
          </div>
          {authUser && (
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={loadingHistory}
              className="text-xs font-semibold text-[#1963b3] dark:text-blue-400 hover:underline cursor-pointer"
            >
              {loadingHistory ? 'Refreshing...' : 'Refresh History'}
            </button>
          )}
        </div>

        {!authUser ? (
          <div className="py-6 text-center text-xs text-slate-500">
            Sign in to view past transactions and subscription receipts.
          </div>
        ) : transactions.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 flex flex-col items-center gap-1.5">
            <Clock className="w-5 h-5 text-slate-400" />
            <span>No billing transactions recorded for your account yet.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-300">
                <tr>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Plan</th>
                  <th className="py-2 px-3">Provider</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {new Date(tx.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{tx.plan_name}</td>
                    <td className="py-2.5 px-3 text-slate-500 uppercase">
                      {tx.provider} {tx.payment_mode ? `· ${tx.payment_mode}` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-bold capitalize">{tx.status}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">
                      {(tx.amount_cents / 100).toFixed(2)} {tx.currency?.toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            Subscriptions unlock strictly upon verified server-side webhook confirmation — browser redirects alone never grant paid access.
          </span>
        </div>
      </div>
    </div>
  );
};
