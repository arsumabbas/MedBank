/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  FileText,
  Shield,
  Scale,
  AlertTriangle,
  Mail,
  CreditCard,
  RotateCcw,
} from 'lucide-react';
import type { PublicLaunchConfig } from '../types';

export type LegalDocTab =
  | 'disclaimer'
  | 'terms'
  | 'privacy'
  | 'subscription'
  | 'refund'
  | 'cancellation'
  | 'contact';

interface LegalSupportViewProps {
  initialTab?: LegalDocTab;
  isDark?: boolean;
}

const TABS: Array<{ id: LegalDocTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'disclaimer', label: 'Educational Disclaimer', icon: AlertTriangle },
  { id: 'terms', label: 'Terms of Service', icon: Scale },
  { id: 'privacy', label: 'Privacy Policy', icon: Shield },
  { id: 'subscription', label: 'Subscription & Renewal', icon: CreditCard },
  { id: 'refund', label: 'Refund Policy', icon: RotateCcw },
  { id: 'cancellation', label: 'Cancellation Policy', icon: FileText },
  { id: 'contact', label: 'Support & Contact', icon: Mail },
];

export const LegalSupportView: React.FC<LegalSupportViewProps> = ({
  initialTab = 'disclaimer',
  isDark,
}) => {
  const [activeTab, setActiveTab] = useState<LegalDocTab>(initialTab);
  const [pubConfig, setPubConfig] = useState<PublicLaunchConfig | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch('/api/public/config');
        if (resp.ok) {
          setPubConfig((await resp.json()) as PublicLaunchConfig);
        }
      } catch {
        // Offline safe fallback
      }
    })();
  }, []);

  const entityLabel =
    pubConfig?.legalEntityName ||
    '[DRAFT — Configure LEGAL_ENTITY_NAME in environment variables before public launch]';
  const addressLabel =
    pubConfig?.legalBusinessAddress ||
    '[DRAFT — Configure LEGAL_BUSINESS_ADDRESS before public launch]';
  const jurisdictionLabel =
    pubConfig?.legalJurisdiction ||
    '[DRAFT — Configure LEGAL_JURISDICTION before public launch]';
  const supportEmail = pubConfig?.supportEmail || 'support@coursology.example';

  return (
    <div className="max-w-5xl mx-auto space-y-5 font-arial-greek select-text">
      <div className="rounded-lg bg-[#1963b3] text-white p-5 shadow-sm">
        <div className="text-xs font-bold uppercase tracking-wider text-blue-200">
          Trust, Policies &amp; Compliance Templates
        </div>
        <h1 className="text-xl font-black mt-1">Legal Notices &amp; Student Support</h1>
        <p className="text-xs text-blue-100 mt-1">
          Standard platform policy templates ready for owner review. Configure business details via environment variables before live commercial launch.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                selected
                  ? 'bg-[#1963b3] text-white'
                  : isDark
                  ? 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Document Body */}
      <div
        className={`rounded-lg border p-5 sm:p-6 space-y-4 text-xs leading-relaxed ${
          isDark
            ? 'bg-slate-900 border-slate-800 text-slate-300'
            : 'bg-white border-slate-200 text-slate-700'
        }`}
      >
        <div className="p-3 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-[11px]">
          <strong>Operator Review Notice:</strong> Fields shown in brackets represent editable launch templates pending final review by the operator ({entityLabel}) prior to opening commercial checkout.
        </div>

        {activeTab === 'disclaimer' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Educational &amp; Medical Disclaimer
            </h2>
            <p>
              <strong>No Medical Advice:</strong> All questions, rationales, lab reference tables, and explanations inside StepFlow USMLE QBank are strictly for medical education and exam preparation. They do not constitute medical advice, clinical diagnosis, or patient treatment guidance.
            </p>
            <p>
              <strong>No Official Affiliation or Endorsement:</strong> StepFlow is an independent educational study workspace and is <strong>not affiliated with, endorsed by, or sponsored by</strong> the United States Medical Licensing Examination (USMLE), the National Board of Medical Examiners (NBME), the Federation of State Medical Boards (FSMB), or UWorld.
            </p>
            <p>
              <strong>User-Uploaded Content Responsibility:</strong> Local `.sqlite` QBank packages imported directly by an individual student onto their own device remain strictly local in that user&apos;s IndexedDB storage and are never redistributed by the platform.
            </p>
          </div>
        )}

        {activeTab === 'terms' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Terms of Service (Draft Template)
            </h2>
            <p>
              <strong>1. Operator:</strong> This service is operated by <strong>{entityLabel}</strong> (Address: {addressLabel}; Governing Law: {jurisdictionLabel}).
            </p>
            <p>
              <strong>2. Account Eligibility &amp; Single-User License:</strong> Subscriptions grant a non-transferable, personal educational license to access published QBanks corresponding to your active plan tier. Sharing accounts, scraping question databases, redistributing downloaded SQLite archives, or attempting to bypass server-side entitlement controls is prohibited and results in immediate suspension.
            </p>
            <p>
              <strong>3. Content Availability:</strong> QBank updates are published through versioned releases. We reserve the right to update explanations, correct errata, or retire deprecated QBank modules while preserving active subscriber entitlements for their paid term.
            </p>
            <p>
              <strong>4. Limitation of Liability:</strong> To the maximum extent permitted under applicable law ({jurisdictionLabel}), StepFlow makes no warranty regarding exam pass outcomes and limits aggregate contractual liability to fees paid in the preceding billing period.
            </p>
          </div>
        )}

        {activeTab === 'privacy' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Privacy Policy (Draft Template)
            </h2>
            <p>
              <strong>1. Data We Collect:</strong> Account email address, hashed authentication session identifiers managed via Supabase Auth, subscription tier/status metadata, payment webhook transaction references (we never store raw credit card numbers or CVV codes), and optional synced study progress (answers, bookmarks, timings, notes).
            </p>
            <p>
              <strong>2. Offline Local Storage:</strong> Downloaded `.sqlite` QBanks and local practice sessions are stored inside your browser&apos;s IndexedDB and localStorage scoped per user ID for offline study capability.
            </p>
            <p>
              <strong>3. Cookies &amp; Security:</strong> Authentication relies on encrypted, HttpOnly, SameSite session cookies. Passwords and tokens are redacted from diagnostic logs.
            </p>
            <p>
              <strong>4. Data Requests &amp; Unsubscribe:</strong> You may opt out of study/expiry reminder emails at any time via Plans &amp; Billing or any reminder email footer, and request account deletion or data export via{' '}
              <a href={`mailto:${supportEmail}`} className="text-[#1963b3] underline">
                {supportEmail}
              </a>
              .
            </p>
          </div>
        )}

        {activeTab === 'subscription' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Subscription &amp; Renewal Policy (Draft Template)
            </h2>
            <p>
              <strong>1. Plan Activation Timing:</strong> Paid QBank entitlements activate strictly after payment confirmation is verified via cryptographic provider webhook — not merely upon clicking checkout links.
            </p>
            <p>
              <strong>2. Billing Intervals &amp; Renewal Reminders:</strong> Fixed-term passes and recurring subscriptions display their billing interval and exact expiration timestamp in Plans &amp; Billing. When automated email notifications are enabled, expiry reminders are dispatched at 7 days, 3 days, 1 day, and upon expiration.
            </p>
            <p>
              <strong>3. Plan Scope Guarantees:</strong> <code>step1-cardiology</code> requires Basic tier or higher with an active subscription. Higher tiers unlock additional multi-system packages per the published catalog.
            </p>
          </div>
        )}

        {activeTab === 'refund' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Refund &amp; Chargeback Policy (Draft Template)
            </h2>
            <p>
              <strong>1. Refund Eligibility:</strong> [DRAFT — Define exact refund window before launch, e.g., within X days of initial purchase provided fewer than Y% of questions have been synced/downloaded, excluding renewals unless required by law in {jurisdictionLabel}.]
            </p>
            <p>
              <strong>2. How Refunds Are Processed:</strong> Approved refunds are issued exclusively back to the original payment method through the connected billing provider. Once a full refund or payment reversal is confirmed, paid subscription access terminates automatically.
            </p>
            <p>
              <strong>3. Chargebacks &amp; Disputes:</strong> Initiating a card dispute automatically suspends the associated paid subscription pending resolution. Contact{' '}
              <a href={`mailto:${supportEmail}`} className="text-[#1963b3] underline">
                {supportEmail}
              </a>{' '}
              first so billing issues can be resolved directly.
            </p>
          </div>
        )}

        {activeTab === 'cancellation' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Cancellation Policy (Draft Template)
            </h2>
            <p>
              <strong>1. Self-Service Cancellation:</strong> Subscribers on recurring plans may stop future renewals at any time from the <strong>Plans &amp; Billing</strong> page by selecting <em>Cancel Auto-Renewal</em>.
            </p>
            <p>
              <strong>2. Access Through Period End:</strong> Canceling auto-renewal prevents future charges while preserving full QBank access until your paid period&apos;s expiration date.
            </p>
          </div>
        )}

        {activeTab === 'contact' && (
          <div className="space-y-3">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
              Student Support &amp; Billing Contact
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">Support Email</div>
                <a
                  href={`mailto:${supportEmail}`}
                  className="text-[#1963b3] dark:text-blue-400 font-semibold underline"
                >
                  {supportEmail}
                </a>
                <div className="text-[11px] text-slate-500">
                  Include your account email and transaction reference when contacting support about billing or access.
                </div>
              </div>
              <div className="p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">Operator Details</div>
                <div>Entity: {entityLabel}</div>
                <div>Address: {addressLabel}</div>
                <div>Jurisdiction: {jurisdictionLabel}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
