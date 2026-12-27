/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addCalendarMonths, type ManualRequestType, type SubscriptionDurationCode } from './manualPricing.ts';
import { normalizePlanTier, PLAN_RANK } from './entitlements.ts';

export type PaidSerialPlanTier = 'pro' | 'king';

export const SERIAL_PLAN_LABELS: Record<PaidSerialPlanTier, string> = {
  pro: 'Pro',
  king: 'King',
};

export function resolveSerialPlanLabel(rawTier: unknown): PaidSerialPlanTier | null {
  if (typeof rawTier !== 'string') return null;
  const cleaned = rawTier.trim().toLowerCase();
  if (cleaned === 'pro') return 'pro';
  if (cleaned === 'king') return 'king';
  return null;
}

// Unambiguous 32-character uppercase alphabet (32 = 2^5 -> zero modulo bias on byte & 31)
const SERIAL_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

let ephemeralDevHmacKey: string | null = null;

function getSerialHmacKey(): string {
  const explicit = (process.env.SERIAL_HMAC_SECRET || '').trim();
  if (explicit) return explicit;
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret) {
    return crypto
      .createHmac('sha256', sessionSecret)
      .update('coursology-serial-hmac-domain-v1')
      .digest('hex');
  }
  const svc = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (svc) {
    return crypto
      .createHmac('sha256', svc)
      .update('coursology-serial-hmac-domain-v1')
      .digest('hex');
  }
  if (!ephemeralDevHmacKey) {
    ephemeralDevHmacKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevHmacKey;
}

/**
 * Generates a cryptographically secure, non-sequential serial code:
 * QB-XXXX-XXXX-XXXX-XXXX (16 chars from 32-symbol alphabet = 80 bits CSPRNG entropy).
 */
export function generateCryptographicSerialCode(): string {
  const randomBytes = crypto.randomBytes(16);
  const chars: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    chars.push(SERIAL_ALPHABET[randomBytes[i] & 31]);
  }
  return `QB-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars
    .slice(8, 12)
    .join('')}-${chars.slice(12, 16).join('')}`;
}

export function normalizeSerialInput(rawInput: unknown): string {
  if (typeof rawInput !== 'string') return '';
  const stripped = rawInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = stripped.startsWith('QB') ? stripped.slice(2) : stripped;
  if (body.length !== 16) return '';
  for (const ch of body) {
    if (!SERIAL_ALPHABET.includes(ch)) return '';
  }
  return `QB-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}-${body.slice(
    12,
    16
  )}`;
}

export function isValidSerialFormat(rawInput: unknown): boolean {
  return normalizeSerialInput(rawInput).length === 22; // QB-XXXX-XXXX-XXXX-XXXX
}

export function hashSerialCode(canonicalSerial: string): string {
  return crypto
    .createHmac('sha256', getSerialHmacKey())
    .update(canonicalSerial, 'utf8')
    .digest('hex');
}

export function maskSerialPrefix(canonicalSerial: string): string {
  const normalized = normalizeSerialInput(canonicalSerial);
  if (!normalized) return 'QB-****-****-****-****';
  return `${normalized.slice(0, 7)}-****-****-${normalized.slice(-4)}`;
}

// Per-user brute-force lockout protection for failed serial validation / redemption guesses
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const failedAttemptBuckets = new Map<
  string,
  { failures: number; lockedUntil: number; firstFailureAt: number }
>();

export function checkSerialAttemptLockout(
  userId: string,
  nowMs = Date.now()
): { locked: boolean; retryAfterSeconds: number } {
  const entry = failedAttemptBuckets.get(userId);
  if (!entry) return { locked: false, retryAfterSeconds: 0 };
  if (entry.lockedUntil > nowMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1000)),
    };
  }
  if (nowMs - entry.firstFailureAt > LOCKOUT_WINDOW_MS) {
    failedAttemptBuckets.delete(userId);
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordFailedSerialAttempt(userId: string, nowMs = Date.now()): void {
  const existing = failedAttemptBuckets.get(userId);
  if (!existing || nowMs - existing.firstFailureAt > LOCKOUT_WINDOW_MS) {
    failedAttemptBuckets.set(userId, {
      failures: 1,
      lockedUntil: 0,
      firstFailureAt: nowMs,
    });
    return;
  }
  const nextFailures = existing.failures + 1;
  failedAttemptBuckets.set(userId, {
    failures: nextFailures,
    lockedUntil: nextFailures >= MAX_FAILED_ATTEMPTS ? nowMs + LOCKOUT_WINDOW_MS : 0,
    firstFailureAt: existing.firstFailureAt,
  });
}

export function clearFailedSerialAttempts(userId: string): void {
  failedAttemptBuckets.delete(userId);
}

export function resetSerialAttemptLockoutsForTests(): void {
  failedAttemptBuckets.clear();
}

export interface SerialRecordRow {
  id: string;
  serial_prefix: string;
  serial_hash: string;
  payment_request_id: string | null;
  verified_payment_ref: string | null;
  request_type: ManualRequestType;
  duration_code: SubscriptionDurationCode | null;
  duration_months: number;
  base_package: string;
  included_qbanks: string[];
  addon_qbanks: string[];
  approved_amount_minor: number;
  currency: string;
  intended_user_id: string | null;
  intended_user_email: string | null;
  is_account_bound: boolean;
  status: 'generated' | 'issued' | 'redeemed' | 'expired' | 'revoked';
  issued_by: string | null;
  issued_by_email: string | null;
  issued_at: string;
  serial_expires_at: string | null;
  redeemed_by: string | null;
  redeemed_by_email: string | null;
  redeemed_at: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  reissued_from_serial_id: string | null;
  created_at: string;
}

export interface SerialValidationResult {
  valid: boolean;
  statusCode: number;
  code: string;
  message: string;
  preview?: {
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
  };
  row?: SerialRecordRow;
}

export async function validateSerialForStudent(params: {
  serviceClient: SupabaseClient;
  rawSerial: unknown;
  userId: string;
  userEmail?: string | null;
  nowMs?: number;
}): Promise<SerialValidationResult> {
  const { serviceClient, rawSerial, userId, userEmail } = params;
  const nowMs = params.nowMs ?? Date.now();

  const lockout = checkSerialAttemptLockout(userId, nowMs);
  if (lockout.locked) {
    return {
      valid: false,
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: `Too many invalid serial attempts. Please wait ${lockout.retryAfterSeconds} seconds before trying again.`,
    };
  }

  const canonical = normalizeSerialInput(rawSerial);
  if (!canonical) {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      valid: false,
      statusCode: 400,
      code: 'INVALID_FORMAT',
      message: 'Enter a valid activation serial in the format QB-XXXX-XXXX-XXXX-XXXX.',
    };
  }

  const serialHash = hashSerialCode(canonical);
  const { data, error } = await serviceClient
    .from('subscription_serials')
    .select('*')
    .eq('serial_hash', serialHash)
    .maybeSingle();

  if (error) {
    return {
      valid: false,
      statusCode: 503,
      code: 'LOOKUP_ERROR',
      message: 'Unable to validate activation serial right now.',
    };
  }

  if (!data) {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      valid: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Invalid or unrecognized activation serial.',
    };
  }

  const row = data as SerialRecordRow;

  if (row.status === 'revoked') {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      valid: false,
      statusCode: 400,
      code: 'REVOKED',
      message: 'This activation serial has been revoked.',
    };
  }

  if (row.status === 'redeemed') {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      valid: false,
      statusCode: 409,
      code: 'ALREADY_REDEEMED',
      message: 'This activation serial has already been redeemed.',
    };
  }

  if (
    row.status === 'expired' ||
    (row.serial_expires_at && Date.parse(row.serial_expires_at) <= nowMs)
  ) {
    if (row.status === 'generated' || row.status === 'issued') {
      await serviceClient
        .from('subscription_serials')
        .update({ status: 'expired' })
        .eq('id', row.id);
    }
    return {
      valid: false,
      statusCode: 400,
      code: 'EXPIRED',
      message: 'This activation serial has expired.',
    };
  }

  if (row.status !== 'generated' && row.status !== 'issued') {
    return {
      valid: false,
      statusCode: 400,
      code: 'INVALID_STATE',
      message: 'This activation serial is no longer redeemable.',
    };
  }

  if (row.is_account_bound && row.intended_user_id && row.intended_user_id !== userId) {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      valid: false,
      statusCode: 403,
      code: 'ACCOUNT_MISMATCH',
      message: 'This activation serial is assigned to a different student account.',
    };
  }

  if (
    row.is_account_bound &&
    !row.intended_user_id &&
    row.intended_user_email
  ) {
    const normalizedIntended = row.intended_user_email.trim().toLowerCase();
    const normalizedCaller = (userEmail || '').trim().toLowerCase();
    if (!normalizedCaller || normalizedCaller !== normalizedIntended) {
      recordFailedSerialAttempt(userId, nowMs);
      return {
        valid: false,
        statusCode: 403,
        code: 'ACCOUNT_MISMATCH',
        message: 'This activation serial is assigned to a different email address.',
      };
    }
  }

  if (row.request_type === 'addon' && row.duration_months <= 0) {
    const { data: subRow } = await serviceClient
      .from('user_subscriptions')
      .select('plan_name, status, expires_at')
      .eq('user_id', userId)
      .maybeSingle();
    const isActiveSub =
      Boolean(subRow) &&
      ['active', 'trial'].includes(String(subRow?.status || '').toLowerCase()) &&
      normalizePlanTier(subRow?.plan_name) !== 'free' &&
      typeof subRow?.expires_at === 'string' &&
      Date.parse(subRow.expires_at) > nowMs;
    if (!isActiveSub) {
      return {
        valid: false,
        statusCode: 400,
        code: 'ACTIVE_SUB_REQUIRED',
        message: 'An active subscription is required to redeem an add-on-only serial.',
      };
    }
  }

  return {
    valid: true,
    statusCode: 200,
    code: 'VALID',
    message: 'Serial verified. Ready to activate.',
    preview: {
      serialPrefix: row.serial_prefix,
      requestType: row.request_type,
      durationCode: row.duration_code,
      durationMonths: row.duration_months,
      basePackage: row.base_package,
      includedQbanks: Array.isArray(row.included_qbanks) ? row.included_qbanks : [],
      addonQbanks: Array.isArray(row.addon_qbanks) ? row.addon_qbanks : [],
      currency: row.currency,
      approvedAmountMinor: row.approved_amount_minor,
      isAccountBound: Boolean(row.is_account_bound),
      serialExpiresAt: row.serial_expires_at,
    },
    row,
  };
}

// In-process per-hash lock guarantees atomic serialization on REST fallback / concurrent tests
const inProcessHashLocks = new Map<string, Promise<unknown>>();

async function withSerialHashMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = inProcessHashLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => next);
  inProcessHashLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (inProcessHashLocks.get(key) === chained) {
      inProcessHashLocks.delete(key);
    }
  }
}

export interface SerialRedemptionResult {
  ok: boolean;
  statusCode: number;
  code: string;
  message: string;
  serialId?: string;
  serialPrefix?: string;
  eventType?: string;
  planName?: string;
  startsAt?: string;
  expiresAt?: string;
  allowedQbanks?: string[];
  includedQbanks?: string[];
  addonQbanks?: string[];
}

export async function redeemSerialAtomic(params: {
  serviceClient: SupabaseClient;
  rawSerial: unknown;
  userId: string;
  userEmail: string | null;
  nowMs?: number;
}): Promise<SerialRedemptionResult> {
  const { serviceClient, rawSerial, userId, userEmail } = params;
  const nowMs = params.nowMs ?? Date.now();

  const lockout = checkSerialAttemptLockout(userId, nowMs);
  if (lockout.locked) {
    return {
      ok: false,
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: `Too many invalid serial attempts. Please wait ${lockout.retryAfterSeconds} seconds before trying again.`,
    };
  }

  const canonical = normalizeSerialInput(rawSerial);
  if (!canonical) {
    recordFailedSerialAttempt(userId, nowMs);
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_FORMAT',
      message: 'Enter a valid activation serial in the format QB-XXXX-XXXX-XXXX-XXXX.',
    };
  }

  const serialHash = hashSerialCode(canonical);

  return withSerialHashMutex(serialHash, async () => {
    // Attempt native Postgres atomic RPC first
    if (typeof serviceClient.rpc === 'function') {
      try {
        const { data: rpcData, error: rpcErr } = await serviceClient.rpc(
          'redeem_subscription_serial',
          {
            p_serial_hash: serialHash,
            p_user_id: userId,
            p_user_email: userEmail,
          }
        );

        if (!rpcErr && rpcData && typeof rpcData === 'object') {
          const r = rpcData as Record<string, unknown>;
          if (r.ok === true) {
            clearFailedSerialAttempts(userId);
            return {
              ok: true,
              statusCode: 200,
              code: 'REDEEMED',
              message: 'Subscription activated successfully.',
              serialId: String(r.serialId || ''),
              serialPrefix: String(r.serialPrefix || maskSerialPrefix(canonical)),
              eventType: String(r.eventType || 'activation'),
              planName: String(r.planName || 'Standard Bundle'),
              startsAt: String(r.startsAt || new Date(nowMs).toISOString()),
              expiresAt: String(r.expiresAt || ''),
              allowedQbanks: Array.isArray(r.allowedQbanks)
                ? (r.allowedQbanks as unknown[]).map((s) => String(s))
                : [],
              includedQbanks: Array.isArray(r.includedQbanks)
                ? (r.includedQbanks as unknown[]).map((s) => String(s))
                : [],
              addonQbanks: Array.isArray(r.addonQbanks)
                ? (r.addonQbanks as unknown[]).map((s) => String(s))
                : [],
            };
          }

          const errCode = String(r.code || 'REJECTED');
          if (['NOT_FOUND', 'REVOKED', 'ALREADY_REDEEMED', 'ACCOUNT_MISMATCH'].includes(errCode)) {
            recordFailedSerialAttempt(userId, nowMs);
          }
          return {
            ok: false,
            statusCode:
              errCode === 'ACCOUNT_MISMATCH'
                ? 403
                : errCode === 'ALREADY_REDEEMED'
                ? 409
                : errCode === 'NOT_FOUND'
                ? 404
                : 400,
            code: errCode,
            message: String(r.error || 'Serial redemption failed.'),
          };
        }
      } catch {
        // Fall through cleanly to conditional CAS REST implementation if RPC unavailable (e.g. mock test server)
      }
    }

    // Fallback atomic CAS over Supabase REST (serialized by per-hash mutex + conditional status match)
    const validation = await validateSerialForStudent({
      serviceClient,
      rawSerial: canonical,
      userId,
      userEmail,
      nowMs,
    });
    if (!validation.valid || !validation.row) {
      return {
        ok: false,
        statusCode: validation.statusCode,
        code: validation.code,
        message: validation.message,
      };
    }

    const row = validation.row;
    const nowDate = new Date(nowMs);
    const nowIso = nowDate.toISOString();

    const { data: claimedRows, error: claimErr } = await serviceClient
      .from('subscription_serials')
      .update({
        status: 'redeemed',
        redeemed_by: userId,
        redeemed_by_email: userEmail,
        redeemed_at: nowIso,
      })
      .eq('id', row.id)
      .in('status', ['generated', 'issued'])
      .select('*');

    if (claimErr) {
      return {
        ok: false,
        statusCode: 500,
        code: 'CLAIM_ERROR',
        message: 'Failed to lock activation serial.',
      };
    }

    if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
      return {
        ok: false,
        statusCode: 409,
        code: 'ALREADY_REDEEMED',
        message: 'This activation serial has already been redeemed.',
      };
    }

    const [{ data: pricingRow }, { data: subRow }] = await Promise.all([
      serviceClient
        .from('manual_pricing_config')
        .select('renewal_policy')
        .eq('id', 'default')
        .maybeSingle(),
      serviceClient
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const policy =
      pricingRow?.renewal_policy === 'start_immediately'
        ? 'start_immediately'
        : 'extend_from_expiry';

    const existingSub = (subRow || null) as Record<string, unknown> | null;
    const existingPlanTier = existingSub
      ? normalizePlanTier(existingSub.plan_name)
      : 'free';
    const existingExpiresMs =
      typeof existingSub?.expires_at === 'string'
        ? Date.parse(existingSub.expires_at)
        : NaN;
    const isExistingActive =
      Boolean(existingSub) &&
      ['active', 'trial'].includes(String(existingSub?.status || '').toLowerCase()) &&
      existingPlanTier !== 'free' &&
      existingPlanTier !== 'invalid' &&
      Number.isFinite(existingExpiresMs) &&
      existingExpiresMs > nowMs;

    let newStartsIso = nowIso;
    let newExpiresIso = nowIso;
    let nextPlanName = row.base_package || 'Standard Bundle';
    let eventType: 'activation' | 'renewal' | 'addon_purchase' = 'activation';

    if (row.request_type === 'addon') {
      eventType = 'addon_purchase';
      if (isExistingActive) {
        newStartsIso =
          typeof existingSub?.starts_at === 'string'
            ? existingSub.starts_at
            : nowIso;
        const baseExp = new Date(existingExpiresMs);
        newExpiresIso =
          row.duration_months > 0
            ? addCalendarMonths(baseExp, row.duration_months).toISOString()
            : baseExp.toISOString();
        nextPlanName = String(existingSub?.plan_name || nextPlanName);
      } else {
        newStartsIso = nowIso;
        newExpiresIso = addCalendarMonths(
          nowDate,
          Math.max(1, row.duration_months || 6)
        ).toISOString();
      }
    } else {
      eventType =
        row.request_type === 'renewal' || isExistingActive ? 'renewal' : 'activation';
      if (isExistingActive && policy === 'extend_from_expiry') {
        newStartsIso =
          typeof existingSub?.starts_at === 'string'
            ? existingSub.starts_at
            : nowIso;
        newExpiresIso = addCalendarMonths(
          new Date(existingExpiresMs),
          Math.max(1, row.duration_months || 6)
        ).toISOString();
      } else {
        newStartsIso = nowIso;
        newExpiresIso = addCalendarMonths(
          nowDate,
          Math.max(1, row.duration_months || 6)
        ).toISOString();
      }

      const incomingTier = normalizePlanTier(nextPlanName);
      if (
        isExistingActive &&
        PLAN_RANK[existingPlanTier] > PLAN_RANK[incomingTier]
      ) {
        nextPlanName = String(existingSub?.plan_name || nextPlanName);
      }
    }

    const existingAllowed =
      isExistingActive && Array.isArray(existingSub?.allowed_qbanks)
        ? (existingSub.allowed_qbanks as unknown[]).map((s) =>
            String(s).trim().toLowerCase()
          )
        : [];
    const mergedQbanks = Array.from(
      new Set([
        ...existingAllowed,
        ...(row.included_qbanks || []).map((s) => String(s).trim().toLowerCase()),
        ...(row.addon_qbanks || []).map((s) => String(s).trim().toLowerCase()),
      ])
    ).filter(Boolean);

    const { error: subUpsertErr } = await serviceClient
      .from('user_subscriptions')
      .upsert(
        {
          user_id: userId,
          ...(userEmail ? { email: userEmail } : {}),
          plan_name: nextPlanName,
          status: 'active',
          allowed_qbanks: mergedQbanks,
          starts_at: newStartsIso,
          expires_at: newExpiresIso,
          subscription_source: 'serial_redemption',
          cancel_at_period_end: false,
          canceled_at: null,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

    if (subUpsertErr) {
      return {
        ok: false,
        statusCode: 500,
        code: 'SUB_UPDATE_FAILED',
        message: 'Failed to apply subscription entitlement after serial verification.',
      };
    }

    for (const slug of row.included_qbanks || []) {
      const clean = String(slug).trim().toLowerCase();
      if (!clean) continue;
      await serviceClient.from('subscription_qbank_entitlements').upsert(
        {
          user_id: userId,
          qbank_slug: clean,
          source: 'bundle_included',
          serial_id: row.id,
          payment_request_id: row.payment_request_id,
          status: 'active',
          starts_at: newStartsIso,
          expires_at: newExpiresIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,qbank_slug' }
      );
    }

    for (const slug of row.addon_qbanks || []) {
      const clean = String(slug).trim().toLowerCase();
      if (!clean) continue;
      await serviceClient.from('subscription_qbank_entitlements').upsert(
        {
          user_id: userId,
          qbank_slug: clean,
          source: 'addon_purchased',
          serial_id: row.id,
          payment_request_id: row.payment_request_id,
          status: 'active',
          starts_at: newStartsIso,
          expires_at: newExpiresIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,qbank_slug' }
      );
    }

    await Promise.all([
      serviceClient.from('subscription_renewal_history').insert({
        user_id: userId,
        event_type: eventType,
        duration_code: row.duration_code,
        duration_months: row.duration_months,
        previous_expires_at:
          typeof existingSub?.expires_at === 'string' ? existingSub.expires_at : null,
        new_starts_at: newStartsIso,
        new_expires_at: newExpiresIso,
        renewal_policy: policy,
        included_qbanks: row.included_qbanks || [],
        addon_qbanks: row.addon_qbanks || [],
        serial_id: row.id,
        payment_request_id: row.payment_request_id,
        actor_user_id: userId,
        notes: `Redeemed activation serial ${row.serial_prefix}`,
        created_at: nowIso,
      }),
      serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: userId,
        actor_email: userEmail,
        target_user_id: userId,
        target_email: userEmail,
        action: 'serial_redeemed',
        previous_state: existingSub || {},
        new_state: {
          plan_name: nextPlanName,
          status: 'active',
          allowed_qbanks: mergedQbanks,
          starts_at: newStartsIso,
          expires_at: newExpiresIso,
          serial_id: row.id,
          serial_prefix: row.serial_prefix,
        },
        reason: `Student redeemed verified serial ${row.serial_prefix}`,
        created_at: nowIso,
      }),
    ]);

    clearFailedSerialAttempts(userId);
    return {
      ok: true,
      statusCode: 200,
      code: 'REDEEMED',
      message: 'Subscription activated successfully.',
      serialId: row.id,
      serialPrefix: row.serial_prefix,
      eventType,
      planName: nextPlanName,
      startsAt: newStartsIso,
      expiresAt: newExpiresIso,
      allowedQbanks: mergedQbanks,
      includedQbanks: row.included_qbanks || [],
      addonQbanks: row.addon_qbanks || [],
    };
  });
}
