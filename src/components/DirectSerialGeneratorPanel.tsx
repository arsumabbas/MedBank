/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  KeyRound,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { GeneratedSerialItem, SubscriptionDurationCode } from '../types';
import { authFetch } from '../lib/authClient';

interface DirectSerialGeneratorPanelProps {
  onNotify?: (msg: string) => void;
  onBatchGenerated?: () => void;
  isDark?: boolean;
}

type PaidPlanChoice = 'pro' | 'king';

const PLAN_OPTIONS: Array<{
  id: PaidPlanChoice;
  label: string;
  description: string;
}> = [
  {
    id: 'pro',
    label: 'Pro',
    description: 'Paid account tier above free Basic with full Pro QBank access.',
  },
  {
    id: 'king',
    label: 'King',
    description: 'Highest account tier unlocking every QBank including Pro and King.',
  },
];

const DURATION_OPTIONS: Array<{
  code: SubscriptionDurationCode;
  label: string;
  monthsLabel: string;
}> = [
  { code: '6m', label: '6 Months', monthsLabel: '180 days approx.' },
  { code: '1y', label: '1 Year', monthsLabel: '12 months' },
  { code: '2y', label: '2 Years', monthsLabel: '24 months' },
];

const EXPIRY_OPTIONS: Array<{ label: string; days: number | null }> = [
  { label: '90 days', days: 90 },
  { label: '180 days', days: 180 },
  { label: '365 days', days: 365 },
  { label: 'No expiry while unused', days: null },
];

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const DirectSerialGeneratorPanel: React.FC<DirectSerialGeneratorPanelProps> = ({
  onNotify,
  onBatchGenerated,
  isDark,
}) => {
  const [planTier, setPlanTier] = useState<PaidPlanChoice>('pro');
  const [durationCode, setDurationCode] = useState<SubscriptionDurationCode>('1y');
  const [quantity, setQuantity] = useState<number>(1);
  const [intendedEmail, setIntendedEmail] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [expiryDays, setExpiryDays] = useState<number | null>(180);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [generatedBatch, setGeneratedBatch] = useState<GeneratedSerialItem[]>([]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = intendedEmail.trim();
    if (trimmedEmail && quantity > 1) {
      setError('Leave the email field blank when generating more than 1 serial at a time.');
      return;
    }

    setGenerating(true);
    try {
      const resp = await authFetch('/api/staff/serials/generate-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planTier,
          durationCode,
          quantity,
          intendedUserEmail: trimmedEmail || null,
          verifiedPaymentRef: paymentRef.trim() || null,
          expiresInDays: expiryDays,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setError(data.error || 'Could not generate serial numbers.');
        return;
      }

      const items = (data.batch || []) as GeneratedSerialItem[];
      setGeneratedBatch((prev) => [...items, ...prev]);
      setPaymentRef('');
      if (trimmedEmail) setIntendedEmail('');
      onNotify?.(
        `Generated ${items.length} unique ${planTier === 'king' ? 'King' : 'Pro'} (${durationCode.toUpperCase()}) serial${items.length > 1 ? 's' : ''}.`
      );
      onBatchGenerated?.();
    } catch {
      setError('Network error while generating serial numbers.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyOne = async (item: GeneratedSerialItem) => {
    try {
      await navigator.clipboard.writeText(item.serialCode);
      setCopiedId(item.id);
      onNotify?.(`Copied ${item.basePackage} (${item.durationLabel}) serial.`);
      setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1800);
    } catch {
      setError('Clipboard access was denied. Select and copy the code manually.');
    }
  };

  const handleCopyAll = async () => {
    if (generatedBatch.length === 0) return;
    const text = generatedBatch
      .map(
        (item) =>
          `${item.serialCode} | ${item.basePackage} | ${item.durationLabel}${
            item.intendedUserEmail ? ` | ${item.intendedUserEmail}` : ''
          }`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      onNotify?.(`Copied ${generatedBatch.length} serial codes to clipboard.`);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      setError('Clipboard access was denied. Use Download CSV instead.');
    }
  };

  const handleDownloadCsv = () => {
    if (generatedBatch.length === 0) return;
    const header = [
      'Serial Code',
      'Plan',
      'Duration',
      'Assigned Email',
      'Payment Ref',
      'Code Expires',
      'Issued At',
    ].join(',');
    const rows = generatedBatch.map((item) =>
      [
        escapeCsvCell(item.serialCode),
        escapeCsvCell(item.basePackage),
        escapeCsvCell(item.durationLabel),
        escapeCsvCell(item.intendedUserEmail || 'Unassigned (single-use)'),
        escapeCsvCell(item.verifiedPaymentRef),
        escapeCsvCell(
          item.serialExpiresAt
            ? new Date(item.serialExpiresAt).toISOString().slice(0, 10)
            : 'No expiry'
        ),
        escapeCsvCell(new Date(item.issuedAt).toISOString()),
      ].join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `activation-serials-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify?.('Downloaded CSV file of generated serials.');
  };

  const inputClass = `w-full px-3 py-2 rounded-lg border text-xs ${
    isDark
      ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400'
      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
  }`;

  return (
    <div className="space-y-5 text-xs">
      <div
        className={`rounded-lg border p-4 space-y-1.5 ${
          isDark
            ? 'bg-slate-800/40 border-slate-700 text-slate-200'
            : 'bg-blue-50/60 border-blue-200 text-slate-800'
        }`}
      >
        <div className="font-bold flex items-center gap-2 text-[#324991] dark:text-blue-300">
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>Issue Direct Bank Transfer Serial Numbers</span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
          Generate single or batch one-time activation serials after confirming a bank transfer.{' '}
          <strong>Basic is free</strong> and never requires a serial — issue serials for{' '}
          <strong>Pro</strong> or <strong>King</strong> accounts (6 Months, 1 Year, or 2 Years).
          Full codes are shown only once and stored securely as cryptographic hashes.
        </p>
      </div>

      <form
        onSubmit={handleGenerate}
        className={`rounded-lg border p-4 sm:p-5 space-y-4 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {/* Plan Selection */}
        <div className="space-y-2">
          <label className="block font-bold">
            1. Select Paid Plan <span className="font-normal text-slate-500">(Basic is Free)</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PLAN_OPTIONS.map((opt) => {
              const selected = planTier === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPlanTier(opt.id)}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#324991] bg-[#324991]/8 dark:border-blue-400 dark:bg-blue-950/40'
                      : isDark
                      ? 'border-slate-700 hover:border-slate-500'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">{opt.label}</span>
                    {selected && (
                      <span className="text-[10px] font-bold uppercase text-[#324991] dark:text-blue-300">
                        Selected
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Duration Selection */}
        <div className="space-y-2">
          <label className="block font-bold">2. Select Subscription Duration</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {DURATION_OPTIONS.map((opt) => {
              const selected = durationCode === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setDurationCode(opt.code)}
                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#324991] bg-[#324991] text-white'
                      : isDark
                      ? 'border-slate-700 text-slate-200 hover:border-slate-500'
                      : 'border-slate-200 text-slate-800 hover:border-slate-400'
                  }`}
                >
                  <div className="font-bold text-xs">{opt.label}</div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      selected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.monthsLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quantity & Options */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <label className="block font-bold">3. Quantity (1–50)</label>
            <input
              type="number"
              min={1}
              max={50}
              value={quantity}
              onChange={(e) => {
                const val = Math.max(1, Math.min(50, Number(e.target.value) || 1));
                setQuantity(val);
              }}
              className={inputClass}
            />
            <div className="flex flex-wrap gap-1">
              {[1, 5, 10, 20].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQuantity(preset)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                    quantity === preset
                      ? 'border-[#324991] bg-[#324991] text-white'
                      : isDark
                      ? 'border-slate-700 text-slate-300'
                      : 'border-slate-300 text-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-bold">
              Assign to Email <span className="font-normal text-slate-500">(optional, qty = 1)</span>
            </label>
            <input
              type="email"
              disabled={quantity > 1}
              value={intendedEmail}
              onChange={(e) => setIntendedEmail(e.target.value)}
              placeholder={quantity > 1 ? 'Disabled for batches' : 'student@example.com'}
              className={`${inputClass} disabled:opacity-50`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-bold">Unused Code Expiry</label>
            <select
              value={expiryDays === null ? 'never' : String(expiryDays)}
              onChange={(e) =>
                setExpiryDays(e.target.value === 'never' ? null : Number(e.target.value))
              }
              className={inputClass}
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option
                  key={opt.label}
                  value={opt.days === null ? 'never' : String(opt.days)}
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block font-bold">
            Bank Transfer Reference / Batch Label{' '}
            <span className="font-normal text-slate-500">(optional audit note)</span>
          </label>
          <input
            type="text"
            maxLength={120}
            value={paymentRef}
            onChange={(e) => setPaymentRef(e.target.value)}
            placeholder="e.g. Meezan TID-882941 or Dec 2026 Annual Batch"
            className={inputClass}
          />
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Single-use, cryptographically random, stored only as HMAC hash</span>
          </div>
          <button
            type="submit"
            disabled={generating}
            className="px-5 py-2.5 rounded-lg bg-[#324991] hover:bg-[#253770] disabled:opacity-50 text-white font-bold flex items-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>
              {generating
                ? 'Generating...'
                : `Generate ${quantity} ${planTier === 'king' ? 'King' : 'Pro'} Serial${quantity > 1 ? 's' : ''}`}
            </span>
          </button>
        </div>
      </form>

      {/* One-time Plaintext Output */}
      {generatedBatch.length > 0 && (
        <div
          className={`rounded-lg border overflow-hidden ${
            isDark ? 'bg-slate-900 border-emerald-800/70' : 'bg-white border-emerald-300'
          }`}
        >
          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-sm text-emerald-900 dark:text-emerald-200">
                Ready to Share ({generatedBatch.length} Unique Code
                {generatedBatch.length > 1 ? 's' : ''})
              </div>
              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                Copy or download these codes now — full serials are hidden after you leave or clear
                this list.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyAll()}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
              >
                {copiedAll ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAll ? 'Copied All' : 'Copy All'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-3 py-1.5 rounded bg-[#324991] hover:bg-[#253770] text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setGeneratedBatch([])}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                title="Clear displayed codes"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Serial Code</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Duration</th>
                  <th className="py-2.5 px-3">Binding / Ref</th>
                  <th className="py-2.5 px-3 text-right">Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {generatedBatch.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-3 font-bold tracking-wider select-all">
                      {item.serialCode}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{item.basePackage}</td>
                    <td className="py-2.5 px-3">{item.durationLabel}</td>
                    <td className="py-2.5 px-3 text-slate-500">
                      <div>
                        {item.intendedUserEmail
                          ? `Locked: ${item.intendedUserEmail}`
                          : 'Unassigned (first user)'}
                      </div>
                      <div className="text-[10px]">Ref: {item.verifiedPaymentRef}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleCopyOne(item)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
