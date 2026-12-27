/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Eye,
  FileText,
  History,
  KeyRound,
  Landmark,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  AuthUser,
  BankTransferPublicConfig,
  ManualPaymentRequestItem,
  ManualPricingConfig,
  ManualQuoteResponse,
  ManualRequestType,
  QBankAddonPricingItem,
  StudentSubscriptionDashboardData,
  SubscriptionDurationCode,
} from '../types';
import { authFetch } from '../lib/authClient';
import {
  formatMinorUnits,
  formatSerialGrouping,
  readFileAsDataUrl,
} from '../lib/manualBilling';
import { PlanTierBadge } from './PlanTierBadge';

export type SubscriptionSubTab = 'overview' | 'bank-transfer' | 'activate-serial';

interface ManualSubscriptionViewProps {
  authUser: AuthUser | null;
  initialTab?: SubscriptionSubTab;
  onOpenAuth: (mode?: 'login' | 'signup', nextPath?: string) => void;
  onRefreshSession?: () => Promise<void> | void;
  onOpenVault?: () => void;
  onOpenLegal?: (tab?: string) => void;
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

const DURATION_OPTIONS: Array<{
  code: SubscriptionDurationCode;
  title: string;
  subtitle: string;
  months: number;
}> = [
  { code: '6m', title: '6 Months', subtitle: 'Focused exam block', months: 6 },
  { code: '1y', title: '1 Year', subtitle: 'Full 12-month study cycle', months: 12 },
  { code: '2y', title: '2 Years', subtitle: 'Extended multi-step preparation', months: 24 },
];

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  submitted: {
    label: 'Submitted · Pending Verification',
    cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200',
  },
  under_review: {
    label: 'Under Staff Review',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  },
  more_info_required: {
    label: 'More Info Required',
    cls: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200',
  },
  approved: {
    label: 'Approved',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  rejected: {
    label: 'Rejected',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  },
  cancelled: {
    label: 'Cancelled',
    cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

export const ManualSubscriptionView: React.FC<ManualSubscriptionViewProps> = ({
  authUser,
  initialTab = 'overview',
  onOpenAuth,
  onRefreshSession,
  onOpenVault,
  onOpenLegal,
  onNotify,
  isDark,
}) => {
  const [subTab, setSubTab] = useState<SubscriptionSubTab>(initialTab);
  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<StudentSubscriptionDashboardData | null>(null);
  const [publicConfig, setPublicConfig] = useState<{
    pricingConfig: ManualPricingConfig;
    bankConfig: BankTransferPublicConfig;
    catalogQbanks: QBankAddonPricingItem[];
  } | null>(null);
  const [banner, setBanner] = useState<{
    kind: 'ok' | 'warn' | 'err' | 'info';
    text: string;
  } | null>(null);

  // Bank Checkout Selection State
  const [requestType, setRequestType] = useState<ManualRequestType>('new');
  const [durationCode, setDurationCode] = useState<SubscriptionDurationCode>('1y');
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [serverQuote, setServerQuote] = useState<ManualQuoteResponse | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  // Payment Submission Form State
  const [txReference, setTxReference] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [senderName, setSenderName] = useState('');
  const [studentNotes, setStudentNotes] = useState('');
  const [receiptFilename, setReceiptFilename] = useState<string>('');
  const [receiptBase64, setReceiptBase64] = useState<string>('');
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Resubmission Drawer State
  const [resubmitTarget, setResubmitTarget] = useState<ManualPaymentRequestItem | null>(null);
  const [resubmitTxRef, setResubmitTxRef] = useState('');
  const [resubmitPayDate, setResubmitPayDate] = useState('');
  const [resubmitSender, setResubmitSender] = useState('');
  const [resubmitNotes, setResubmitNotes] = useState('');
  const [resubmitFileBase64, setResubmitFileBase64] = useState('');
  const [resubmitFileName, setResubmitFileName] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  // Receipt Preview Modal State
  const [receiptModal, setReceiptModal] = useState<{
    title: string;
    url: string;
    mime: string;
  } | null>(null);

  // Serial Activation State
  const [serialInput, setSerialInput] = useState('');
  const [validatingSerial, setValidatingSerial] = useState(false);
  const [redeemingSerial, setRedeemingSerial] = useState(false);
  const [serialPreview, setSerialPreview] = useState<{
    serialPrefix: string;
    requestType: ManualRequestType;
    durationCode: SubscriptionDurationCode | null;
    durationMonths: number;
    basePackage: string;
    includedQbanks: string[];
    addonQbanks: string[];
    currency: string;
    approvedAmountMinor: number;
    isAccountBound: boolean;
    serialExpiresAt: string | null;
  } | null>(null);
  const [serialError, setSerialError] = useState<string | null>(null);
  const [activationResult, setActivationResult] = useState<{
    message: string;
    expiresAt: string;
    allowedQbanks: string[];
    serialPrefix: string;
  } | null>(null);
  const [showSerialFormWhenActive, setShowSerialFormWhenActive] = useState(false);
  const [showAllCatalogQbanks, setShowAllCatalogQbanks] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      if (authUser) {
        const resp = await authFetch('/api/subscriptions/dashboard');
        if (resp.ok) {
          const data = (await resp.json()) as StudentSubscriptionDashboardData;
          setDashboard(data);
          setPublicConfig({
            pricingConfig: data.pricingConfig,
            bankConfig: data.bankConfig,
            catalogQbanks: data.catalogQbanks,
          });
          setLoading(false);
          return;
        }
      }
      const pubResp = await fetch('/api/billing/manual/config', { credentials: 'include' });
      if (pubResp.ok) {
        const data = await pubResp.json();
        setPublicConfig(data);
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [authUser?.id]);

  // Clean up blob preview URLs on close/unmount
  useEffect(() => {
    return () => {
      if (receiptModal?.url) {
        URL.revokeObjectURL(receiptModal.url);
      }
    };
  }, [receiptModal?.url]);

  const pricingConfig = dashboard?.pricingConfig || publicConfig?.pricingConfig || null;
  const bankConfig = dashboard?.bankConfig || publicConfig?.bankConfig || null;
  const catalogQbanks = useMemo(
    () => dashboard?.catalogQbanks ?? publicConfig?.catalogQbanks ?? [],
    [dashboard?.catalogQbanks, publicConfig?.catalogQbanks]
  );

  const sub = dashboard?.subscription || authUser?.subscription || null;
  const subPlanKey = String(sub?.planTier || sub?.planName || '').trim().toLowerCase();
  const isPaidProOrKing = Boolean(
    sub?.isActive &&
      (subPlanKey === 'pro' ||
        subPlanKey === 'king' ||
        subPlanKey === 'plus' ||
        subPlanKey === 'premium' ||
        subPlanKey.includes('pro') ||
        subPlanKey.includes('king'))
  );
  const hasPaidActiveSub =
    Boolean(sub?.isActive) &&
    Boolean(sub?.planTier && sub.planTier !== 'free' && sub.planTier !== 'invalid');
  const isActiveSubscriber = Boolean(authUser?.isOwner || isPaidProOrKing);
  const displayPlanName = authUser?.isOwner
    ? 'Owner'
    : isPaidProOrKing
    ? subPlanKey.includes('king') || subPlanKey === 'premium'
      ? 'King'
      : 'Pro'
    : authUser
    ? 'Basic'
    : 'Guest';
  const formatDisplayDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };
  const computedDaysRemaining = useMemo(() => {
    if (typeof dashboard?.daysRemaining === 'number') return dashboard.daysRemaining;
    if (!sub?.expiresAt) return null;
    const ms = new Date(sub.expiresAt).getTime() - Date.now();
    if (Number.isNaN(ms)) return null;
    return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
  }, [dashboard?.daysRemaining, sub?.expiresAt]);
  const isCatalogItemUnlocked = (item: QBankAddonPricingItem): boolean => {
    if (authUser?.isOwner) return true;
    const explicitEnt = (dashboard?.entitlements || []).find(
      (e) => e.qbank_slug === item.qbankSlug && e.status === 'active'
    );
    return Boolean(
      item.requiredPlan === 'free' ||
        (item.requiredPlan === 'basic' && authUser && sub?.status !== 'suspended') ||
        (sub?.isActive && ((sub?.allowedQbanks || []).includes(item.qbankSlug) || explicitEnt))
    );
  };
  const unlockedCatalogItems = catalogQbanks.filter(isCatalogItemUnlocked);
  const lockedCatalogItems = catalogQbanks.filter((item) => !isCatalogItemUnlocked(item));
  const unlockedCount = authUser?.isOwner
    ? catalogQbanks.length
    : Math.max(unlockedCatalogItems.length, (sub?.allowedQbanks || []).length);
  const configuredDurations = useMemo(() => {
    if (!pricingConfig) return [];
    return DURATION_OPTIONS.map((opt) => {
      const enabled =
        opt.code === '6m'
          ? pricingConfig.duration6mEnabled
          : opt.code === '1y'
          ? pricingConfig.duration1yEnabled
          : pricingConfig.duration2yEnabled;
      const priceMinor =
        opt.code === '6m'
          ? pricingConfig.price6mMinor
          : opt.code === '1y'
          ? pricingConfig.price1yMinor
          : pricingConfig.price2yMinor;
      return { ...opt, enabled, priceMinor };
    }).filter((opt) => opt.enabled && Boolean(opt.priceMinor));
  }, [pricingConfig]);
  const latestRedeemedSerial = useMemo(
    () => (dashboard?.serials || []).find((s) => Boolean(s.redeemed_at)) || null,
    [dashboard?.serials]
  );

  // Consolidate Activate Key content inside Plans once user holds an active Pro/King subscription
  useEffect(() => {
    if (isActiveSubscriber && subTab === 'activate-serial') {
      setSubTab('overview');
    }
  }, [isActiveSubscriber, subTab]);

  // Auto-update server quote whenever requestType / duration / addons change
  useEffect(() => {
    if (!authUser || subTab !== 'bank-transfer' || !pricingConfig) {
      setServerQuote(null);
      setQuoteError(null);
      return;
    }

    let cancelled = false;
    setQuoting(true);
    setQuoteError(null);
    void (async () => {
      try {
        const resp = await authFetch('/api/billing/manual/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestType,
            durationCode: requestType === 'addon' ? null : durationCode,
            addonSlugs: selectedAddons,
          }),
        });
        const data = (await resp.json()) as ManualQuoteResponse;
        if (!cancelled) {
          if (resp.ok && data.ok) {
            setServerQuote(data);
            setQuoteError(null);
          } else {
            setServerQuote(null);
            setQuoteError(data.error || 'Selected package pricing is not ready yet.');
          }
        }
      } catch {
        if (!cancelled) {
          setServerQuote(null);
          setQuoteError('Unable to calculate quote right now.');
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUser?.id, subTab, requestType, durationCode, selectedAddons.join(','), pricingConfig?.version]);

  // Eligible add-ons: available & active & addon enabled & not already in the 3 base included QBanks (unless standalone addon)
  const eligibleAddons = useMemo(() => {
    const includedSet = new Set(pricingConfig?.includedQbankSlugs || []);
    return catalogQbanks.filter(
      (q) =>
        q.isAvailable &&
        q.isActive &&
        q.isAddonEnabled &&
        typeof q.addonPriceMinor === 'number' &&
        q.addonPriceMinor > 0 &&
        (requestType === 'addon' || !includedSet.has(q.qbankSlug))
    );
  }, [catalogQbanks, pricingConfig?.includedQbankSlugs, requestType]);

  // Prune invalid add-on selections if switching between new/renewal/addon
  useEffect(() => {
    const validSlugs = new Set(eligibleAddons.map((a) => a.qbankSlug));
    setSelectedAddons((prev) => {
      const next = prev.filter((s) => validSlugs.has(s));
      return next.length === prev.length ? prev : next;
    });
  }, [eligibleAddons]);

  const includedCatalogItems = useMemo(() => {
    const map = new Map(catalogQbanks.map((c) => [c.qbankSlug, c]));
    return (pricingConfig?.includedQbankSlugs || []).map((slug) => ({
      slug,
      name: map.get(slug)?.name || slug,
      step: map.get(slug)?.step || '',
      questionCount: map.get(slug)?.questionCount || 0,
    }));
  }, [catalogQbanks, pricingConfig?.includedQbankSlugs]);

  const handleCopyText = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      onNotify?.(`${label} copied to clipboard.`);
    } catch {
      onNotify?.(`Copy unavailable; select text manually.`);
    }
  };

  const handlePickReceiptFile = async (
    file: File | undefined,
    target: 'new' | 'resubmit'
  ) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setBanner({
        kind: 'err',
        text: 'Receipt file exceeds 5 MB limit. Compress the image or PDF and try again.',
      });
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (target === 'new') {
        setReceiptBase64(dataUrl);
        setReceiptFilename(file.name);
      } else {
        setResubmitFileBase64(dataUrl);
        setResubmitFileName(file.name);
      }
    } catch {
      setBanner({ kind: 'err', text: 'Failed to read selected receipt file.' });
    }
  };

  const handleSubmitPaymentRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      onOpenAuth('login', '/subscription');
      return;
    }
    if (!serverQuote?.ok) {
      setBanner({
        kind: 'err',
        text: quoteError || 'Package quote is not valid yet.',
      });
      return;
    }
    if (txReference.trim().length < 4) {
      setBanner({
        kind: 'err',
        text: 'Enter your bank transaction reference / ID (at least 4 characters).',
      });
      return;
    }

    setSubmittingRequest(true);
    setBanner(null);
    try {
      const resp = await authFetch('/api/billing/manual/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType,
          durationCode: requestType === 'addon' ? null : durationCode,
          addonSlugs: selectedAddons,
          submittedAmountMinor: serverQuote.totalAmountMinor,
          transactionReference: txReference.trim(),
          paymentDate,
          senderName: senderName.trim() || undefined,
          studentNotes: studentNotes.trim() || undefined,
          receiptBase64: receiptBase64 || undefined,
          receiptFilename: receiptFilename || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not submit payment request.' });
        return;
      }

      setBanner({
        kind: 'ok',
        text: `Payment proof submitted (${data.request?.request_code || 'Recorded'}). Staff will manually verify the bank deposit and issue your activation serial.`,
      });
      onNotify?.('Payment request submitted for staff verification.');
      setTxReference('');
      setSenderName('');
      setStudentNotes('');
      setReceiptBase64('');
      setReceiptFilename('');
      await loadData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error submitting payment proof.' });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleCancelRequest = async (reqId: string) => {
    try {
      const resp = await authFetch(`/api/billing/manual/requests/${encodeURIComponent(reqId)}/cancel`, {
        method: 'POST',
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Unable to cancel request.' });
        return;
      }
      onNotify?.('Payment request cancelled.');
      await loadData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error cancelling request.' });
    }
  };

  const handleOpenResubmit = (item: ManualPaymentRequestItem) => {
    setResubmitTarget(item);
    setResubmitTxRef(item.transaction_reference || '');
    setResubmitPayDate(item.payment_date || new Date().toISOString().slice(0, 10));
    setResubmitSender(item.sender_name || '');
    setResubmitNotes('');
    setResubmitFileBase64('');
    setResubmitFileName('');
  };

  const handleSubmitResubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitTarget) return;
    setResubmitting(true);
    try {
      const resp = await authFetch(
        `/api/billing/manual/requests/${encodeURIComponent(resubmitTarget.id)}/resubmit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transactionReference: resubmitTxRef.trim(),
            paymentDate: resubmitPayDate,
            senderName: resubmitSender.trim(),
            studentNotes: resubmitNotes.trim(),
            receiptBase64: resubmitFileBase64 || undefined,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not resubmit proof.' });
        return;
      }
      onNotify?.('Updated payment details resubmitted for staff review.');
      setResubmitTarget(null);
      await loadData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error resubmitting proof.' });
    } finally {
      setResubmitting(false);
    }
  };

  const handleViewReceipt = async (item: ManualPaymentRequestItem) => {
    try {
      const resp = await authFetch(
        `/api/billing/manual/requests/${encodeURIComponent(item.id)}/receipt`
      );
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        setBanner({ kind: 'err', text: err.error || 'Receipt could not be loaded.' });
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      setReceiptModal({
        title: `Receipt · ${item.request_code}`,
        url,
        mime: blob.type || item.receipt_mime_type || 'application/octet-stream',
      });
    } catch {
      setBanner({ kind: 'err', text: 'Unable to load receipt preview.' });
    }
  };

  const handleValidateSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      onOpenAuth('login', '/activate');
      return;
    }
    setSerialError(null);
    setSerialPreview(null);
    setActivationResult(null);
    setValidatingSerial(true);
    try {
      const resp = await authFetch('/api/serials/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serialCode: serialInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.valid) {
        setSerialError(data.error || 'Invalid activation serial.');
        return;
      }
      setSerialPreview(data.preview);
    } catch {
      setSerialError('Network error validating activation serial.');
    } finally {
      setValidatingSerial(false);
    }
  };

  const handleRedeemSerial = async () => {
    if (!authUser) {
      onOpenAuth('login', '/activate');
      return;
    }
    setSerialError(null);
    setRedeemingSerial(true);
    try {
      const resp = await authFetch('/api/serials/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serialCode: serialInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setSerialError(data.error || 'Could not redeem serial code.');
        return;
      }

      setActivationResult({
        message: data.message || 'Subscription activated successfully.',
        expiresAt: data.expiresAt || '',
        allowedQbanks: data.allowedQbanks || [],
        serialPrefix: data.serialPrefix || '',
      });
      setSerialPreview(null);
      setSerialInput('');
      setShowSerialFormWhenActive(false);
      onNotify?.('Subscription activated! Your unlocked QBanks are ready.');
      await onRefreshSession?.();
      await loadData();
    } catch {
      setSerialError('Network error redeeming activation serial.');
    } finally {
      setRedeemingSerial(false);
    }
  };

  const cardSurface = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  return (
    <div className="max-w-5xl mx-auto space-y-5 select-none font-arial-greek">
      {/* Header Banner — clean & calm */}
      <div className="rounded-sm bg-[#324991] dark:bg-[#223266] border border-[#273a75] dark:border-[#2e4282] text-white px-5 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
            {subTab === 'activate-serial'
              ? isActiveSubscriber
                ? 'Active Subscription'
                : 'Activate Serial Number'
              : subTab === 'bank-transfer'
              ? isActiveSubscriber
                ? 'Renew or Upgrade'
                : 'Buy a Plan'
              : 'Plans & Subscription'}
          </h1>
          <p className="text-xs text-white/75 mt-1">
            {subTab === 'activate-serial'
              ? isActiveSubscriber
                ? 'Your current plan status, expiry, and access details.'
                : 'Redeem your serial code to activate Pro or King access.'
              : subTab === 'bank-transfer'
              ? 'Submit bank transfer details to receive an activation serial.'
              : isActiveSubscriber
              ? 'Your current plan and included QBank access.'
              : 'Choose Basic, Pro, or King access.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="self-start sm:self-center px-3 py-1.5 rounded-sm border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Sub-Navigation Tabs — crisp underline style */}
      <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubTab('overview')}
          className={`pb-2.5 px-0.5 border-b-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            subTab === 'overview'
              ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Plans</span>
        </button>

        {!isActiveSubscriber && (
          <button
            type="button"
            onClick={() => setSubTab('activate-serial')}
            className={`pb-2.5 px-0.5 border-b-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              subTab === 'activate-serial'
                ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-300'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Activate</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSubTab('bank-transfer')}
          className={`pb-2.5 px-0.5 border-b-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            subTab === 'bank-transfer'
              ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Landmark className="w-3.5 h-3.5" />
          <span>{isActiveSubscriber ? 'Renew / Upgrade' : 'Buy via Bank Transfer'}</span>
        </button>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${
            banner.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : banner.kind === 'warn'
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              : banner.kind === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: PLANS OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          {/* Active Plan Summary Card */}
          <div className={`rounded-sm border ${cardSurface}`}>
            <div className="p-5 sm:p-6 grid grid-cols-2 lg:grid-cols-4 gap-5 tabular-nums">
              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Current Plan
                </div>
                <div className="text-xl font-bold tracking-tight flex items-center gap-2">
                  <span>{displayPlanName}</span>
                  {authUser && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                        isActiveSubscriber
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : sub?.status === 'expired'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isActiveSubscriber
                            ? 'bg-emerald-500'
                            : sub?.status === 'expired'
                            ? 'bg-rose-500'
                            : 'bg-slate-400'
                        }`}
                      />
                      {isActiveSubscriber
                        ? 'Active'
                        : sub?.status === 'expired'
                        ? 'Expired'
                        : 'Free'}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Expires On
                </div>
                <div className="text-base font-semibold">
                  {authUser?.isOwner
                    ? 'No expiry'
                    : sub?.expiresAt
                    ? formatDisplayDate(sub.expiresAt)
                    : '—'}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Remaining
                </div>
                <div className="text-base font-semibold">
                  {authUser?.isOwner
                    ? 'Unlimited'
                    : sub?.expiresAt && computedDaysRemaining !== null
                    ? computedDaysRemaining > 0
                      ? `${computedDaysRemaining} day${computedDaysRemaining === 1 ? '' : 's'}`
                      : 'Expired'
                    : '—'}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  QBank Access
                </div>
                <div className="text-base font-semibold">
                  {authUser?.isOwner
                    ? catalogQbanks.length > 0
                      ? `All (${catalogQbanks.length})`
                      : 'Full access'
                    : authUser
                    ? `${unlockedCount} unlocked`
                    : 'Sign in'}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 sm:px-6 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                {authUser ? (
                  <>
                    <span className="truncate">{authUser.email}</span>
                    {!authUser.isOwner && sub?.startsAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Started {formatDisplayDate(sub.startsAt)}
                        </span>
                      </>
                    )}
                    {isActiveSubscriber && latestRedeemedSerial && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Serial{' '}
                          <span className="font-mono text-slate-700 dark:text-slate-300">
                            {latestRedeemedSerial.serial_prefix}
                          </span>
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <span>Sign in to view your plan and unlocked QBanks.</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!authUser ? (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login', '/subscription')}
                    className="px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Sign In
                  </button>
                ) : authUser.isOwner ? (
                  onOpenVault && (
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="px-3.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>Open QBank Vault</span>
                    </button>
                  )
                ) : isActiveSubscriber ? (
                  <>
                    {onOpenVault && (
                      <button
                        type="button"
                        onClick={onOpenVault}
                        className="px-3.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>QBank Vault</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRequestType('renewal');
                        setSubTab('bank-transfer');
                      }}
                      className="px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {displayPlanName === 'Pro' ? 'Renew / Upgrade' : 'Renew Plan'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setSubTab('activate-serial')}
                      className="px-3.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Activate Serial
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRequestType('new');
                        setSubTab('bank-transfer');
                      }}
                      className="px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Upgrade Plan
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Expired Warning Banner */}
          {authUser && !authUser.isOwner && sub?.status === 'expired' && (
            <div className="p-4 rounded-sm border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Your subscription expired. Renew or redeem a new serial code to restore full access.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRequestType('renewal');
                  setSubTab('bank-transfer');
                }}
                className="px-3.5 py-1.5 rounded-sm bg-rose-700 hover:bg-rose-800 text-white font-semibold shrink-0 cursor-pointer"
              >
                Renew Now
              </button>
            </div>
          )}

          {/* Clean 3-Plan Overview — shown to Basic/Guest users only */}
          {!isActiveSubscriber && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  name: 'Basic',
                  tag: 'Free',
                  desc: 'Starter access to included Basic QBanks and personal study tracking.',
                  current: Boolean(authUser),
                },
                {
                  name: 'Pro',
                  tag: '6m / 1y / 2y',
                  desc: 'Full access to Basic and Pro QBanks for focused exam preparation.',
                  current: false,
                },
                {
                  name: 'King',
                  tag: '6m / 1y / 2y',
                  desc: 'Complete access to every published QBank across Basic, Pro, and King tiers.',
                  current: false,
                },
              ].map((tier) => (
                <div
                  key={tier.name}
                  className={`rounded-sm border p-5 flex flex-col justify-between gap-4 ${cardSurface}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      {tier.name === 'Pro' || tier.name === 'King' ? (
                        <h2 className="text-base font-bold flex items-center">
                          <PlanTierBadge
                            plan={tier.name.toLowerCase()}
                            label={tier.name}
                            size="sm"
                          />
                        </h2>
                      ) : (
                        <h2 className="text-base font-bold">{tier.name}</h2>
                      )}
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {tier.tag}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {tier.desc}
                    </p>
                  </div>
                  {tier.name === 'Basic' ? (
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {tier.current ? 'Current plan' : 'Included with free account'}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRequestType('new');
                        setSubTab('bank-transfer');
                      }}
                      className="w-full py-2 px-3 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Get {tier.name}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Configured Pricing Durations — only rendered for non-subscribers when pricing is configured */}
          {!isActiveSubscriber && pricingConfig && configuredDurations.length > 0 && (
            <div className={`rounded-sm border p-5 space-y-4 ${cardSurface}`}>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Available Durations
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {configuredDurations.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      setDurationCode(opt.code);
                      setRequestType('new');
                      setSubTab('bank-transfer');
                    }}
                    className={`p-4 rounded-sm border text-left transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-slate-800/40 border-slate-700 hover:border-blue-500'
                        : 'bg-slate-50 border-slate-200 hover:border-[#324991]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{opt.title}</span>
                      <span className="text-slate-500">{opt.months} mo</span>
                    </div>
                    <div className="text-base font-bold text-[#324991] dark:text-blue-400 mt-1.5 tabular-nums">
                      {formatMinorUnits(
                        opt.priceMinor!,
                        pricingConfig.currency,
                        pricingConfig.minorUnitScale
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Included / Catalog QBanks — ultra-clean list */}
          {catalogQbanks.length > 0 && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {isActiveSubscriber ? 'Your Included QBanks' : 'QBank Access Overview'}
                </h2>
                {isActiveSubscriber && lockedCatalogItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCatalogQbanks((prev) => !prev)}
                    className="text-xs font-medium text-[#324991] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {showAllCatalogQbanks
                      ? 'Show unlocked only'
                      : `View all (${catalogQbanks.length})`}
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {(isActiveSubscriber && !showAllCatalogQbanks
                  ? unlockedCatalogItems
                  : catalogQbanks
                ).map((item) => {
                  const unlocked = isCatalogItemUnlocked(item);
                  const explicitEnt = (dashboard?.entitlements || []).find(
                    (e) => e.qbank_slug === item.qbankSlug && e.status === 'active'
                  );
                  return (
                    <div
                      key={item.qbankSlug}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{item.name || item.qbankSlug}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.step} · {item.questionCount || 0} Qs
                          {explicitEnt?.expires_at && (
                            <> · until {formatDisplayDate(explicitEnt.expires_at)}</>
                          )}
                        </div>
                      </div>
                      {unlocked ? (
                        <span className="text-[11px] font-medium shrink-0 text-emerald-700 dark:text-emerald-400">
                          Unlocked
                        </span>
                      ) : (
                        <PlanTierBadge
                          plan={
                            item.requiredPlan === 'king' || item.requiredPlan === 'premium'
                              ? 'king'
                              : 'pro'
                          }
                          label={
                            item.requiredPlan === 'king' || item.requiredPlan === 'premium'
                              ? 'King Plan'
                              : 'Pro Plan'
                          }
                          size="xs"
                          className="shrink-0"
                        />
                      )}
                    </div>
                  );
                })}
                {isActiveSubscriber &&
                  !showAllCatalogQbanks &&
                  unlockedCatalogItems.length === 0 && (
                    <div className="px-5 py-5 text-xs text-slate-500">
                      Your active subscription is ready. Open the QBank Vault to browse available content.
                    </div>
                  )}
              </div>
            </div>
          )}

          {/* Post-redemption Confirmation Notice (consolidated from Activate tab) */}
          {isActiveSubscriber && activationResult && (
            <div className="p-4 rounded-sm border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">{activationResult.message}</span>
                  {activationResult.expiresAt && (
                    <span className="ml-1 tabular-nums">
                      Active until {formatDisplayDate(activationResult.expiresAt)}.
                    </span>
                  )}
                </div>
              </div>
              {onOpenVault && (
                <button
                  type="button"
                  onClick={onOpenVault}
                  className="px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Vault
                </button>
              )}
            </div>
          )}

          {/* Collapsible Serial Renewal / Upgrade Card inside Plans for Active Subscribers */}
          {isActiveSubscriber && authUser && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <button
                type="button"
                onClick={() => {
                  setShowSerialFormWhenActive((prev) => !prev);
                  setSerialError(null);
                }}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#324991] dark:text-blue-400 shrink-0" />
                    <span>Extend or upgrade with a serial code</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Apply a renewal or King upgrade serial code directly here.
                  </div>
                </div>
                <span className="text-xs font-medium text-[#324991] dark:text-blue-400 flex items-center gap-1 shrink-0">
                  <span>{showSerialFormWhenActive ? 'Hide' : 'Enter code'}</span>
                  {showSerialFormWhenActive ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {showSerialFormWhenActive && (
                <div className="px-5 pb-5 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <form onSubmit={handleValidateSerial} className="space-y-3 text-xs">
                    <div className="flex flex-row items-stretch w-full">
                      <input
                        type="text"
                        required
                        value={serialInput}
                        onChange={(e) => setSerialInput(formatSerialGrouping(e.target.value))}
                        placeholder="QB-XXXX-XXXX-XXXX-XXXX"
                        maxLength={26}
                        className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-l-sm rounded-r-none border border-r-0 font-mono text-sm font-semibold tracking-wider uppercase outline-none ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white focus:border-blue-500'
                            : 'bg-white border-slate-300 text-slate-900 focus:border-[#324991]'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={validatingSerial || !serialInput.trim()}
                        className="shrink-0 min-h-[42px] px-4 sm:px-5 py-2 rounded-r-sm rounded-l-none bg-[#324991] hover:bg-[#273a75] disabled:opacity-50 text-white font-semibold flex items-center justify-center cursor-pointer whitespace-nowrap"
                      >
                        {validatingSerial ? 'Validating...' : 'Validate'}
                      </button>
                    </div>

                    {serialError && (
                      <div className="p-3 rounded-sm bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{serialError}</span>
                      </div>
                    )}

                    {serialPreview && (
                      <div className="p-4 rounded-sm border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-sm">
                            {serialPreview.basePackage}
                            {serialPreview.durationMonths > 0
                              ? ` · ${serialPreview.durationMonths} Months`
                              : ''}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {serialPreview.serialPrefix}
                          </span>
                        </div>
                        {serialPreview.includedQbanks.length > 0 && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            Includes: {serialPreview.includedQbanks.join(', ')}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={redeemingSerial}
                            onClick={() => void handleRedeemSerial()}
                            className="px-4 py-2 rounded-sm bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{redeemingSerial ? 'Applying...' : 'Confirm & Apply'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSerialPreview(null)}
                            className="px-3.5 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-medium cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                </div>
              )}
            </div>
          )}

          {/* Compact Serial History inside Plans for Active Subscribers */}
          {isActiveSubscriber && authUser && (dashboard?.serials || []).length > 0 && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <h3 className="px-5 py-3.5 text-sm font-semibold border-b border-slate-200 dark:border-slate-800">
                Serial Keys
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 px-5">Code</th>
                      <th className="py-2 px-4">Plan</th>
                      <th className="py-2 px-4">Status</th>
                      <th className="py-2 px-5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(dashboard?.serials || []).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-5 font-mono font-semibold">{s.serial_prefix}</td>
                        <td className="py-2.5 px-4">
                          {s.base_package}
                          {s.duration_months > 0 ? ` · ${s.duration_months} mo` : ''}
                        </td>
                        <td className="py-2.5 px-4 capitalize font-medium text-slate-600 dark:text-slate-300">
                          {s.status}
                        </td>
                        <td className="py-2.5 px-5 text-right text-slate-500">
                          {formatDisplayDate(s.redeemed_at || s.issued_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Compact Renewal History — only shown when records exist */}
          {authUser && (dashboard?.renewalHistory || []).length > 0 && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-slate-500" />
                <h2 className="text-sm font-semibold">History</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 px-5">Date</th>
                      <th className="py-2 px-4">Activity</th>
                      <th className="py-2 px-4">Duration</th>
                      <th className="py-2 px-5 text-right">Expiry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(dashboard?.renewalHistory || []).map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 px-5">{formatDisplayDate(row.created_at)}</td>
                        <td className="py-2.5 px-4 font-medium capitalize">
                          {row.event_type.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500">
                          {row.duration_months > 0 ? `${row.duration_months} mo` : 'Add-on'}
                        </td>
                        <td className="py-2.5 px-5 text-right text-slate-500">
                          {formatDisplayDate(row.new_expires_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BUY / RENEW VIA BANK TRANSFER */}
      {subTab === 'bank-transfer' && (
        <div className="space-y-6">
          {!authUser && (
            <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <strong>Sign in required:</strong> Bank account details, exact quote confirmation, and payment proof upload require an authenticated student account.
              </div>
              <button
                type="button"
                onClick={() => onOpenAuth('login', '/checkout')}
                className="px-3.5 py-2 rounded bg-[#1963b3] text-white font-bold shrink-0 cursor-pointer"
              >
                Sign In / Create Account
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 7 Cols: Package Builder & Add-ons */}
            <div className="lg:col-span-7 space-y-5">
              <div className={`rounded-lg border p-5 space-y-4 ${cardSurface}`}>
                <h2 className="text-sm font-bold border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  1. Choose Subscription Request Type
                </h2>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      { id: 'new', label: 'New Bundle' },
                      { id: 'renewal', label: 'Extend / Renew' },
                      { id: 'addon', label: 'Add-on QBank Only' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRequestType(opt.id)}
                      className={`py-2 px-3 rounded-lg font-bold border text-center cursor-pointer transition-colors ${
                        requestType === opt.id
                          ? 'bg-[#1963b3] text-white border-[#1963b3]'
                          : isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-300'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {requestType === 'addon' && !hasPaidActiveSub && authUser && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                    Standalone QBank add-ons require an active paid subscription bundle. Choose <strong>New Bundle</strong> or <strong>Extend / Renew</strong> if you do not have an active subscription yet.
                  </div>
                )}

                {requestType !== 'addon' && (
                  <>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 pt-1">
                      Select Access Duration
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {DURATION_OPTIONS.map((opt) => {
                        const enabled =
                          pricingConfig &&
                          (opt.code === '6m'
                            ? pricingConfig.duration6mEnabled
                            : opt.code === '1y'
                            ? pricingConfig.duration1yEnabled
                            : pricingConfig.duration2yEnabled);
                        const priceMinor =
                          pricingConfig &&
                          (opt.code === '6m'
                            ? pricingConfig.price6mMinor
                            : opt.code === '1y'
                            ? pricingConfig.price1yMinor
                            : pricingConfig.price2yMinor);
                        const selected = durationCode === opt.code;

                        return (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => setDurationCode(opt.code)}
                            className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                              selected
                                ? 'border-[#1963b3] ring-1 ring-[#1963b3] bg-blue-50/40 dark:bg-blue-950/20'
                                : isDark
                                ? 'border-slate-700 bg-slate-800/40'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="text-xs font-bold">{opt.title}</div>
                            <div className="text-sm font-black text-[#1963b3] dark:text-blue-400 mt-1 tabular-nums">
                              {pricingConfig && enabled && priceMinor
                                ? formatMinorUnits(
                                    priceMinor,
                                    pricingConfig.currency,
                                    pricingConfig.minorUnitScale
                                  )
                                : 'Unconfigured'}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Included 3 QBanks Snapshot */}
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="text-xs font-bold flex items-center justify-between">
                        <span>Included Base QBanks ({includedCatalogItems.length} of 3)</span>
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Included with package
                        </span>
                      </div>
                      {includedCatalogItems.length !== 3 ? (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300">
                          Owner must configure all 3 included QBanks before new bundle requests can be submitted.
                        </div>
                      ) : (
                        <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                          {includedCatalogItems.map((inc) => (
                            <li
                              key={inc.slug}
                              className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate font-semibold">{inc.name}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}

                {/* Optional Add-on QBanks */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Additional QBank Add-ons {requestType === 'addon' ? '(Select at least 1)' : '(Optional)'}
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      {selectedAddons.length} selected
                    </span>
                  </div>

                  {eligibleAddons.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-[11px] text-slate-500">
                      No additional paid add-on QBanks are currently enabled in pricing settings.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {eligibleAddons.map((addon) => {
                        const checked = selectedAddons.includes(addon.qbankSlug);
                        return (
                          <label
                            key={addon.qbankSlug}
                            className={`p-3 rounded-lg border flex items-center justify-between gap-3 cursor-pointer text-xs ${
                              checked
                                ? 'border-[#1963b3] bg-blue-50/40 dark:bg-blue-950/20'
                                : isDark
                                ? 'border-slate-700 bg-slate-800/30'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAddons((prev) =>
                                      prev.includes(addon.qbankSlug)
                                        ? prev
                                        : [...prev, addon.qbankSlug]
                                    );
                                  } else {
                                    setSelectedAddons((prev) =>
                                      prev.filter((s) => s !== addon.qbankSlug)
                                    );
                                  }
                                }}
                              />
                              <div className="min-w-0">
                                <div className="font-bold truncate">
                                  {addon.name || addon.qbankSlug}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {addon.step} · {addon.questionCount || 0} Qs
                                </div>
                              </div>
                            </div>
                            <div className="font-mono font-bold text-[#1963b3] dark:text-blue-400 shrink-0 tabular-nums">
                              +{formatMinorUnits(
                                addon.addonPriceMinor,
                                pricingConfig?.currency || 'PKR',
                                pricingConfig?.minorUnitScale || 100
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Authoritative Quote Box */}
                <div className="p-4 rounded-lg bg-[#0b2240] text-white space-y-1.5 text-xs tabular-nums">
                  <div className="flex items-center justify-between text-blue-200">
                    <span>Base Package Total</span>
                    <span>
                      {serverQuote
                        ? formatMinorUnits(
                            serverQuote.baseAmountMinor,
                            serverQuote.currency,
                            serverQuote.minorUnitScale
                          )
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-blue-200">
                    <span>Selected Add-ons ({selectedAddons.length})</span>
                    <span>
                      {serverQuote
                        ? formatMinorUnits(
                            serverQuote.addonsAmountMinor,
                            serverQuote.currency,
                            serverQuote.minorUnitScale
                          )
                        : '—'}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-white/15 flex items-center justify-between text-base font-black">
                    <span>Exact Bank Transfer Total</span>
                    <span>
                      {quoting
                        ? 'Calculating...'
                        : serverQuote
                        ? formatMinorUnits(
                            serverQuote.totalAmountMinor,
                            serverQuote.currency,
                            serverQuote.minorUnitScale
                          )
                        : 'Unavailable'}
                    </span>
                  </div>
                  {quoteError && (
                    <div className="text-[11px] text-amber-300 pt-1">{quoteError}</div>
                  )}
                </div>
              </div>

              {/* Payment Proof Form */}
              {authUser && (
                <form
                  onSubmit={handleSubmitPaymentRequest}
                  className={`rounded-lg border p-5 space-y-4 ${cardSurface}`}
                >
                  <h2 className="text-sm font-bold border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    3. Submit Bank Transfer Proof
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-bold mb-1">
                        Bank Transaction Reference / TID *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={4}
                        maxLength={100}
                        value={txReference}
                        onChange={(e) => setTxReference(e.target.value)}
                        placeholder="e.g. IBFT-983412004"
                        className={`w-full px-3 py-2 rounded-lg border font-mono ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1">Payment Date *</label>
                      <input
                        type="date"
                        required
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className={`w-full px-3 py-2 rounded-lg border ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1">
                        Transfer Amount (Server Verified)
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={
                          serverQuote
                            ? formatMinorUnits(
                                serverQuote.totalAmountMinor,
                                serverQuote.currency,
                                serverQuote.minorUnitScale
                              )
                            : 'Select valid package above'
                        }
                        className={`w-full px-3 py-2 rounded-lg border font-bold tabular-nums ${
                          isDark
                            ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                            : 'bg-slate-100 border-slate-200 text-slate-700'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-bold mb-1">
                        Sender / Payer Account Name (Optional)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={senderName}
                        onChange={(e) => setSenderName(e.target.value)}
                        placeholder="Account title used for transfer"
                        className={`w-full px-3 py-2 rounded-lg border ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="text-xs">
                    <label className="block font-bold mb-1">
                      Payment Screenshot or PDF Receipt (Optional, max 5 MB)
                    </label>
                    <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                        <Upload className="w-4 h-4 text-[#1963b3] shrink-0" />
                        <span className="truncate">
                          {receiptFilename || 'Choose PNG, JPG, WebP, or PDF receipt...'}
                        </span>
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        className="hidden"
                        onChange={(e) =>
                          void handlePickReceiptFile(e.target.files?.[0], 'new')
                        }
                      />
                      {receiptFilename && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            setReceiptFilename('');
                            setReceiptBase64('');
                          }}
                          className="text-rose-600 text-[11px] font-bold shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </label>
                  </div>

                  <div className="text-xs">
                    <label className="block font-bold mb-1">Notes for Verification Team</label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={studentNotes}
                      onChange={(e) => setStudentNotes(e.target.value)}
                      placeholder="Optional bank branch, mobile wallet app, or extra payment reference details"
                      className={`w-full px-3 py-2 rounded-lg border ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingRequest || !serverQuote?.ok || !bankConfig?.configured}
                    className="w-full py-2.5 px-4 bg-[#1963b3] hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {submittingRequest
                        ? 'Submitting Payment Proof...'
                        : 'Submit Bank Transfer Proof for Staff Verification'}
                    </span>
                  </button>
                </form>
              )}
            </div>

            {/* Right 5 Cols: Bank Transfer Account Details */}
            <div className="lg:col-span-5 space-y-5">
              <div className={`rounded-lg border p-5 space-y-4 ${cardSurface}`}>
                <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <Building2 className="w-4 h-4 text-[#1963b3]" />
                  <h2 className="text-sm font-bold">2. Official Bank Transfer Details</h2>
                </div>

                {!bankConfig?.configured ? (
                  <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                    The site owner has not completed bank account setup yet. Please check back or contact support once bank details are configured.
                  </div>
                ) : !authUser ? (
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300 space-y-2">
                    <div className="font-bold">Bank account numbers are shown to signed-in students.</div>
                    <p>{bankConfig.transferInstructions}</p>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    {[
                      { label: 'Bank Name', value: bankConfig.bankName },
                      { label: 'Account Title', value: bankConfig.accountTitle },
                      { label: 'Account # / IBAN', value: bankConfig.accountNumberOrIban, mono: true },
                      ...(bankConfig.branchOrRouting
                        ? [{ label: 'Branch / Routing', value: bankConfig.branchOrRouting }]
                        : []),
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase font-bold text-slate-500">
                            {row.label}
                          </div>
                          <div
                            className={`font-bold truncate ${
                              row.mono ? 'font-mono tracking-wide text-[#1963b3] dark:text-blue-400' : ''
                            }`}
                          >
                            {row.value}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(row.label, row.value)}
                          className="p-1.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-white dark:hover:bg-slate-700 cursor-pointer shrink-0"
                          title={`Copy ${row.label}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    {bankConfig.supportedMethods.length > 0 && (
                      <div>
                        <div className="text-[11px] font-bold text-slate-500 mb-1">
                          Accepted Transfer Channels
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {bankConfig.supportedMethods.map((m) => (
                            <span
                              key={m}
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {bankConfig.referenceInstructions && (
                      <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200">
                        <div className="font-bold mb-0.5">Reference Instructions</div>
                        <div>{bankConfig.referenceInstructions}</div>
                      </div>
                    )}

                    {bankConfig.transferInstructions && (
                      <div className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {bankConfig.transferInstructions}
                      </div>
                    )}

                    {bankConfig.supportContact && (
                      <div className="text-[11px] text-slate-500 pt-1">
                        Payment support: <strong>{bankConfig.supportContact}</strong>
                      </div>
                    )}

                    {bankConfig.paymentQrImageUrl && (
                      <div className="pt-2">
                        <div className="text-[11px] font-bold text-slate-500 mb-1">
                          Payment QR Code
                        </div>
                        <img
                          src={bankConfig.paymentQrImageUrl}
                          alt="Bank Payment QR Code"
                          className="w-44 h-44 object-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Student Submitted Payment Requests Table */}
          {authUser && (
            <div className={`rounded-lg border p-5 space-y-3 ${cardSurface}`}>
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h2 className="text-sm font-bold">Your Submitted Bank Payment Requests</h2>
                <span className="text-[11px] text-slate-500">
                  {(dashboard?.paymentRequests || []).length} request(s)
                </span>
              </div>

              {(dashboard?.paymentRequests || []).length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  You have not submitted any bank payment proofs yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {(dashboard?.paymentRequests || []).map((reqItem) => {
                    const badge = STATUS_BADGE_MAP[reqItem.status] || {
                      label: reqItem.status,
                      cls: 'bg-slate-100 text-slate-700',
                    };
                    return (
                      <div
                        key={reqItem.id}
                        className={`p-4 rounded-lg border space-y-2.5 text-xs ${
                          isDark ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#1963b3] dark:text-blue-400">
                              {reqItem.request_code}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="text-slate-500 capitalize">
                              {reqItem.request_type}
                              {reqItem.duration_months > 0
                                ? ` · ${reqItem.duration_months} months`
                                : ''}
                            </span>
                          </div>
                          <div className="font-mono font-black text-sm tabular-nums">
                            {formatMinorUnits(
                              reqItem.calculated_total_minor,
                              reqItem.currency,
                              pricingConfig?.minorUnitScale || 100
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            Ref: <span className="font-mono font-bold">{reqItem.transaction_reference}</span>
                          </div>
                          <div>Payment Date: {reqItem.payment_date}</div>
                          <div>
                            Submitted: {new Date(reqItem.created_at).toLocaleDateString()}
                          </div>
                        </div>

                        {reqItem.more_info_message && reqItem.status === 'more_info_required' && (
                          <div className="p-2.5 rounded bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-200">
                            <strong>Staff Request:</strong> {reqItem.more_info_message}
                          </div>
                        )}

                        {reqItem.rejection_reason && reqItem.status === 'rejected' && (
                          <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
                            <strong>Rejection Reason:</strong> {reqItem.rejection_reason}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {reqItem.receipt_storage_path && (
                            <button
                              type="button"
                              onClick={() => void handleViewReceipt(reqItem)}
                              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-600 text-[11px] font-bold flex items-center gap-1 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View Receipt</span>
                            </button>
                          )}

                          {reqItem.status === 'more_info_required' && (
                            <button
                              type="button"
                              onClick={() => handleOpenResubmit(reqItem)}
                              className="px-2.5 py-1 rounded bg-[#1963b3] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Resubmit Updated Proof
                            </button>
                          )}

                          {['awaiting_submission', 'submitted', 'more_info_required'].includes(
                            reqItem.status
                          ) && (
                            <button
                              type="button"
                              onClick={() => void handleCancelRequest(reqItem.id)}
                              className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                            >
                              Cancel Request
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
        </div>
      )}

      {/* TAB 3: ACTIVATE SERIAL NUMBER */}
      {subTab === 'activate-serial' && (
        <div className="space-y-5">
          {/* Active Subscriber Clean Summary */}
          {isActiveSubscriber && authUser && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Active Plan
                    </div>
                    <h2 className="text-2xl font-bold tracking-tight mt-0.5">
                      {authUser.isOwner ? 'Owner Access' : `${displayPlanName} Plan`}
                    </h2>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Active
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 tabular-nums">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Expires On</div>
                    <div className="text-sm font-semibold mt-0.5">
                      {authUser.isOwner
                        ? 'No expiry'
                        : sub?.expiresAt
                        ? formatDisplayDate(sub.expiresAt)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Days Remaining
                    </div>
                    <div className="text-sm font-semibold mt-0.5">
                      {authUser.isOwner
                        ? 'Unlimited'
                        : computedDaysRemaining !== null
                        ? `${computedDaysRemaining} day${computedDaysRemaining === 1 ? '' : 's'}`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Unlocked QBanks
                    </div>
                    <div className="text-sm font-semibold mt-0.5">
                      {authUser.isOwner
                        ? catalogQbanks.length > 0
                          ? `All (${catalogQbanks.length})`
                          : 'Full catalog'
                        : unlockedCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Account</div>
                    <div className="text-sm font-semibold mt-0.5 truncate" title={authUser.email}>
                      {authUser.email}
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 sm:px-6 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  {!authUser.isOwner && sub?.startsAt && (
                    <span>Started {formatDisplayDate(sub.startsAt)}</span>
                  )}
                  {!authUser.isOwner && sub?.startsAt && latestRedeemedSerial && (
                    <span aria-hidden="true">·</span>
                  )}
                  {latestRedeemedSerial && (
                    <span>
                      Serial{' '}
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {latestRedeemedSerial.serial_prefix}
                      </span>
                    </span>
                  )}
                  {authUser.isOwner && <span>Administrator account</span>}
                </div>
                {onOpenVault && (
                  <button
                    type="button"
                    onClick={onOpenVault}
                    className="text-xs font-semibold text-[#324991] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Open QBank Vault</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Post-redemption Confirmation Notice */}
          {activationResult && (
            <div className="p-4 rounded-sm border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">{activationResult.message}</span>
                  {activationResult.expiresAt && (
                    <span className="ml-1 tabular-nums">
                      Active until {formatDisplayDate(activationResult.expiresAt)}.
                    </span>
                  )}
                </div>
              </div>
              {onOpenVault && (
                <button
                  type="button"
                  onClick={onOpenVault}
                  className="px-3.5 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Vault
                </button>
              )}
            </div>
          )}

          {/* Serial Redemption Card — Expanded for Basic/Guest, Quiet & Collapsible for Active Subscribers */}
          <div className={`rounded-sm border ${cardSurface}`}>
            {isActiveSubscriber && authUser ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowSerialFormWhenActive((prev) => !prev);
                    setSerialError(null);
                  }}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Extend or upgrade with a serial code</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Apply a renewal or King upgrade serial whenever you have one.
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#324991] dark:text-blue-400 flex items-center gap-1 shrink-0">
                    <span>{showSerialFormWhenActive ? 'Hide' : 'Enter code'}</span>
                    {showSerialFormWhenActive ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </span>
                </button>

                {showSerialFormWhenActive && (
                  <div className="px-5 pb-5 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <form onSubmit={handleValidateSerial} className="space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          required
                          value={serialInput}
                          onChange={(e) => setSerialInput(formatSerialGrouping(e.target.value))}
                          placeholder="QB-XXXX-XXXX-XXXX-XXXX"
                          maxLength={26}
                          className={`flex-1 px-3.5 py-2.5 rounded-sm border font-mono text-sm font-semibold tracking-wider uppercase ${
                            isDark
                              ? 'bg-slate-800 border-slate-700 text-white'
                              : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <button
                          type="submit"
                          disabled={validatingSerial || !serialInput.trim()}
                          className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-50 text-white font-semibold flex items-center justify-center cursor-pointer whitespace-nowrap"
                        >
                          {validatingSerial ? 'Validating...' : 'Validate'}
                        </button>
                      </div>

                      {serialError && (
                        <div className="p-3 rounded-sm bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{serialError}</span>
                        </div>
                      )}

                      {serialPreview && (
                        <div className="p-4 rounded-sm border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-sm">
                              {serialPreview.basePackage}
                              {serialPreview.durationMonths > 0
                                ? ` · ${serialPreview.durationMonths} Months`
                                : ''}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {serialPreview.serialPrefix}
                            </span>
                          </div>
                          {serialPreview.includedQbanks.length > 0 && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              Includes: {serialPreview.includedQbanks.join(', ')}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={redeemingSerial}
                              onClick={() => void handleRedeemSerial()}
                              className="px-4 py-2 rounded-sm bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{redeemingSerial ? 'Applying...' : 'Confirm & Apply'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSerialPreview(null)}
                              className="px-3.5 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-medium cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </form>
                  </div>
                )}
              </>
            ) : (
              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold">Redeem Activation Serial</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter your serial code (<code className="font-mono">QB-XXXX-XXXX-XXXX-XXXX</code>) to unlock Pro or King access.
                  </p>
                </div>

                {!authUser ? (
                  <div className="p-4 rounded-sm bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span>Sign in to your account to validate and redeem a serial code.</span>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login', '/activate')}
                      className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Sign In
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleValidateSerial} className="space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        required
                        value={serialInput}
                        onChange={(e) => setSerialInput(formatSerialGrouping(e.target.value))}
                        placeholder="QB-XXXX-XXXX-XXXX-XXXX"
                        maxLength={26}
                        className={`flex-1 px-4 py-2.5 rounded-sm border font-mono text-sm font-semibold tracking-wider uppercase ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={validatingSerial || !serialInput.trim()}
                        className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 rounded-sm bg-[#324991] hover:bg-[#273a75] disabled:opacity-50 text-white font-semibold flex items-center justify-center cursor-pointer whitespace-nowrap"
                      >
                        {validatingSerial ? 'Validating...' : 'Validate Serial'}
                      </button>
                    </div>

                    {serialError && (
                      <div className="p-3 rounded-sm bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{serialError}</span>
                      </div>
                    )}

                    {serialPreview && (
                      <div className="p-4 rounded-sm border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-sm">
                            {serialPreview.basePackage}
                            {serialPreview.durationMonths > 0
                              ? ` · ${serialPreview.durationMonths} Months`
                              : ''}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {serialPreview.serialPrefix}
                          </span>
                        </div>
                        {serialPreview.includedQbanks.length > 0 && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            Included QBanks: {serialPreview.includedQbanks.join(', ')}
                          </div>
                        )}
                        {serialPreview.addonQbanks.length > 0 && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            Add-on QBanks: {serialPreview.addonQbanks.join(', ')}
                          </div>
                        )}
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={redeemingSerial}
                            onClick={() => void handleRedeemSerial()}
                            className="px-4 py-2 rounded-sm bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {redeemingSerial ? 'Activating...' : 'Confirm & Activate'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSerialPreview(null)}
                            className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-medium cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Compact Masked Serial History — only shown when records exist */}
          {authUser && (dashboard?.serials || []).length > 0 && (
            <div className={`rounded-sm border ${cardSurface}`}>
              <h3 className="px-5 py-3.5 text-sm font-semibold border-b border-slate-200 dark:border-slate-800">
                Serial History
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse tabular-nums">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 px-5">Code</th>
                      <th className="py-2 px-4">Plan</th>
                      <th className="py-2 px-4">Status</th>
                      <th className="py-2 px-5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(dashboard?.serials || []).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-5 font-mono font-semibold">{s.serial_prefix}</td>
                        <td className="py-2.5 px-4">
                          {s.base_package}
                          {s.duration_months > 0 ? ` · ${s.duration_months} mo` : ''}
                        </td>
                        <td className="py-2.5 px-4 capitalize font-medium text-slate-600 dark:text-slate-300">
                          {s.status}
                        </td>
                        <td className="py-2.5 px-5 text-right text-slate-500">
                          {formatDisplayDate(s.redeemed_at || s.issued_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Resubmit Drawer/Modal */}
      {resubmitTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-lg rounded-xl border p-5 space-y-4 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black">
                Resubmit Proof · {resubmitTarget.request_code}
              </h3>
              <button
                type="button"
                onClick={() => setResubmitTarget(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {resubmitTarget.more_info_message && (
              <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 text-xs text-orange-800 dark:text-orange-200">
                <strong>Staff Requested:</strong> {resubmitTarget.more_info_message}
              </div>
            )}
            <form onSubmit={handleSubmitResubmission} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Transaction Reference</label>
                <input
                  type="text"
                  required
                  value={resubmitTxRef}
                  onChange={(e) => setResubmitTxRef(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={resubmitPayDate}
                    onChange={(e) => setResubmitPayDate(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Sender Name</label>
                  <input
                    type="text"
                    value={resubmitSender}
                    onChange={(e) => setResubmitSender(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Updated Receipt (Optional)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) =>
                    void handlePickReceiptFile(e.target.files?.[0], 'resubmit')
                  }
                />
                {resubmitFileName && (
                  <div className="text-[11px] text-emerald-600 mt-1">{resubmitFileName}</div>
                )}
              </div>
              <div>
                <label className="block font-bold mb-1">Clarification Notes</label>
                <textarea
                  rows={2}
                  value={resubmitNotes}
                  onChange={(e) => setResubmitNotes(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResubmitTarget(null)}
                  className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resubmitting}
                  className="px-4 py-2 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                >
                  {resubmitting ? 'Saving...' : 'Resubmit Proof'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl rounded-xl border overflow-hidden shadow-2xl ${cardSurface}`}>
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="font-bold text-sm">{receiptModal.title}</div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
      {onOpenLegal && (
        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={() => onOpenLegal('refund')}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <FileText className="w-3 h-3" />
            <span>Renewal &amp; Terms</span>
          </button>
        </div>
      )}
    </div>
  );
};
