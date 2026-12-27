/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import {
  DEFAULT_PRICING_PLANS,
  applyVerifiedPaymentWebhookEvent,
} from '../server/payments.ts';
import {
  renderEmailTemplate,
  runExpiryReminderJob,
  sendTransactionalEmail,
  setEmailAdapterForTests,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
  type EmailMessagePayload,
  type EmailTemplateKey,
} from '../server/email.ts';
import {
  redactSensitiveData,
  resetOperationalTelemetryForTests,
} from '../server/monitoring.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_UUID = '11111111-2222-4333-8444-555555555555';
const STUDENT_UUID = '22222222-3333-4444-8555-666666666666';
const TEST_WEBHOOK_SECRET = 'test-webhook-secret-at-least-32-chars!!';
const TEST_SCHEDULER_SECRET = 'test-scheduler-secret-at-least-24-chars!!';

const MOCK_SERVICE_ROLE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
  'mock-sig',
].join('.');

const USERS_BY_TOKEN: Record<string, User> = {
  'tok-owner': {
    id: OWNER_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: OWNER_EMAIL,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Owner User' },
  },
  'tok-student': {
    id: STUDENT_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Student User' },
  },
};

function startPhase3MockSupabase(): Promise<{
  server: http.Server;
  baseUrl: string;
  state: {
    pricingPlans: Array<Record<string, unknown>>;
    subscriptions: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
    webhookEvents: Array<Record<string, unknown>>;
    emailNotifications: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    operationalEvents: Array<Record<string, unknown>>;
  };
}> {
  const future3Days = new Date(Date.now() + 50 * 3600 * 1000).toISOString();
  const state = {
    pricingPlans: DEFAULT_PRICING_PLANS.map((p) => ({
      tier: p.tier,
      plan_name: p.planName,
      tagline: p.tagline,
      price_cents: p.priceCents,
      promotional_price_cents: p.promotionalPriceCents,
      currency: p.currency,
      billing_interval: p.billingInterval,
      duration_days: p.durationDays,
      trial_days: p.trialDays,
      included_qbanks: p.includedQbanks,
      features: p.features,
      is_active: p.isActive,
      updated_at: new Date().toISOString(),
    })),
    subscriptions: [
      {
        user_id: OWNER_UUID,
        email: OWNER_EMAIL,
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        email_unsubscribed: false,
        email_preferences: { reminders: true, billing: true, security: true },
        updated_at: new Date().toISOString(),
      },
      {
        user_id: STUDENT_UUID,
        email: 'student@coursology-test.example',
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        email_unsubscribed: false,
        email_preferences: { reminders: true, billing: true, security: true },
        updated_at: new Date().toISOString(),
      },
      {
        user_id: '44444444-5555-4666-8777-888888888888',
        email: 'expiring-soon@coursology-test.example',
        plan_name: 'Pro',
        status: 'active',
        allowed_qbanks: [],
        expires_at: future3Days,
        email_unsubscribed: false,
        email_preferences: { reminders: true, billing: true, security: true },
        updated_at: new Date().toISOString(),
      },
    ],
    transactions: [] as Array<Record<string, unknown>>,
    webhookEvents: [] as Array<Record<string, unknown>>,
    emailNotifications: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    operationalEvents: [] as Array<Record<string, unknown>>,
  };

  function getTable(name: string): Array<Record<string, unknown>> {
    switch (name) {
      case 'pricing_plans':
        return state.pricingPlans;
      case 'user_subscriptions':
        return state.subscriptions;
      case 'payment_transactions':
        return state.transactions;
      case 'payment_webhook_events':
        return state.webhookEvents;
      case 'email_notifications':
        return state.emailNotifications;
      case 'subscription_audit_logs':
        return state.auditLogs;
      case 'app_operational_events':
        return state.operationalEvents;
      default:
        return [];
    }
  }

  function applyQueryFilters(rows: Array<Record<string, unknown>>, url: URL) {
    let out = [...rows];
    for (const [k, rawVal] of url.searchParams.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        const inner = rawVal.replace(/^\(/, '').replace(/\)$/, '');
        const clauses = inner.split(',');
        out = out.filter((row) =>
          clauses.some((clause) => {
            const m = clause.match(/^([^.]+)\.eq\.(.+)$/);
            return m ? String(row[m[1]] ?? '') === m[2] : false;
          })
        );
        continue;
      }
      if (rawVal === 'not.is.null') {
        out = out.filter((r) => r[k] !== null && r[k] !== undefined);
      } else if (rawVal.startsWith('eq.')) {
        const expected = rawVal.slice(3);
        out = out.filter((r) => String(r[k] ?? '') === expected);
      } else if (rawVal.startsWith('gte.')) {
        const min = rawVal.slice(4);
        out = out.filter((r) => String(r[k] ?? '') >= min);
      } else if (rawVal.startsWith('lte.')) {
        const max = rawVal.slice(4);
        out = out.filter((r) => String(r[k] ?? '') <= max);
      }
    }
    return out;
  }

  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const chunks: Buffer[] = [];
      for await (const c of req) {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      }
      const rawBody = Buffer.concat(chunks).toString('utf8');

      if (req.method === 'GET' && url.pathname === '/auth/v1/user') {
        const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const user = USERS_BY_TOKEN[tok];
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Invalid token' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(user));
        return;
      }

      if (url.pathname.startsWith('/auth/v1/admin/users/')) {
        const uid = url.pathname.split('/').pop() || '';
        const found = Object.values(USERS_BY_TOKEN).find((u) => u.id === uid);
        res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found ? { user: found } : { error: 'Not found' }));
        return;
      }

      if (url.pathname.startsWith('/rest/v1/')) {
        const tableName = url.pathname.replace('/rest/v1/', '');
        if (tableName === 'qbank_catalog') {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Content-Range': '0-0/1',
          });
          res.end(JSON.stringify([{ slug: 'step1-cardiology', required_plan: 'basic' }]));
          return;
        }

        const table = getTable(tableName);
        const accept = String(req.headers.accept || '');
        const single = accept.includes('application/vnd.pgrst.object+json');
        const prefer = String(req.headers.prefer || '');

        if (req.method === 'GET' || req.method === 'HEAD') {
          const filtered = applyQueryFilters(table, url);
          if (req.method === 'HEAD') {
            res.writeHead(200, {
              'Content-Range': `0-${Math.max(0, filtered.length - 1)}/${filtered.length}`,
            });
            res.end();
            return;
          }
          if (single) {
            if (filtered.length === 0) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end('null');
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(filtered[0]));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(filtered));
          return;
        }

        if (req.method === 'POST') {
          const payloadRaw = rawBody ? JSON.parse(rawBody) : {};
          const items = Array.isArray(payloadRaw) ? payloadRaw : [payloadRaw];
          const conflictCol = url.searchParams.get('on_conflict');
          const inserted: Array<Record<string, unknown>> = [];

          for (const item of items) {
            const row = {
              id: item.id || crypto.randomUUID(),
              ...item,
            };
            if (conflictCol) {
              const existingIdx = table.findIndex(
                (r) => String(r[conflictCol] ?? '') === String(row[conflictCol] ?? '')
              );
              if (existingIdx >= 0) {
                if (prefer.includes('resolution=ignore-duplicates')) {
                  inserted.push(table[existingIdx]);
                  continue;
                }
                table[existingIdx] = { ...table[existingIdx], ...row };
                inserted.push(table[existingIdx]);
                continue;
              }
            }
            // Enforce unique constraints for webhook events & email dedup_key
            if (
              tableName === 'payment_webhook_events' &&
              table.some(
                (r) => r.provider === row.provider && r.event_id === row.event_id
              )
            ) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ code: '23505', message: 'duplicate key value' }));
              return;
            }
            if (
              tableName === 'email_notifications' &&
              !conflictCol &&
              table.some((r) => r.dedup_key === row.dedup_key)
            ) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ code: '23505', message: 'duplicate dedup_key' }));
              return;
            }
            table.push(row);
            inserted.push(row);
          }

          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(single ? inserted[0] || null : inserted));
          return;
        }

        if (req.method === 'PATCH') {
          const patch = rawBody ? JSON.parse(rawBody) : {};
          const targets = applyQueryFilters(table, url);
          for (const t of targets) {
            Object.assign(t, patch);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(single ? targets[0] || null : targets));
          return;
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        state,
      });
    });
  });
}

function signWebhookPayload(payload: unknown, secret: string): {
  raw: string;
  signature: string;
} {
  const raw = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
  return { raw, signature };
}

test('Phase 3 Commercial Launch: payment lifecycle, security, email idempotency, reminders, and redaction', async () => {
  const mockSupabase = await startPhase3MockSupabase();
  const capturedEmails: EmailMessagePayload[] = [];
  const prevEnv = { ...process.env };

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.COURSOLOGY_SILENT_LOGS = '1';
  process.env.SUPABASE_URL = mockSupabase.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key-mock';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.SESSION_SECRET = 'phase3-test-session-secret-0123456789';
  process.env.SCHEDULER_SECRET = TEST_SCHEDULER_SECRET;
  process.env.PAYMENT_MODE = 'disabled';
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.PAYMENT_WEBHOOK_SECRET;
  delete process.env.PAYMENT_CHECKOUT_URL;

  const sentTestAdapter = {
    name: 'test-mock-email',
    isConfigured: () => true,
    async send(msg: EmailMessagePayload) {
      capturedEmails.push(msg);
      return {
        configured: true,
        sent: true,
        statusCode: 200,
        provider: 'test-mock-email',
        messageId: `msg_${capturedEmails.length}`,
        message: 'Sent via mock email transport',
      };
    },
  };

  let appServer: http.Server | null = null;
  try {
    resetOperationalTelemetryForTests();
    const { createApiApp } = await import('../server.ts');
    const app = createApiApp();
    appServer = http.createServer(app);
    await new Promise<void>((resolve) =>
      appServer!.listen(0, '127.0.0.1', () => resolve())
    );
    const baseUrl = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;

    // 1. Health, Readiness, Request ID & Public Config (no leaked secrets)
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.headers.get('x-request-id'));
    const readyRes = await fetch(`${baseUrl}/api/ready`);
    assert.equal(readyRes.status, 200);
    const pubCfgRes = await fetch(`${baseUrl}/api/public/config`);
    assert.equal(pubCfgRes.status, 200);
    const pubCfgText = await pubCfgRes.text();
    assert.equal(pubCfgText.includes(MOCK_SERVICE_ROLE_JWT), false);
    assert.equal(pubCfgText.includes(TEST_SCHEDULER_SECRET), false);

    // 2. Fail-Closed Payments when unconfigured / disabled
    const pricingInitial = await (await fetch(`${baseUrl}/api/pricing`)).json();
    assert.equal(pricingInitial.configured, false);
    assert.equal(pricingInitial.mode, 'disabled');
    const basicInitial = pricingInitial.plans.find((p: any) => p.tier === 'basic');
    assert.equal(basicInitial.priceCents, null);
    assert.equal(basicInitial.isActive, false);

    const disabledCheckoutRes = await fetch(`${baseUrl}/api/payments/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok-student',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planTier: 'basic' }),
    });
    assert.equal(disabledCheckoutRes.status, 503);

    const disabledWebhookRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: 'evt_disabled', userId: STUDENT_UUID }),
    });
    assert.equal(disabledWebhookRes.status, 503);

    // 3. Pricing edits are Owner-Only (student gets 403)
    const studentPriceEdit = await fetch(`${baseUrl}/api/admin/pricing/basic`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer tok-student',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ priceCents: 100, isActive: true }),
    });
    assert.equal(studentPriceEdit.status, 403);

    // Owner configures Basic plan price ($29.00 USD / 30d) cleanly
    const ownerPriceEdit = await fetch(`${baseUrl}/api/admin/pricing/basic`, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer tok-owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        priceCents: 2900,
        currency: 'USD',
        billingInterval: 'monthly',
        durationDays: 30,
        isActive: true,
      }),
    });
    assert.equal(ownerPriceEdit.status, 200);

    // 4. Enable sandbox HMAC provider & test server-authoritative checkout + webhook verification
    process.env.PAYMENT_MODE = 'sandbox';
    process.env.PAYMENT_PROVIDER = 'custom_hmac';
    process.env.PAYMENT_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.PAYMENT_CHECKOUT_URL = 'https://checkout.sandbox.example/session';
    setEmailAdapterForTests(sentTestAdapter);

    // Attempt checkout while student sends tampered amount -> ignored cleanly by server!
    const checkoutRes = await fetch(`${baseUrl}/api/payments/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok-student',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        planTier: 'basic',
        amountCents: 1,
        idempotencyKey: 'student-idem-check-0001',
      }),
    });
    assert.equal(checkoutRes.status, 200);
    const checkoutData = (await checkoutRes.json()) as {
      transactionId: string;
      sessionId: string;
      mode: string;
    };
    assert.equal(checkoutData.mode, 'sandbox');
    assert.ok(checkoutData.transactionId);
    assert.ok(checkoutData.sessionId);

    // Subscription must STILL be Free immediately after checkout initialization
    const studentSubBefore = mockSupabase.state.subscriptions.find(
      (s) => s.user_id === STUDENT_UUID
    );
    assert.equal(studentSubBefore?.plan_name, 'Free');
    const createdTx = mockSupabase.state.transactions.find(
      (t) => t.id === checkoutData.transactionId
    );
    assert.equal(createdTx?.status, 'pending');
    assert.equal(createdTx?.expected_amount_cents, 2900);

    // 5. Webhook signature invalid -> HTTP 401 & subscription stays Free
    const badSigRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      },
      body: JSON.stringify({
        eventId: 'evt_bad_sig',
        eventType: 'payment.succeeded',
        userId: STUDENT_UUID,
      }),
    });
    assert.equal(badSigRes.status, 401);
    assert.equal(
      mockSupabase.state.subscriptions.find((s) => s.user_id === STUDENT_UUID)?.plan_name,
      'Free'
    );

    // 6. Signed webhook with tampered/mismatched amount -> HTTP 400 & rejected
    const mismatchPayload = signWebhookPayload(
      {
        eventId: 'evt_mismatch_001',
        eventType: 'payment.succeeded',
        userId: STUDENT_UUID,
        planName: 'Basic',
        planTier: 'basic',
        transactionId: checkoutData.transactionId,
        providerSessionId: checkoutData.sessionId,
        providerPaymentId: 'pay_tampered_1',
        amountCents: 100, // expects 2900!
        currency: 'USD',
      },
      TEST_WEBHOOK_SECRET
    );
    const mismatchRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': mismatchPayload.signature,
      },
      body: mismatchPayload.raw,
    });
    assert.equal(mismatchRes.status, 400);
    assert.equal(
      mockSupabase.state.subscriptions.find((s) => s.user_id === STUDENT_UUID)?.plan_name,
      'Free'
    );

    // 7. Valid signed webhook -> activates subscription & sends receipt + activation emails
    const validOccurredAt = new Date().toISOString();
    const validPayload = signWebhookPayload(
      {
        eventId: 'evt_paid_001',
        eventType: 'payment.succeeded',
        userId: STUDENT_UUID,
        userEmail: 'student@coursology-test.example',
        planName: 'Basic',
        planTier: 'basic',
        transactionId: checkoutData.transactionId,
        providerSessionId: checkoutData.sessionId,
        providerPaymentId: 'pay_verified_001',
        amountCents: 2900,
        currency: 'USD',
        occurredAt: validOccurredAt,
      },
      TEST_WEBHOOK_SECRET
    );
    const validRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': validPayload.signature,
      },
      body: validPayload.raw,
    });
    assert.equal(validRes.status, 200);
    const validJson = (await validRes.json()) as { applied: boolean; duplicate: boolean };
    assert.equal(validJson.applied, true);
    assert.equal(validJson.duplicate, false);

    const activeStudentSub = mockSupabase.state.subscriptions.find(
      (s) => s.user_id === STUDENT_UUID
    );
    assert.equal(activeStudentSub?.plan_name, 'Basic');
    assert.equal(activeStudentSub?.status, 'active');
    assert.equal(activeStudentSub?.subscription_source, 'verified_payment');

    // Duplicate webhook event MUST be idempotent (duplicate: true, applied: false)
    const emailsBeforeDup = capturedEmails.length;
    const dupRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': validPayload.signature,
      },
      body: validPayload.raw,
    });
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as { duplicate: boolean; applied: boolean };
    assert.equal(dupJson.duplicate, true);
    assert.equal(dupJson.applied, false);
    assert.equal(capturedEmails.length, emailsBeforeDup);

    // Stale / out-of-order failed event older than validOccurredAt -> ignored cleanly!
    const staleDate = new Date(Date.parse(validOccurredAt) - 600_000).toISOString();
    const stalePayload = signWebhookPayload(
      {
        eventId: 'evt_stale_001',
        eventType: 'subscription.canceled',
        userId: STUDENT_UUID,
        planName: 'Basic',
        occurredAt: staleDate,
      },
      TEST_WEBHOOK_SECRET
    );
    const staleRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': stalePayload.signature,
      },
      body: stalePayload.raw,
    });
    assert.equal(staleRes.status, 200);
    const staleJson = (await staleRes.json()) as { ignored: boolean; applied: boolean };
    assert.equal(staleJson.ignored, true);
    assert.equal(staleJson.applied, false);
    assert.equal(
      mockSupabase.state.subscriptions.find((s) => s.user_id === STUDENT_UUID)?.auto_renew,
      true
    );

    // 8. Student Billing History & Auto-Renewal Cancellation
    const histRes = await fetch(`${baseUrl}/api/payments/history`, {
      headers: { Authorization: 'Bearer tok-student' },
    });
    assert.equal(histRes.status, 200);
    const histJson = (await histRes.json()) as { transactions: Array<Record<string, unknown>> };
    assert.equal(histJson.transactions.length, 1);
    assert.equal(histJson.transactions[0].status, 'completed');

    const cancelRes = await fetch(`${baseUrl}/api/payments/cancel`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(
      mockSupabase.state.subscriptions.find((s) => s.user_id === STUDENT_UUID)
        ?.cancel_at_period_end,
      true
    );

    // 9. Chargeback / Full Refund revokes active subscription immediately
    const refundPayload = signWebhookPayload(
      {
        eventId: 'evt_refund_001',
        eventType: 'payment.refunded',
        userId: STUDENT_UUID,
        planName: 'Basic',
        transactionId: checkoutData.transactionId,
        amountCents: 2900,
        refundedAmountCents: 2900,
        currency: 'USD',
        occurredAt: new Date(Date.now() + 2000).toISOString(),
      },
      TEST_WEBHOOK_SECRET
    );
    const refundRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-payment-signature': refundPayload.signature,
      },
      body: refundPayload.raw,
    });
    assert.equal(refundRes.status, 200);
    assert.equal(
      mockSupabase.state.subscriptions.find((s) => s.user_id === STUDENT_UUID)?.status,
      'canceled'
    );

    // 10. All 12 email templates render clean HTML & text + Expiry reminder scheduler idempotency + Unsubscribe verification
    const templateKeys: EmailTemplateKey[] = [
      'welcome',
      'email_verification',
      'password_reset',
      'purchase_confirmation',
      'payment_receipt',
      'subscription_activation',
      'subscription_renewal',
      'expiry_reminder',
      'payment_failure',
      'subscription_canceled',
      'refund_confirmation',
      'security_notification',
    ];
    for (const key of templateKeys) {
      const rendered = renderEmailTemplate(key, {
        name: 'Doctor Test',
        planName: 'Pro',
        amountFormatted: '$49.00',
        expiresAtFormatted: '2026-12-31',
        stage: '3d',
        transactionId: 'tx_test',
      });
      assert.ok(rendered.subject.length > 3);
      assert.ok(rendered.html.includes('Coursology'));
      assert.ok(rendered.text.length > 10);
      assert.ok(rendered.html.includes('Not affiliated with USMLE, NBME, FSMB, or UWorld'));
    }

    // Expiry reminder job authentication & idempotency
    const unauthJobRes = await fetch(`${baseUrl}/api/jobs/expiry-reminders`, {
      method: 'POST',
    });
    assert.equal(unauthJobRes.status, 403);

    const jobRes1 = await fetch(`${baseUrl}/api/jobs/expiry-reminders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Scheduler-Secret': TEST_SCHEDULER_SECRET,
      },
      body: JSON.stringify({ dryRun: false }),
    });
    assert.equal(jobRes1.status, 200);
    const job1Json = (await jobRes1.json()) as { eligible: number; sent: number };
    assert.equal(job1Json.eligible, 1);
    assert.equal(job1Json.sent, 1);

    const jobRes2 = await fetch(`${baseUrl}/api/jobs/expiry-reminders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Scheduler-Secret': TEST_SCHEDULER_SECRET,
      },
      body: JSON.stringify({ dryRun: false }),
    });
    assert.equal(jobRes2.status, 200);
    const job2Json = (await jobRes2.json()) as { sent: number; duplicates: number };
    assert.equal(job2Json.sent, 0);
    assert.equal(job2Json.duplicates, 1);

    // Unsubscribe token round-trip
    const unsubTok = signUnsubscribeToken(STUDENT_UUID, 'student@coursology-test.example');
    const verifiedUnsub = verifyUnsubscribeToken(unsubTok);
    assert.equal(verifiedUnsub?.userId, STUDENT_UUID);
    assert.equal(verifyUnsubscribeToken(`${unsubTok}tampered`), null);

    // 11. Monitoring secret/PII redaction & Owner Billing / Ops Endpoints
    const redacted = redactSensitiveData({
      password: 'my-secret-password',
      token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJmb28iOiJiYXIifQ.sig',
      stem: 'A 65-year-old man presents with chest pain...',
      notes: 'Confidential student exam note',
      message: 'Failed auth with Bearer secret.jwt.token here',
      email: 'student@coursology-test.example',
    }) as Record<string, unknown>;
    assert.equal(redacted.password, '[REDACTED]');
    assert.equal(redacted.token, '[REDACTED]');
    assert.equal(redacted.stem, '[REDACTED]');
    assert.equal(redacted.notes, '[REDACTED]');
    assert.equal(
      String(redacted.message).includes('secret.jwt.token'),
      false
    );
    assert.ok(String(redacted.email).includes('***'));

    const studentOpsRes = await fetch(`${baseUrl}/api/admin/operations`, {
      headers: { Authorization: 'Bearer tok-student' },
    });
    assert.equal(studentOpsRes.status, 403);

    const ownerBillingOv = await fetch(`${baseUrl}/api/admin/billing/overview`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(ownerBillingOv.status, 200);

    const exportCsvRes = await fetch(`${baseUrl}/api/admin/billing/export?format=csv`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(exportCsvRes.status, 200);
    assert.ok((await exportCsvRes.text()).includes('id,user_id,provider,plan_name'));

    // 12. Ensure client files contain zero token/secret leaks
    for (const rel of [
      'src/components/PricingBillingView.tsx',
      'src/components/LegalSupportView.tsx',
      'src/components/OwnerBillingPanel.tsx',
      'src/lib/errorMonitoring.ts',
    ]) {
      const code = await fs.readFile(path.resolve(process.cwd(), rel), 'utf8');
      for (const forbidden of [
        'accessToken',
        'refreshToken',
        'SUPABASE_SERVICE_ROLE_KEY',
        'PAYMENT_WEBHOOK_SECRET',
      ]) {
        assert.equal(code.includes(forbidden), false, `${rel} must not contain ${forbidden}`);
      }
    }
  } finally {
    setEmailAdapterForTests(null);
    if (appServer) {
      await new Promise<void>((resolve) => appServer!.close(() => resolve()));
    }
    await new Promise<void>((resolve) => mockSupabase.server.close(() => resolve()));
    process.env = prevEnv;
  }
});
