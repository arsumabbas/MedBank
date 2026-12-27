/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { isVerifiedOwner } from './ownerAuth.ts';

export type PlanTier = 'free' | 'bundle' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | 'invalid';

export type SubscriptionStatus =
  | 'active'
  | 'trial'
  | 'expired'
  | 'canceled'
  | 'suspended'
  | 'pending'
  | 'free'
  | 'unavailable'
  | 'invalid';

export interface RawSubscriptionRow {
  plan_name?: unknown;
  status?: unknown;
  allowed_qbanks?: unknown;
  starts_at?: unknown;
  expires_at?: unknown;
  subscription_source?: unknown;
  updated_at?: unknown;
}

export interface NormalizedSubscription {
  planName: string;
  planTier: PlanTier;
  status: SubscriptionStatus;
  isActive: boolean;
  allowedQbanks: string[];
  startsAt: string | null;
  expiresAt: string | null;
  subscriptionSource: string;
  updatedAt: string | null;
  lookupError: boolean;
  denyReason?: string;
}

export interface QBankAccessDecision {
  allowed: boolean;
  statusCode: 200 | 400 | 403 | 404;
  reason: string;
  message: string;
  requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
}

export interface UserEntitlement {
  userId: string;
  isOwner: boolean;
  isActive: boolean;
  hasPaidAccess: boolean;
  planName: string;
  planTier: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  startsAt: string | null;
  expiresAt: string | null;
  subscriptionSource: string;
  updatedAt: string | null;
  allowedQbanks: string[];
  lookupError: boolean;
  subscription: NormalizedSubscription;
  canAccessQbank: (
    slug: string,
    catalogRow?: Record<string, unknown> | null
  ) => boolean;
  evaluateQBankAccess: (
    slug: string,
    catalogRow?: Record<string, unknown> | null
  ) => QBankAccessDecision;
}

export const PLAN_RANK: Record<PlanTier, number> = {
  invalid: -1,
  free: 0,
  bundle: 0,
  basic: 1,
  plus: 2,
  pro: 3,
  premium: 4,
  king: 5,
};

const VALID_DB_STATUSES = new Set([
  'active',
  'trial',
  'expired',
  'canceled',
  'suspended',
  'pending',
]);

export function normalizePlanTier(planName: unknown): PlanTier {
  if (typeof planName !== 'string') return 'invalid';
  const normalized = planName.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return 'invalid';

  if (
    normalized === 'free' ||
    normalized === 'free plan' ||
    normalized === 'free tier' ||
    normalized === 'none'
  ) {
    return 'free';
  }

  if (
    normalized === 'bundle' ||
    normalized === 'bundle plan' ||
    normalized === 'standard bundle' ||
    normalized === 'manual bundle' ||
    normalized === 'custom bundle'
  ) {
    return 'bundle';
  }

  if (
    normalized === 'basic' ||
    normalized === 'basic plan' ||
    normalized === 'usmle basic' ||
    normalized === 'usmle step 1 basic' ||
    normalized === 'step 1 basic' ||
    normalized === 'coursology basic'
  ) {
    return 'basic';
  }

  if (
    normalized === 'plus' ||
    normalized === 'plus plan' ||
    normalized === 'usmle plus' ||
    normalized === 'usmle step 1 plus' ||
    normalized === 'step 1 plus' ||
    normalized === 'coursology plus'
  ) {
    return 'plus';
  }

  if (
    normalized === 'pro' ||
    normalized === 'pro plan' ||
    normalized === 'usmle pro' ||
    normalized === 'usmle step 1 pro' ||
    normalized === 'step 1 pro' ||
    normalized === 'coursology pro'
  ) {
    return 'pro';
  }

  if (
    normalized === 'premium' ||
    normalized === 'premium plan' ||
    normalized === 'usmle premium' ||
    normalized === 'usmle step 1 premium' ||
    normalized === 'all access' ||
    normalized === 'all-access' ||
    normalized === 'unlimited'
  ) {
    return 'premium';
  }

  if (
    normalized === 'king' ||
    normalized === 'king plan' ||
    normalized === 'usmle king' ||
    normalized === 'usmle step 1 king' ||
    normalized === 'step 1 king' ||
    normalized === 'coursology king'
  ) {
    return 'king';
  }

  return 'invalid';
}

function parseOptionalIsoTimestamp(
  value: unknown
): { ms: number | null; iso: string | null; invalid: boolean } {
  if (value === null || value === undefined || value === '') {
    return { ms: null, iso: null, invalid: false };
  }
  if (typeof value !== 'string' && !(value instanceof Date)) {
    return { ms: null, iso: null, invalid: true };
  }
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) {
    return { ms: null, iso: null, invalid: true };
  }
  return { ms, iso: new Date(ms).toISOString(), invalid: false };
}

export function normalizeSubscriptionRecord(
  row: RawSubscriptionRow | null | undefined,
  options: { lookupFailed?: boolean; nowMs?: number } = {}
): NormalizedSubscription {
  const nowMs = options.nowMs ?? Date.now();

  if (options.lookupFailed) {
    return {
      planName: 'Free',
      planTier: 'free',
      status: 'unavailable',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource: 'unavailable',
      updatedAt: null,
      lookupError: true,
      denyReason: 'subscription_lookup_failed',
    };
  }

  if (!row || typeof row !== 'object') {
    return {
      planName: 'Free',
      planTier: 'free',
      status: 'free',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource: 'none',
      updatedAt: null,
      lookupError: false,
      denyReason: 'subscription_missing',
    };
  }

  const subscriptionSource =
    typeof row.subscription_source === 'string' && row.subscription_source.trim()
      ? row.subscription_source.trim()
      : 'database';
  const parsedUpdated = parseOptionalIsoTimestamp(row.updated_at);
  const updatedAt = parsedUpdated.invalid ? null : parsedUpdated.iso;

  const rawPlanName =
    typeof row.plan_name === 'string' ? row.plan_name.trim() : '';
  const planTier = normalizePlanTier(rawPlanName);
  if (planTier === 'invalid') {
    return {
      planName: rawPlanName || 'Invalid',
      planTier: 'invalid',
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'invalid_plan',
    };
  }

  const rawStatus =
    typeof row.status === 'string' ? row.status.trim().toLowerCase() : '';
  if (!VALID_DB_STATUSES.has(rawStatus)) {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'invalid_status',
    };
  }

  if (
    row.allowed_qbanks !== null &&
    row.allowed_qbanks !== undefined &&
    !Array.isArray(row.allowed_qbanks)
  ) {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'malformed_subscription',
    };
  }

  const parsedStarts = parseOptionalIsoTimestamp(row.starts_at);
  if (parsedStarts.invalid) {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: null,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'invalid_start_date',
    };
  }

  const parsedExpires = parseOptionalIsoTimestamp(row.expires_at);
  if (parsedExpires.invalid) {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: parsedStarts.iso,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'invalid_expiry',
    };
  }

  const parsedExpiresMs = parsedExpires.ms;
  const normalizedExpiresIso = parsedExpires.iso;
  const normalizedStartsIso = parsedStarts.iso;

  if (rawStatus === 'suspended') {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'suspended',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_suspended',
    };
  }

  if (rawStatus === 'pending') {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'pending',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_pending',
    };
  }

  if (rawStatus === 'expired') {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'expired',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_expired',
    };
  }

  if (rawStatus === 'canceled') {
    return {
      planName: rawPlanName || 'Free',
      planTier,
      status: 'canceled',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_canceled',
    };
  }

  if (planTier === 'free') {
    return {
      planName: rawPlanName || 'Free',
      planTier: 'free',
      status: 'free',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'free_plan',
    };
  }

  // Paid tiers (basic, pro, premium) cannot be active before their starts_at timestamp.
  if (parsedStarts.ms !== null && parsedStarts.ms > nowMs) {
    return {
      planName: rawPlanName,
      planTier,
      status: 'pending',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_not_started',
    };
  }

  // Paid tiers (basic, pro, premium) require a valid future expires_at timestamp.
  if (parsedExpiresMs === null) {
    return {
      planName: rawPlanName,
      planTier,
      status: 'invalid',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: null,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'missing_expiry',
    };
  }

  if (parsedExpiresMs <= nowMs) {
    return {
      planName: rawPlanName,
      planTier,
      status: 'expired',
      isActive: false,
      allowedQbanks: [],
      startsAt: normalizedStartsIso,
      expiresAt: normalizedExpiresIso,
      subscriptionSource,
      updatedAt,
      lookupError: false,
      denyReason: 'subscription_expired',
    };
  }

  const normalizedAllowedQbanks = Array.isArray(row.allowed_qbanks)
    ? row.allowed_qbanks
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
    : [];

  return {
    planName: rawPlanName,
    planTier,
    status: rawStatus as 'active' | 'trial',
    isActive: true,
    allowedQbanks: normalizedAllowedQbanks,
    startsAt: normalizedStartsIso,
    expiresAt: normalizedExpiresIso,
    subscriptionSource,
    updatedAt,
    lookupError: false,
  };
}

export function resolveCatalogRequirement(
  cleanSlug: string,
  catalogRow: Record<string, unknown>
):
  | { kind: 'free' }
  | { kind: 'paid'; requiredPlan: 'basic' | 'plus' | 'pro' | 'premium' | 'king' }
  | { kind: 'ambiguous' } {
  const rawReqPlan =
    typeof catalogRow.required_plan === 'string'
      ? catalogRow.required_plan.trim().toLowerCase()
      : '';
  const rawAccessType =
    typeof catalogRow.access_type === 'string'
      ? catalogRow.access_type.trim().toLowerCase()
      : '';

  // Redistribution rights for uworld-sample have not been verified: never treat as free.
  if (cleanSlug === 'uworld-sample') {
    const parsedTier = normalizePlanTier(rawReqPlan);
    if (
      parsedTier === 'basic' ||
      parsedTier === 'plus' ||
      parsedTier === 'pro' ||
      parsedTier === 'premium' ||
      parsedTier === 'king'
    ) {
      return { kind: 'paid', requiredPlan: parsedTier };
    }
    return { kind: 'ambiguous' };
  }

  // Approved rule: step1-cardiology ALWAYS requires Basic or higher with an active subscription.
  // Catalogue required_plan values cannot override this approved business rule.
  if (cleanSlug === 'step1-cardiology') {
    return { kind: 'paid', requiredPlan: 'basic' };
  }

  if (rawAccessType && rawAccessType !== 'free' && rawAccessType !== 'paid') {
    return { kind: 'ambiguous' };
  }

  if (rawReqPlan) {
    const parsedTier = normalizePlanTier(rawReqPlan);
    if (parsedTier === 'free') {
      if (rawAccessType === 'paid') return { kind: 'ambiguous' };
      return { kind: 'free' };
    }
    if (
      parsedTier === 'basic' ||
      parsedTier === 'plus' ||
      parsedTier === 'pro' ||
      parsedTier === 'premium' ||
      parsedTier === 'king'
    ) {
      if (rawAccessType === 'free') return { kind: 'ambiguous' };
      return { kind: 'paid', requiredPlan: parsedTier };
    }
    return { kind: 'ambiguous' };
  }

  if (rawAccessType === 'free') {
    return { kind: 'free' };
  }

  // Missing or ambiguous classification fails closed for regular users.
  return { kind: 'ambiguous' };
}

export function buildUserEntitlement(params: {
  user: User;
  isOwner: boolean;
  subscription: NormalizedSubscription;
}): UserEntitlement {
  const { user, isOwner, subscription } = params;

  const evaluateQBankAccess = (
    slug: string,
    catalogRow?: Record<string, unknown> | null
  ): QBankAccessDecision => {
    const cleanSlug = String(slug || '').trim().toLowerCase();
    if (!cleanSlug) {
      return {
        allowed: false,
        statusCode: 400,
        reason: 'invalid_slug',
        message: 'Invalid QBank slug.',
        requiredPlan: null,
      };
    }

    const req = catalogRow
      ? resolveCatalogRequirement(cleanSlug, catalogRow)
      : cleanSlug === 'step1-cardiology'
      ? ({ kind: 'paid', requiredPlan: 'basic' } as const)
      : ({ kind: 'ambiguous' } as const);

    const requiredPlan =
      req.kind === 'free'
        ? 'free'
        : req.kind === 'paid'
        ? req.requiredPlan
        : null;

    if (isOwner) {
      return {
        allowed: true,
        statusCode: 200,
        reason: 'owner',
        message: 'Owner access granted.',
        requiredPlan,
      };
    }

    if (!catalogRow) {
      return {
        allowed: false,
        statusCode: 404,
        reason: 'unknown_qbank',
        message: 'QBank not found or unavailable.',
        requiredPlan: null,
      };
    }

    if (catalogRow.is_published === false) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'unpublished',
        message: 'This QBank is not published.',
        requiredPlan,
      };
    }

    if (req.kind === 'ambiguous') {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'classification_missing',
        message:
          'Access to this QBank is restricted until its subscription tier is configured.',
        requiredPlan: null,
      };
    }

    if (req.kind === 'free') {
      if (subscription.lookupError) {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'subscription_lookup_failed',
          message: 'Unable to verify subscription entitlement right now.',
          requiredPlan: 'free',
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        reason: 'free_qbank',
        message: 'Free QBank access granted.',
        requiredPlan: 'free',
      };
    }

    // Basic QBanks (excluding protected sample/cardiology slugs and rows explicitly
    // marked access_type='paid') are accessible to Basic (free), Pro, and King
    // signed-in accounts unless suspended/revoked.
    const explicitPaidAccessType =
      String(catalogRow?.access_type || '').trim().toLowerCase() === 'paid';
    if (
      req.requiredPlan === 'basic' &&
      !explicitPaidAccessType &&
      cleanSlug !== 'step1-cardiology' &&
      cleanSlug !== 'uworld-sample'
    ) {
      if (subscription.lookupError) {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'subscription_lookup_failed',
          message: 'Unable to verify account status right now.',
          requiredPlan: 'basic',
        };
      }
      if (subscription.status === 'suspended') {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'subscription_suspended',
          message: 'Your account access has been suspended.',
          requiredPlan: 'basic',
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        reason: 'basic_tier_included',
        message: 'Accessible on Basic, Pro, and King plans.',
        requiredPlan: 'basic',
      };
    }

    if (!subscription.isActive) {
      return {
        allowed: false,
        statusCode: 403,
        reason: subscription.denyReason || 'subscription_required',
        message: `An active ${req.requiredPlan} or higher subscription is required to access "${cleanSlug}".`,
        requiredPlan: req.requiredPlan,
      };
    }

    const meetsTier =
      PLAN_RANK[subscription.planTier] >= PLAN_RANK[req.requiredPlan];
    const explicitlyAllowed = subscription.allowedQbanks.includes(cleanSlug);

    if (meetsTier || explicitlyAllowed) {
      return {
        allowed: true,
        statusCode: 200,
        reason: 'entitled_subscription',
        message: 'Active subscription entitlement verified.',
        requiredPlan: req.requiredPlan,
      };
    }

    return {
      allowed: false,
      statusCode: 403,
      reason: 'insufficient_plan',
      message: `Your ${subscription.planName} plan does not include "${cleanSlug}" (${req.requiredPlan} or higher required).`,
      requiredPlan: req.requiredPlan,
    };
  };

  return {
    userId: user.id,
    isOwner,
    isActive: isOwner || subscription.isActive,
    hasPaidAccess: isOwner || subscription.isActive,
    planName: subscription.planName,
    planTier: subscription.planTier,
    subscriptionStatus: subscription.status,
    startsAt: subscription.startsAt,
    expiresAt: subscription.expiresAt,
    subscriptionSource: subscription.subscriptionSource,
    updatedAt: subscription.updatedAt,
    allowedQbanks: subscription.isActive ? subscription.allowedQbanks : [],
    lookupError: subscription.lookupError,
    subscription,
    canAccessQbank: (slug, catalogRow) =>
      evaluateQBankAccess(slug, catalogRow).allowed,
    evaluateQBankAccess,
  };
}

export async function fetchVerifiedSubscription(
  client: SupabaseClient,
  user: User,
  nowMs?: number
): Promise<NormalizedSubscription> {
  try {
    const { data, error } = await client
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      return normalizeSubscriptionRecord(null, { lookupFailed: true, nowMs });
    }

    const normalized = normalizeSubscriptionRecord(data as RawSubscriptionRow | null, {
      lookupFailed: false,
      nowMs,
    });

    if (normalized.isActive) {
      try {
        const { data: entRows, error: entErr } = await client
          .from('subscription_qbank_entitlements')
          .select('qbank_slug, status, expires_at')
          .eq('user_id', user.id)
          .eq('status', 'active');
        if (!entErr && Array.isArray(entRows) && entRows.length > 0) {
          const merged = new Set(normalized.allowedQbanks);
          const checkNow = nowMs ?? Date.now();
          for (const row of entRows as Array<{
            qbank_slug?: unknown;
            expires_at?: unknown;
          }>) {
            const slug =
              typeof row.qbank_slug === 'string'
                ? row.qbank_slug.trim().toLowerCase()
                : '';
            if (!slug) continue;
            if (typeof row.expires_at === 'string' && row.expires_at.trim()) {
              const expMs = Date.parse(row.expires_at);
              if (Number.isFinite(expMs) && expMs <= checkNow) continue;
            }
            merged.add(slug);
          }
          normalized.allowedQbanks = Array.from(merged);
        }
      } catch {
        // Optional Phase 3 table may not be present in older schemas/mocks; ignore cleanly
      }
    }

    return normalized;
  } catch {
    return normalizeSubscriptionRecord(null, { lookupFailed: true, nowMs });
  }
}

export async function resolveUserEntitlementFromClient(
  client: SupabaseClient,
  user: User,
  nowMs?: number
): Promise<UserEntitlement> {
  const isOwner = isVerifiedOwner(user);
  const subscription = await fetchVerifiedSubscription(client, user, nowMs);
  return buildUserEntitlement({ user, isOwner, subscription });
}
