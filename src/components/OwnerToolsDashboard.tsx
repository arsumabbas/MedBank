/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileArchive,
  History,
  KeyRound,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { authFetch } from '../lib/authClient';
import { OwnerSerialRevocationManager } from './OwnerSerialRevocationManager';
import { OwnerApkgImporter } from './OwnerApkgImporter';

interface UserUsageSummary {
  questionsAnswered: number;
  correctAnswers: number;
  accuracyPct: number | null;
  testsCompleted: number;
  syncedAt: string | null;
}

interface OwnerToolUserRow {
  userId: string;
  email: string;
  fullName: string;
  planName: string;
  planTier: string;
  displayPlan: 'Basic' | 'Pro' | 'King';
  status: string;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  daysUntilExpiry: number | null;
  allowedQbanks: string[];
  subscriptionSource: string;
  adminNotes: string;
  createdAt: string | null;
  lastSignInAt: string | null;
  emailConfirmed: boolean;
  usage: UserUsageSummary | null;
}

interface AuditLogEntry {
  id: string;
  actor_email: string | null;
  target_email: string | null;
  target_user_id: string | null;
  action: string;
  reason: string | null;
  created_at: string;
}

interface OwnerToolsOverviewPayload {
  generatedAt: string;
  kpis: {
    totalUsers: number;
    verifiedEmails: number;
    newSignups7d: number;
    newSignups30d: number;
    activeUsers24h: number;
    activeUsers7d: number;
    activeUsers30d: number;
    activePaidTotal: number;
    proActiveCount: number;
    kingActiveCount: number;
    basicCount: number;
    expiredCount: number;
    suspendedCount: number;
    expiring7dCount: number;
    expiring30dCount: number;
    expiring90dCount: number;
  };
  usage: {
    sampledUsers: number;
    usersWithUsage: number;
    totalQuestionsAnswered: number;
    totalTestsCompleted: number;
    avgQuestionsPerActiveUser: number;
    avgTestsPerActiveUser: number;
    avgAccuracyPct: number | null;
  };
  serials: {
    total: number;
    unused: number;
    redeemed: number;
    revoked: number;
    expired: number;
    byPlan: { pro: number; king: number };
    byDuration: { '6m': number; '1y': number; '2y': number };
  };
  qbanks: {
    total: number;
    published: number;
    totalQuestions: number;
    byPlan: { basic: number; pro: number; king: number };
  };
  payments: {
    pending: number;
    approved: number;
    rejected: number;
  };
  expiringSoon: OwnerToolUserRow[];
  users: OwnerToolUserRow[];
  auditLogs: AuditLogEntry[];
}

interface OwnerToolsDashboardProps {
  authUser: AuthUser | null;
  onOpenAuth: () => void;
  onNavigate: (tab: 'qbank-vault' | 'generate-serials' | 'staff' | 'flashcards') => void;
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

type OwnerToolsTab = 'overview' | 'users' | 'expiring' | 'serials' | 'import-apkg' | 'audit';

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Never';
  const diffDays = Math.floor((Date.now() - ms) / 86400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return formatDateShort(iso);
}

function formatActionLabel(action: string): string {
  return action
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getStatusBadge(status: string): string {
  switch (status.toLowerCase()) {
    case 'active':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'suspended':
    case 'canceled':
    case 'revoked':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
    case 'expired':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export const OwnerToolsDashboard: React.FC<OwnerToolsDashboardProps> = ({
  authUser,
  onOpenAuth,
  onNavigate,
  onNotify,
  isDark,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerToolsTab>('overview');
  const [data, setData] = useState<OwnerToolsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [expiryWindow, setExpiryWindow] = useState<'7' | '30' | '90' | 'expired'>('30');
  const [auditSearch, setAuditSearch] = useState('');
  const [serialRefresh, setSerialRefresh] = useState(0);

  // Manage Plan / Extend modal state
  const [editingUser, setEditingUser] = useState<OwnerToolUserRow | null>(null);
  const [editPlan, setEditPlan] = useState<'Basic' | 'Pro' | 'King'>('Pro');
  const [editExpiryDate, setEditExpiryDate] = useState<string>('');
  const [editReason, setEditReason] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Revoke confirmation modal state
  const [revokingUser, setRevokingUser] = useState<OwnerToolUserRow | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeSerialsToo, setRevokeSerialsToo] = useState(true);
  const [submittingRevoke, setSubmittingRevoke] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!authUser?.isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const resp = await authFetch('/api/admin/owner-tools/overview');
      const json = await resp.json();
      if (!resp.ok) {
        setError(json.error || 'Could not load Owner Tools data.');
        return;
      }
      setData(json as OwnerToolsOverviewPayload);
    } catch {
      setError('Network error while loading Owner Tools overview.');
    } finally {
      setLoading(false);
    }
  }, [authUser?.isOwner]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userFilter === 'active_paid' && !(u.isActive && u.displayPlan !== 'Basic')) return false;
      if (userFilter === 'pro' && !(u.isActive && u.displayPlan === 'Pro')) return false;
      if (userFilter === 'king' && !(u.isActive && u.displayPlan === 'King')) return false;
      if (userFilter === 'basic' && u.isActive && u.displayPlan !== 'Basic') return false;
      if (userFilter === 'expired' && u.status !== 'expired') return false;
      if (
        userFilter === 'suspended' &&
        u.status !== 'suspended' &&
        u.status !== 'canceled'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (u.email || '').toLowerCase().includes(q) ||
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.planName || '').toLowerCase().includes(q) ||
        (u.userId || '').toLowerCase().includes(q)
      );
    });
  }, [data, userSearch, userFilter]);

  const filteredExpiring = useMemo(() => {
    if (!data) return [];
    if (expiryWindow === 'expired') {
      return data.users.filter(
        (u) =>
          u.status === 'expired' ||
          (u.daysUntilExpiry !== null && u.daysUntilExpiry < 0 && u.status !== 'suspended')
      );
    }
    const maxDays = Number(expiryWindow);
    return data.expiringSoon.filter(
      (u) => u.daysUntilExpiry !== null && u.daysUntilExpiry >= 0 && u.daysUntilExpiry <= maxDays
    );
  }, [data, expiryWindow]);

  const filteredAudit = useMemo(() => {
    if (!data) return [];
    const q = auditSearch.trim().toLowerCase();
    if (!q) return data.auditLogs;
    return data.auditLogs.filter(
      (entry) =>
        (entry.action || '').toLowerCase().includes(q) ||
        (entry.target_email || '').toLowerCase().includes(q) ||
        (entry.actor_email || '').toLowerCase().includes(q) ||
        (entry.reason || '').toLowerCase().includes(q)
    );
  }, [data, auditSearch]);

  const openManageModal = (user: OwnerToolUserRow) => {
    setEditingUser(user);
    setEditPlan(user.displayPlan);
    setEditExpiryDate(
      user.expiresAt ? new Date(user.expiresAt).toISOString().slice(0, 10) : ''
    );
    setEditReason('');
    setEditError(null);
  };

  const applyDurationPreset = (days: number) => {
    const baseMs =
      editingUser?.isActive && editingUser.expiresAt
        ? Math.max(Date.now(), Date.parse(editingUser.expiresAt))
        : Date.now();
    const nextIso = new Date(baseMs + days * 86400_000).toISOString().slice(0, 10);
    setEditExpiryDate(nextIso);
  };

  const handleSavePlan = async () => {
    if (!editingUser) return;
    setEditError(null);
    if (editPlan !== 'Basic' && !editExpiryDate) {
      setEditError('Please choose an expiry date for Pro or King plans.');
      return;
    }

    setSavingEdit(true);
    try {
      const expiresAtIso =
        editPlan === 'Basic'
          ? null
          : new Date(`${editExpiryDate}T23:59:59.000Z`).toISOString();

      const resp = await authFetch(`/api/admin/subscriptions/${editingUser.userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planName: editPlan,
          status: editPlan === 'Basic' ? 'canceled' : 'active',
          expiresAt: expiresAtIso,
          ...(editPlan === 'Basic' ? { allowedQbanks: [] } : {}),
          action: editPlan === 'Basic' ? 'owner_downgrade_basic' : 'owner_update_plan',
          reason:
            editReason.trim() ||
            `Owner set account to ${editPlan}${editExpiryDate ? ` until ${editExpiryDate}` : ''}`,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        setEditError(json.error || 'Could not update subscription.');
        return;
      }
      onNotify?.(`Updated ${editingUser.email} to ${editPlan}.`);
      setEditingUser(null);
      await loadOverview();
    } catch {
      setEditError('Network error while updating user plan.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokingUser) return;
    setRevokeError(null);
    setSubmittingRevoke(true);
    try {
      const resp = await authFetch(`/api/admin/subscriptions/${revokingUser.userId}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: revokeReason.trim() || 'Revoked from Owner Tools',
          revokeSerials: revokeSerialsToo,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        setRevokeError(json.error || 'Could not revoke subscription.');
        return;
      }
      onNotify?.(`Revoked access for ${revokingUser.email}.`);
      setRevokingUser(null);
      setSerialRefresh((n) => n + 1);
      await loadOverview();
    } catch {
      setRevokeError('Network error while revoking access.');
    } finally {
      setSubmittingRevoke(false);
    }
  };

  const handleExportUsersCsv = () => {
    if (!data || data.users.length === 0) return;
    const header = [
      'Email',
      'Name',
      'Plan',
      'Status',
      'Expiry Date',
      'Days Left',
      'Last Sign In',
      'Questions Answered',
      'Tests Completed',
      'Accuracy %',
      'Unlocked QBanks',
    ].join(',');
    const rows = data.users.map((u) =>
      [
        escapeCsvCell(u.email),
        escapeCsvCell(u.fullName),
        escapeCsvCell(u.displayPlan),
        escapeCsvCell(u.status),
        escapeCsvCell(u.expiresAt ? new Date(u.expiresAt).toISOString().slice(0, 10) : ''),
        escapeCsvCell(u.daysUntilExpiry !== null ? String(u.daysUntilExpiry) : ''),
        escapeCsvCell(u.lastSignInAt ? new Date(u.lastSignInAt).toISOString().slice(0, 10) : ''),
        escapeCsvCell(String(u.usage?.questionsAnswered ?? 0)),
        escapeCsvCell(String(u.usage?.testsCompleted ?? 0)),
        escapeCsvCell(u.usage?.accuracyPct !== null && u.usage?.accuracyPct !== undefined ? String(u.usage.accuracyPct) : ''),
        escapeCsvCell((u.allowedQbanks || []).join('; ')),
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `users-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify?.('Exported users & subscriptions CSV.');
  };

  const surface = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const inputClass = `px-3 py-2 rounded-sm border text-xs ${
    isDark
      ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400'
      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
  }`;

  if (!authUser?.isOwner) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className={`rounded-sm border p-8 text-center space-y-3 ${surface}`}>
          <ShieldCheck className="w-8 h-8 mx-auto text-[#324991] dark:text-blue-400" />
          <h1 className="text-base font-bold">Owner Access Required</h1>
          <p className="text-xs text-slate-500">
            Sign in with the Owner account to access live subscriptions, user metrics, expiry alerts, and management controls.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold cursor-pointer"
          >
            Sign In as Owner
          </button>
        </div>
      </div>
    );
  }

  const kpis = data?.kpis;
  const usage = data?.usage;
  const totalForBar = Math.max(1, kpis?.totalUsers || 1);

  return (
    <div className="max-w-6xl mx-auto space-y-5 font-arial-greek text-xs">
      {/* Header Banner */}
      <section className="rounded-sm bg-[#324991] dark:bg-[#223266] text-white p-5 sm:p-6 border border-[#273a75] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
            Owner Command Center
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Owner Tools</h1>
          <p className="text-xs text-blue-100">
            Live users, active subscriptions, expiry watch, study usage, serials, and access control — all inside the app.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="px-3 py-2 rounded-sm bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('generate-serials')}
            className="px-3 py-2 rounded-sm bg-white text-[#324991] hover:bg-blue-50 font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Generate Serials</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('qbank-vault')}
            className="px-3 py-2 rounded-sm bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>QBank Sync</span>
          </button>
          <button
            type="button"
            onClick={handleExportUsersCsv}
            disabled={!data || data.users.length === 0}
            className="px-3 py-2 rounded-sm bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
        {[
          { id: 'overview' as const, label: 'Overview', icon: Activity },
          {
            id: 'users' as const,
            label: `Users & Plans${kpis ? ` (${kpis.totalUsers})` : ''}`,
            icon: Users,
          },
          {
            id: 'expiring' as const,
            label: `Expiring Soon${kpis && kpis.expiring30dCount > 0 ? ` (${kpis.expiring30dCount})` : ''}`,
            icon: CalendarClock,
          },
          { id: 'serials' as const, label: 'Serials & Revoke', icon: KeyRound },
          { id: 'import-apkg' as const, label: 'Import .apkg', icon: FileArchive },
          { id: 'audit' as const, label: 'Activity Log', icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* IMPORT .APKG TAB (always interactive even while overview stats load) */}
      {activeTab === 'import-apkg' && (
        <OwnerApkgImporter
          authUser={authUser}
          onOpenFlashcards={() => onNavigate('flashcards')}
          onNotify={onNotify}
          isDark={isDark}
        />
      )}

      {activeTab !== 'import-apkg' && error && (
        <div className="p-3.5 rounded-sm border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {activeTab === 'import-apkg' ? null : loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className={`h-24 rounded-sm border animate-pulse ${surface}`}
            />
          ))}
        </div>
      ) : data && kpis && usage ? (
        <>
          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {/* 6 Primary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Total Users
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular">{kpis.totalUsers}</div>
                  <div className="text-[11px] text-slate-500">
                    +{kpis.newSignups30d} last 30d · {kpis.verifiedEmails} verified
                  </div>
                </div>

                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Active Subscriptions
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                    {kpis.activePaidTotal}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {kpis.proActiveCount} Pro · {kpis.kingActiveCount} King
                  </div>
                </div>

                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Active Users (30d)
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular text-[#324991] dark:text-blue-400">
                    {kpis.activeUsers30d}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {kpis.activeUsers24h} today · {kpis.activeUsers7d} last 7d
                  </div>
                </div>

                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Avg Usage / Student
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular">
                    {usage.avgQuestionsPerActiveUser}{' '}
                    <span className="text-xs font-semibold text-slate-500">Qs</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {usage.avgTestsPerActiveUser} avg tests
                    {usage.avgAccuracyPct !== null ? ` · ${usage.avgAccuracyPct}% avg score` : ''}
                  </div>
                </div>

                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Expiring in 30 Days
                  </div>
                  <div
                    className={`text-2xl font-bold font-mono-tabular ${
                      kpis.expiring7dCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {kpis.expiring30dCount}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {kpis.expiring7dCount} within 7d · {kpis.expiredCount} expired
                  </div>
                </div>

                <div className={`rounded-sm border p-4 space-y-1 ${surface}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Serials &amp; Proofs
                  </div>
                  <div className="text-2xl font-bold font-mono-tabular">{data.serials.unused}</div>
                  <div className="text-[11px] text-slate-500">
                    unused serials ·{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('staff')}
                      className="text-[#324991] dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                    >
                      {data.payments.pending} pending proofs
                    </button>
                  </div>
                </div>
              </div>

              {/* Middle Split: Plan Breakdown + Inventory/QBank Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={`rounded-sm border p-5 space-y-4 ${surface}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold">Account Plan Distribution</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="text-[11px] font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      View All Users
                    </button>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        label: 'King (Active)',
                        count: kpis.kingActiveCount,
                        bar: 'bg-amber-500',
                      },
                      {
                        label: 'Pro (Active)',
                        count: kpis.proActiveCount,
                        bar: 'bg-[#324991]',
                      },
                      {
                        label: 'Basic (Free)',
                        count: kpis.basicCount,
                        bar: 'bg-slate-400',
                      },
                      {
                        label: 'Revoked / Suspended',
                        count: kpis.suspendedCount,
                        bar: 'bg-rose-500',
                      },
                    ].map((row) => (
                      <div key={row.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium">{row.label}</span>
                          <span className="font-mono-tabular font-semibold">
                            {row.count} ({Math.round((row.count / totalForBar) * 100)}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${row.bar}`}
                            style={{ width: `${Math.min(100, (row.count / totalForBar) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className={`rounded-sm border p-5 space-y-4 ${surface}`}>
                  <h2 className="text-sm font-bold">Serial Inventory &amp; QBank Library</h2>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                    <div className="p-2.5 rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-lg font-bold font-mono-tabular">{data.serials.unused}</div>
                      <div className="text-[10px] uppercase text-slate-500 font-semibold">Unused</div>
                    </div>
                    <div className="p-2.5 rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                        {data.serials.redeemed}
                      </div>
                      <div className="text-[10px] uppercase text-slate-500 font-semibold">Redeemed</div>
                    </div>
                    <div className="p-2.5 rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-lg font-bold font-mono-tabular text-rose-600 dark:text-rose-400">
                        {data.serials.revoked}
                      </div>
                      <div className="text-[10px] uppercase text-slate-500 font-semibold">Revoked</div>
                    </div>
                    <div className="p-2.5 rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-lg font-bold font-mono-tabular">
                        {data.qbanks.published}
                      </div>
                      <div className="text-[10px] uppercase text-slate-500 font-semibold">QBanks</div>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-500 space-y-1 border-t border-slate-200 dark:border-slate-800 pt-3">
                    <div>
                      <strong>Serial Mix:</strong> {data.serials.byPlan.pro} Pro ·{' '}
                      {data.serials.byPlan.king} King | {data.serials.byDuration['6m']}×6m ·{' '}
                      {data.serials.byDuration['1y']}×1y · {data.serials.byDuration['2y']}×2y
                    </div>
                    <div>
                      <strong>Catalog:</strong> {data.qbanks.totalQuestions.toLocaleString()} total
                      questions ({data.qbanks.byPlan.basic} Basic · {data.qbanks.byPlan.pro} Pro ·{' '}
                      {data.qbanks.byPlan.king} King)
                    </div>
                    <div>
                      <strong>Usage Sample:</strong> Calculated from {usage.usersWithUsage} synced
                      active students (total {usage.totalQuestionsAnswered.toLocaleString()} Qs
                      answered, {usage.totalTestsCompleted.toLocaleString()} tests completed).
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Split: Expiring Soon + Recent Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={`rounded-sm border overflow-hidden ${surface}`}>
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-bold">Upcoming Expirations</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('expiring')}
                      className="text-[11px] font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Manage Expiries
                    </button>
                  </div>
                  {data.expiringSoon.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">
                      <CheckCircle2 className="w-5 h-5 mx-auto mb-1 text-emerald-500" />
                      No active subscriptions expiring in the next 90 days.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {data.expiringSoon.slice(0, 5).map((u) => (
                        <div
                          key={u.userId}
                          className="px-5 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{u.email}</div>
                            <div className="text-[11px] text-slate-500">
                              {u.displayPlan} · expires {formatDateShort(u.expiresAt)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[11px] font-bold font-mono-tabular ${
                                (u.daysUntilExpiry ?? 99) <= 7
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {u.daysUntilExpiry}d left
                            </span>
                            <button
                              type="button"
                              onClick={() => openManageModal(u)}
                              className="px-2.5 py-1 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                            >
                              Extend
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`rounded-sm border overflow-hidden ${surface}`}>
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-bold">Recent Activity</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('audit')}
                      className="text-[11px] font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Full Log
                    </button>
                  </div>
                  {data.auditLogs.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">
                      No recent account or serial events recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {data.auditLogs.slice(0, 5).map((entry) => (
                        <div key={entry.id} className="px-5 py-3 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-xs">
                              {formatActionLabel(entry.action)}
                            </span>
                            <span className="text-[10px] text-slate-500 whitespace-nowrap">
                              {formatRelative(entry.created_at)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {entry.target_email || entry.actor_email || 'System'}
                            {entry.reason ? ` — ${entry.reason}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Jump Controls */}
              <div className={`rounded-sm border p-4 flex flex-wrap items-center justify-between gap-3 ${surface}`}>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>Quick Controls:</strong> Jump directly to any management tool without leaving the app.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('staff')}
                    className="px-3 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Payment Verification ({data.payments.pending})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('generate-serials')}
                    className="px-3 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Generate Serials</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('qbank-vault')}
                    className="px-3 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>QBank Sync</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* USERS & SUBSCRIPTIONS TAB */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className={`rounded-sm border p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${surface}`}>
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search user email, name, plan, or ID..."
                    className={`${inputClass} w-full pl-9`}
                  />
                </div>
                <select
                  value={userFilter}
                  onChange={(e) => setUserFilter(e.target.value)}
                  className={inputClass}
                  aria-label="Filter users"
                >
                  <option value="all">All accounts ({data.users.length})</option>
                  <option value="active_paid">Active Paid ({kpis.activePaidTotal})</option>
                  <option value="pro">Pro Active ({kpis.proActiveCount})</option>
                  <option value="king">King Active ({kpis.kingActiveCount})</option>
                  <option value="basic">Basic / Free ({kpis.basicCount})</option>
                  <option value="expired">Expired ({kpis.expiredCount})</option>
                  <option value="suspended">Revoked / Suspended ({kpis.suspendedCount})</option>
                </select>
              </div>

              <div className={`rounded-sm border overflow-hidden ${surface}`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse tabular-nums">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="py-2.5 px-3">User</th>
                        <th className="py-2.5 px-3">Plan &amp; Status</th>
                        <th className="py-2.5 px-3">Expiry</th>
                        <th className="py-2.5 px-3">Last Sign In</th>
                        <th className="py-2.5 px-3">Usage</th>
                        <th className="py-2.5 px-3 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            No users match your search.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => {
                          const isOwnerRow = u.userId === authUser.id;
                          return (
                            <tr
                              key={u.userId}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                            >
                              <td className="py-2.5 px-3">
                                <div className="font-semibold">
                                  {u.email || '—'}{' '}
                                  {isOwnerRow && (
                                    <span className="text-[10px] font-bold text-[#324991] dark:text-blue-400">
                                      (You)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {u.fullName} · joined {formatDateShort(u.createdAt)}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="font-semibold">{u.displayPlan}</div>
                                <span
                                  className={`inline-block mt-0.5 px-1.5 py-0.5 rounded-sm text-[10px] font-bold uppercase ${getStatusBadge(
                                    u.status
                                  )}`}
                                >
                                  {u.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div>{formatDateShort(u.expiresAt)}</div>
                                {u.isActive && u.daysUntilExpiry !== null && (
                                  <div
                                    className={`text-[10px] font-semibold ${
                                      u.daysUntilExpiry <= 7
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : u.daysUntilExpiry <= 30
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {u.daysUntilExpiry}d left
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                                {formatRelative(u.lastSignInAt)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {u.usage ? (
                                  <div>
                                    <span className="font-semibold">
                                      {u.usage.questionsAnswered} Qs
                                    </span>
                                    <div className="text-[10px] text-slate-500">
                                      {u.usage.testsCompleted} tests
                                      {u.usage.accuracyPct !== null
                                        ? ` · ${u.usage.accuracyPct}%`
                                        : ''}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openManageModal(u)}
                                    className="px-2.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Settings2 className="w-3 h-3" />
                                    <span>Manage</span>
                                  </button>
                                  {!isOwnerRow && u.isActive && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevokingUser(u);
                                        setRevokeReason('');
                                        setRevokeSerialsToo(true);
                                        setRevokeError(null);
                                      }}
                                      className="px-2 py-1.5 rounded-sm bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                      title="Revoke access immediately"
                                    >
                                      <UserX className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* EXPIRING SOON TAB */}
          {activeTab === 'expiring' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: '7' as const, label: `Next 7 Days (${kpis.expiring7dCount})` },
                  { id: '30' as const, label: `Next 30 Days (${kpis.expiring30dCount})` },
                  { id: '90' as const, label: `Next 90 Days (${kpis.expiring90dCount})` },
                  { id: 'expired' as const, label: `Expired (${kpis.expiredCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExpiryWindow(opt.id)}
                    className={`px-3 py-1.5 rounded-sm border text-xs font-semibold cursor-pointer ${
                      expiryWindow === opt.id
                        ? 'bg-[#324991] border-[#324991] text-white'
                        : isDark
                        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className={`rounded-sm border overflow-hidden ${surface}`}>
                {filteredExpiring.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    No accounts in this expiry window.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredExpiring.map((u) => (
                      <div
                        key={u.userId}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold">{u.email}</div>
                          <div className="text-[11px] text-slate-500">
                            {u.displayPlan} · Expiry: {formatDateShort(u.expiresAt)} · Last seen:{' '}
                            {formatRelative(u.lastSignInAt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-bold font-mono-tabular ${
                              u.daysUntilExpiry !== null && u.daysUntilExpiry <= 7
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {u.daysUntilExpiry === null
                              ? 'Expired'
                              : u.daysUntilExpiry < 0
                              ? `${Math.abs(u.daysUntilExpiry)}d ago`
                              : `${u.daysUntilExpiry}d left`}
                          </span>
                          <button
                            type="button"
                            onClick={() => openManageModal(u)}
                            className="px-3 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Extend / Renew
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SERIALS & REVOKE TAB */}
          {activeTab === 'serials' && (
            <OwnerSerialRevocationManager
              mode="serials"
              onNotify={(msg) => {
                onNotify?.(msg);
                void loadOverview();
              }}
              isDark={isDark}
              refreshSignal={serialRefresh}
            />
          )}

          {/* AUDIT LOG TAB */}
          {activeTab === 'audit' && (
            <div className="space-y-4">
              <div className={`rounded-sm border p-3.5 ${surface}`}>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter activity by email, action, or reason..."
                    className={`${inputClass} w-full pl-9`}
                  />
                </div>
              </div>

              <div className={`rounded-sm border overflow-hidden ${surface}`}>
                {filteredAudit.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    No activity events match your filter.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredAudit.map((entry) => (
                      <div key={entry.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-xs">
                            {formatActionLabel(entry.action)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Target: <strong>{entry.target_email || '—'}</strong> · Actor:{' '}
                            {entry.actor_email || 'System'}
                          </div>
                          {entry.reason && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              {entry.reason}
                            </div>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 whitespace-nowrap font-mono-tabular">
                          {new Date(entry.created_at).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* MANAGE PLAN / EXTEND MODAL */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className={`w-full max-w-md rounded-sm border shadow-xl overflow-hidden ${surface}`}>
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="font-bold text-sm">Manage Plan &amp; Expiry</div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                disabled={savingEdit}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Account: <strong>{editingUser.email}</strong>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold">Account Plan</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Basic', 'Pro', 'King'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setEditPlan(tier)}
                      className={`py-2 rounded-sm border text-xs font-bold cursor-pointer ${
                        editPlan === tier
                          ? 'bg-[#324991] border-[#324991] text-white'
                          : isDark
                          ? 'border-slate-700 text-slate-300'
                          : 'border-slate-300 text-slate-700'
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
              </div>

              {editPlan !== 'Basic' && (
                <div className="space-y-2">
                  <label className="block font-bold">Expiry Date</label>
                  <input
                    type="date"
                    value={editExpiryDate}
                    onChange={(e) => setEditExpiryDate(e.target.value)}
                    className={`${inputClass} w-full`}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '+30 Days', days: 30 },
                      { label: '+6 Months', days: 183 },
                      { label: '+1 Year', days: 365 },
                      { label: '+2 Years', days: 730 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyDurationPreset(preset.days)}
                        className="px-2 py-1 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block font-bold">Note / Reason (audit log)</label>
                <input
                  type="text"
                  maxLength={240}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Manual renewal after bank transfer"
                  className={`${inputClass} w-full`}
                />
              </div>

              {editError && (
                <div className="p-2.5 rounded-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-[11px] flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  disabled={savingEdit}
                  className="px-3.5 py-2 rounded-sm border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSavePlan()}
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REVOKE ACCESS CONFIRM MODAL */}
      {revokingUser && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className={`w-full max-w-md rounded-sm border shadow-xl overflow-hidden ${surface}`}>
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/40 flex items-center justify-between">
              <div className="font-bold text-sm text-rose-800 dark:text-rose-200">
                Revoke User Subscription
              </div>
              <button
                type="button"
                onClick={() => setRevokingUser(null)}
                disabled={submittingRevoke}
                className="p-1 text-slate-500 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Immediately suspend paid access for <strong>{revokingUser.email}</strong> (
                {revokingUser.displayPlan}) and lock all paid QBanks.
              </p>
              <input
                type="text"
                maxLength={240}
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Reason (e.g. Refund issued or terms violation)"
                className={`${inputClass} w-full`}
              />
              <label className="flex items-start gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={revokeSerialsToo}
                  onChange={(e) => setRevokeSerialsToo(e.target.checked)}
                  className="mt-0.5 accent-rose-600"
                />
                <span>Also mark serial numbers redeemed by this user as revoked</span>
              </label>
              {revokeError && (
                <div className="p-2.5 rounded-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-[11px]">
                  {revokeError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevokingUser(null)}
                  disabled={submittingRevoke}
                  className="px-3.5 py-2 rounded-sm border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmRevoke()}
                  disabled={submittingRevoke}
                  className="px-4 py-2 rounded-sm bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {submittingRevoke ? 'Revoking...' : 'Confirm Revoke'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
