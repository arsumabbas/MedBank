/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Download,
  Mail,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  DatabaseBackup,
} from 'lucide-react';
import type { PaymentPlanInfo, PaymentTransactionItem } from '../types';
import { authFetch } from '../lib/authClient';

interface OwnerBillingPanelProps {
  onNotify: (msg: string) => void;
  isDark?: boolean;
}

interface BillingOverviewResponse {
  billingMode: 'disabled' | 'sandbox' | 'live';
  providerConfigured: boolean;
  providerName: string | null;
  emailConfig: {
    configured: boolean;
    provider: string | null;
    fromAddressConfigured: boolean;
    supportEmail: string;
    schedulerConfigured: boolean;
  };
  overview: {
    totalUsers: number;
    activePaidSubscribers: number;
    expiredSubscribers: number;
    planCounts: { free: number; basic: number; pro: number; premium: number };
    transactionCounts: {
      pending: number;
      completed: number;
      failed: number;
      refunded: number;
      canceled: number;
      disputed: number;
    };
    verifiedRevenueByCurrency: Record<string, number>;
    refundedByCurrency: Record<string, number>;
    webhookFailuresCount: number;
    emailFailuresCount: number;
  };
}

export const OwnerBillingPanel: React.FC<OwnerBillingPanelProps> = ({
  onNotify,
  isDark,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'pricing' | 'transactions' | 'operations'>(
    'overview'
  );
  const [overviewData, setOverviewData] = useState<BillingOverviewResponse | null>(null);
  const [plans, setPlans] = useState<PaymentPlanInfo[]>([]);
  const [editingPlan, setEditingPlan] = useState<PaymentPlanInfo | null>(null);
  const [priceInputDollars, setPriceInputDollars] = useState('');
  const [promoInputDollars, setPromoInputDollars] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const [transactions, setTransactions] = useState<PaymentTransactionItem[]>([]);
  const [webhooks, setWebhooks] = useState<Array<Record<string, unknown>>>([]);
  const [txStatus, setTxStatus] = useState('all');
  const [txSearch, setTxSearch] = useState('');
  const [loadingTx, setLoadingTx] = useState(false);

  const [opsData, setOpsData] = useState<{
    health: string;
    dbConnected: boolean;
    runtime: {
      uptimeSeconds: number;
      totalRequests: number;
      total5xx: number;
      externalMonitoring: { configured: boolean; provider: string };
      errorCountsByCode: Record<string, number>;
      recentEvents: Array<{
        id: string;
        timestamp: string;
        level: string;
        category: string;
        errorCode: string | null;
        message: string;
        requestId: string | null;
      }>;
    };
  } | null>(null);
  const [emailLogs, setEmailLogs] = useState<Array<Record<string, unknown>>>([]);
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [runningReminderJob, setRunningReminderJob] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  const loadOverviewAndPricing = async () => {
    setPanelError(null);
    try {
      const [ovRes, prRes] = await Promise.all([
        authFetch('/api/admin/billing/overview'),
        fetch('/api/pricing'),
      ]);
      if (ovRes.ok) {
        setOverviewData((await ovRes.json()) as BillingOverviewResponse);
      } else {
        const err = (await ovRes.json().catch(() => ({}))) as { error?: string };
        setPanelError(err.error || 'Could not load billing overview.');
      }
      if (prRes.ok) {
        const prData = (await prRes.json()) as { plans?: PaymentPlanInfo[] };
        setPlans(prData.plans || []);
      }
    } catch {
      setPanelError('Network error loading owner billing overview.');
    }
  };

  const loadTransactionsAndWebhooks = async () => {
    setLoadingTx(true);
    try {
      const qs = new URLSearchParams();
      if (txStatus !== 'all') qs.set('status', txStatus);
      if (txSearch.trim()) qs.set('q', txSearch.trim());
      const [txRes, whRes] = await Promise.all([
        authFetch(`/api/admin/billing/transactions?${qs.toString()}`),
        authFetch('/api/admin/billing/webhooks'),
      ]);
      if (txRes.ok) {
        const d = (await txRes.json()) as { transactions?: PaymentTransactionItem[] };
        setTransactions(d.transactions || []);
      }
      if (whRes.ok) {
        const d = (await whRes.json()) as { events?: Array<Record<string, unknown>> };
        setWebhooks(d.events || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingTx(false);
    }
  };

  const loadOperationsAndEmail = async () => {
    try {
      const [opRes, emRes] = await Promise.all([
        authFetch('/api/admin/operations'),
        authFetch('/api/admin/email/logs'),
      ]);
      if (opRes.ok) {
        setOpsData(await opRes.json());
      }
      if (emRes.ok) {
        const emData = (await emRes.json()) as { logs?: Array<Record<string, unknown>> };
        setEmailLogs(emData.logs || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadOverviewAndPricing();
  }, []);

  useEffect(() => {
    if (subTab === 'transactions') void loadTransactionsAndWebhooks();
    if (subTab === 'operations') void loadOperationsAndEmail();
  }, [subTab]);

  const startEditPlan = (p: PaymentPlanInfo) => {
    setEditingPlan({ ...p });
    setPriceInputDollars(
      typeof p.priceCents === 'number' ? (p.priceCents / 100).toFixed(2) : ''
    );
    setPromoInputDollars(
      typeof p.promotionalPriceCents === 'number'
        ? (p.promotionalPriceCents / 100).toFixed(2)
        : ''
    );
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setSavingPlan(true);
    setPanelError(null);
    try {
      const parsedPrice =
        editingPlan.tier === 'free'
          ? 0
          : priceInputDollars.trim() === ''
          ? null
          : Math.round(Number(priceInputDollars) * 100);
      const parsedPromo =
        editingPlan.tier === 'free' || promoInputDollars.trim() === ''
          ? null
          : Math.round(Number(promoInputDollars) * 100);

      const resp = await authFetch(
        `/api/admin/pricing/${encodeURIComponent(editingPlan.tier)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planName: editingPlan.planName,
            tagline: editingPlan.tagline,
            priceCents: parsedPrice,
            promotionalPriceCents: parsedPromo,
            currency: editingPlan.currency,
            billingInterval: editingPlan.billingInterval,
            durationDays: Number(editingPlan.durationDays || 0),
            trialDays: Number(editingPlan.trialDays || 0),
            isActive: editingPlan.isActive,
            features: editingPlan.features,
          }),
        }
      );
      const data = (await resp.json()) as {
        plans?: PaymentPlanInfo[];
        error?: string;
      };
      if (!resp.ok) {
        setPanelError(data.error || 'Could not update pricing plan.');
      } else {
        setPlans(data.plans || []);
        setEditingPlan(null);
        onNotify(`Saved pricing configuration for ${editingPlan.planName}.`);
      }
    } catch {
      setPanelError('Network error saving pricing plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleReconcileTx = async (txId: string) => {
    try {
      const resp = await authFetch(
        `/api/admin/billing/transactions/${encodeURIComponent(txId)}/reconcile`,
        { method: 'POST' }
      );
      const data = (await resp.json()) as { message?: string; error?: string };
      if (!resp.ok) {
        onNotify(data.error || 'Unable to reconcile transaction.');
      } else {
        onNotify(data.message || 'Transaction reconciliation completed.');
        await loadTransactionsAndWebhooks();
        await loadOverviewAndPricing();
      }
    } catch {
      onNotify('Network error during reconciliation.');
    }
  };

  const handleRefundTx = async (txId: string) => {
    try {
      const resp = await authFetch(
        `/api/admin/billing/transactions/${encodeURIComponent(txId)}/refund`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            manualConfirmed: true,
            reason: 'Owner initiated refund from Billing Dashboard',
          }),
        }
      );
      const data = (await resp.json()) as { status?: string; error?: string };
      if (!resp.ok) {
        onNotify(data.error || 'Unable to record refund.');
      } else {
        onNotify(`Transaction updated: ${data.status || 'refunded'}.`);
        await loadTransactionsAndWebhooks();
        await loadOverviewAndPricing();
      }
    } catch {
      onNotify('Network error processing refund.');
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    try {
      const resp = await authFetch('/api/admin/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: testEmailTarget.trim() || undefined,
          templateKey: 'welcome',
        }),
      });
      const data = (await resp.json()) as { sent?: boolean; message?: string };
      onNotify(data.message || (data.sent ? 'Test email sent.' : 'Test email not sent.'));
      await loadOperationsAndEmail();
    } catch {
      onNotify('Network error sending test email.');
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleRunExpiryJob = async (dryRun: boolean) => {
    setRunningReminderJob(true);
    try {
      const resp = await authFetch('/api/jobs/expiry-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun }),
      });
      const data = (await resp.json()) as {
        evaluated?: number;
        eligible?: number;
        sent?: number;
        duplicates?: number;
        error?: string;
      };
      if (!resp.ok) {
        onNotify(data.error || 'Reminder job failed.');
      } else {
        onNotify(
          dryRun
            ? `Dry run: ${data.eligible ?? 0} eligible across ${data.evaluated ?? 0} records.`
            : `Reminder job: ${data.sent ?? 0} sent, ${data.duplicates ?? 0} duplicate-skipped.`
        );
        await loadOperationsAndEmail();
      }
    } catch {
      onNotify('Network error running expiry reminder job.');
    } finally {
      setRunningReminderJob(false);
    }
  };

  const formatMoneyMap = (map: Record<string, number> | undefined) => {
    if (!map || Object.keys(map).length === 0) return '0.00 (no verified payments)';
    return Object.entries(map)
      .map(([cur, cents]) => `${(cents / 100).toFixed(2)} ${cur}`)
      .join(' · ');
  };

  return (
    <div
      className={`p-5 rounded-xl border shadow-xs space-y-4 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      {/* Panel Header & Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#1963b3]" />
            <span>Owner Billing, Pricing, Email &amp; Operations</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Billing Mode:{' '}
            <strong className="uppercase">{overviewData?.billingMode || 'disabled'}</strong> ·
            Provider:{' '}
            <strong>{overviewData?.providerName || 'Not Selected (Fail-Closed)'}</strong> ·
            Email:{' '}
            <strong>
              {overviewData?.emailConfig.configured
                ? overviewData.emailConfig.provider
                : 'Not Configured'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ['overview', 'Metrics'],
              ['pricing', 'Pricing Plans'],
              ['transactions', 'Transactions & Webhooks'],
              ['operations', 'Email & Operations'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-2.5 py-1.5 rounded font-bold cursor-pointer ${
                subTab === id
                  ? 'bg-[#1963b3] text-white'
                  : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {panelError && (
        <div className="p-3 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {panelError}
        </div>
      )}

      {/* 1. Overview Metrics */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Total Users
              </div>
              <div className="text-2xl font-black mt-1">
                {overviewData?.overview.totalUsers ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Active Paid: {overviewData?.overview.activePaidSubscribers ?? 0} · Expired:{' '}
                {overviewData?.overview.expiredSubscribers ?? 0}
              </div>
            </div>

            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Tier Distribution
              </div>
              <div className="text-xs font-bold mt-1.5 space-y-0.5">
                <div>Free: {overviewData?.overview.planCounts.free ?? 0}</div>
                <div>
                  Basic: {overviewData?.overview.planCounts.basic ?? 0} · Pro:{' '}
                  {overviewData?.overview.planCounts.pro ?? 0} · Prem:{' '}
                  {overviewData?.overview.planCounts.premium ?? 0}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Verified Revenue
              </div>
              <div className="text-sm font-black mt-1.5 text-emerald-700 dark:text-emerald-400">
                {formatMoneyMap(overviewData?.overview.verifiedRevenueByCurrency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Refunded: {formatMoneyMap(overviewData?.overview.refundedByCurrency)}
              </div>
            </div>

            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Webhook &amp; Payment Health
              </div>
              <div className="text-xs font-semibold mt-1.5 space-y-0.5">
                <div>
                  OK: {overviewData?.overview.transactionCounts.completed ?? 0} · Pending:{' '}
                  {overviewData?.overview.transactionCounts.pending ?? 0}
                </div>
                <div className="text-rose-600 dark:text-rose-400">
                  Failed: {overviewData?.overview.transactionCounts.failed ?? 0} · Webhook Err:{' '}
                  {overviewData?.overview.webhookFailuresCount ?? 0}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href="/api/admin/billing/export?format=csv"
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Billing CSV</span>
            </a>
            <a
              href="/api/admin/billing/export?format=json"
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Billing JSON</span>
            </a>
            <a
              href="/api/admin/backup/catalog-snapshot"
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              <span>Download Catalog &amp; Sub Snapshot</span>
            </a>
          </div>
        </div>
      )}

      {/* 2. Pricing Editor */}
      {subTab === 'pricing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {plans.map((p) => (
              <div
                key={p.tier}
                className="p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between font-bold">
                    <span>{p.planName}</span>
                    <span className={p.isActive ? 'text-emerald-600' : 'text-amber-600'}>
                      {p.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div className="font-mono font-black text-base mt-1 tabular-nums">
                    {p.priceCents === null
                      ? 'Unconfigured'
                      : `${(p.priceCents / 100).toFixed(2)} ${p.currency}`}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {p.billingInterval} · {p.durationDays} days
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startEditPlan(p)}
                  className="px-2.5 py-1.5 rounded bg-[#1963b3] text-white font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>Configure</span>
                </button>
              </div>
            ))}
          </div>

          {editingPlan && (
            <form
              onSubmit={handleSavePlan}
              className="p-4 rounded border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 space-y-3 text-xs"
            >
              <div className="font-bold text-sm">
                Edit Plan: {editingPlan.planName} ({editingPlan.tier})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold block">Price ({editingPlan.currency})</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={editingPlan.tier === 'free'}
                    value={priceInputDollars}
                    onChange={(e) => setPriceInputDollars(e.target.value)}
                    placeholder="Leave blank if unset"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Promo Price (optional)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={editingPlan.tier === 'free'}
                    value={promoInputDollars}
                    onChange={(e) => setPromoInputDollars(e.target.value)}
                    placeholder="None"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Currency (ISO 3-letter)</span>
                  <input
                    type="text"
                    maxLength={3}
                    value={editingPlan.currency}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, currency: e.target.value.toUpperCase() })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Billing Interval</span>
                  <select
                    disabled={editingPlan.tier === 'free'}
                    value={editingPlan.billingInterval}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, billingInterval: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="monthly">monthly</option>
                    <option value="quarterly">quarterly</option>
                    <option value="annual">annual</option>
                    <option value="one_time">one_time</option>
                    {editingPlan.tier === 'free' && <option value="free">free</option>}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold block">Duration (Days)</span>
                  <input
                    type="number"
                    min={0}
                    disabled={editingPlan.tier === 'free'}
                    value={editingPlan.durationDays}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        durationDays: Number(e.target.value || 0),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    disabled={editingPlan.tier === 'free'}
                    checked={editingPlan.isActive}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, isActive: e.target.checked })
                    }
                  />
                  <span>Active for Checkout</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="px-3.5 py-1.5 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                >
                  {savingPlan ? 'Saving...' : 'Save Plan Config'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* 3. Transactions & Webhooks */}
      {subTab === 'transactions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Search ID, user ID, session..."
                className="w-full pl-8 pr-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <select
              value={txStatus}
              onChange={(e) => setTxStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="pending">pending</option>
              <option value="completed">completed</option>
              <option value="failed">failed</option>
              <option value="refunded">refunded</option>
              <option value="disputed">disputed</option>
              <option value="canceled">canceled</option>
            </select>
            <button
              type="button"
              onClick={() => void loadTransactionsAndWebhooks()}
              disabled={loadingTx}
              className="px-3 py-1.5 rounded bg-[#1963b3] text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Filter</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 px-3">Date / ID</th>
                  <th className="py-2 px-3">Plan</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-5 text-center text-slate-500">
                      No transactions match the current filter.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 px-3">
                        <div>{new Date(tx.created_at).toLocaleString()}</div>
                        <div className="font-mono text-[10px] text-slate-400">{tx.id}</div>
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-bold">{tx.plan_name}</span>
                        <div className="text-[10px] text-slate-500 uppercase">
                          {tx.provider} · {tx.payment_mode || 'disabled'}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-bold capitalize">{tx.status}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {(tx.amount_cents / 100).toFixed(2)} {tx.currency?.toUpperCase()}
                      </td>
                      <td className="py-2 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {tx.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleReconcileTx(tx.id)}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Reconcile
                          </button>
                        )}
                        {tx.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => void handleRefundTx(tx.id)}
                            className="px-2 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-semibold cursor-pointer"
                          >
                            Record Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="text-xs font-bold pt-2 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span>Recent Webhook Events ({webhooks.length})</span>
          </div>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded max-h-56 overflow-y-auto">
            <table className="w-full text-[11px] text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800 uppercase text-slate-500">
                <tr>
                  <th className="py-1.5 px-2.5">Processed</th>
                  <th className="py-1.5 px-2.5">Provider / Event</th>
                  <th className="py-1.5 px-2.5">Status</th>
                  <th className="py-1.5 px-2.5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {webhooks.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      No webhook events received yet.
                    </td>
                  </tr>
                ) : (
                  webhooks.map((ev, idx) => (
                    <tr key={String(ev.id || idx)}>
                      <td className="py-1.5 px-2.5 tabular-nums">
                        {ev.processed_at ? new Date(String(ev.processed_at)).toLocaleString() : '—'}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono">
                        {String(ev.provider)} · {String(ev.event_type)} ({String(ev.event_id)})
                      </td>
                      <td className="py-1.5 px-2.5 font-bold uppercase">
                        {String(ev.status || 'processed')}
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-500">
                        {ev.error_message ? String(ev.error_message) : 'OK'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Email & Operations */}
      {subTab === 'operations' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="font-bold flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#1963b3]" />
                <span>Transactional Email &amp; Expiry Reminder Controls</span>
              </div>
              <div className="text-[11px] text-slate-500">
                Adapter: <strong>{overviewData?.emailConfig.provider || 'Unconfigured'}</strong> ·
                Scheduler Secret:{' '}
                <strong>{overviewData?.emailConfig.schedulerConfigured ? 'Set' : 'Not Set'}</strong>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={testEmailTarget}
                  onChange={(e) => setTestEmailTarget(e.target.value)}
                  placeholder="Recipient email (defaults to owner)"
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="button"
                  disabled={sendingTestEmail}
                  onClick={() => void handleSendTestEmail()}
                  className="px-3 py-1.5 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                >
                  {sendingTestEmail ? 'Sending...' : 'Send Test Email'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={runningReminderJob}
                  onClick={() => void handleRunExpiryJob(true)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Dry-Run Expiry Reminders
                </button>
                <button
                  type="button"
                  disabled={runningReminderJob}
                  onClick={() => void handleRunExpiryJob(false)}
                  className="px-2.5 py-1.5 rounded border border-[#1963b3] text-[#1963b3] dark:text-blue-400 font-bold cursor-pointer"
                >
                  Dispatch Due Expiry Reminders
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-2 tabular-nums">
              <div className="font-bold flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-emerald-600" />
                <span>Runtime Health &amp; Error Telemetry</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>DB Connectivity: {opsData?.dbConnected ? 'Connected' : 'Degraded/Offline'}</div>
                <div>Uptime: {opsData?.runtime.uptimeSeconds ?? 0}s</div>
                <div>Requests Seen: {opsData?.runtime.totalRequests ?? 0}</div>
                <div>HTTP 5xx Count: {opsData?.runtime.total5xx ?? 0}</div>
                <div>
                  External DSN:{' '}
                  {opsData?.runtime.externalMonitoring.configured ? 'Configured' : 'Local Buffer Only'}
                </div>
                <div>Email Logs: {emailLogs.length}</div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded max-h-56 overflow-y-auto">
            <table className="w-full text-[11px] text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800 uppercase text-slate-500">
                <tr>
                  <th className="py-1.5 px-2.5">Timestamp</th>
                  <th className="py-1.5 px-2.5">Level / Code</th>
                  <th className="py-1.5 px-2.5">Category</th>
                  <th className="py-1.5 px-2.5">Redacted Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(opsData?.runtime.recentEvents || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      No operational warnings or errors recorded in this session.
                    </td>
                  </tr>
                ) : (
                  (opsData?.runtime.recentEvents || []).map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-1.5 px-2.5 tabular-nums">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono font-bold">
                        {ev.level.toUpperCase()} {ev.errorCode ? `· ${ev.errorCode}` : ''}
                      </td>
                      <td className="py-1.5 px-2.5">{ev.category}</td>
                      <td className="py-1.5 px-2.5">{ev.message}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
