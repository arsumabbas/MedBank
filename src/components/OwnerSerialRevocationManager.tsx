/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Search,
  ShieldAlert,
  UserX,
  X,
} from 'lucide-react';
import type { SerialMetadataItem } from '../types';
import { authFetch } from '../lib/authClient';

interface ManagedUserSubscription {
  userId: string;
  email: string;
  fullName: string;
  planName: string;
  planTier: string;
  status: string;
  rawStatus?: string;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  allowedQbanks: string[];
  subscriptionSource: string;
  adminNotes?: string;
  updatedAt?: string;
}

interface OwnerSerialRevocationManagerProps {
  mode: 'serials' | 'subscriptions';
  onNotify?: (msg: string) => void;
  isDark?: boolean;
  refreshSignal?: number;
}

const REVOKE_REASON_PRESETS = [
  'Refund issued',
  'Terms of service violation',
  'Bank transfer reversal / dispute',
  'Issued by mistake',
];

function getStatusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'active':
    case 'redeemed':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'issued':
    case 'generated':
      return 'bg-blue-100 text-[#324991] dark:bg-blue-950/60 dark:text-blue-300';
    case 'revoked':
    case 'suspended':
    case 'canceled':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
    case 'expired':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export const OwnerSerialRevocationManager: React.FC<OwnerSerialRevocationManagerProps> = ({
  mode,
  onNotify,
  isDark,
  refreshSignal = 0,
}) => {
  const [serials, setSerials] = useState<SerialMetadataItem[]>([]);
  const [users, setUsers] = useState<ManagedUserSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Inline confirmation modal state (never uses window.confirm / window.alert)
  const [serialToRevoke, setSerialToRevoke] = useState<SerialMetadataItem | null>(null);
  const [userToRevoke, setUserToRevoke] = useState<ManagedUserSubscription | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [cascadeRevoke, setCascadeRevoke] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'serials') {
        const resp = await authFetch('/api/staff/serials?status=all');
        const data = await resp.json();
        if (!resp.ok) {
          setError(data.error || 'Could not load serial records.');
          return;
        }
        setSerials((data.serials || []) as SerialMetadataItem[]);
      } else {
        const resp = await authFetch('/api/admin/subscriptions');
        const data = await resp.json();
        if (!resp.ok) {
          setError(data.error || 'Could not load user subscriptions.');
          return;
        }
        setUsers((data.users || []) as ManagedUserSubscription[]);
      }
    } catch {
      setError(
        mode === 'serials'
          ? 'Network error loading serial records.'
          : 'Network error loading subscriptions.'
      );
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const filteredSerials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return serials.filter((s) => {
      if (statusFilter !== 'all' && s.status.toLowerCase() !== statusFilter) return false;
      if (!q) return true;
      return (
        s.serial_prefix.toLowerCase().includes(q) ||
        (s.base_package || '').toLowerCase().includes(q) ||
        (s.verified_payment_ref || '').toLowerCase().includes(q) ||
        (s.intended_user_email || '').toLowerCase().includes(q) ||
        (s.redeemed_by_email || '').toLowerCase().includes(q)
      );
    });
  }, [serials, searchQuery, statusFilter]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'suspended' && u.status.toLowerCase() !== 'suspended') return false;
      if (
        statusFilter === 'basic' &&
        (u.isActive || u.status.toLowerCase() === 'suspended')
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
  }, [users, searchQuery, statusFilter]);

  const openRevokeSerialModal = (serial: SerialMetadataItem) => {
    setSerialToRevoke(serial);
    setUserToRevoke(null);
    setRevokeReason('');
    setCascadeRevoke(true);
    setModalError(null);
  };

  const openRevokeUserModal = (user: ManagedUserSubscription) => {
    setUserToRevoke(user);
    setSerialToRevoke(null);
    setRevokeReason('');
    setCascadeRevoke(true);
    setModalError(null);
  };

  const closeModal = () => {
    if (submitting) return;
    setSerialToRevoke(null);
    setUserToRevoke(null);
    setModalError(null);
  };

  const handleConfirmRevokeSerial = async () => {
    if (!serialToRevoke) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const resp = await authFetch(`/api/staff/serials/${serialToRevoke.id}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: revokeReason.trim() || 'Revoked by owner',
          revokeSubscription: serialToRevoke.status === 'redeemed' ? cascadeRevoke : false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setModalError(data.error || 'Could not revoke this serial number.');
        return;
      }
      onNotify?.(
        data.subscriptionRevoked
          ? `Revoked serial ${serialToRevoke.serial_prefix} and removed the user's paid subscription access.`
          : `Revoked serial ${serialToRevoke.serial_prefix}.`
      );
      setSerialToRevoke(null);
      await loadData();
    } catch {
      setModalError('Network error while revoking serial.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRevokeUser = async () => {
    if (!userToRevoke) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const resp = await authFetch(`/api/admin/subscriptions/${userToRevoke.userId}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: revokeReason.trim() || 'Revoked by owner (refund / terms violation)',
          revokeSerials: cascadeRevoke,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setModalError(data.error || 'Could not revoke subscription.');
        return;
      }
      const serialNote =
        data.revokedSerialCount > 0
          ? ` and marked ${data.revokedSerialCount} redeemed serial${
              data.revokedSerialCount === 1 ? '' : 's'
            } revoked`
          : '';
      onNotify?.(`Revoked access for ${userToRevoke.email || 'user'}${serialNote}.`);
      setUserToRevoke(null);
      await loadData();
    } catch {
      setModalError('Network error while revoking subscription.');
    } finally {
      setSubmitting(false);
    }
  };

  const surfaceClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const inputClass = `px-3 py-2 rounded-sm border text-xs ${
    isDark
      ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400'
      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
  }`;

  return (
    <div className="space-y-4 text-xs">
      {/* Toolbar */}
      <div className={`rounded-sm border p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${surfaceClass}`}>
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              mode === 'serials'
                ? 'Search prefix, email, plan, or bank reference...'
                : 'Search user email, name, or plan...'
            }
            className={`${inputClass} w-full pl-9`}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={inputClass}
          aria-label="Filter by status"
        >
          {mode === 'serials' ? (
            <>
              <option value="all">All statuses</option>
              <option value="issued">Issued (Unused)</option>
              <option value="redeemed">Redeemed</option>
              <option value="revoked">Revoked</option>
              <option value="expired">Expired</option>
            </>
          ) : (
            <>
              <option value="all">All accounts</option>
              <option value="active">Active Paid (Pro / King)</option>
              <option value="suspended">Revoked / Suspended</option>
              <option value="basic">Basic / Free</option>
            </>
          )}
        </select>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className={`px-3 py-2 rounded-sm border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
            isDark
              ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
              : 'border-slate-300 hover:bg-slate-50 text-slate-700'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-sm border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className={`rounded-sm border overflow-hidden ${surfaceClass}`}>
        {loading ? (
          <div className="p-8 text-center text-slate-500">
            Loading {mode === 'serials' ? 'serial numbers' : 'subscriptions'}...
          </div>
        ) : mode === 'serials' ? (
          filteredSerials.length === 0 ? (
            <div className="p-8 text-center text-slate-500 space-y-1">
              <KeyRound className="w-6 h-6 mx-auto text-slate-400" />
              <div className="font-semibold">No serial numbers match your filter.</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="py-2.5 px-3">Serial Prefix</th>
                    <th className="py-2.5 px-3">Plan &amp; Term</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">User / Ref</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredSerials.map((serial) => {
                    const isRevoked = serial.status === 'revoked';
                    const isRedeemed = serial.status === 'redeemed';
                    return (
                      <tr key={serial.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                          {serial.serial_prefix}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold">{serial.base_package || 'Pro'}</div>
                          <div className="text-[11px] text-slate-500">
                            {serial.duration_months} mo
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-sm text-[10px] font-bold uppercase ${getStatusBadgeClass(
                              serial.status
                            )}`}
                          >
                            {serial.status}
                          </span>
                          {isRevoked && serial.revoke_reason && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[180px] truncate" title={serial.revoke_reason}>
                              {serial.revoke_reason}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium truncate max-w-[200px]">
                            {serial.redeemed_by_email || serial.intended_user_email || 'Unassigned'}
                          </div>
                          {serial.verified_payment_ref && (
                            <div className="text-[10px] text-slate-500 truncate max-w-[200px]">
                              Ref: {serial.verified_payment_ref}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {serial.redeemed_at
                            ? `Used ${new Date(serial.redeemed_at).toLocaleDateString()}`
                            : serial.revoked_at
                            ? `Revoked ${new Date(serial.revoked_at).toLocaleDateString()}`
                            : new Date(serial.issued_at || serial.created_at).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {isRevoked ? (
                            <span className="text-[11px] text-slate-400 font-medium">Revoked</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openRevokeSerialModal(serial)}
                              className="px-2.5 py-1.5 rounded-sm bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>{isRedeemed ? 'Revoke & Suspend' : 'Revoke'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-slate-500 space-y-1">
            <CheckCircle2 className="w-6 h-6 mx-auto text-slate-400" />
            <div className="font-semibold">No user subscriptions match your filter.</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="py-2.5 px-3">Account</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Expires</th>
                  <th className="py-2.5 px-3">Unlocked QBanks</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const canRevoke =
                    u.isActive ||
                    (u.allowedQbanks && u.allowedQbanks.length > 0) ||
                    (u.status !== 'suspended' &&
                      !['free', 'basic'].includes((u.planTier || '').toLowerCase()));
                  return (
                    <tr key={u.userId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{u.email || '—'}</div>
                        <div className="text-[10px] text-slate-500">{u.fullName}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                        {u.planName || 'Basic'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-sm text-[10px] font-bold uppercase ${getStatusBadgeClass(
                            u.status
                          )}`}
                        >
                          {u.status}
                        </span>
                        {u.status === 'suspended' && u.adminNotes && (
                          <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[180px] truncate" title={u.adminNotes}>
                            {u.adminNotes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        {u.expiresAt ? new Date(u.expiresAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {u.allowedQbanks && u.allowedQbanks.length > 0
                          ? u.allowedQbanks.join(', ')
                          : 'Basic only'}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {canRevoke ? (
                          <button
                            type="button"
                            onClick={() => openRevokeUserModal(u)}
                            className="px-2.5 py-1.5 rounded-sm bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <UserX className="w-3 h-3" />
                            <span>Revoke Access</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-medium">
                            {u.status === 'suspended' ? 'Revoked' : 'Free Basic'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {(serialToRevoke || userToRevoke) && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`w-full max-w-md rounded-sm border shadow-xl overflow-hidden ${surfaceClass}`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-rose-50 dark:bg-rose-950/40">
              <div className="flex items-center gap-2 font-bold text-sm text-rose-800 dark:text-rose-200">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  {serialToRevoke
                    ? serialToRevoke.status === 'redeemed'
                      ? 'Revoke Serial & Subscription'
                      : 'Revoke Unused Serial'
                    : 'Revoke User Subscription'}
                </span>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={submitting}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {serialToRevoke ? (
                  serialToRevoke.status === 'redeemed' ? (
                    <>
                      Serial <strong className="font-mono">{serialToRevoke.serial_prefix}</strong>{' '}
                      was redeemed by{' '}
                      <strong>{serialToRevoke.redeemed_by_email || 'a student account'}</strong>.
                      Revoking it will block the serial permanently and (if checked below) downgrade
                      the user back to Basic and lock paid QBanks immediately.
                    </>
                  ) : (
                    <>
                      Revoking unused serial{' '}
                      <strong className="font-mono">{serialToRevoke.serial_prefix}</strong> prevents
                      anyone from activating it later.
                    </>
                  )
                ) : (
                  <>
                    This immediately removes paid access for{' '}
                    <strong>{userToRevoke?.email}</strong> ({userToRevoke?.planName}), locks all
                    paid QBanks, and returns the account to suspended/Basic access.
                  </>
                )}
              </p>

              <div className="space-y-2">
                <label className="block font-bold text-xs">Reason (saved in audit log)</label>
                <div className="flex flex-wrap gap-1.5">
                  {REVOKE_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRevokeReason(preset)}
                      className={`px-2 py-1 rounded-sm border text-[11px] font-medium cursor-pointer ${
                        revokeReason === preset
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : isDark
                          ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Optional details (e.g. Refund processed via bank transfer #1234)"
                  className={`${inputClass} w-full resize-none`}
                />
              </div>

              {(userToRevoke || serialToRevoke?.status === 'redeemed') && (
                <label className="flex items-start gap-2.5 p-3 rounded-sm border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cascadeRevoke}
                    onChange={(e) => setCascadeRevoke(e.target.checked)}
                    className="mt-0.5 accent-rose-600"
                  />
                  <span className="text-[11px] leading-snug text-amber-900 dark:text-amber-200">
                    {serialToRevoke
                      ? 'Also revoke this user’s active subscription and lock all paid QBanks immediately'
                      : 'Also mark all serial numbers redeemed by this user as revoked'}
                  </span>
                </label>
              )}

              {modalError && (
                <div className="p-2.5 rounded-sm bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 flex items-start gap-2 text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className={`px-3.5 py-2 rounded-sm border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    isDark
                      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void (serialToRevoke
                      ? handleConfirmRevokeSerial()
                      : handleConfirmRevokeUser())
                  }
                  disabled={submitting}
                  className="px-4 py-2 rounded-sm bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {submitting ? 'Revoking...' : 'Confirm Revoke'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
