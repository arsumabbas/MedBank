/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ERROR_CODES, maskEmail, recordOperationalEvent } from './monitoring.ts';

export type EmailTemplateKey =
  | 'welcome'
  | 'email_verification'
  | 'password_reset'
  | 'purchase_confirmation'
  | 'payment_receipt'
  | 'subscription_activation'
  | 'subscription_renewal'
  | 'expiry_reminder'
  | 'payment_failure'
  | 'subscription_canceled'
  | 'refund_confirmation'
  | 'security_notification'
  | 'payment_request_received'
  | 'payment_under_review'
  | 'payment_approved'
  | 'payment_rejected'
  | 'payment_more_info_requested'
  | 'serial_number_issued'
  | 'subscription_expired'
  | 'renewal_reminder'
  | 'renewal_activated';

export type EmailCategory = 'transactional' | 'billing' | 'reminders' | 'security';

export interface EmailMessagePayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  templateKey: EmailTemplateKey;
  headers?: Record<string, string>;
}

export interface EmailSendResult {
  configured: boolean;
  sent: boolean;
  duplicate?: boolean;
  skipped?: boolean;
  statusCode: number;
  provider: string | null;
  messageId?: string | null;
  message: string;
}

export interface EmailProviderAdapter {
  name: string;
  isConfigured(): boolean;
  send(message: EmailMessagePayload): Promise<EmailSendResult>;
}

export interface EmailConfigPublicStatus {
  configured: boolean;
  provider: string | null;
  fromAddressConfigured: boolean;
  supportEmail: string;
  schedulerConfigured: boolean;
}

export function getPublicEmailSupportAddress(): string {
  return (
    process.env.SUPPORT_EMAIL?.trim() ||
    process.env.EMAIL_REPLY_TO?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    'support@coursology.example'
  );
}

export function getPublicAppOrigin(): string {
  const explicit = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  return explicit || 'http://localhost:3000';
}

function getUnsubscribeSecret(): string {
  return (
    process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'coursology-dev-unsub-key'
  );
}

export function signUnsubscribeToken(userId: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, em: email.toLowerCase() }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUnsubscribeSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(
  token: string
): { userId: string; email: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getUnsubscribeSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      em?: string;
    };
    if (!parsed.uid || !parsed.em) return null;
    return { userId: parsed.uid, email: parsed.em };
  } catch {
    return null;
  }
}

export class UnconfiguredEmailAdapter implements EmailProviderAdapter {
  name = 'unconfigured';

  isConfigured(): boolean {
    return false;
  }

  async send(): Promise<EmailSendResult> {
    return {
      configured: false,
      sent: false,
      statusCode: 503,
      provider: null,
      message:
        'Transactional email service is not configured. Set EMAIL_PROVIDER and provider credentials in server environment variables.',
    };
  }
}

export class ResendEmailAdapter implements EmailProviderAdapter {
  name = 'resend';
  private readonly apiKey: string;
  private readonly fromAddress: string;

  constructor(apiKey: string, fromAddress: string) {
    this.apiKey = apiKey;
    this.fromAddress = fromAddress;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.fromAddress);
  }

  async send(message: EmailMessagePayload): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return new UnconfiguredEmailAdapter().send();
    }
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        from: this.fromAddress,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: message.headers || {},
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      error?: string;
    };
    if (!resp.ok) {
      return {
        configured: true,
        sent: false,
        statusCode: resp.status,
        provider: this.name,
        message: body.message || body.error || `Resend returned HTTP ${resp.status}`,
      };
    }
    return {
      configured: true,
      sent: true,
      statusCode: 200,
      provider: this.name,
      messageId: body.id || null,
      message: 'Sent via Resend API.',
    };
  }
}

export class PostmarkEmailAdapter implements EmailProviderAdapter {
  name = 'postmark';
  private readonly serverToken: string;
  private readonly fromAddress: string;

  constructor(serverToken: string, fromAddress: string) {
    this.serverToken = serverToken;
    this.fromAddress = fromAddress;
  }

  isConfigured(): boolean {
    return Boolean(this.serverToken && this.fromAddress);
  }

  async send(message: EmailMessagePayload): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return new UnconfiguredEmailAdapter().send();
    }
    const resp = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Postmark-Server-Token': this.serverToken,
      },
      body: JSON.stringify({
        From: this.fromAddress,
        To: message.to,
        Subject: message.subject,
        HtmlBody: message.html,
        TextBody: message.text,
        MessageStream: 'outbound',
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      MessageID?: string;
      Message?: string;
    };
    if (!resp.ok) {
      return {
        configured: true,
        sent: false,
        statusCode: resp.status,
        provider: this.name,
        message: body.Message || `Postmark returned HTTP ${resp.status}`,
      };
    }
    return {
      configured: true,
      sent: true,
      statusCode: 200,
      provider: this.name,
      messageId: body.MessageID || null,
      message: 'Sent via Postmark API.',
    };
  }
}

export class CustomWebhookEmailAdapter implements EmailProviderAdapter {
  name = 'custom_webhook';
  private readonly webhookUrl: string;
  private readonly apiKey: string;
  private readonly fromAddress: string;

  constructor(webhookUrl: string, apiKey: string, fromAddress: string) {
    this.webhookUrl = webhookUrl;
    this.apiKey = apiKey;
    this.fromAddress = fromAddress;
  }

  isConfigured(): boolean {
    return Boolean(this.webhookUrl && this.fromAddress);
  }

  async send(message: EmailMessagePayload): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return new UnconfiguredEmailAdapter().send();
    }
    const payloadStr = JSON.stringify({
      from: this.fromAddress,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      templateKey: message.templateKey,
      headers: message.headers || {},
    });
    const sig = this.apiKey
      ? crypto.createHmac('sha256', this.apiKey).update(payloadStr).digest('hex')
      : '';
    const resp = await fetch(this.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(sig ? { 'X-Coursology-Email-Signature': sig } : {}),
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: payloadStr,
    });
    const data = (await resp.json().catch(() => ({}))) as {
      id?: string;
      messageId?: string;
      error?: string;
    };
    if (!resp.ok) {
      return {
        configured: true,
        sent: false,
        statusCode: resp.status,
        provider: this.name,
        message: data.error || `Email webhook returned HTTP ${resp.status}`,
      };
    }
    return {
      configured: true,
      sent: true,
      statusCode: 200,
      provider: this.name,
      messageId: data.messageId || data.id || null,
      message: 'Dispatched via configured email relay webhook.',
    };
  }
}

let testOverrideEmailAdapter: EmailProviderAdapter | null = null;

export function setEmailAdapterForTests(adapter: EmailProviderAdapter | null): void {
  testOverrideEmailAdapter = adapter;
}

export function resolveConfiguredEmailProvider(): EmailProviderAdapter {
  if (testOverrideEmailAdapter) {
    return testOverrideEmailAdapter;
  }
  const provider = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const fromAddress = (process.env.EMAIL_FROM || '').trim();
  const apiKey = (process.env.EMAIL_API_KEY || process.env.RESEND_API_KEY || '').trim();
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();

  if (!provider || !fromAddress) {
    return new UnconfiguredEmailAdapter();
  }
  if (provider === 'resend' && apiKey) {
    return new ResendEmailAdapter(apiKey, fromAddress);
  }
  if (provider === 'postmark' && apiKey) {
    return new PostmarkEmailAdapter(apiKey, fromAddress);
  }
  if (provider === 'webhook' && webhookUrl) {
    return new CustomWebhookEmailAdapter(webhookUrl, apiKey, fromAddress);
  }
  return new UnconfiguredEmailAdapter();
}

export function getPublicEmailConfigStatus(): EmailConfigPublicStatus {
  const adapter = resolveConfiguredEmailProvider();
  return {
    configured: adapter.isConfigured(),
    provider: adapter.isConfigured() ? adapter.name : null,
    fromAddressConfigured: Boolean((process.env.EMAIL_FROM || '').trim()),
    supportEmail: getPublicEmailSupportAddress(),
    schedulerConfigured: Boolean((process.env.SCHEDULER_SECRET || '').trim()),
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapEmailLayout(params: {
  title: string;
  bodyHtml: string;
  unsubscribeUrl?: string | null;
}): string {
  const supportEmail = getPublicEmailSupportAddress();
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#eef3f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
    <tr>
      <td style="background:#1963b3;padding:18px 24px;color:#ffffff;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;font-weight:700;">StepFlow</div>
        <h1 style="margin:6px 0 0;font-size:18px;font-weight:800;line-height:1.3;">${escapeHtml(params.title)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:1.6;color:#1e293b;">
        ${params.bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;">
        <div>Support: <a href="mailto:${escapeHtml(supportEmail)}" style="color:#1963b3;">${escapeHtml(supportEmail)}</a></div>
        <div style="margin-top:4px;">Educational resource only. Not affiliated with USMLE, NBME, FSMB, or UWorld.</div>
        ${
          params.unsubscribeUrl
            ? `<div style="margin-top:6px;"><a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#64748b;">Unsubscribe from study reminder emails</a></div>`
            : ''
        }
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderEmailTemplate(
  templateKey: EmailTemplateKey,
  vars: Record<string, string | number | boolean | null | undefined>,
  options?: { unsubscribeUrl?: string | null }
): { subject: string; html: string; text: string; category: EmailCategory } {
  const str = (key: string, fallback = '') =>
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : fallback;
  const appUrl = getPublicAppOrigin();
  const planName = str('planName', 'QBank Plan');
  const amountText = str('amountFormatted', '—');
  const expiresText = str('expiresAtFormatted', '—');
  const name = str('name', 'Student');

  let title = 'StepFlow Notification';
  let subject = 'StepFlow Notification';
  let bodyHtml = '';
  let text = '';
  let category: EmailCategory = 'transactional';
  let includeUnsub = false;

  switch (templateKey) {
    case 'welcome':
      title = 'Welcome to StepFlow';
      subject = 'Welcome to StepFlow';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your StepFlow study account is ready on the <strong>Free</strong> plan. You can launch offline practice blocks immediately or sign in from any browser to sync your progress.</p><p><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 18px;background:#1963b3;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;">Open Study Workspace</a></p>`;
      text = `Hello ${name}, your StepFlow account is ready on the Free plan. Open: ${appUrl}`;
      break;

    case 'email_verification':
      title = 'Confirm Your Email Address';
      subject = 'Confirm your StepFlow email address';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Please verify your email address to complete account setup and unlock cross-device progress synchronization.</p>${vars.actionUrl ? `<p><a href="${escapeHtml(str('actionUrl'))}" style="display:inline-block;padding:10px 18px;background:#1963b3;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;">Confirm Email</a></p>` : ''}`;
      text = `Hello ${name}, please verify your StepFlow email address. ${str('actionUrl')}`;
      category = 'security';
      break;

    case 'password_reset':
      title = 'Password Reset Request';
      subject = 'StepFlow password reset instructions';
      bodyHtml = `<p>A password reset request was received for your StepFlow account. If you did not request this change, you can ignore this message—your password remains unchanged.</p>${vars.actionUrl ? `<p><a href="${escapeHtml(str('actionUrl'))}" style="display:inline-block;padding:10px 18px;background:#1963b3;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;">Reset Password</a></p>` : ''}`;
      text = `A password reset request was received for your StepFlow account. ${str('actionUrl')}`;
      category = 'security';
      break;

    case 'purchase_confirmation':
      title = `Order Received: ${planName}`;
      subject = `Order Confirmation — ${planName}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>We received your checkout initiation for <strong>${escapeHtml(planName)}</strong> (${escapeHtml(amountText)}). Subscription access activates automatically as soon as payment confirmation arrives from the billing provider.</p>`;
      text = `Order received for ${planName} (${amountText}). Subscription access activates once payment is confirmed.`;
      break;

    case 'payment_receipt':
      title = `Payment Receipt — ${planName}`;
      subject = `Your StepFlow Payment Receipt (${planName})`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Thank you for your payment.</p><ul><li><strong>Plan:</strong> ${escapeHtml(planName)}</li><li><strong>Amount Paid:</strong> ${escapeHtml(amountText)}</li><li><strong>Reference ID:</strong> ${escapeHtml(str('transactionId', '—'))}</li><li><strong>Date:</strong> ${escapeHtml(str('paidAtFormatted', new Date().toUTCString()))}</li></ul>`;
      text = `Payment Receipt: ${planName}, Amount: ${amountText}, Reference: ${str('transactionId', '—')}.`;
      break;

    case 'subscription_activation':
      title = `${planName} Subscription Active`;
      subject = `Your ${planName} Subscription Is Active`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your <strong>${escapeHtml(planName)}</strong> subscription is now active. Eligible QBank databases in the QBank Library Sync tab are ready to download for offline and online practice.</p><p><strong>Valid through:</strong> ${escapeHtml(expiresText)}</p>`;
      text = `Your ${planName} subscription is active through ${expiresText}.`;
      break;

    case 'subscription_renewal':
      title = `${planName} Subscription Renewed`;
      subject = `Renewal Confirmed — ${planName}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your <strong>${escapeHtml(planName)}</strong> subscription has been renewed (${escapeHtml(amountText)}). Your new expiration date is <strong>${escapeHtml(expiresText)}</strong>.</p>`;
      text = `Your ${planName} subscription renewed (${amountText}). New expiration: ${expiresText}.`;
      break;

    case 'expiry_reminder':
      includeUnsub = true;
      category = 'reminders';
      const stage = str('stage', 'soon');
      const isExpired = stage === '0d' || stage === 'expired';
      title = isExpired
        ? `Your ${planName} Subscription Has Expired`
        : `Your ${planName} Subscription Expires ${stage === '1d' ? 'Tomorrow' : `in ${escapeHtml(stage)}`}`;
      subject = title;
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>${isExpired ? `Your <strong>${escapeHtml(planName)}</strong> subscription expired on <strong>${escapeHtml(expiresText)}</strong>.` : `This is a reminder that your <strong>${escapeHtml(planName)}</strong> subscription is scheduled to end on <strong>${escapeHtml(expiresText)}</strong>.`}</p><p>Renew or review billing details from your Plans &amp; Billing dashboard whenever needed.</p>`;
      text = isExpired
        ? `Your ${planName} subscription expired on ${expiresText}. Visit ${appUrl} to review billing plans.`
        : `Reminder: Your ${planName} subscription ends on ${expiresText}. Visit ${appUrl} to renew or manage your plan.`;
      break;

    case 'payment_failure':
      title = 'Action Needed: Payment Did Not Complete';
      subject = `Payment Failed for ${planName}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your recent payment attempt for <strong>${escapeHtml(planName)}</strong> did not complete${vars.reason ? `: ${escapeHtml(str('reason'))}` : ''}. No paid subscription changes were applied.</p>`;
      text = `Payment attempt for ${planName} failed${vars.reason ? `: ${str('reason')}` : ''}.`;
      break;

    case 'subscription_canceled':
      title = 'Subscription Cancellation Confirmed';
      subject = `Your ${planName} Subscription Cancellation`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your cancellation request for <strong>${escapeHtml(planName)}</strong> has been recorded. ${vars.cancelAtPeriodEnd ? `You retain access until the end of your current period on <strong>${escapeHtml(expiresText)}</strong>.` : 'Recurring billing has been stopped.'}</p>`;
      text = `Cancellation confirmed for ${planName}. ${vars.cancelAtPeriodEnd ? `Access continues until ${expiresText}.` : 'Recurring billing stopped.'}`;
      break;

    case 'refund_confirmation':
      title = 'Refund Processed';
      subject = `Refund Confirmation (${planName})`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>A refund of <strong>${escapeHtml(amountText)}</strong> for <strong>${escapeHtml(planName)}</strong> (Reference: ${escapeHtml(str('transactionId', '—'))}) has been issued back to your original payment rail.</p>`;
      text = `Refund processed: ${amountText} for ${planName} (Reference: ${str('transactionId', '—')}).`;
      break;

    case 'security_notification':
      title = 'Account Security Notification';
      subject = str('subject', 'Security alert for your StepFlow account');
      category = 'security';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(str('detail', 'A security-sensitive change (such as a password update) occurred on your StepFlow account.'))}</p><p>If you did not perform this action, reset your password immediately and contact support.</p>`;
      text = `Security notice: ${str('detail', 'A security-sensitive change occurred on your StepFlow account.')}`;
      break;

    case 'payment_request_received':
      title = `Bank Transfer Request Received (${str('requestCode', 'Pending')})`;
      subject = `Payment Request ${str('requestCode', '')} Received — StepFlow`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>We received your manual bank transfer request <strong>${escapeHtml(str('requestCode', '—'))}</strong> for <strong>${escapeHtml(planName)}</strong> totaling <strong>${escapeHtml(amountText)}</strong>.</p><p>Our verification team will review your submitted transfer reference and receipt against received bank funds. Once approved, your single-use activation serial will be issued.</p>`;
      text = `Hello ${name}, payment request ${str('requestCode', '—')} for ${planName} (${amountText}) was received and is awaiting manual bank verification.`;
      break;

    case 'payment_under_review':
      title = `Payment Request Under Review (${str('requestCode', '')})`;
      subject = `Payment Request ${str('requestCode', '')} Under Review`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your bank transfer submission <strong>${escapeHtml(str('requestCode', '—'))}</strong> (${escapeHtml(amountText)}) is currently being verified by our billing staff.</p>`;
      text = `Your bank transfer request ${str('requestCode', '—')} is under verification.`;
      break;

    case 'payment_more_info_requested':
      title = `Action Needed on Payment Request ${str('requestCode', '')}`;
      subject = `More Information Needed for Request ${str('requestCode', '')}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Our verification team reviewed payment request <strong>${escapeHtml(str('requestCode', '—'))}</strong> and requested additional details before approval:</p><p style="padding:12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;color:#92400e;">${escapeHtml(str('detail', 'Please upload a clearer transfer receipt or confirm your transaction reference number in Plans & Billing.'))}</p><p><a href="${escapeHtml(appUrl)}/subscription" style="display:inline-block;padding:10px 18px;background:#1963b3;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;">Update Payment Request</a></p>`;
      text = `More info requested for payment request ${str('requestCode', '—')}: ${str('detail', 'Please check your subscription dashboard.')}`;
      break;

    case 'payment_approved':
      title = `Bank Transfer Verified (${str('requestCode', '')})`;
      subject = `Payment Approved — Request ${str('requestCode', '')}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your manual bank payment <strong>${escapeHtml(str('requestCode', '—'))}</strong> (${escapeHtml(amountText)}) has been verified and approved.</p>`;
      text = `Your bank payment ${str('requestCode', '—')} (${amountText}) has been verified and approved.`;
      break;

    case 'payment_rejected':
      title = `Payment Request Not Approved (${str('requestCode', '')})`;
      subject = `Payment Request ${str('requestCode', '')} Update`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your payment request <strong>${escapeHtml(str('requestCode', '—'))}</strong> could not be approved.</p>${vars.reason ? `<p><strong>Reason:</strong> ${escapeHtml(str('reason'))}</p>` : ''}<p>If you believe this was in error, contact support with your bank transfer details.</p>`;
      text = `Payment request ${str('requestCode', '—')} was not approved.${vars.reason ? ` Reason: ${str('reason')}` : ''}`;
      break;

    case 'serial_number_issued':
      title = `Your StepFlow Activation Serial (${planName})`;
      subject = `Activation Serial Issued — ${planName}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your bank transfer has been verified and your single-use subscription activation serial is ready:</p><div style="margin:16px 0;padding:14px 16px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;font-weight:800;letter-spacing:0.06em;color:#0f172a;text-align:center;">${escapeHtml(str('serialCode', '—'))}</div><p><strong>Package:</strong> ${escapeHtml(planName)}<br/><strong>Duration:</strong> ${escapeHtml(str('durationLabel', '—'))}<br/><strong>Account Bound:</strong> ${escapeHtml(str('intendedEmail', 'Your signed-in account'))}</p><p>Sign in to your account and open the <strong>Activate Serial</strong> tab under Subscriptions to redeem this code.</p><p><a href="${escapeHtml(appUrl)}/subscription" style="display:inline-block;padding:10px 18px;background:#1963b3;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;">Redeem Serial Number</a></p>`;
      text = `Your StepFlow activation serial for ${planName} (${str('durationLabel', '—')}): ${str('serialCode', '—')}. Redeem in your Subscriptions dashboard at ${appUrl}/subscription`;
      break;

    case 'subscription_expired':
      includeUnsub = true;
      category = 'reminders';
      title = `Your ${planName} Subscription Has Expired`;
      subject = `Your ${planName} Subscription Has Expired`;
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your <strong>${escapeHtml(planName)}</strong> subscription expired on <strong>${escapeHtml(expiresText)}</strong>. Submit a renewal bank transfer or redeem a new serial anytime from your Subscriptions dashboard.</p>`;
      text = `Your ${planName} subscription expired on ${expiresText}. Visit ${appUrl}/subscription to renew.`;
      break;

    case 'renewal_reminder':
      includeUnsub = true;
      category = 'reminders';
      title = `Renewal Reminder — ${planName}`;
      subject = `Your ${planName} Subscription Ends Soon`;
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your <strong>${escapeHtml(planName)}</strong> access ends on <strong>${escapeHtml(expiresText)}</strong>. Renewing early extends your access cleanly from your current expiry date.</p>`;
      text = `Reminder: Your ${planName} subscription ends on ${expiresText}. Renew at ${appUrl}/subscription`;
      break;

    case 'renewal_activated':
      title = `${planName} Renewal Activated`;
      subject = `Renewal Activated — ${planName}`;
      category = 'billing';
      bodyHtml = `<p>Hello ${escapeHtml(name)},</p><p>Your serial redemption extended your <strong>${escapeHtml(planName)}</strong> subscription. Your updated expiration date is <strong>${escapeHtml(expiresText)}</strong>.</p>`;
      text = `Your ${planName} renewal is active through ${expiresText}.`;
      break;
  }

  const unsubscribeUrl = includeUnsub ? options?.unsubscribeUrl || null : null;
  return {
    subject,
    html: wrapEmailLayout({ title, bodyHtml, unsubscribeUrl }),
    text,
    category,
  };
}

export async function sendTransactionalEmail(params: {
  serviceClient: SupabaseClient | null;
  userId?: string | null;
  toEmail: string;
  templateKey: EmailTemplateKey;
  dedupKey: string;
  vars?: Record<string, string | number | boolean | null | undefined>;
  metadata?: Record<string, unknown>;
  respectPreferences?: boolean;
}): Promise<EmailSendResult> {
  const adapter = resolveConfiguredEmailProvider();
  const cleanEmail = params.toEmail.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      configured: adapter.isConfigured(),
      sent: false,
      statusCode: 400,
      provider: adapter.isConfigured() ? adapter.name : null,
      message: 'Valid recipient email address is required.',
    };
  }

  let unsubscribeUrl: string | null = null;
  if (params.userId) {
    unsubscribeUrl = `${getPublicAppOrigin()}/api/notifications/unsubscribe?token=${encodeURIComponent(
      signUnsubscribeToken(params.userId, cleanEmail)
    )}`;
  }

  const rendered = renderEmailTemplate(params.templateKey, params.vars || {}, {
    unsubscribeUrl,
  });

  if (params.serviceClient) {
    // 1. Check preference opt-out for reminder emails (billing & security notifications always remain active)
    if (params.respectPreferences && params.userId && rendered.category === 'reminders') {
      const { data: subPrefs } = await params.serviceClient
        .from('user_subscriptions')
        .select('email_unsubscribed, email_preferences')
        .eq('user_id', params.userId)
        .maybeSingle();

      const prefs = (subPrefs?.email_preferences || {}) as Record<string, unknown>;
      if (subPrefs?.email_unsubscribed === true || prefs.reminders === false) {
        await params.serviceClient.from('email_notifications').upsert(
          {
            user_id: params.userId,
            recipient_email: cleanEmail,
            template_key: params.templateKey,
            dedup_key: params.dedupKey,
            status: 'skipped',
            attempts: 0,
            provider: adapter.isConfigured() ? adapter.name : null,
            error_message: 'Skipped due to user reminder unsubscribe preference.',
            metadata: params.metadata || {},
          },
          { onConflict: 'dedup_key', ignoreDuplicates: true }
        );
        return {
          configured: adapter.isConfigured(),
          sent: false,
          skipped: true,
          statusCode: 200,
          provider: adapter.isConfigured() ? adapter.name : null,
          message: 'Skipped: recipient unsubscribed from reminder notifications.',
        };
      }
    }

    // 2. Idempotency check on dedup_key
    const { data: existing } = await params.serviceClient
      .from('email_notifications')
      .select('id, status, provider_message_id')
      .eq('dedup_key', params.dedupKey)
      .maybeSingle();

    if (existing && (existing.status === 'sent' || existing.status === 'skipped')) {
      return {
        configured: adapter.isConfigured(),
        sent: existing.status === 'sent',
        duplicate: true,
        skipped: existing.status === 'skipped',
        statusCode: 200,
        provider: adapter.isConfigured() ? adapter.name : null,
        messageId: existing.provider_message_id || null,
        message: 'Duplicate notification skipped idempotently.',
      };
    }

    const { error: reserveErr } = await params.serviceClient
      .from('email_notifications')
      .upsert(
        {
          user_id: params.userId || null,
          recipient_email: cleanEmail,
          template_key: params.templateKey,
          dedup_key: params.dedupKey,
          status: 'pending',
          attempts: 0,
          provider: adapter.isConfigured() ? adapter.name : null,
          metadata: params.metadata || {},
        },
        { onConflict: 'dedup_key' }
      );
    if (reserveErr && reserveErr.code === '23505') {
      return {
        configured: adapter.isConfigured(),
        sent: false,
        duplicate: true,
        statusCode: 200,
        provider: adapter.isConfigured() ? adapter.name : null,
        message: 'Duplicate notification skipped idempotently.',
      };
    }
  }

  if (!adapter.isConfigured()) {
    if (params.serviceClient) {
      await params.serviceClient
        .from('email_notifications')
        .update({
          status: 'failed',
          attempts: 1,
          error_message: 'Email provider not configured.',
        })
        .eq('dedup_key', params.dedupKey);
    }
    return {
      configured: false,
      sent: false,
      statusCode: 503,
      provider: null,
      message:
        'Transactional email provider is not configured. Configure EMAIL_PROVIDER and EMAIL_FROM in environment variables.',
    };
  }

  // Up to 2 retries on transient errors
  let lastResult: EmailSendResult = {
    configured: true,
    sent: false,
    statusCode: 500,
    provider: adapter.name,
    message: 'Unknown email failure.',
  };
  let attempts = 0;

  for (let i = 0; i < 3; i += 1) {
    attempts = i + 1;
    try {
      lastResult = await adapter.send({
        to: cleanEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateKey: params.templateKey,
        headers: unsubscribeUrl
          ? {
              'List-Unsubscribe': `<${unsubscribeUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            }
          : {},
      });
      if (lastResult.sent) break;
      if (lastResult.statusCode >= 400 && lastResult.statusCode < 429) {
        break; // permanent client error, do not retry
      }
    } catch (err) {
      lastResult = {
        configured: true,
        sent: false,
        statusCode: 502,
        provider: adapter.name,
        message: err instanceof Error ? err.message : 'Network error delivering email.',
      };
    }
  }

  if (params.serviceClient) {
    await params.serviceClient
      .from('email_notifications')
      .update({
        status: lastResult.sent ? 'sent' : 'failed',
        attempts,
        provider: adapter.name,
        provider_message_id: lastResult.messageId || null,
        error_message: lastResult.sent ? null : lastResult.message,
        sent_at: lastResult.sent ? new Date().toISOString() : null,
      })
      .eq('dedup_key', params.dedupKey);
  }

  if (!lastResult.sent) {
    recordOperationalEvent({
      level: 'warn',
      category: 'email_delivery',
      errorCode: ERROR_CODES.EMAIL_DELIVERY,
      message: `Email delivery failed for template ${params.templateKey} (${maskEmail(cleanEmail)})`,
      details: {
        templateKey: params.templateKey,
        provider: adapter.name,
        attempts,
        error: lastResult.message,
      },
      serviceClient: params.serviceClient,
    });
  }

  return lastResult;
}

export async function runExpiryReminderJob(
  serviceClient: SupabaseClient,
  options?: { now?: Date; dryRun?: boolean }
): Promise<{
  evaluated: number;
  eligible: number;
  sent: number;
  duplicates: number;
  skipped: number;
  failed: number;
  stages: Array<{ userId: string; stage: string; result: string }>;
}> {
  const now = options?.now || new Date();
  const nowMs = now.getTime();
  const { data: rows, error } = await serviceClient
    .from('user_subscriptions')
    .select('user_id, email, plan_name, status, expires_at, email_unsubscribed, email_preferences')
    .not('expires_at', 'is', null);

  if (error || !Array.isArray(rows)) {
    throw new Error(error?.message || 'Unable to query subscriptions for expiry reminders.');
  }

  let eligible = 0;
  let sent = 0;
  let duplicates = 0;
  let skipped = 0;
  let failed = 0;
  const stages: Array<{ userId: string; stage: string; result: string }> = [];

  for (const row of rows as Array<Record<string, unknown>>) {
    const planName = String(row.plan_name || 'Free');
    if (planName.toLowerCase() === 'free') continue;
    const status = String(row.status || '').toLowerCase();
    if (!['active', 'trial', 'expired'].includes(status)) continue;
    const email = typeof row.email === 'string' ? row.email.trim() : '';
    const userId = String(row.user_id || '');
    const expiresAtRaw = typeof row.expires_at === 'string' ? row.expires_at : '';
    if (!email || !userId || !expiresAtRaw) continue;

    const expMs = Date.parse(expiresAtRaw);
    if (!Number.isFinite(expMs)) continue;

    const diffHours = (expMs - nowMs) / (1000 * 60 * 60);
    let stage: '7d' | '3d' | '1d' | '0d' | null = null;
    if (diffHours <= 0 && diffHours >= -72) {
      stage = '0d';
    } else if (diffHours > 0 && diffHours <= 24) {
      stage = '1d';
    } else if (diffHours > 24 && diffHours <= 72) {
      stage = '3d';
    } else if (diffHours > 72 && diffHours <= 168) {
      stage = '7d';
    }
    if (!stage) continue;

    eligible += 1;
    if (options?.dryRun) {
      stages.push({ userId, stage, result: 'dry_run' });
      continue;
    }

    const expDay = expiresAtRaw.slice(0, 10);
    const dedupKey = `expiry:${userId}:${expDay}:${stage}`;
    const outcome = await sendTransactionalEmail({
      serviceClient,
      userId,
      toEmail: email,
      templateKey: 'expiry_reminder',
      dedupKey,
      respectPreferences: true,
      vars: {
        planName,
        stage,
        expiresAtFormatted: new Date(expMs).toUTCString(),
      },
      metadata: { stage, expiresAt: expiresAtRaw },
    });

    if (outcome.duplicate) {
      duplicates += 1;
      stages.push({ userId, stage, result: 'duplicate' });
    } else if (outcome.skipped) {
      skipped += 1;
      stages.push({ userId, stage, result: 'skipped' });
    } else if (outcome.sent) {
      sent += 1;
      stages.push({ userId, stage, result: 'sent' });
    } else {
      failed += 1;
      stages.push({ userId, stage, result: outcome.configured ? 'failed' : 'unconfigured' });
    }
  }

  return {
    evaluated: rows.length,
    eligible,
    sent,
    duplicates,
    skipped,
    failed,
    stages,
  };
}
