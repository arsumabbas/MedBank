/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendTransactionalEmail } from './email.ts';
import { ERROR_CODES, recordOperationalEvent } from './monitoring.ts';
import { normalizePlanTier } from './entitlements.ts';

export type PlanTier = 'free' | 'basic' | 'pro' | 'premium';
export type BillingMode = 'disabled' | 'sandbox' | 'live';
export type BillingInterval = 'free' | 'monthly' | 'quarterly' | 'annual' | 'one_time';

export interface SubscriptionPlanCatalogItem {
  tier: PlanTier;
  planName: string;
  tagline: string;
  priceCents: number | null;
  promotionalPriceCents: number | null;
  currency: string;
  billingInterval: BillingInterval;
  durationDays: number;
  trialDays: number;
  includedQbanks: string[];
  features: string[];
  isActive: boolean;
  billingAvailable: boolean;
  updatedAt?: string | null;
}

export interface CreateCheckoutParams {
  transactionId: string;
  idempotencyKey: string;
  userId: string;
  userEmail: string;
  planTier: 'basic' | 'pro' | 'premium';
  planName: string;
  expectedAmountCents: number;
  currency: string;
  billingInterval: BillingInterval;
  durationDays: number;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSessionResult {
  configured: boolean;
  mode: BillingMode;
  provider: string | null;
  statusCode: number;
  transactionId?: string;
  checkoutUrl?: string;
  sessionId?: string;
  message: string;
}

export interface VerifyPaymentParams {
  userId: string;
  sessionId: string;
}

export interface VerifyPaymentResult {
  configured: boolean;
  verified: boolean;
  statusCode: number;
  transactionStatus?: string;
  message: string;
}

export interface RefundPaymentParams {
  transactionId: string;
  providerPaymentId?: string | null;
  amountCents: number;
  currency: string;
  reason?: string;
}

export interface RefundPaymentResult {
  supported: boolean;
  refunded: boolean;
  statusCode: number;
  providerRefundId?: string | null;
  message: string;
}

export interface CancelSubscriptionParams {
  userId: string;
  externalSubscriptionId?: string | null;
  immediate?: boolean;
}

export interface CancelSubscriptionResult {
  supported: boolean;
  canceled: boolean;
  statusCode: number;
  message: string;
}

export type NormalizedWebhookKind =
  | 'checkout.completed'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.canceled'
  | 'payment.refunded'
  | 'payment.disputed'
  | 'subscription.activated'
  | 'subscription.renewed'
  | 'subscription.canceled';

export interface WebhookEventNormalized {
  eventId: string;
  eventType: NormalizedWebhookKind;
  userId: string;
  userEmail?: string | null;
  planName: string;
  planTier?: PlanTier;
  transactionId?: string | null;
  providerSessionId?: string | null;
  providerPaymentId?: string | null;
  providerRefundId?: string | null;
  externalSubscriptionId?: string | null;
  amountCents?: number;
  refundedAmountCents?: number;
  currency?: string;
  expiresAt?: string | null;
  occurredAt?: string | null;
  failureReason?: string | null;
  disputeStatus?: string | null;
  mode?: BillingMode;
}

export interface WebhookVerificationResult {
  configured: boolean;
  valid: boolean;
  statusCode: number;
  event?: WebhookEventNormalized;
  message: string;
}

export interface PaymentProvider {
  name: string;
  mode: BillingMode;
  supportsRecurring: boolean;
  supportsRefunds: boolean;
  isConfigured(): boolean;
  createCheckoutSession(params: CreateCheckoutParams): Promise<CheckoutSessionResult>;
  verifyCheckoutSession(params: VerifyPaymentParams): Promise<VerifyPaymentResult>;
  getTransactionStatus(providerSessionOrPaymentId: string): Promise<{
    found: boolean;
    status: 'pending' | 'completed' | 'failed' | 'refunded' | 'canceled' | 'unknown';
    amountCents?: number;
    currency?: string;
    message: string;
  }>;
  refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResult>;
  cancelSubscription(params: CancelSubscriptionParams): Promise<CancelSubscriptionResult>;
  verifyAndParseWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
  }): Promise<WebhookVerificationResult>;
}

/**
 * Default baseline pricing plans.
 * Paid tiers deliberately leave priceCents as null and isActive = false until
 * the site owner sets real launch prices via the Owner Billing Dashboard.
 */
export const DEFAULT_PRICING_PLANS: SubscriptionPlanCatalogItem[] = [
  {
    tier: 'free',
    planName: 'Free',
    tagline: 'Sample vignettes, local offline study tools, and progress tracking',
    priceCents: 0,
    promotionalPriceCents: null,
    currency: 'USD',
    billingInterval: 'free',
    durationDays: 0,
    trialDays: 0,
    includedQbanks: ['uworld-sample'],
    features: [
      'Built-in Step 1 demo block & free-tier published QBanks',
      'Local IndexedDB vault, lab values, calculator, and notes',
      'Per-user progress synchronization across devices',
    ],
    isActive: true,
    billingAvailable: false,
  },
  {
    tier: 'basic',
    planName: 'Basic',
    tagline: 'Core subject QBanks including Step 1 Cardiology',
    priceCents: null,
    promotionalPriceCents: null,
    currency: 'USD',
    billingInterval: 'monthly',
    durationDays: 30,
    trialDays: 0,
    includedQbanks: ['uworld-sample', 'step1-cardiology'],
    features: [
      'Full access to Basic-tier QBanks (including step1-cardiology)',
      'Offline PWA download & cross-device progress sync',
      'Detailed answer rationales, performance analytics & flashcards',
    ],
    isActive: false,
    billingAvailable: false,
  },
  {
    tier: 'pro',
    planName: 'Pro',
    tagline: 'Expanded multi-system USMLE QBank library',
    priceCents: null,
    promotionalPriceCents: null,
    currency: 'USD',
    billingInterval: 'quarterly',
    durationDays: 90,
    trialDays: 0,
    includedQbanks: ['uworld-sample', 'step1-cardiology'],
    features: [
      'All Basic-tier QBanks plus Pro-tier system packages',
      'Timed, untimed, and custom review exam modes',
      'Priority QBank version updates',
    ],
    isActive: false,
    billingAvailable: false,
  },
  {
    tier: 'premium',
    planName: 'Premium',
    tagline: 'Complete access across all published Step 1, Step 2 CK, and Step 3 QBanks',
    priceCents: null,
    promotionalPriceCents: null,
    currency: 'USD',
    billingInterval: 'annual',
    durationDays: 365,
    trialDays: 0,
    includedQbanks: ['uworld-sample', 'step1-cardiology'],
    features: [
      'Unrestricted access to all published QBank packages',
      'Full offline vault & multi-session review archive',
      'All future published updates while active',
    ],
    isActive: false,
    billingAvailable: false,
  },
];

// Preserved alias for backwards compatibility
export const SUBSCRIPTION_PLANS = DEFAULT_PRICING_PLANS;

export function formatMoneyCents(
  cents: number | null | undefined,
  currency = 'USD'
): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) {
    return 'Pricing pending owner setup';
  }
  const cleanCurrency = (currency || 'USD').trim().toUpperCase();
  const amount = cents / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cleanCurrency,
      maximumFractionDigits: cleanCurrency === 'PKR' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${cleanCurrency} ${amount.toFixed(2)}`;
  }
}

export class UnconfiguredPaymentProvider implements PaymentProvider {
  name = 'unconfigured';
  mode: BillingMode = 'disabled';
  supportsRecurring = false;
  supportsRefunds = false;

  isConfigured(): boolean {
    return false;
  }

  async createCheckoutSession(): Promise<CheckoutSessionResult> {
    return {
      configured: false,
      mode: 'disabled',
      provider: null,
      statusCode: 503,
      message:
        'Online billing is not active yet. No live payment provider is connected; contact the site owner for manual subscription assignment or check back after checkout launches.',
    };
  }

  async verifyCheckoutSession(): Promise<VerifyPaymentResult> {
    return {
      configured: false,
      verified: false,
      statusCode: 503,
      message:
        'Payment verification is unavailable because no payment provider is configured.',
    };
  }

  async getTransactionStatus() {
    return {
      found: false,
      status: 'unknown' as const,
      message: 'No payment provider configured.',
    };
  }

  async refundPayment(): Promise<RefundPaymentResult> {
    return {
      supported: false,
      refunded: false,
      statusCode: 503,
      message:
        'Automated refunds are unavailable because no payment provider is configured.',
    };
  }

  async cancelSubscription(): Promise<CancelSubscriptionResult> {
    return {
      supported: false,
      canceled: false,
      statusCode: 503,
      message:
        'Provider subscription cancellation is unavailable because no payment provider is configured.',
    };
  }

  async verifyAndParseWebhook(): Promise<WebhookVerificationResult> {
    return {
      configured: false,
      valid: false,
      statusCode: 503,
      message: 'Payment webhooks are disabled: no payment provider is configured.',
    };
  }
}

/**
 * Signed HTTP/HMAC Sandbox Adapter for end-to-end staging & automated webhook verification.
 * Activated ONLY when PAYMENT_PROVIDER=custom_hmac, PAYMENT_MODE is sandbox or approved live,
 * and PAYMENT_WEBHOOK_SECRET (>= 16 chars) is configured.
 * Still enforces pending transaction -> cryptographic webhook verification before any subscription activation.
 */
export class HmacWebhookPaymentProvider implements PaymentProvider {
  name: string;
  mode: BillingMode;
  supportsRecurring = true;
  supportsRefunds = false;
  private readonly webhookSecret: string;
  private readonly checkoutBaseUrl: string;

  constructor(params: {
    name: string;
    mode: BillingMode;
    webhookSecret: string;
    checkoutBaseUrl: string;
  }) {
    this.name = params.name;
    this.mode = params.mode;
    this.webhookSecret = params.webhookSecret;
    this.checkoutBaseUrl = params.checkoutBaseUrl;
  }

  isConfigured(): boolean {
    return Boolean(this.webhookSecret && this.webhookSecret.length >= 16);
  }

  async createCheckoutSession(
    params: CreateCheckoutParams
  ): Promise<CheckoutSessionResult> {
    if (!this.isConfigured()) {
      return new UnconfiguredPaymentProvider().createCheckoutSession();
    }
    if (!this.checkoutBaseUrl) {
      return {
        configured: false,
        mode: this.mode,
        provider: this.name,
        statusCode: 503,
        transactionId: params.transactionId,
        message:
          'Checkout session URL endpoint (PAYMENT_CHECKOUT_URL) is not configured for this provider yet.',
      };
    }
    const sessionId = `cs_${this.mode}_${crypto.randomBytes(12).toString('hex')}`;
    const url = new URL(this.checkoutBaseUrl);
    url.searchParams.set('session_id', sessionId);
    url.searchParams.set('tx_id', params.transactionId);
    url.searchParams.set('plan', params.planTier);
    url.searchParams.set('mode', this.mode);
    return {
      configured: true,
      mode: this.mode,
      provider: this.name,
      statusCode: 200,
      transactionId: params.transactionId,
      sessionId,
      checkoutUrl: url.toString(),
      message: `Checkout session created in ${this.mode} mode. Awaiting verified payment webhook confirmation.`,
    };
  }

  async verifyCheckoutSession(): Promise<VerifyPaymentResult> {
    return {
      configured: this.isConfigured(),
      verified: false,
      statusCode: 202,
      transactionStatus: 'pending',
      message:
        'Checkout redirect alone does not activate access. Waiting for verified provider webhook confirmation.',
    };
  }

  async getTransactionStatus() {
    return {
      found: false,
      status: 'unknown' as const,
      message: 'Remote polling is not enabled for custom_hmac; rely on signed webhooks.',
    };
  }

  async refundPayment(): Promise<RefundPaymentResult> {
    return {
      supported: false,
      refunded: false,
      statusCode: 501,
      message:
        'Provider API refunds require selecting a live gateway SDK; mark refunds manually in the Owner Billing console after refunding in your gateway dashboard.',
    };
  }

  async cancelSubscription(): Promise<CancelSubscriptionResult> {
    return {
      supported: true,
      canceled: true,
      statusCode: 200,
      message: 'Auto-renewal disabled locally; sync cancellation in provider dashboard if active.',
    };
  }

  async verifyAndParseWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
  }): Promise<WebhookVerificationResult> {
    if (!this.isConfigured()) {
      return new UnconfiguredPaymentProvider().verifyAndParseWebhook();
    }

    const sigHeader =
      params.headers['x-payment-signature'] ||
      params.headers['x-sfpy-signature'] ||
      params.headers['paddle-signature'] ||
      params.headers['x-webhook-signature'];
    const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;

    if (!signature || !verifyHmacSha256Signature(params.rawBody, signature, this.webhookSecret)) {
      return {
        configured: true,
        valid: false,
        statusCode: 401,
        message: 'Invalid webhook cryptographic signature.',
      };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(params.rawBody) as Record<string, unknown>;
    } catch {
      return {
        configured: true,
        valid: false,
        statusCode: 400,
        message: 'Malformed webhook JSON payload.',
      };
    }

    const eventId = typeof parsed.eventId === 'string' ? parsed.eventId.trim() : '';
    const eventTypeRaw =
      typeof parsed.eventType === 'string' ? parsed.eventType.trim() : '';
    const userId = typeof parsed.userId === 'string' ? parsed.userId.trim() : '';
    const planName =
      typeof parsed.planName === 'string' ? parsed.planName.trim() : 'Basic';

    const allowedEventTypes = new Set<NormalizedWebhookKind>([
      'checkout.completed',
      'payment.succeeded',
      'payment.failed',
      'payment.canceled',
      'payment.refunded',
      'payment.disputed',
      'subscription.activated',
      'subscription.renewed',
      'subscription.canceled',
    ]);

    if (
      !eventId ||
      !userId ||
      !allowedEventTypes.has(eventTypeRaw as NormalizedWebhookKind)
    ) {
      return {
        configured: true,
        valid: false,
        statusCode: 400,
        message: 'Webhook missing required fields (eventId, eventType, userId).',
      };
    }

    return {
      configured: true,
      valid: true,
      statusCode: 200,
      message: 'Verified webhook signature.',
      event: {
        eventId,
        eventType: eventTypeRaw as NormalizedWebhookKind,
        userId,
        userEmail: typeof parsed.userEmail === 'string' ? parsed.userEmail.trim() : null,
        planName,
        planTier:
          typeof parsed.planTier === 'string'
            ? (normalizePlanTier(parsed.planTier) as PlanTier)
            : (normalizePlanTier(planName) as PlanTier),
        transactionId:
          typeof parsed.transactionId === 'string' ? parsed.transactionId.trim() : null,
        providerSessionId:
          typeof parsed.providerSessionId === 'string'
            ? parsed.providerSessionId.trim()
            : null,
        providerPaymentId:
          typeof parsed.providerPaymentId === 'string'
            ? parsed.providerPaymentId.trim()
            : null,
        providerRefundId:
          typeof parsed.providerRefundId === 'string'
            ? parsed.providerRefundId.trim()
            : null,
        externalSubscriptionId:
          typeof parsed.externalSubscriptionId === 'string'
            ? parsed.externalSubscriptionId.trim()
            : null,
        amountCents:
          typeof parsed.amountCents === 'number' ? parsed.amountCents : undefined,
        refundedAmountCents:
          typeof parsed.refundedAmountCents === 'number'
            ? parsed.refundedAmountCents
            : undefined,
        currency:
          typeof parsed.currency === 'string'
            ? parsed.currency.trim().toUpperCase()
            : undefined,
        expiresAt:
          typeof parsed.expiresAt === 'string' ? parsed.expiresAt.trim() : null,
        occurredAt:
          typeof parsed.occurredAt === 'string' ? parsed.occurredAt.trim() : null,
        failureReason:
          typeof parsed.failureReason === 'string' ? parsed.failureReason.trim() : null,
        disputeStatus:
          typeof parsed.disputeStatus === 'string' ? parsed.disputeStatus.trim() : null,
        mode: this.mode,
      },
    };
  }
}

let testOverridePaymentProvider: PaymentProvider | null = null;

export function setPaymentProviderForTests(provider: PaymentProvider | null): void {
  testOverridePaymentProvider = provider;
}

export function resolveBillingMode(): BillingMode {
  const raw = (process.env.PAYMENT_MODE || 'disabled').trim().toLowerCase();
  if (raw === 'live' && process.env.PAYMENT_LIVE_APPROVED === 'true') {
    return 'live';
  }
  if (raw === 'sandbox') {
    return 'sandbox';
  }
  return 'disabled';
}

export function resolveConfiguredPaymentProvider(): PaymentProvider {
  if (testOverridePaymentProvider) {
    return testOverridePaymentProvider;
  }

  const mode = resolveBillingMode();
  const providerName = (process.env.PAYMENT_PROVIDER || '').trim().toLowerCase();
  const webhookSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
  const checkoutBaseUrl = (process.env.PAYMENT_CHECKOUT_URL || '').trim();

  if (mode === 'disabled' || !providerName || !webhookSecret || webhookSecret.length < 16) {
    return new UnconfiguredPaymentProvider();
  }

  if (providerName === 'custom_hmac') {
    return new HmacWebhookPaymentProvider({
      name: 'custom_hmac',
      mode,
      webhookSecret,
      checkoutBaseUrl,
    });
  }

  // Known future providers (paddle / safepay / payfast / stripe) stay fail-closed until their SDK/keys & webhook verification are explicitly connected
  return new UnconfiguredPaymentProvider();
}

export async function loadPricingCatalog(
  serviceClient: SupabaseClient | null
): Promise<SubscriptionPlanCatalogItem[]> {
  const provider = resolveConfiguredPaymentProvider();
  const baseMap = new Map<PlanTier, SubscriptionPlanCatalogItem>();
  for (const plan of DEFAULT_PRICING_PLANS) {
    baseMap.set(plan.tier, {
      ...plan,
      billingAvailable: false,
    });
  }

  if (serviceClient) {
    const { data, error } = await serviceClient
      .from('pricing_plans')
      .select('*');
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<Record<string, unknown>>) {
        const tier = String(row.tier || '').toLowerCase() as PlanTier;
        const existing = baseMap.get(tier);
        if (!existing) continue;
        const priceCents =
          typeof row.price_cents === 'number' && Number.isFinite(row.price_cents)
            ? row.price_cents
            : null;
        const promoCents =
          typeof row.promotional_price_cents === 'number' &&
          Number.isFinite(row.promotional_price_cents)
            ? row.promotional_price_cents
            : null;
        const isActive = Boolean(row.is_active);
        const includedQbanks = Array.isArray(row.included_qbanks)
          ? (row.included_qbanks as unknown[]).map((s) => String(s))
          : existing.includedQbanks;
        const features = Array.isArray(row.features)
          ? (row.features as unknown[]).map((s) => String(s))
          : existing.features;

        baseMap.set(tier, {
          tier,
          planName: String(row.plan_name || existing.planName),
          tagline: String(row.tagline ?? existing.tagline),
          priceCents: tier === 'free' ? 0 : priceCents,
          promotionalPriceCents: tier === 'free' ? null : promoCents,
          currency: String(row.currency || existing.currency || 'USD').toUpperCase(),
          billingInterval: (String(
            row.billing_interval || existing.billingInterval
          ) as BillingInterval),
          durationDays:
            typeof row.duration_days === 'number'
              ? row.duration_days
              : existing.durationDays,
          trialDays:
            typeof row.trial_days === 'number' ? row.trial_days : existing.trialDays,
          includedQbanks,
          features,
          isActive: tier === 'free' ? true : isActive,
          billingAvailable:
            tier !== 'free' &&
            provider.isConfigured() &&
            isActive &&
            typeof priceCents === 'number' &&
            priceCents > 0,
          updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
        });
      }
    }
  }

  return ['free', 'basic', 'pro', 'premium'].map(
    (t) => baseMap.get(t as PlanTier)!
  );
}

export function verifyHmacSha256Signature(
  payload: string,
  providedSignature: string,
  secret: string
): boolean {
  if (!secret || !providedSignature) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload, 'utf8')
    .digest('hex');
  const cleanProvided = providedSignature.trim().replace(/^sha256=/i, '');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanProvided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Idempotent, replay-protected, server-authoritative payment webhook processor.
 * Must ONLY be invoked after cryptographic signature verification succeeds.
 */
export async function applyVerifiedPaymentWebhookEvent(
  serviceClient: SupabaseClient,
  providerName: string,
  event: WebhookEventNormalized
): Promise<{
  duplicate: boolean;
  applied: boolean;
  ignored?: boolean;
  statusCode?: number;
  error?: string;
}> {
  const nowIso = new Date().toISOString();
  const occurredAtIso =
    event.occurredAt && Number.isFinite(Date.parse(event.occurredAt))
      ? new Date(event.occurredAt).toISOString()
      : nowIso;

  // 1. Strict idempotency check in payment_webhook_events
  const { data: existingEvent, error: lookupErr } = await serviceClient
    .from('payment_webhook_events')
    .select('id, status')
    .eq('provider', providerName)
    .eq('event_id', event.eventId)
    .maybeSingle();

  if (lookupErr) {
    return { duplicate: false, applied: false, statusCode: 500, error: lookupErr.message };
  }
  if (existingEvent && existingEvent.status === 'processed') {
    return { duplicate: true, applied: false, statusCode: 200 };
  }

  // Reserve/record event
  if (!existingEvent) {
    const { error: recordErr } = await serviceClient
      .from('payment_webhook_events')
      .insert({
        provider: providerName,
        event_id: event.eventId,
        event_type: event.eventType,
        status: 'processed',
        event_created_at: occurredAtIso,
        payload_summary: {
          userId: event.userId,
          planName: event.planName,
          transactionId: event.transactionId || null,
          amountCents: event.amountCents ?? null,
          currency: event.currency || null,
          expiresAt: event.expiresAt || null,
        },
        processed_at: nowIso,
      });

    if (recordErr) {
      if (recordErr.code === '23505') {
        return { duplicate: true, applied: false, statusCode: 200 };
      }
      return { duplicate: false, applied: false, statusCode: 500, error: recordErr.message };
    }
  }

  // Load existing subscription + pending transaction (if linked)
  const [{ data: prevSub }, pendingTxLookup] = await Promise.all([
    serviceClient
      .from('user_subscriptions')
      .select(
        'user_id, email, plan_name, status, allowed_qbanks, starts_at, expires_at, subscription_source, last_payment_event_at, cancel_at_period_end, auto_renew'
      )
      .eq('user_id', event.userId)
      .maybeSingle(),
    event.transactionId
      ? serviceClient
          .from('payment_transactions')
          .select('*')
          .eq('id', event.transactionId)
          .maybeSingle()
      : event.providerSessionId
      ? serviceClient
          .from('payment_transactions')
          .select('*')
          .eq('provider', providerName)
          .eq('provider_session_id', event.providerSessionId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const pendingTx = pendingTxLookup?.data as Record<string, unknown> | null;

  // Out-of-order / stale replay check
  if (
    prevSub?.last_payment_event_at &&
    Date.parse(occurredAtIso) < Date.parse(String(prevSub.last_payment_event_at))
  ) {
    await serviceClient
      .from('payment_webhook_events')
      .update({
        status: 'ignored',
        error_message: 'Out-of-order event older than last_payment_event_at',
      })
      .eq('provider', providerName)
      .eq('event_id', event.eventId);

    recordOperationalEvent({
      level: 'warn',
      category: 'payment_webhook',
      errorCode: ERROR_CODES.PAY_OUT_OF_ORDER,
      message: `Ignored out-of-order webhook ${event.eventId} for ${providerName}`,
      details: { eventId: event.eventId, eventType: event.eventType },
      serviceClient,
    });
    return { duplicate: false, applied: false, ignored: true, statusCode: 200 };
  }

  const normalizedTierRaw = normalizePlanTier(event.planTier || event.planName);
  const resolvedTier: 'basic' | 'pro' | 'premium' =
    normalizedTierRaw === 'basic' ||
    normalizedTierRaw === 'pro' ||
    normalizedTierRaw === 'premium'
      ? normalizedTierRaw
      : 'basic';

  const pricingPlans = await loadPricingCatalog(serviceClient);
  const catalogPlan = pricingPlans.find((p) => p.tier === resolvedTier);
  const effectivePlanName = catalogPlan?.planName || event.planName || 'Basic';

  // Recipient email lookup for receipt/notification emails
  let targetEmail: string | null =
    (prevSub && typeof prevSub.email === 'string' && prevSub.email) ||
    event.userEmail ||
    null;
  if (!targetEmail && serviceClient.auth?.admin?.getUserById) {
    try {
      const { data: uLookup } = await serviceClient.auth.admin.getUserById(
        event.userId
      );
      targetEmail = uLookup?.user?.email || null;
    } catch {
      // ignore lookup failure
    }
  }

  const isActivationEvent =
    event.eventType === 'checkout.completed' ||
    event.eventType === 'payment.succeeded' ||
    event.eventType === 'subscription.activated' ||
    event.eventType === 'subscription.renewed';

  if (isActivationEvent) {
    // Authoritative amount & currency validation against pending transaction or server pricing catalog
    const expectedAmountCents =
      typeof pendingTx?.expected_amount_cents === 'number' &&
      pendingTx.expected_amount_cents > 0
        ? pendingTx.expected_amount_cents
        : typeof catalogPlan?.promotionalPriceCents === 'number'
        ? catalogPlan.promotionalPriceCents
        : catalogPlan?.priceCents ?? null;

    const expectedCurrency = (
      (typeof pendingTx?.currency === 'string' && pendingTx.currency) ||
      catalogPlan?.currency ||
      'USD'
    )
      .trim()
      .toUpperCase();

    if (
      typeof expectedAmountCents === 'number' &&
      expectedAmountCents > 0 &&
      (typeof event.amountCents !== 'number' || event.amountCents !== expectedAmountCents)
    ) {
      await serviceClient
        .from('payment_webhook_events')
        .update({
          status: 'failed',
          error_message: `Amount mismatch: expected ${expectedAmountCents}, got ${event.amountCents ?? 'missing'}`,
        })
        .eq('provider', providerName)
        .eq('event_id', event.eventId);

      recordOperationalEvent({
        level: 'error',
        category: 'payment_webhook',
        errorCode: ERROR_CODES.PAY_AMOUNT_MISMATCH,
        message: `Rejected webhook ${event.eventId} due to amount mismatch`,
        details: {
          expectedAmountCents,
          receivedAmountCents: event.amountCents ?? null,
        },
        serviceClient,
      });

      return {
        duplicate: false,
        applied: false,
        statusCode: 400,
        error: 'Payment amount mismatch detected; subscription was not activated.',
      };
    }

    if (
      event.currency &&
      event.currency.trim().toUpperCase() !== expectedCurrency
    ) {
      await serviceClient
        .from('payment_webhook_events')
        .update({
          status: 'failed',
          error_message: `Currency mismatch: expected ${expectedCurrency}, got ${event.currency}`,
        })
        .eq('provider', providerName)
        .eq('event_id', event.eventId);

      recordOperationalEvent({
        level: 'error',
        category: 'payment_webhook',
        errorCode: ERROR_CODES.PAY_CURRENCY_MISMATCH,
        message: `Rejected webhook ${event.eventId} due to currency mismatch`,
        details: {
          expectedCurrency,
          receivedCurrency: event.currency,
        },
        serviceClient,
      });

      return {
        duplicate: false,
        applied: false,
        statusCode: 400,
        error: 'Payment currency mismatch detected; subscription was not activated.',
      };
    }

    // Compute expiration date safely from verified payload or plan duration_days
    let nextExpiresAt = event.expiresAt || null;
    if (!nextExpiresAt || !Number.isFinite(Date.parse(nextExpiresAt))) {
      const durationDays = catalogPlan?.durationDays && catalogPlan.durationDays > 0
        ? catalogPlan.durationDays
        : 30;
      const baseMs =
        event.eventType === 'subscription.renewed' &&
        prevSub?.expires_at &&
        Date.parse(String(prevSub.expires_at)) > Date.now()
          ? Date.parse(String(prevSub.expires_at))
          : Date.now();
      nextExpiresAt = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
    }

    const nextSub = {
      user_id: event.userId,
      ...(targetEmail ? { email: targetEmail } : {}),
      plan_name: effectivePlanName,
      status: 'active',
      starts_at: nowIso,
      expires_at: nextExpiresAt,
      subscription_source: 'verified_payment',
      external_subscription_id:
        event.externalSubscriptionId ||
        event.providerPaymentId ||
        event.providerSessionId ||
        null,
      cancel_at_period_end: false,
      canceled_at: null,
      auto_renew: true,
      last_payment_event_at: occurredAtIso,
      updated_at: nowIso,
    };

    const { error: subErr } = await serviceClient
      .from('user_subscriptions')
      .upsert(nextSub, { onConflict: 'user_id' });

    if (subErr) {
      return { duplicate: false, applied: false, statusCode: 500, error: subErr.message };
    }

    const paidAmount =
      typeof event.amountCents === 'number'
        ? event.amountCents
        : expectedAmountCents ?? 0;

    let finalTxId = pendingTx?.id ? String(pendingTx.id) : null;
    if (finalTxId) {
      await serviceClient
        .from('payment_transactions')
        .update({
          provider_payment_id: event.providerPaymentId || null,
          provider_session_id:
            event.providerSessionId || (pendingTx?.provider_session_id as string | null) || null,
          status: 'completed',
          amount_cents: paidAmount,
          paid_amount_cents: paidAmount,
          currency: expectedCurrency,
          reconciled_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', finalTxId);
    } else {
      const { data: insertedTx } = await serviceClient
        .from('payment_transactions')
        .insert({
          user_id: event.userId,
          provider: providerName,
          provider_session_id: event.providerSessionId || null,
          provider_payment_id: event.providerPaymentId || null,
          idempotency_key: `webhook:${providerName}:${event.eventId}`,
          plan_name: effectivePlanName,
          plan_tier: resolvedTier,
          billing_interval: catalogPlan?.billingInterval || 'monthly',
          status: 'completed',
          amount_cents: paidAmount,
          expected_amount_cents: expectedAmountCents ?? paidAmount,
          paid_amount_cents: paidAmount,
          currency: expectedCurrency,
          payment_mode: event.mode || resolveBillingMode(),
          reconciled_at: nowIso,
          metadata: { eventId: event.eventId, eventType: event.eventType },
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('id')
        .maybeSingle();
      finalTxId = insertedTx?.id ? String(insertedTx.id) : null;
    }

    await serviceClient.from('subscription_audit_logs').insert({
      actor_user_id: null,
      actor_email: `${providerName}:webhook`,
      target_user_id: event.userId,
      target_email: targetEmail,
      action:
        event.eventType === 'subscription.renewed'
          ? 'payment_renewal'
          : 'payment_activation',
      previous_state: prevSub || {},
      new_state: nextSub,
      reason: `Verified webhook event ${event.eventId}`,
      created_at: nowIso,
    });

    if (targetEmail) {
      const amountFormatted = formatMoneyCents(paidAmount, expectedCurrency);
      const expiresAtFormatted = new Date(nextExpiresAt).toUTCString();
      await sendTransactionalEmail({
        serviceClient,
        userId: event.userId,
        toEmail: targetEmail,
        templateKey: 'payment_receipt',
        dedupKey: `receipt:${providerName}:${event.eventId}`,
        vars: {
          planName: effectivePlanName,
          amountFormatted,
          transactionId: finalTxId || event.providerPaymentId || event.eventId,
          paidAtFormatted: nowIso,
        },
      });
      await sendTransactionalEmail({
        serviceClient,
        userId: event.userId,
        toEmail: targetEmail,
        templateKey:
          event.eventType === 'subscription.renewed'
            ? 'subscription_renewal'
            : 'subscription_activation',
        dedupKey: `sub_active:${providerName}:${event.eventId}`,
        vars: {
          planName: effectivePlanName,
          amountFormatted,
          expiresAtFormatted,
        },
      });
    }

    return { duplicate: false, applied: true, statusCode: 200 };
  }

  // payment.failed
  if (event.eventType === 'payment.failed') {
    if (pendingTx?.id) {
      await serviceClient
        .from('payment_transactions')
        .update({
          status: 'failed',
          failure_reason: event.failureReason || 'Payment declined or incomplete.',
          updated_at: nowIso,
        })
        .eq('id', String(pendingTx.id));
    } else {
      await serviceClient.from('payment_transactions').insert({
        user_id: event.userId,
        provider: providerName,
        provider_session_id: event.providerSessionId || null,
        provider_payment_id: event.providerPaymentId || null,
        idempotency_key: `webhook:${providerName}:${event.eventId}`,
        plan_name: effectivePlanName,
        plan_tier: resolvedTier,
        status: 'failed',
        amount_cents: event.amountCents ?? 0,
        expected_amount_cents: event.amountCents ?? 0,
        failure_reason: event.failureReason || 'Payment failed.',
        currency: event.currency || catalogPlan?.currency || 'USD',
        payment_mode: event.mode || resolveBillingMode(),
        created_at: nowIso,
        updated_at: nowIso,
      });
    }

    if (targetEmail) {
      await sendTransactionalEmail({
        serviceClient,
        userId: event.userId,
        toEmail: targetEmail,
        templateKey: 'payment_failure',
        dedupKey: `pay_fail:${providerName}:${event.eventId}`,
        vars: {
          planName: effectivePlanName,
          reason: event.failureReason || 'Card or bank authorization declined.',
        },
      });
    }
    return { duplicate: false, applied: true, statusCode: 200 };
  }

  // payment.canceled or subscription.canceled
  if (
    event.eventType === 'payment.canceled' ||
    event.eventType === 'subscription.canceled'
  ) {
    if (pendingTx?.id && pendingTx.status === 'pending') {
      await serviceClient
        .from('payment_transactions')
        .update({ status: 'canceled', updated_at: nowIso })
        .eq('id', String(pendingTx.id));
    }
    if (event.eventType === 'subscription.canceled' && prevSub) {
      const nextSubPatch = {
        cancel_at_period_end: true,
        auto_renew: false,
        canceled_at: nowIso,
        last_payment_event_at: occurredAtIso,
        updated_at: nowIso,
      };
      await serviceClient
        .from('user_subscriptions')
        .update(nextSubPatch)
        .eq('user_id', event.userId);
      await serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: null,
        actor_email: `${providerName}:webhook`,
        target_user_id: event.userId,
        target_email: targetEmail,
        action: 'payment_canceled',
        previous_state: prevSub,
        new_state: nextSubPatch,
        reason: `Verified cancellation webhook ${event.eventId}`,
        created_at: nowIso,
      });
      if (targetEmail) {
        await sendTransactionalEmail({
          serviceClient,
          userId: event.userId,
          toEmail: targetEmail,
          templateKey: 'subscription_canceled',
          dedupKey: `sub_cancel:${providerName}:${event.eventId}`,
          vars: {
            planName: String(prevSub.plan_name || effectivePlanName),
            cancelAtPeriodEnd: true,
            expiresAtFormatted: prevSub.expires_at
              ? new Date(String(prevSub.expires_at)).toUTCString()
              : 'Immediately',
          },
        });
      }
    }
    return { duplicate: false, applied: true, statusCode: 200 };
  }

  // payment.refunded or payment.disputed -> immediately protect entitlements on full refund or chargeback
  if (
    event.eventType === 'payment.refunded' ||
    event.eventType === 'payment.disputed'
  ) {
    const isDispute = event.eventType === 'payment.disputed';
    const origAmount =
      typeof pendingTx?.amount_cents === 'number'
        ? pendingTx.amount_cents
        : event.amountCents ?? 0;
    const refundedAmount =
      typeof event.refundedAmountCents === 'number'
        ? event.refundedAmountCents
        : origAmount;
    const isPartial = !isDispute && origAmount > 0 && refundedAmount < origAmount;
    const txStatus = isDispute
      ? 'disputed'
      : isPartial
      ? 'partially_refunded'
      : 'refunded';

    if (pendingTx?.id) {
      await serviceClient
        .from('payment_transactions')
        .update({
          status: txStatus,
          refunded_amount_cents: refundedAmount,
          provider_refund_id: event.providerRefundId || null,
          dispute_status: isDispute ? event.disputeStatus || 'open' : null,
          updated_at: nowIso,
        })
        .eq('id', String(pendingTx.id));
    }

    if (!isPartial && prevSub) {
      const revokedState = {
        status: isDispute ? 'suspended' : 'canceled',
        auto_renew: false,
        canceled_at: nowIso,
        last_payment_event_at: occurredAtIso,
        updated_at: nowIso,
      };
      await serviceClient
        .from('user_subscriptions')
        .update(revokedState)
        .eq('user_id', event.userId);
      await serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: null,
        actor_email: `${providerName}:webhook`,
        target_user_id: event.userId,
        target_email: targetEmail,
        action: isDispute ? 'payment_dispute_revoke' : 'payment_refund_revoke',
        previous_state: prevSub,
        new_state: revokedState,
        reason: `Verified webhook ${event.eventId} (${event.eventType})`,
        created_at: nowIso,
      });
    }

    if (!isDispute && targetEmail) {
      await sendTransactionalEmail({
        serviceClient,
        userId: event.userId,
        toEmail: targetEmail,
        templateKey: 'refund_confirmation',
        dedupKey: `refund:${providerName}:${event.eventId}`,
        vars: {
          planName: effectivePlanName,
          amountFormatted: formatMoneyCents(
            refundedAmount,
            event.currency || String(pendingTx?.currency || 'USD')
          ),
          transactionId:
            event.providerRefundId || String(pendingTx?.id || event.eventId),
        },
      });
    }

    return { duplicate: false, applied: true, statusCode: 200 };
  }

  return { duplicate: false, applied: false, statusCode: 200 };
}

export async function computeBillingOverview(serviceClient: SupabaseClient) {
  const [{ data: subRows }, { data: txRows }, { data: webhookRows }, { data: emailRows }] =
    await Promise.all([
      serviceClient
        .from('user_subscriptions')
        .select('user_id, plan_name, status, expires_at'),
      serviceClient
        .from('payment_transactions')
        .select(
          'id, user_id, provider, plan_name, status, amount_cents, paid_amount_cents, refunded_amount_cents, currency, payment_mode, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(500),
      serviceClient
        .from('payment_webhook_events')
        .select('id, provider, event_id, event_type, status, error_message, processed_at')
        .order('processed_at', { ascending: false })
        .limit(100),
      serviceClient
        .from('email_notifications')
        .select('id, status, template_key, created_at')
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

  const subs = (subRows || []) as Array<Record<string, unknown>>;
  const txs = (txRows || []) as Array<Record<string, unknown>>;
  const webhooks = (webhookRows || []) as Array<Record<string, unknown>>;
  const emails = (emailRows || []) as Array<Record<string, unknown>>;

  const planCounts = { free: 0, basic: 0, pro: 0, premium: 0 };
  let activePaidSubscribers = 0;
  let expiredSubscribers = 0;
  const nowMs = Date.now();

  for (const row of subs) {
    const tier = normalizePlanTier(String(row.plan_name || 'Free'));
    const status = String(row.status || 'active').toLowerCase();
    const expMs = row.expires_at ? Date.parse(String(row.expires_at)) : NaN;
    const isExpired =
      status === 'expired' || (Number.isFinite(expMs) && expMs <= nowMs);

    if (tier === 'free') planCounts.free += 1;
    else if (tier === 'basic') planCounts.basic += 1;
    else if (tier === 'pro') planCounts.pro += 1;
    else if (tier === 'premium') planCounts.premium += 1;

    if (isExpired && tier !== 'free') {
      expiredSubscribers += 1;
    } else if (
      tier !== 'free' &&
      (status === 'active' || status === 'trial') &&
      (!Number.isFinite(expMs) || expMs > nowMs)
    ) {
      activePaidSubscribers += 1;
    }
  }

  const txCounts = {
    pending: 0,
    completed: 0,
    failed: 0,
    refunded: 0,
    canceled: 0,
    disputed: 0,
  };
  const verifiedRevenueByCurrency: Record<string, number> = {};
  const refundedByCurrency: Record<string, number> = {};

  for (const tx of txs) {
    const st = String(tx.status || '').toLowerCase();
    const cur = String(tx.currency || 'USD').toUpperCase();
    if (st === 'pending') txCounts.pending += 1;
    else if (st === 'completed') txCounts.completed += 1;
    else if (st === 'failed') txCounts.failed += 1;
    else if (st === 'refunded' || st === 'partially_refunded') txCounts.refunded += 1;
    else if (st === 'canceled') txCounts.canceled += 1;
    else if (st === 'disputed') txCounts.disputed += 1;

    if (st === 'completed' || st === 'partially_refunded') {
      const paid = Number(tx.paid_amount_cents ?? tx.amount_cents ?? 0);
      verifiedRevenueByCurrency[cur] = (verifiedRevenueByCurrency[cur] || 0) + paid;
    }
    if (st === 'refunded' || st === 'partially_refunded') {
      const ref = Number(tx.refunded_amount_cents ?? 0);
      refundedByCurrency[cur] = (refundedByCurrency[cur] || 0) + ref;
    }
  }

  return {
    totalUsers: subs.length,
    activePaidSubscribers,
    expiredSubscribers,
    planCounts,
    transactionCounts: txCounts,
    verifiedRevenueByCurrency,
    refundedByCurrency,
    webhookFailuresCount: webhooks.filter((w) => w.status === 'failed').length,
    emailFailuresCount: emails.filter((e) => e.status === 'failed').length,
  };
}

export function serializeTransactionsCsv(
  rows: Array<Record<string, unknown>>
): string {
  const headers = [
    'id',
    'user_id',
    'provider',
    'plan_name',
    'status',
    'amount_cents',
    'paid_amount_cents',
    'refunded_amount_cents',
    'currency',
    'payment_mode',
    'provider_session_id',
    'provider_payment_id',
    'created_at',
  ];
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');
}
