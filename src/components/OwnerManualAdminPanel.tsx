/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  BankTransferPublicConfig,
  ManualPricingConfig,
  PaymentVerificationLogEntry,
  QBankAddonPricingItem,
  SerialMetadataItem,
  StaffPermissions,
  StaffRoleEntry,
  StudentRenewalHistoryItem,
} from '../types';
import { authFetch } from '../lib/authClient';
import {
  formatMinorUnits,
  minorUnitsToInputString,
  parseDecimalToMinorUnits,
  readFileAsDataUrl,
} from '../lib/manualBilling';
import { DirectSerialGeneratorPanel } from './DirectSerialGeneratorPanel';

interface OwnerManualAdminPanelProps {
  onNotify?: (msg: string) => void;
  isDark?: boolean;
}

export const OwnerManualAdminPanel: React.FC<OwnerManualAdminPanelProps> = ({
  onNotify,
  isDark,
}) => {
  const [section, setSection] = useState<'pricing' | 'generate' | 'bank' | 'staff' | 'audit' | 'apk'>('pricing');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Pricing State
  const [currency, setCurrency] = useState('PKR');
  const [minorScale, setMinorScale] = useState<1 | 100>(100);
  const [price6m, setPrice6m] = useState('');
  const [price1y, setPrice1y] = useState('');
  const [price2y, setPrice2y] = useState('');
  const [dur6mEnabled, setDur6mEnabled] = useState(true);
  const [dur1yEnabled, setDur1yEnabled] = useState(true);
  const [dur2yEnabled, setDur2yEnabled] = useState(true);
  const [includedSlugs, setIncludedSlugs] = useState<string[]>([]);
  const [renewalPolicy, setRenewalPolicy] = useState<'extend_from_expiry' | 'start_immediately'>(
    'extend_from_expiry'
  );
  const [pricingChangeReason, setPricingChangeReason] = useState('');
  const [catalogQbanks, setCatalogQbanks] = useState<QBankAddonPricingItem[]>([]);
  const [addonDrafts, setAddonDrafts] = useState<
    Record<string, { priceText: string; enabled: boolean; available: boolean }>
  >({});
  const [pricingHistory, setPricingHistory] = useState<Array<Record<string, unknown>>>([]);
  const [savingPricing, setSavingPricing] = useState(false);

  // Bank Config State
  const [bankForm, setBankForm] = useState<BankTransferPublicConfig>({
    bankName: '',
    accountTitle: '',
    accountNumberOrIban: '',
    branchOrRouting: '',
    transferInstructions: '',
    supportedMethods: ['Bank Transfer / IBFT', 'RAAST'],
    referenceInstructions: '',
    supportContact: '',
    paymentQrImageUrl: null,
    configured: false,
    updatedAt: null,
  });
  const [supportedMethodsText, setSupportedMethodsText] = useState('Bank Transfer / IBFT, RAAST');
  const [qrBase64, setQrBase64] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  // Staff Management State
  const [staffList, setStaffList] = useState<StaffRoleEntry[]>([]);
  const [staffLogs, setStaffLogs] = useState<PaymentVerificationLogEntry[]>([]);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffNotes, setNewStaffNotes] = useState('');
  const [newStaffPerms, setNewStaffPerms] = useState<StaffPermissions>({
    reviewPayments: true,
    issueSerials: true,
    assignSerials: true,
    revokeSerials: true,
  });
  const [savingStaff, setSavingStaff] = useState(false);

  // Audit State
  const [serialHistory, setSerialHistory] = useState<SerialMetadataItem[]>([]);
  const [renewalHistory, setRenewalHistory] = useState<
    Array<StudentRenewalHistoryItem & { user_id?: string }>
  >([]);

  // Android APK / Digital Asset Links State
  const [apkConfigured, setApkConfigured] = useState(false);
  const [apkSource, setApkSource] = useState<'env' | 'database' | 'file' | 'empty'>('empty');
  const [apkPackageName, setApkPackageName] = useState('');
  const [apkFingerprintsText, setApkFingerprintsText] = useState('');
  const [apkRawJson, setApkRawJson] = useState('');
  const [apkUpdatedAt, setApkUpdatedAt] = useState<string | null>(null);
  const [apkStatements, setApkStatements] = useState<Array<Record<string, unknown>>>([]);
  const [savingApk, setSavingApk] = useState(false);

  const loadAllOwnerData = async () => {
    setLoading(true);
    try {
      const [pricingResp, bankResp, staffResp, auditResp, apkResp] = await Promise.all([
        authFetch('/api/admin/manual-pricing'),
        authFetch('/api/admin/bank-config'),
        authFetch('/api/admin/staff'),
        authFetch('/api/admin/serials/history'),
        authFetch('/api/admin/pwa-assetlinks'),
      ]);

      if (pricingResp.ok) {
        const d = await pricingResp.json();
        const cfg = d.pricingConfig as ManualPricingConfig;
        const scale = cfg.minorUnitScale === 1 ? 1 : 100;
        setCurrency(cfg.currency || 'PKR');
        setMinorScale(scale);
        setPrice6m(minorUnitsToInputString(cfg.price6mMinor, scale));
        setPrice1y(minorUnitsToInputString(cfg.price1yMinor, scale));
        setPrice2y(minorUnitsToInputString(cfg.price2yMinor, scale));
        setDur6mEnabled(cfg.duration6mEnabled);
        setDur1yEnabled(cfg.duration1yEnabled);
        setDur2yEnabled(cfg.duration2yEnabled);
        setIncludedSlugs(cfg.includedQbankSlugs || []);
        setRenewalPolicy(cfg.renewalPolicy || 'extend_from_expiry');
        const list = (d.catalogQbanks || []) as QBankAddonPricingItem[];
        setCatalogQbanks(list);
        const drafts: Record<string, { priceText: string; enabled: boolean; available: boolean }> =
          {};
        for (const item of list) {
          drafts[item.qbankSlug] = {
            priceText: minorUnitsToInputString(item.addonPriceMinor, scale),
            enabled: Boolean(item.isAddonEnabled),
            available: Boolean(item.isAvailable),
          };
        }
        setAddonDrafts(drafts);
        setPricingHistory(d.history || []);
      }

      if (bankResp.ok) {
        const b = await bankResp.json();
        if (b.bankConfig) {
          setBankForm(b.bankConfig);
          setSupportedMethodsText((b.bankConfig.supportedMethods || []).join(', '));
        }
      }

      if (staffResp.ok) {
        const s = await staffResp.json();
        setStaffList(s.staff || []);
        setStaffLogs(s.activityLogs || []);
      }

      if (auditResp.ok) {
        const a = await auditResp.json();
        setSerialHistory(a.serials || []);
        setRenewalHistory(a.renewals || []);
      }

      if (apkResp.ok) {
        const p = await apkResp.json();
        setApkConfigured(Boolean(p.configured));
        setApkSource((p.source as 'env' | 'database' | 'file' | 'empty') || 'empty');
        setApkPackageName(typeof p.packageName === 'string' ? p.packageName : '');
        setApkFingerprintsText(
          Array.isArray(p.sha256Fingerprints) ? p.sha256Fingerprints.join('\n') : ''
        );
        setApkUpdatedAt(typeof p.updatedAt === 'string' ? p.updatedAt : null);
        setApkStatements(Array.isArray(p.statements) ? p.statements : []);
      }
    } catch {
      setBanner({ kind: 'err', text: 'Failed to load owner manual licensing controls.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAllOwnerData();
  }, []);

  const handleSaveManualPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (includedSlugs.length !== 3) {
      setBanner({
        kind: 'err',
        text: `Select exactly 3 included QBanks for the base package (currently ${includedSlugs.length} selected).`,
      });
      return;
    }

    const p6 = price6m.trim() ? parseDecimalToMinorUnits(price6m, minorScale) : null;
    const p1 = price1y.trim() ? parseDecimalToMinorUnits(price1y, minorScale) : null;
    const p2 = price2y.trim() ? parseDecimalToMinorUnits(price2y, minorScale) : null;
    if (
      (price6m.trim() && p6 === null) ||
      (price1y.trim() && p1 === null) ||
      (price2y.trim() && p2 === null)
    ) {
      setBanner({
        kind: 'err',
        text: 'Enter valid numeric prices for configured durations.',
      });
      return;
    }

    setSavingPricing(true);
    try {
      const resp = await authFetch('/api/admin/manual-pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currency,
          minorUnitScale: minorScale,
          price6mMinor: p6,
          price1yMinor: p1,
          price2yMinor: p2,
          duration6mEnabled: dur6mEnabled,
          duration1yEnabled: dur1yEnabled,
          duration2yEnabled: dur2yEnabled,
          includedQbankSlugs: includedSlugs,
          renewalPolicy,
          changeReason: pricingChangeReason.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not save package pricing.' });
        return;
      }
      setPricingChangeReason('');
      setBanner({ kind: 'ok', text: 'Subscription duration pricing and 3-QBank bundle saved.' });
      onNotify?.('Manual package pricing saved.');
      await loadAllOwnerData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error saving pricing.' });
    } finally {
      setSavingPricing(false);
    }
  };

  const handleSaveAddonRow = async (slug: string) => {
    const draft = addonDrafts[slug];
    if (!draft) return;
    const minorVal = draft.priceText.trim()
      ? parseDecimalToMinorUnits(draft.priceText, minorScale)
      : null;
    if (draft.priceText.trim() && minorVal === null) {
      setBanner({ kind: 'err', text: `Invalid numeric add-on price for "${slug}".` });
      return;
    }
    try {
      const resp = await authFetch(`/api/admin/addon-pricing/${encodeURIComponent(slug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addonPriceMinor: minorVal,
          isAddonEnabled: draft.enabled,
          isAvailable: draft.available,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to update add-on price.' });
        return;
      }
      onNotify?.(`Updated add-on configuration for "${slug}".`);
      await loadAllOwnerData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error saving add-on configuration.' });
    }
  };

  const handleSaveBankConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBank(true);
    setBanner(null);
    try {
      const methods = supportedMethodsText
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
      const resp = await authFetch('/api/admin/bank-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...bankForm,
          supportedMethods: methods,
          qrBase64: qrBase64 || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Failed to update bank details.' });
        return;
      }
      setQrBase64('');
      setBanner({ kind: 'ok', text: 'Bank transfer details & QR configuration saved.' });
      onNotify?.('Bank transfer details saved.');
      await loadAllOwnerData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error updating bank config.' });
    } finally {
      setSavingBank(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStaff(true);
    setBanner(null);
    try {
      const resp = await authFetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: newStaffEmail.trim(),
          createPassword: newStaffPassword.trim() || undefined,
          fullName: newStaffName.trim() || undefined,
          notes: newStaffNotes.trim() || undefined,
          permissions: newStaffPerms,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not assign payment staff role.' });
        return;
      }
      setNewStaffEmail('');
      setNewStaffPassword('');
      setNewStaffName('');
      setNewStaffNotes('');
      setBanner({ kind: 'ok', text: `Assigned payment_staff role to ${data.staff?.email}.` });
      onNotify?.('Payment staff role saved.');
      await loadAllOwnerData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error assigning payment staff.' });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleToggleStaffActive = async (entry: StaffRoleEntry) => {
    try {
      const resp = await authFetch(`/api/admin/staff/${encodeURIComponent(entry.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !entry.is_active }),
      });
      if (resp.ok) {
        onNotify?.(
          `${entry.email} ${!entry.is_active ? 'enabled' : 'disabled'}.`
        );
        await loadAllOwnerData();
      }
    } catch {
      // ignore
    }
  };

  const handleDeleteStaff = async (entry: StaffRoleEntry) => {
    try {
      const resp = await authFetch(`/api/admin/staff/${encodeURIComponent(entry.id)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        onNotify?.(`Removed payment_staff access for ${entry.email}.`);
        await loadAllOwnerData();
      }
    } catch {
      // ignore
    }
  };

  const handleDownloadCsv = async () => {
    try {
      const resp = await authFetch('/api/admin/manual-payments/export');
      if (!resp.ok) {
        setBanner({ kind: 'err', text: 'Unable to export manual payment CSV.' });
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `coursology-manual-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify?.('Manual payments CSV exported.');
    } catch {
      setBanner({ kind: 'err', text: 'Network error exporting CSV.' });
    }
  };

  const handleSaveApkAssetLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingApk(true);
    setBanner(null);
    try {
      const payload = apkRawJson.trim()
        ? { assetlinksJson: apkRawJson.trim() }
        : {
            packageName: apkPackageName.trim(),
            sha256Fingerprints: apkFingerprintsText
              .split(/[\n,;]+/)
              .map((s) => s.trim())
              .filter(Boolean),
          };
      const resp = await authFetch('/api/admin/pwa-assetlinks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({
          kind: 'err',
          text: data.error || 'Could not save Android Digital Asset Links.',
        });
        return;
      }
      setApkRawJson('');
      setBanner({
        kind: 'ok',
        text: `Digital Asset Links live for ${data.packageName}. Uninstall/reinstall or clear Chrome data on Android to verify full-screen mode.`,
      });
      onNotify?.('Android APK Digital Asset Links saved.');
      await loadAllOwnerData();
    } catch {
      setBanner({ kind: 'err', text: 'Network error saving Digital Asset Links.' });
    } finally {
      setSavingApk(false);
    }
  };

  const cardSurface = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  return (
    <div className={`rounded-xl border p-5 space-y-5 shadow-xs ${cardSurface}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-black flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <span>Manual Bank Transfer, Bundle Pricing &amp; Staff Governance</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Strictly owner-controlled pricing rules, bank account setup, payment staff assignment, and redacted serial audit export.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAllOwnerData()}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Reload</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 text-xs">
        {(
          [
            { id: 'pricing', label: 'Package & Add-on Pricing', icon: KeyRound },
            { id: 'generate', label: 'Generate Serials', icon: Plus },
            { id: 'bank', label: 'Bank Account & QR Details', icon: Building2 },
            { id: 'staff', label: 'Payment Staff & Permissions', icon: Users },
            { id: 'audit', label: 'Serial & Payment Audit Export', icon: History },
            { id: 'apk', label: 'Android APK / Address Bar', icon: Smartphone },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                section === tab.id
                  ? 'bg-[#1963b3] text-white'
                  : isDark
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
            banner.kind === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{banner.text}</span>
        </div>
      )}

      {/* SECTION 0: DIRECT / BATCH SERIAL GENERATOR */}
      {section === 'generate' && (
        <DirectSerialGeneratorPanel
          onNotify={onNotify}
          onBatchGenerated={() => {
            void loadAllOwnerData();
          }}
          isDark={isDark}
        />
      )}

      {/* SECTION 1: PRICING */}
      {section === 'pricing' && (
        <div className="space-y-6 text-xs">
          <form onSubmit={handleSaveManualPricing} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold mb-1">Currency Code (ISO-3)</label>
                <input
                  type="text"
                  maxLength={3}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  className={`w-full px-3 py-2 rounded-lg border font-mono uppercase ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Minor Unit Scale</label>
                <select
                  value={minorScale}
                  onChange={(e) => setMinorScale(Number(e.target.value) === 1 ? 1 : 100)}
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value={100}>100 (Standard decimals e.g. 100.00)</option>
                  <option value={1}>1 (Zero-decimal integer)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">Early Renewal Policy</label>
                <select
                  value={renewalPolicy}
                  onChange={(e) =>
                    setRenewalPolicy(
                      e.target.value === 'start_immediately'
                        ? 'start_immediately'
                        : 'extend_from_expiry'
                    )
                  }
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="extend_from_expiry">Extend From Current Expiry Date</option>
                  <option value="start_immediately">Start Immediately On Redemption</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  label: '6 Months Package Price',
                  val: price6m,
                  setVal: setPrice6m,
                  enabled: dur6mEnabled,
                  setEnabled: setDur6mEnabled,
                },
                {
                  label: '1 Year Package Price',
                  val: price1y,
                  setVal: setPrice1y,
                  enabled: dur1yEnabled,
                  setEnabled: setDur1yEnabled,
                },
                {
                  label: '2 Years Package Price',
                  val: price2y,
                  setVal: setPrice2y,
                  enabled: dur2yEnabled,
                  setEnabled: setDur2yEnabled,
                },
              ].map((d) => (
                <div
                  key={d.label}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{d.label}</span>
                    <label className="flex items-center gap-1 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) => d.setEnabled(e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={d.val}
                    onChange={(e) => d.setVal(e.target.value)}
                    placeholder={`Amount in ${currency} (leave empty if unconfigured)`}
                    className={`w-full px-3 py-2 rounded-lg border font-mono tabular-nums ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  />
                </div>
              ))}
            </div>

            {/* Exact 3 Included QBanks Picker */}
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold">
                  Select Exactly 3 Included QBanks in Base Bundle ({includedSlugs.length}/3)
                </span>
                <span className="text-[11px] text-slate-500">
                  Customers receive these 3 QBanks with any 6m / 1y / 2y bundle.
                </span>
              </div>
              {catalogQbanks.length === 0 ? (
                <div className="text-slate-500">No catalog QBanks available yet.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {catalogQbanks.map((cat) => {
                    const checked = includedSlugs.includes(cat.qbankSlug);
                    return (
                      <label
                        key={cat.qbankSlug}
                        className={`p-2.5 rounded border flex items-center gap-2 cursor-pointer ${
                          checked
                            ? 'border-[#1963b3] bg-blue-50/40 dark:bg-blue-950/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setIncludedSlugs((prev) =>
                                prev.includes(cat.qbankSlug) ? prev : [...prev, cat.qbankSlug]
                              );
                            } else {
                              setIncludedSlugs((prev) =>
                                prev.filter((s) => s !== cat.qbankSlug)
                              );
                            }
                          }}
                        />
                        <div className="min-w-0">
                          <div className="font-bold truncate">{cat.name || cat.qbankSlug}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{cat.qbankSlug}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input
                type="text"
                value={pricingChangeReason}
                onChange={(e) => setPricingChangeReason(e.target.value)}
                placeholder="Reason for pricing change (audit log note)..."
                className={`flex-1 px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <button
                type="submit"
                disabled={savingPricing}
                className="px-4 py-2 rounded-lg bg-[#1963b3] hover:bg-blue-700 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>{savingPricing ? 'Saving...' : 'Save Base Package Pricing'}</span>
              </button>
            </div>
          </form>

          {/* Add-on QBank Individual Pricing Table */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm">Individual QBank Add-on Pricing</h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 px-3">QBank</th>
                    <th className="py-2 px-3">Add-on Price ({currency})</th>
                    <th className="py-2 px-3">Add-on Enabled</th>
                    <th className="py-2 px-3">Catalog Available</th>
                    <th className="py-2 px-3 text-right">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {catalogQbanks.map((cat) => {
                    const draft = addonDrafts[cat.qbankSlug] || {
                      priceText: '',
                      enabled: false,
                      available: true,
                    };
                    return (
                      <tr key={cat.qbankSlug}>
                        <td className="py-2 px-3">
                          <div className="font-bold">{cat.name || cat.qbankSlug}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {cat.qbankSlug}
                            {includedSlugs.includes(cat.qbankSlug) ? ' · Included in Bundle' : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={draft.priceText}
                            onChange={(e) =>
                              setAddonDrafts((prev) => ({
                                ...prev,
                                [cat.qbankSlug]: { ...draft, priceText: e.target.value },
                              }))
                            }
                            placeholder="e.g. 5000"
                            className={`w-32 px-2.5 py-1 rounded border font-mono ${
                              isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={draft.enabled}
                            onChange={(e) =>
                              setAddonDrafts((prev) => ({
                                ...prev,
                                [cat.qbankSlug]: { ...draft, enabled: e.target.checked },
                              }))
                            }
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={draft.available}
                            onChange={(e) =>
                              setAddonDrafts((prev) => ({
                                ...prev,
                                [cat.qbankSlug]: { ...draft, available: e.target.checked },
                              }))
                            }
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleSaveAddonRow(cat.qbankSlug)}
                            className="px-2.5 py-1 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                          >
                            Save Row
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pricing Change History */}
          {pricingHistory.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <h3 className="font-bold">Recent Pricing Change Audit Log</h3>
              <div className="max-h-52 overflow-y-auto space-y-1.5">
                {pricingHistory.slice(0, 15).map((h, idx) => (
                  <div
                    key={String(h.id || idx)}
                    className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div>
                      <strong>{String(h.change_reason || 'Updated pricing')}</strong> ·{' '}
                      {String(h.changed_by_email || '')}
                    </div>
                    <div className="text-slate-500 tabular-nums">
                      {h.created_at ? new Date(String(h.created_at)).toLocaleString() : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: BANK DETAILS */}
      {section === 'bank' && (
        <form onSubmit={handleSaveBankConfig} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Bank Name *</label>
              <input
                type="text"
                required
                value={bankForm.bankName}
                onChange={(e) => setBankForm((p) => ({ ...p, bankName: e.target.value }))}
                placeholder="e.g. Meezan Bank / HBL / Wise"
                className={`w-full px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Account Title *</label>
              <input
                type="text"
                required
                value={bankForm.accountTitle}
                onChange={(e) => setBankForm((p) => ({ ...p, accountTitle: e.target.value }))}
                placeholder="Beneficiary Account Holder Name"
                className={`w-full px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Account Number / IBAN *</label>
              <input
                type="text"
                required
                value={bankForm.accountNumberOrIban}
                onChange={(e) =>
                  setBankForm((p) => ({ ...p, accountNumberOrIban: e.target.value }))
                }
                placeholder="IBAN or Account Number"
                className={`w-full px-3 py-2 rounded-lg border font-mono ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Branch Code / Routing / SWIFT</label>
              <input
                type="text"
                value={bankForm.branchOrRouting}
                onChange={(e) =>
                  setBankForm((p) => ({ ...p, branchOrRouting: e.target.value }))
                }
                className={`w-full px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">
                Accepted Methods (Comma-Separated)
              </label>
              <input
                type="text"
                value={supportedMethodsText}
                onChange={(e) => setSupportedMethodsText(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Support Contact / WhatsApp / Email</label>
              <input
                type="text"
                value={bankForm.supportContact}
                onChange={(e) =>
                  setBankForm((p) => ({ ...p, supportContact: e.target.value }))
                }
                className={`w-full px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">Reference Instructions</label>
            <input
              type="text"
              value={bankForm.referenceInstructions}
              onChange={(e) =>
                setBankForm((p) => ({ ...p, referenceInstructions: e.target.value }))
              }
              className={`w-full px-3 py-2 rounded-lg border ${
                isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
              }`}
            />
          </div>

          <div>
            <label className="block font-bold mb-1">Transfer Step-by-Step Instructions</label>
            <textarea
              rows={3}
              value={bankForm.transferInstructions}
              onChange={(e) =>
                setBankForm((p) => ({ ...p, transferInstructions: e.target.value }))
              }
              className={`w-full px-3 py-2 rounded-lg border ${
                isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
              }`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#1963b3]" />
              <span>{qrBase64 ? 'QR image ready to upload' : 'Upload Payment QR Image (PNG/JPG/WebP)'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setQrBase64(await readFileAsDataUrl(file));
                  }
                }}
              />
            </label>
            {(qrBase64 || bankForm.paymentQrImageUrl) && (
              <img
                src={qrBase64 || bankForm.paymentQrImageUrl || ''}
                alt="Payment QR Preview"
                className="w-20 h-20 object-contain rounded border border-slate-200 bg-white p-1"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={savingBank}
            className="px-4 py-2 rounded-lg bg-[#1963b3] hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{savingBank ? 'Saving Bank Details...' : 'Save Bank Account Details'}</span>
          </button>
        </form>
      )}

      {/* SECTION 3: STAFF ROLES */}
      {section === 'staff' && (
        <div className="space-y-5 text-xs">
          <form
            onSubmit={handleAddStaff}
            className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#1963b3]" />
              <span>Assign or Create Payment Staff Account</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="email"
                required
                value={newStaffEmail}
                onChange={(e) => setNewStaffEmail(e.target.value)}
                placeholder="staff@example.com *"
                className={`px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <input
                type="password"
                value={newStaffPassword}
                onChange={(e) => setNewStaffPassword(e.target.value)}
                placeholder="Temp password if creating new (>= 8 chars)"
                className={`px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <input
                type="text"
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="Staff Display Name"
                className={`px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <input
                type="text"
                value={newStaffNotes}
                onChange={(e) => setNewStaffNotes(e.target.value)}
                placeholder="Role notes (optional)"
                className={`px-3 py-2 rounded-lg border ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {(
                [
                  { k: 'reviewPayments', label: 'Review Payments' },
                  { k: 'issueSerials', label: 'Issue Serials' },
                  { k: 'assignSerials', label: 'Assign Serials' },
                  { k: 'revokeSerials', label: 'Revoke / Reissue Unused' },
                ] as const
              ).map((perm) => (
                <label key={perm.k} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newStaffPerms[perm.k]}
                    onChange={(e) =>
                      setNewStaffPerms((prev) => ({
                        ...prev,
                        [perm.k]: e.target.checked,
                      }))
                    }
                  />
                  <span>{perm.label}</span>
                </label>
              ))}

              <button
                type="submit"
                disabled={savingStaff}
                className="ml-auto px-4 py-2 rounded-lg bg-[#1963b3] text-white font-bold cursor-pointer"
              >
                {savingStaff ? 'Saving...' : 'Grant Payment Staff Role'}
              </button>
            </div>
          </form>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 px-3">Staff Email</th>
                  <th className="py-2 px-3">Permissions</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {staffList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No payment staff roles assigned yet.
                    </td>
                  </tr>
                ) : (
                  staffList.map((st) => (
                    <tr key={st.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-bold">{st.email}</div>
                        {st.notes && <div className="text-[10px] text-slate-500">{st.notes}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                        {[
                          st.permissions.reviewPayments && 'Review',
                          st.permissions.issueSerials && 'Issue Serial',
                          st.permissions.assignSerials && 'Assign',
                          st.permissions.revokeSerials && 'Revoke/Reissue',
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </td>
                      <td className="py-2.5 px-3 font-bold uppercase">
                        {st.is_active ? 'Active' : 'Disabled'}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleStaffActive(st)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                        >
                          {st.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteStaff(st)}
                          className="p-1.5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer inline-flex items-center"
                          title="Revoke Staff Role"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {staffLogs.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-bold">Recent Staff &amp; Owner Verification Activity</h3>
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {staffLogs.slice(0, 20).map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-wrap justify-between gap-2 text-[11px]"
                  >
                    <div>
                      <strong className="uppercase">{log.action.replace(/_/g, ' ')}</strong> ·{' '}
                      {log.actor_email || log.actor_role}
                      {log.notes ? ` — ${log.notes}` : ''}
                    </div>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: AUDIT & CSV EXPORT */}
      {section === 'audit' && (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-slate-500">
              All serial records mask full codes (`QB-XXXX-****-****-XXXX`). Export full manual bank payment verification history as CSV.
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadCsv()}
              className="px-4 py-2 rounded-lg bg-[#1963b3] hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Manual Payments CSV</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 px-3">Masked Serial</th>
                  <th className="py-2 px-3">Student</th>
                  <th className="py-2 px-3">Amount</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Issued By</th>
                  <th className="py-2 px-3">Redeemed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {serialHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">
                      No serial issuance records yet.
                    </td>
                  </tr>
                ) : (
                  serialHistory.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 px-3 font-mono font-bold">{s.serial_prefix}</td>
                      <td className="py-2 px-3">
                        {s.redeemed_by_email || s.intended_user_email || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono">
                        {formatMinorUnits(s.approved_amount_minor, s.currency)}
                      </td>
                      <td className="py-2 px-3 font-bold uppercase">{s.status}</td>
                      <td className="py-2 px-3 text-slate-500">{s.issued_by_email || '—'}</td>
                      <td className="py-2 px-3 text-slate-500">
                        {s.redeemed_at ? new Date(s.redeemed_at).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {renewalHistory.length > 0 && (
            <div className="text-[11px] text-slate-500">
              Showing {serialHistory.length} serial records and {renewalHistory.length} subscription activation/renewal events.
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: ANDROID APK / DIGITAL ASSET LINKS */}
      {section === 'apk' && (
        <div className="space-y-4 text-xs">
          <div
            className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              apkConfigured
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {apkConfigured ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold">
                  {apkConfigured
                    ? `Digital Asset Links Active (${apkPackageName})`
                    : 'Address Bar Visible Until Android Asset Links Are Saved'}
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  {apkConfigured
                    ? `Source: ${apkSource}. Serving /.well-known/assetlinks.json with ${apkStatements.length} verification statement(s).`
                    : 'Android Chrome shows the top URL bar inside a PWABuilder APK whenever /.well-known/assetlinks.json is empty ([]) or unreachable without login.'}
                </div>
              </div>
            </div>
            {apkUpdatedAt && (
              <span className="text-[11px] opacity-75 shrink-0">
                Updated {new Date(apkUpdatedAt).toLocaleString()}
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 space-y-1.5 text-[11px]">
            <div className="font-bold text-xs">Checklist to remove the APK browser bar completely:</div>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                Package the APK in PWABuilder using the <strong>publicly published app URL</strong>{' '}
                (not an auth-gated preview URL, because Android must read{' '}
                <code>/.well-known/assetlinks.json</code> directly with HTTP 200 and no login redirect).
              </li>
              <li>
                Open the downloaded PWABuilder ZIP, copy either the entire{' '}
                <code>assetlinks.json</code> contents OR the Android package ID &amp; SHA-256
                signing certificate fingerprint, and save them below.
              </li>
              <li>
                Uninstall the previous test APK (or clear app + Chrome storage) and reinstall so Android re-verifies full-screen Trusted Web Activity mode.
              </li>
            </ol>
          </div>

          <form onSubmit={handleSaveApkAssetLinks} className="space-y-4">
            <div>
              <label className="block font-bold mb-1">
                Option A — Paste Full <code>assetlinks.json</code> From PWABuilder ZIP (Fastest)
              </label>
              <textarea
                rows={4}
                value={apkRawJson}
                onChange={(e) => setApkRawJson(e.target.value)}
                placeholder='[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"com.coursology.usmleqbank","sha256_cert_fingerprints":["AA:BB:..."]}}]'
                className={`w-full px-3 py-2 rounded-lg border font-mono text-[11px] ${
                  isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">
                  Option B — Android Package Name (Application ID)
                </label>
                <input
                  type="text"
                  value={apkPackageName}
                  onChange={(e) => setApkPackageName(e.target.value)}
                  placeholder="com.coursology.usmleqbank"
                  disabled={Boolean(apkRawJson.trim())}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  } disabled:opacity-50`}
                />
              </div>

              <div>
                <label className="block font-bold mb-1">
                  SHA-256 Certificate Fingerprints (one per line)
                </label>
                <textarea
                  rows={2}
                  value={apkFingerprintsText}
                  onChange={(e) => setApkFingerprintsText(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF:00:11:..."
                  disabled={Boolean(apkRawJson.trim())}
                  className={`w-full px-3 py-2 rounded-lg border font-mono text-[11px] ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  } disabled:opacity-50`}
                />
              </div>
            </div>

            {apkSource === 'env' && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400">
                Note: Environment variables <code>PWA_ANDROID_PACKAGE_NAME</code> /{' '}
                <code>PWA_ANDROID_SHA256_FINGERPRINTS</code> are currently set and override saved database values until cleared.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const text = JSON.stringify(apkStatements, null, 2);
                  void navigator.clipboard?.writeText(text);
                  onNotify?.('Copied /.well-known/assetlinks.json payload.');
                }}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Current JSON</span>
              </button>

              <button
                type="submit"
                disabled={savingApk}
                className="px-4 py-2 rounded-lg bg-[#1963b3] hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{savingApk ? 'Saving...' : 'Save Digital Asset Links'}</span>
              </button>
            </div>
          </form>

          <div>
            <div className="font-bold mb-1 text-[11px] text-slate-500">
              Live <code>/.well-known/assetlinks.json</code> Response Preview
            </div>
            <pre
              className={`p-3 rounded-lg border font-mono text-[11px] overflow-x-auto ${
                isDark
                  ? 'bg-slate-950 border-slate-800 text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {JSON.stringify(apkStatements, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
