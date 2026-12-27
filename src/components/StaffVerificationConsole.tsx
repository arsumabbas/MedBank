/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  FileText,
  History,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuthUser,
  ManualPaymentRequestItem,
  PaymentVerificationLogEntry,
  SerialMetadataItem,
} from '../types';
import { authFetch } from '../lib/authClient';
import { formatMinorUnits } from '../lib/manualBilling';
import { DirectSerialGeneratorPanel } from './DirectSerialGeneratorPanel';

interface StaffVerificationConsoleProps {
  authUser: AuthUser | null;
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

const REQUEST_STATUS_STYLE: Record<string, string> = {
  submitted: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200',
  under_review: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  more_info_required: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  cancelled: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const StaffVerificationConsole: React.FC<StaffVerificationConsoleProps> = ({
  authUser,
  onNotify,
  isDark,
}) => {
  const [activeTab, setActiveTab] = useState<'requests' | 'serials' | 'generate'>('requests');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [requests, setRequests] = useState<ManualPaymentRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  const [serialStatusFilter, setSerialStatusFilter] = useState<string>('all');
  const [serials, setSerials] = useState<SerialMetadataItem[]>([]);
  const [loadingSerials, setLoadingSerials] = useState(false);

  const [banner, setBanner] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);

  // Selected request for review / logs / serial issuance
  const [reviewModal, setReviewModal] = useState<{
    item: ManualPaymentRequestItem;
    decision: 'under_review' | 'more_info_required' | 'reject' | 'approve';
    staffNotes: string;
    message: string;
  } | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  const [logsModal, setLogsModal] = useState<{
    requestCode: string;
    logs: PaymentVerificationLogEntry[];
  } | null>(null);

  const [receiptModal, setReceiptModal] = useState<{
    title: string;
    url: string;
    mime: string;
  } | null>(null);

  // One-time Plaintext Serial Modal
  const [issuedSerialModal, setIssuedSerialModal] = useState<{
    serialCode: string;
    serialPrefix: string;
    recipientEmail: string | null;
    emailResult?: { sent: boolean; configured: boolean; message: string } | null;
    title: string;
  } | null>(null);

  // Revoke confirmation modal
  const [revokeModal, setRevokeModal] = useState<{
    serial: SerialMetadataItem;
    reason: string;
  } | null>(null);
  const [processingSerialId, setProcessingSerialId] = useState<string | null>(null);

  const isAllowed = Boolean(authUser?.isOwner || authUser?.isStaff);
  const canReview = Boolean(authUser?.isOwner || authUser?.staffPermissions?.reviewPayments);
  const canIssue = Boolean(authUser?.isOwner || authUser?.staffPermissions?.issueSerials);
  const canRevoke = Boolean(authUser?.isOwner || authUser?.staffPermissions?.revokeSerials);

  const loadRequests = async () => {
    if (!isAllowed) return;
    setLoadingRequests(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter && statusFilter !== 'all') qs.set('status', statusFilter);
      if (searchTerm.trim()) qs.set('q', searchTerm.trim());
      const resp = await authFetch(`/api/staff/payment-requests?${qs.toString()}`);
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to load payment queue.' });
      } else {
        setRequests(data.requests || []);
      }
    } catch {
      setBanner({ kind: 'err', text: 'Network error loading payment queue.' });
    } finally {
      setLoadingRequests(false);
    }
  };

  const loadSerials = async () => {
    if (!isAllowed) return;
    setLoadingSerials(true);
    try {
      const qs =
        serialStatusFilter !== 'all'
          ? `?status=${encodeURIComponent(serialStatusFilter)}`
          : '';
      const resp = await authFetch(`/api/staff/serials${qs}`);
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to load serial records.' });
      } else {
        setSerials(data.serials || []);
      }
    } catch {
      setBanner({ kind: 'err', text: 'Network error loading serial records.' });
    } finally {
      setLoadingSerials(false);
    }
  };

  useEffect(() => {
    if (isAllowed) {
      void loadRequests();
    }
  }, [isAllowed, statusFilter]);

  useEffect(() => {
    if (isAllowed && activeTab === 'serials') {
      void loadSerials();
    }
  }, [isAllowed, activeTab, serialStatusFilter]);

  useEffect(() => {
    return () => {
      if (receiptModal?.url) URL.revokeObjectURL(receiptModal.url);
    };
  }, [receiptModal?.url]);

  const handleOpenLogs = async (item: ManualPaymentRequestItem) => {
    try {
      const resp = await authFetch(
        `/api/staff/payment-requests/${encodeURIComponent(item.id)}/logs`
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Unable to load verification logs.' });
        return;
      }
      setLogsModal({
        requestCode: item.request_code,
        logs: data.logs || [],
      });
    } catch {
      setBanner({ kind: 'err', text: 'Network error loading verification logs.' });
    }
  };

  const handleOpenReceipt = async (item: ManualPaymentRequestItem) => {
    try {
      const resp = await authFetch(
        `/api/billing/manual/requests/${encodeURIComponent(item.id)}/receipt`
      );
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        setBanner({ kind: 'err', text: err.error || 'Could not load receipt.' });
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      setReceiptModal({
        title: `Receipt · ${item.request_code} (${item.user_email || ''})`,
        url,
        mime: blob.type || item.receipt_mime_type || 'application/octet-stream',
      });
    } catch {
      setBanner({ kind: 'err', text: 'Network error loading receipt.' });
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModal) return;
    setSubmittingReview(true);
    try {
      const resp = await authFetch(
        `/api/staff/payment-requests/${encodeURIComponent(reviewModal.item.id)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision: reviewModal.decision,
            staffNotes: reviewModal.staffNotes.trim() || undefined,
            rejectionReason:
              reviewModal.decision === 'reject' ? reviewModal.message.trim() : undefined,
            moreInfoMessage:
              reviewModal.decision === 'more_info_required'
                ? reviewModal.message.trim()
                : undefined,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Review action failed.' });
        return;
      }
      onNotify?.(`Updated ${reviewModal.item.request_code} -> ${reviewModal.decision}.`);
      setReviewModal(null);
      await loadRequests();
    } catch {
      setBanner({ kind: 'err', text: 'Network error submitting payment decision.' });
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleIssueSerial = async (item: ManualPaymentRequestItem) => {
    setProcessingSerialId(item.id);
    setBanner(null);
    try {
      const resp = await authFetch(
        `/api/staff/payment-requests/${encodeURIComponent(item.id)}/issue-serial`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sendEmail: true }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not issue serial.' });
        return;
      }
      setIssuedSerialModal({
        title: `Serial Issued · ${item.request_code}`,
        serialCode: data.serialCode,
        serialPrefix: data.serial?.serial_prefix || '',
        recipientEmail: item.user_email,
        emailResult: data.emailResult,
      });
      onNotify?.(`Issued activation serial for ${item.user_email || item.request_code}.`);
      await loadRequests();
      if (activeTab === 'serials') await loadSerials();
    } catch {
      setBanner({ kind: 'err', text: 'Network error issuing serial.' });
    } finally {
      setProcessingSerialId(null);
    }
  };

  const handleReissueSerial = async (serial: SerialMetadataItem) => {
    setProcessingSerialId(serial.id);
    setBanner(null);
    try {
      const resp = await authFetch(
        `/api/staff/serials/${encodeURIComponent(serial.id)}/reissue`,
        { method: 'POST' }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to reissue serial.' });
        return;
      }
      setIssuedSerialModal({
        title: `Replacement Serial Issued (Old Serial Revoked)`,
        serialCode: data.serialCode,
        serialPrefix: data.serial?.serial_prefix || '',
        recipientEmail: serial.intended_user_email,
        emailResult: null,
      });
      onNotify?.('Replacement serial issued and old unused serial revoked.');
      await loadSerials();
    } catch {
      setBanner({ kind: 'err', text: 'Network error reissuing serial.' });
    } finally {
      setProcessingSerialId(null);
    }
  };

  const handleConfirmRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeModal) return;
    setProcessingSerialId(revokeModal.serial.id);
    try {
      const resp = await authFetch(
        `/api/staff/serials/${encodeURIComponent(revokeModal.serial.id)}/revoke`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: revokeModal.reason.trim() }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to revoke serial.' });
        return;
      }
      onNotify?.(`Revoked serial ${revokeModal.serial.serial_prefix}.`);
      setRevokeModal(null);
      await loadSerials();
    } catch {
      setBanner({ kind: 'err', text: 'Network error revoking serial.' });
    } finally {
      setProcessingSerialId(null);
    }
  };

  const cardSurface = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  if (!isAllowed) {
    return (
      <div className={`max-w-2xl mx-auto p-6 rounded-xl border text-center space-y-2 ${cardSurface}`}>
        <ShieldCheck className="w-8 h-8 text-rose-500 mx-auto" />
        <h1 className="text-base font-black">Restricted Verification Portal</h1>
        <p className="text-xs text-slate-500">
          This workspace is restricted to verified Payment Verification Staff and the application Owner. Pricing settings, bank details, staff management, and QBank uploads remain strictly Owner-only.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 select-none font-arial-greek">
      {/* Header Banner */}
      <div className="rounded-lg bg-[#1963b3] text-white p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-blue-200">
            {authUser?.isOwner ? 'Owner & Staff Verification Desk' : 'Payment Staff Desk'}
          </div>
          <h1 className="text-xl sm:text-2xl font-black mt-1">
            Payment Verification &amp; Serial Licensing Console
          </h1>
          <p className="text-xs text-blue-100 mt-1 max-w-2xl">
            Inspect bank transfer receipts, log verification outcomes, and issue single-use subscription serials. Pricing rules and bank settings remain restricted to the Owner.
          </p>
        </div>

        <button
          type="button"
          onClick={() => (activeTab === 'requests' ? void loadRequests() : void loadSerials())}
          className="px-3.5 py-2 rounded bg-white text-[#1963b3] hover:bg-blue-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start md:self-center whitespace-nowrap"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingRequests || loadingSerials ? 'animate-spin' : ''}`}
          />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Console Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'requests'
              ? 'bg-[#1963b3] text-white'
              : isDark
              ? 'bg-slate-900 border border-slate-800 text-slate-300'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>Payment Requests Queue</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('serials')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'serials'
              ? 'bg-[#1963b3] text-white'
              : isDark
              ? 'bg-slate-900 border border-slate-800 text-slate-300'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>Issued Serials Lifecycle</span>
        </button>

        {canIssue && (
          <button
            type="button"
            onClick={() => setActiveTab('generate')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'generate'
                ? 'bg-[#1963b3] text-white'
                : isDark
                ? 'bg-slate-900 border border-slate-800 text-slate-300'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Generate Serials</span>
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${
            banner.kind === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* QUEUE TAB */}
      {activeTab === 'requests' && (
        <div className={`rounded-lg border p-5 space-y-4 ${cardSurface}`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-500">Status:</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                }`}
              >
                <option value="all">All Statuses</option>
                <option value="submitted">Submitted</option>
                <option value="under_review">Under Review</option>
                <option value="more_info_required">More Info Required</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadRequests();
              }}
              className="flex flex-row items-stretch w-full sm:w-80"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search email, REQ-..., or TID..."
                  className={`w-full min-h-[34px] pl-8 pr-3 py-1.5 rounded-l-lg rounded-r-none border border-r-0 text-xs outline-none ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 text-white focus:border-blue-500'
                      : 'bg-white border-slate-300 focus:border-[#324991]'
                  }`}
                />
              </div>
              <button
                type="submit"
                className="shrink-0 min-h-[34px] px-3.5 py-1.5 rounded-r-lg rounded-l-none bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Filter
              </button>
            </form>
          </div>

          {loadingRequests ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading submitted bank payment requests...
            </div>
          ) : requests.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No payment requests match the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((item) => {
                const statusCls =
                  REQUEST_STATUS_STYLE[item.status] || 'bg-slate-100 text-slate-700';
                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-lg border space-y-3 text-xs ${
                      isDark ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-[#1963b3] dark:text-blue-400">
                          {item.request_code}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${statusCls}`}>
                          {item.status.replace(/_/g, ' ')}
                        </span>
                        {item.duplicate_ref_flagged && (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 text-[10px] font-bold inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            Duplicate Tx Ref Flagged
                          </span>
                        )}
                      </div>

                      <div className="font-mono font-black text-sm tabular-nums">
                        {formatMinorUnits(item.calculated_total_minor, item.currency)}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500">Student:</span>{' '}
                        <strong>{item.user_email || item.user_id}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Tx Ref:</span>{' '}
                        <span className="font-mono font-bold">{item.transaction_reference}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Payment Date:</span>{' '}
                        <span className="tabular-nums">{item.payment_date}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Package:</span>{' '}
                        <span className="capitalize">
                          {item.request_type}
                          {item.duration_months > 0 ? ` · ${item.duration_months}m` : ''}
                        </span>
                      </div>
                    </div>

                    {item.sender_name || item.student_notes ? (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {item.sender_name && <span>Sender: <strong>{item.sender_name}</strong> · </span>}
                        {item.student_notes && <span>Notes: {item.student_notes}</span>}
                      </div>
                    ) : null}

                    {/* Action Toolbar */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-700/70">
                      {item.receipt_storage_path && (
                        <button
                          type="button"
                          onClick={() => void handleOpenReceipt(item)}
                          className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-white dark:hover:bg-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect Receipt</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleOpenLogs(item)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-white dark:hover:bg-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>Audit Logs</span>
                      </button>

                      {canReview && !['approved', 'cancelled'].includes(item.status) && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setReviewModal({
                                item,
                                decision: 'under_review',
                                staffNotes: item.staff_notes || '',
                                message: '',
                              })
                            }
                            className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Mark Under Review
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReviewModal({
                                item,
                                decision: 'more_info_required',
                                staffNotes: item.staff_notes || '',
                                message: '',
                              })
                            }
                            className="px-2.5 py-1.5 rounded bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Request More Info
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReviewModal({
                                item,
                                decision: 'reject',
                                staffNotes: item.staff_notes || '',
                                message: '',
                              })
                            }
                            className="px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Reject
                          </button>
                          {item.status !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() =>
                                setReviewModal({
                                  item,
                                  decision: 'approve',
                                  staffNotes: item.staff_notes || '',
                                  message: '',
                                })
                              }
                              className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve Payment</span>
                            </button>
                          )}
                        </>
                      )}

                      {canIssue && item.status === 'approved' && (
                        <button
                          type="button"
                          disabled={processingSerialId === item.id}
                          onClick={() => void handleIssueSerial(item)}
                          className="px-3 py-1.5 rounded bg-[#1963b3] hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>
                            {processingSerialId === item.id
                              ? 'Generating...'
                              : 'Issue Serial Number'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* DIRECT / BATCH SERIAL GENERATOR TAB */}
      {activeTab === 'generate' && canIssue && (
        <DirectSerialGeneratorPanel
          onNotify={onNotify}
          onBatchGenerated={() => {
            void loadSerials();
          }}
          isDark={isDark}
        />
      )}

      {/* SERIAL LIFECYCLE TAB */}
      {activeTab === 'serials' && (
        <div className={`rounded-lg border p-5 space-y-4 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              Plaintext serials are displayed once at creation and are stored exclusively as HMAC hashes. Unused serials can be reissued or revoked.
            </div>
            <select
              value={serialStatusFilter}
              onChange={(e) => setSerialStatusFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
              }`}
            >
              <option value="all">All Serials</option>
              <option value="issued">Issued (Unused)</option>
              <option value="redeemed">Redeemed</option>
              <option value="revoked">Revoked</option>
              <option value="expired">Expired</option>
            </select>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Masked Serial</th>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Package</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Issued / Redeemed</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {serials.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">
                      {loadingSerials ? 'Loading serial inventory...' : 'No serial records found.'}
                    </td>
                  </tr>
                ) : (
                  serials.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-mono font-bold">{s.serial_prefix}</td>
                      <td className="py-2.5 px-3">
                        <div>{s.intended_user_email || 'Unassigned'}</div>
                        <div className="text-[10px] text-slate-400">Ref: {s.verified_payment_ref || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {s.base_package}
                        {s.duration_months > 0 ? ` · ${s.duration_months}m` : ''}
                      </td>
                      <td className="py-2.5 px-3 font-bold uppercase">{s.status}</td>
                      <td className="py-2.5 px-3 text-slate-500">
                        <div>Issued {new Date(s.issued_at).toLocaleDateString()}</div>
                        {s.redeemed_at && (
                          <div className="text-emerald-600 dark:text-emerald-400">
                            Redeemed {new Date(s.redeemed_at).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                        {s.status !== 'redeemed' && canIssue && canRevoke && (
                          <button
                            type="button"
                            disabled={processingSerialId === s.id}
                            onClick={() => void handleReissueSerial(s)}
                            className="px-2.5 py-1 rounded bg-[#1963b3] text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reissue Unused</span>
                          </button>
                        )}
                        {s.status !== 'redeemed' && s.status !== 'revoked' && canRevoke && (
                          <button
                            type="button"
                            disabled={processingSerialId === s.id}
                            onClick={() => setRevokeModal({ serial: s, reason: '' })}
                            className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REVIEW DECISION MODAL */}
      {reviewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-xl border p-5 space-y-4 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black capitalize">
                {reviewModal.decision.replace(/_/g, ' ')} · {reviewModal.item.request_code}
              </h3>
              <button
                type="button"
                onClick={() => setReviewModal(null)}
                className="cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReview} className="space-y-3 text-xs">
              {(reviewModal.decision === 'reject' ||
                reviewModal.decision === 'more_info_required') && (
                <div>
                  <label className="block font-bold mb-1">
                    {reviewModal.decision === 'reject'
                      ? 'Rejection Reason (Sent to student) *'
                      : 'Clarification Message (Sent to student) *'}
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={reviewModal.message}
                    onChange={(e) =>
                      setReviewModal((prev) =>
                        prev ? { ...prev, message: e.target.value } : null
                      )
                    }
                    placeholder="Provide clear instructions for the student..."
                    className={`w-full px-3 py-2 rounded-lg border ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  />
                </div>
              )}

              <div>
                <label className="block font-bold mb-1">Internal Staff Audit Note</label>
                <textarea
                  rows={2}
                  value={reviewModal.staffNotes}
                  onChange={(e) =>
                    setReviewModal((prev) =>
                      prev ? { ...prev, staffNotes: e.target.value } : null
                    )
                  }
                  placeholder="Optional bank statement match notes..."
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewModal(null)}
                  className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="px-4 py-2 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                >
                  {submittingReview ? 'Saving...' : 'Confirm Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ONE-TIME PLAINTEXT SERIAL DISPLAY MODAL */}
      {issuedSerialModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-xl border p-6 space-y-4 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">{issuedSerialModal.title}</h3>
              <button
                type="button"
                onClick={() => setIssuedSerialModal(null)}
                className="cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-2">
              <div className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Single-Use Activation Serial (Displayed Once)
              </div>
              <div className="text-xl font-mono font-black tracking-wider text-slate-900 dark:text-white select-all">
                {issuedSerialModal.serialCode}
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(issuedSerialModal.serialCode);
                  onNotify?.('Plaintext serial code copied.');
                }}
                className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Serial Code</span>
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              {issuedSerialModal.recipientEmail && (
                <div>
                  Assigned student: <strong>{issuedSerialModal.recipientEmail}</strong>
                </div>
              )}
              {issuedSerialModal.emailResult && (
                <div>
                  Email delivery:{' '}
                  <strong>
                    {issuedSerialModal.emailResult.sent
                      ? 'Sent cleanly'
                      : issuedSerialModal.emailResult.message}
                  </strong>
                </div>
              )}
              <div className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold pt-1">
                Important: Only a masked prefix ({issuedSerialModal.serialPrefix}) is retained after closing this window. Send the code to the student now if email is disabled.
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIssuedSerialModal(null)}
              className="w-full py-2.5 rounded-lg bg-[#1963b3] text-white font-bold text-xs cursor-pointer"
            >
              Done &amp; Close
            </button>
          </div>
        </div>
      )}

      {/* REVOKE MODAL */}
      {revokeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-xl border p-5 space-y-4 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black">
                Revoke Serial · {revokeModal.serial.serial_prefix}
              </h3>
              <button type="button" onClick={() => setRevokeModal(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmRevoke} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Revocation Reason</label>
                <input
                  type="text"
                  required
                  value={revokeModal.reason}
                  onChange={(e) =>
                    setRevokeModal((prev) =>
                      prev ? { ...prev, reason: e.target.value } : null
                    )
                  }
                  placeholder="e.g. Refund processed or duplicate issuance"
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevokeModal(null)}
                  className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Confirm Revoke
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIT LOGS MODAL */}
      {logsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl rounded-xl border p-5 space-y-4 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black">
                Verification Audit Timeline · {logsModal.requestCode}
              </h3>
              <button type="button" onClick={() => setLogsModal(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto space-y-2 text-xs">
              {logsModal.logs.length === 0 ? (
                <div className="py-6 text-center text-slate-500">No log entries recorded.</div>
              ) : (
                logsModal.logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase text-[#1963b3] dark:text-blue-400">
                        {log.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      Actor: <strong>{log.actor_email || log.actor_role}</strong> ({log.actor_role})
                    </div>
                    {log.notes && <div className="text-slate-700 dark:text-slate-200">{log.notes}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT VIEWER MODAL */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl rounded-xl border overflow-hidden shadow-2xl ${cardSurface}`}>
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="font-bold text-sm truncate">{receiptModal.title}</div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[75vh] overflow-auto flex justify-center bg-slate-100 dark:bg-slate-950">
              {receiptModal.mime.includes('pdf') ? (
                <iframe
                  title={receiptModal.title}
                  src={receiptModal.url}
                  className="w-full h-[65vh] rounded border border-slate-300 dark:border-slate-700"
                />
              ) : (
                <img
                  src={receiptModal.url}
                  alt={receiptModal.title}
                  className="max-w-full max-h-[65vh] object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
