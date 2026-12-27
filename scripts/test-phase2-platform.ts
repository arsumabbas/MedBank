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
import initSqlJs from 'sql.js';
import type { User } from '@supabase/supabase-js';
import {
  buildUserEntitlement,
  normalizeSubscriptionRecord,
} from '../server/entitlements.ts';
import {
  applyVerifiedPaymentWebhookEvent,
  verifyHmacSha256Signature,
} from '../server/payments.ts';
import { inspectAndValidateSqliteBuffer } from '../server/sqliteValidator.ts';
import {
  getUserStorageScope,
  mergeProgressRecords,
  mergeSessionSummaries,
} from '../src/lib/progressStore.ts';
import type { TestSession } from '../src/types.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_UUID = '11111111-2222-4333-8444-555555555555';
const STUDENT_UUID = '22222222-3333-4444-8555-666666666666';
const PRO_STUDENT_UUID = '33333333-4444-4555-8666-777777777777';

const FUTURE_ISO = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST_ISO = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

const MOCK_SERVICE_ROLE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
  'mock-sig',
].join('.');

const USERS_BY_TOKEN: Record<string, User> = {
  'token-owner': {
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
  'token-student': {
    id: STUDENT_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Regular Student' },
  },
};

function startStatefulMockSupabaseServer(): Promise<{
  server: http.Server;
  baseUrl: string;
  state: {
    subscriptions: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
    webhookEvents: Array<Record<string, unknown>>;
    catalog: Array<Record<string, unknown>>;
    versions: Array<Record<string, unknown>>;
    passwordUpdateCalls: number;
    recoverCalls: number;
  };
}> {
  const state = {
    subscriptions: [
      {
        user_id: STUDENT_UUID,
        email: 'student@coursology-test.example',
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        starts_at: '2026-01-01T00:00:00.000Z',
        expires_at: null,
        subscription_source: 'signup_default',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        user_id: PRO_STUDENT_UUID,
        email: 'legacy-pro@coursology-test.example',
        plan_name: 'USMLE Step 1 Pro',
        status: 'active',
        allowed_qbanks: [],
        starts_at: '2026-01-01T00:00:00.000Z',
        expires_at: FUTURE_ISO,
        subscription_source: 'legacy',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    transactions: [] as Array<Record<string, unknown>>,
    webhookEvents: [] as Array<Record<string, unknown>>,
    catalog: [] as Array<Record<string, unknown>>,
    versions: [] as Array<Record<string, unknown>>,
    passwordUpdateCalls: 0,
    recoverCalls: 0,
  };

  const parseEqFilters = (urlObj: URL): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    for (const [k, v] of urlObj.searchParams.entries()) {
      if (v.startsWith('eq.')) out.push([k, v.slice(3)]);
    }
    return out;
  };

  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsedBody = (() => {
        try {
          return rawBody ? JSON.parse(rawBody) : null;
        } catch {
          return null;
        }
      })();

      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const reqPath = urlObj.pathname;
      const accept = String(req.headers.accept || '');
      const wantsObject = accept.includes('application/vnd.pgrst.object+json');

      const sendJson = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };

      if (reqPath === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const user = USERS_BY_TOKEN[token];
        if (!user) return sendJson(401, { message: 'Invalid JWT' });
        if (req.method === 'PUT') {
          state.passwordUpdateCalls += 1;
          return sendJson(200, { user });
        }
        return sendJson(200, user);
      }

      if (reqPath === '/auth/v1/recover') {
        state.recoverCalls += 1;
        return sendJson(200, {});
      }

      if (reqPath === '/auth/v1/admin/users') {
        return sendJson(200, {
          users: Object.values(USERS_BY_TOKEN),
          aud: 'authenticated',
        });
      }

      const applyTableResponse = (rows: Array<Record<string, unknown>>) => {
        const filters = parseEqFilters(urlObj);
        const filtered = rows.filter((r) =>
          filters.every(([k, v]) => String(r[k] ?? '') === v)
        );
        if (wantsObject) {
          if (filtered.length === 0) {
            return sendJson(406, { code: 'PGRST116', message: '0 rows' });
          }
          return sendJson(200, filtered[0]);
        }
        return sendJson(200, filtered);
      };

      if (reqPath === '/rest/v1/user_subscriptions') {
        if (req.method === 'GET') {
          return applyTableResponse(state.subscriptions);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const idx = state.subscriptions.findIndex(
            (r) => r.user_id === item.user_id
          );
          if (idx >= 0) {
            state.subscriptions[idx] = { ...state.subscriptions[idx], ...item };
          } else {
            state.subscriptions.push(item);
          }
          return sendJson(200, wantsObject ? item : [item]);
        }
      }

      if (reqPath === '/rest/v1/subscription_audit_logs') {
        if (req.method === 'GET') {
          return applyTableResponse(state.auditLogs);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const row = {
            id: crypto.randomUUID(),
            created_at: new Date().toISOString(),
            ...item,
          };
          state.auditLogs.unshift(row);
          return sendJson(201, wantsObject ? row : [row]);
        }
      }

      if (reqPath === '/rest/v1/payment_transactions') {
        if (req.method === 'GET') {
          return applyTableResponse(state.transactions);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const row = { id: crypto.randomUUID(), ...item };
          state.transactions.push(row);
          return sendJson(201, wantsObject ? row : [row]);
        }
      }

      if (reqPath === '/rest/v1/payment_webhook_events') {
        if (req.method === 'GET') {
          return applyTableResponse(state.webhookEvents);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const dup = state.webhookEvents.find(
            (e) =>
              e.provider === item.provider && e.event_id === item.event_id
          );
          if (dup) {
            return sendJson(409, {
              code: '23505',
              message: 'duplicate key value violates unique constraint',
            });
          }
          const row = { id: crypto.randomUUID(), ...item };
          state.webhookEvents.push(row);
          return sendJson(201, wantsObject ? row : [row]);
        }
      }

      if (reqPath === '/rest/v1/qbank_catalog') {
        if (req.method === 'GET') {
          return applyTableResponse(state.catalog);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const idx = state.catalog.findIndex((r) => r.slug === item.slug);
          if (idx >= 0) {
            state.catalog[idx] = { ...state.catalog[idx], ...item };
          } else {
            state.catalog.push(item);
          }
          return sendJson(200, wantsObject ? item : [item]);
        }
        if (req.method === 'PATCH' && parsedBody) {
          const filters = parseEqFilters(urlObj);
          const matched: Array<Record<string, unknown>> = [];
          for (const row of state.catalog) {
            if (filters.every(([k, v]) => String(row[k] ?? '') === v)) {
              Object.assign(row, parsedBody);
              matched.push(row);
            }
          }
          return sendJson(200, wantsObject ? matched[0] || null : matched);
        }
      }

      if (reqPath === '/rest/v1/qbank_versions') {
        if (req.method === 'GET') {
          return applyTableResponse(state.versions);
        }
        if (req.method === 'POST' && parsedBody) {
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const row = { id: crypto.randomUUID(), ...item };
          const idx = state.versions.findIndex(
            (v) =>
              v.qbank_slug === row.qbank_slug && v.version === row.version
          );
          if (idx >= 0) {
            state.versions[idx] = row;
          } else {
            state.versions.unshift(row);
          }
          return sendJson(200, wantsObject ? row : [row]);
        }
      }

      if (reqPath === '/rest/v1/questions') {
        return sendJson(200, wantsObject ? {} : []);
      }

      if (reqPath.startsWith('/storage/v1/object/')) {
        return sendJson(200, { Key: reqPath });
      }

      return sendJson(200, []);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, state });
    });
  });
}

test('Subscription lifecycle states enforce pending, future starts_at, suspended, canceled, expired, and active trials', () => {
  const dummyUser = USERS_BY_TOKEN['token-student'];
  const cardRow = {
    slug: 'step1-cardiology',
    required_plan: 'basic',
    is_published: true,
  };

  for (const deniedCase of [
    { status: 'suspended', plan_name: 'Premium', expires_at: FUTURE_ISO },
    { status: 'pending', plan_name: 'Pro', expires_at: FUTURE_ISO },
    {
      status: 'active',
      plan_name: 'Pro',
      starts_at: FUTURE_ISO,
      expires_at: new Date(Date.now() + 60 * 86400 * 1000).toISOString(),
    },
    { status: 'expired', plan_name: 'Basic', expires_at: FUTURE_ISO },
    { status: 'canceled', plan_name: 'Basic', expires_at: FUTURE_ISO },
    { status: 'active', plan_name: 'Basic', expires_at: PAST_ISO },
  ]) {
    const sub = normalizeSubscriptionRecord(deniedCase);
    assert.equal(sub.isActive, false, `Expected denied for ${JSON.stringify(deniedCase)}`);
    const ent = buildUserEntitlement({
      user: dummyUser,
      isOwner: false,
      subscription: sub,
    });
    assert.equal(ent.evaluateQBankAccess('step1-cardiology', cardRow).allowed, false);
  }

  const trialSub = normalizeSubscriptionRecord({
    status: 'trial',
    plan_name: 'Basic',
    starts_at: PAST_ISO,
    expires_at: FUTURE_ISO,
    subscription_source: 'manual_owner',
  });
  assert.equal(trialSub.isActive, true);
  assert.equal(trialSub.status, 'trial');
  const trialEnt = buildUserEntitlement({
    user: dummyUser,
    isOwner: false,
    subscription: trialSub,
  });
  assert.equal(trialEnt.evaluateQBankAccess('step1-cardiology', cardRow).allowed, true);
});

test('SQLite validator rejects corrupted binaries and validates valid SQLite QBank files', async () => {
  const SQL = await initSqlJs({
    locateFile: () => path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
  });

  const corruptReport = await inspectAndValidateSqliteBuffer(
    SQL,
    Buffer.from('not-a-sqlite-file'),
    { slug: 'bad-bank' }
  );
  assert.equal(corruptReport.valid, false);
  assert.ok(corruptReport.errors.length > 0);

  const validBytes = await fs.readFile(
    path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite')
  );
  const validReport = await inspectAndValidateSqliteBuffer(SQL, validBytes);
  assert.equal(validReport.valid, true);
  assert.equal(validReport.integrityCheck, 'ok');
  assert.ok(validReport.meta.questionCount > 0);
  assert.ok(validReport.previewQuestions.length > 0);
  assert.match(validReport.sha256, /^[a-f0-9]{64}$/);
});

test('HMAC webhook verification and idempotency prevent spoofing and duplicate activation', async () => {
  const payload = JSON.stringify({ eventId: 'evt_1', plan: 'Pro' });
  const secret = 'super-secret-signing-key';
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyHmacSha256Signature(payload, sig, secret), true);
  assert.equal(verifyHmacSha256Signature(payload, `sha256=${sig}`, secret), true);
  assert.equal(verifyHmacSha256Signature(payload, '0'.repeat(sig.length), secret), false);
  assert.equal(verifyHmacSha256Signature(payload, sig, ''), false);

  const mock = await startStatefulMockSupabaseServer();
  const { createClient } = await import('@supabase/supabase-js');
  const svc = createClient(mock.baseUrl, MOCK_SERVICE_ROLE_JWT, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const first = await applyVerifiedPaymentWebhookEvent(svc, 'test-gateway', {
      eventId: 'evt_unique_100',
      eventType: 'checkout.completed',
      userId: STUDENT_UUID,
      planName: 'USMLE Step 1 Pro',
      expiresAt: FUTURE_ISO,
      amountCents: 4900,
      currency: 'usd',
    });
    assert.equal(first.applied, true);
    assert.equal(first.duplicate, false);

    const replay = await applyVerifiedPaymentWebhookEvent(svc, 'test-gateway', {
      eventId: 'evt_unique_100',
      eventType: 'checkout.completed',
      userId: STUDENT_UUID,
      planName: 'USMLE Step 1 Pro',
      expiresAt: FUTURE_ISO,
    });
    assert.equal(replay.applied, false);
    assert.equal(replay.duplicate, true);
    assert.equal(mock.state.transactions.length, 1);
    assert.equal(mock.state.auditLogs.length, 1);
  } finally {
    await new Promise<void>((resolve) => mock.server.close(() => resolve()));
  }
});

test('Per-user progress scope isolation and timestamped merge resolution preserve newer progress cleanly', () => {
  assert.equal(getUserStorageScope(null), 'guest');
  assert.equal(getUserStorageScope(''), 'guest');
  assert.equal(getUserStorageScope('user-1'), 'user:user-1');
  assert.notEqual(getUserStorageScope('user-1'), getUserStorageScope('user-2'));

  const merged = mergeProgressRecords(
    {
      q1: {
        selectedOptionId: 'A',
        isSubmitted: true,
        isMarked: false,
        note: 'local newer note',
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
      q2: {
        selectedOptionId: 'B',
        isSubmitted: false,
        isMarked: false,
        note: 'local older note',
        updatedAt: '2026-12-11T08:00:00.000Z',
      },
    },
    {
      q1: {
        selectedOptionId: 'C',
        isSubmitted: false,
        isMarked: true,
        note: 'remote older note',
        updatedAt: '2026-12-11T09:00:00.000Z',
      },
      q2: {
        selectedOptionId: 'D',
        isSubmitted: true,
        isMarked: true,
        note: 'remote newer note',
        updatedAt: '2026-12-11T11:00:00.000Z',
      },
    }
  );

  assert.equal(merged.q1.selectedOptionId, 'A');
  assert.equal(merged.q1.note, 'local newer note');
  assert.equal(merged.q2.selectedOptionId, 'D');
  assert.equal(merged.q2.note, 'remote newer note');

  const localSession: TestSession = {
    id: 'sess-1',
    title: 'Block 1',
    createdAt: '2026-12-11T08:00:00.000Z',
    updatedAt: '2026-12-11T08:00:00.000Z',
    mode: 'timed',
    step: 'Step 1',
    questions: [],
    currentQuestionIndex: 0,
    answers: {},
    submittedAnswers: {},
    marked: {},
    struckOptions: {},
    notes: {},
    highlights: {},
    timeRemaining: 100,
    totalTimeSpent: 20,
    isFinished: false,
  };
  const mergedSessions = mergeSessionSummaries(
    [localSession],
    [
      {
        id: 'sess-1',
        isFinished: true,
        score: { correct: 9, total: 10, percentage: 90 },
        totalTimeSpent: 120,
        updatedAt: '2026-12-11T09:00:00.000Z',
      },
    ]
  );
  assert.equal(mergedSessions[0].isFinished, true);
  assert.equal(mergedSessions[0].score?.percentage, 90);
});

test('Phase 2 Express API endpoints: static blocking, CORS, security headers, password reset, payments, owner sub admin & versioning', async () => {
  const mock = await startStatefulMockSupabaseServer();

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = mock.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';
  process.env.ALLOWED_ORIGINS = 'https://trusted.coursology.example';
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.PAYMENT_WEBHOOK_SECRET;

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const apiPort = (apiServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  const validSqliteBytes = await fs.readFile(
    path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite')
  );
  const validSqliteB64 = validSqliteBytes.toString('base64');

  try {
    // 1. Security headers + Static SQLite block + mock download route
    const staticBlock = await fetch(`${baseUrl}/uworld-sample.sqlite`);
    assert.equal(staticBlock.status, 403);
    assert.equal(staticBlock.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(
      staticBlock.headers.get('referrer-policy'),
      'strict-origin-when-cross-origin'
    );
    assert.equal(staticBlock.headers.get('x-frame-options'), null);

    const staticQBankOutputBlock = await fetch(
      `${baseUrl}/qbank-output/step1-cardiology.sqlite`
    );
    assert.equal(staticQBankOutputBlock.status, 403);

    const mockDownloadResp = await fetch(`${baseUrl}/api/mock-qbank/download`);
    assert.equal(mockDownloadResp.status, 200);
    const mockDownloadBuf = Buffer.from(await mockDownloadResp.arrayBuffer());
    assert.equal(mockDownloadBuf.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // 2. Strict CORS policy
    const untrustedCorsResp = await fetch(`${baseUrl}/api/payments/config`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(untrustedCorsResp.status, 403);

    const trustedCorsResp = await fetch(`${baseUrl}/api/payments/config`, {
      headers: { Origin: 'https://trusted.coursology.example' },
    });
    assert.equal(trustedCorsResp.status, 200);
    assert.equal(
      trustedCorsResp.headers.get('access-control-allow-origin'),
      'https://trusted.coursology.example'
    );

    // 3. Payments fail closed when unconfigured
    const payCfg = (await trustedCorsResp.json()) as {
      configured: boolean;
      plans: Array<{ tier: string; billingAvailable: boolean }>;
    };
    assert.equal(payCfg.configured, false);
    assert.ok(payCfg.plans.some((p) => p.tier === 'basic' && !p.billingAvailable));

    const checkoutResp = await fetch(`${baseUrl}/api/payments/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ planTier: 'basic' }),
    });
    assert.equal(checkoutResp.status, 503);

    const webhookResp = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: 'spoof' }),
    });
    assert.equal(webhookResp.status, 503);

    // 4. Forgot-password & update-password endpoints
    const forgotResp = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email: 'student@coursology-test.example' }),
    });
    assert.equal(forgotResp.status, 200);
    assert.equal(mock.state.recoverCalls, 1);

    const unauthUpdatePw = await fetch(`${baseUrl}/api/auth/update-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ newPassword: 'NewStrongPassword123!' }),
    });
    assert.equal(unauthUpdatePw.status, 401);

    const weakUpdatePw = await fetch(`${baseUrl}/api/auth/update-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ newPassword: 'short' }),
    });
    assert.equal(weakUpdatePw.status, 400);

    const validUpdatePw = await fetch(`${baseUrl}/api/auth/update-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-student',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ newPassword: 'NewStrongPassword123!' }),
    });
    assert.equal(validUpdatePw.status, 200);
    assert.equal(mock.state.passwordUpdateCalls, 1);

    // 5. Owner Subscription Management routes (403 for student, 200 + audit log for owner)
    const studentAdminList = await fetch(`${baseUrl}/api/admin/subscriptions`, {
      headers: { Authorization: 'Bearer token-student' },
    });
    assert.equal(studentAdminList.status, 403);

    const ownerAdminList = await fetch(`${baseUrl}/api/admin/subscriptions?q=legacy-pro`, {
      headers: { Authorization: 'Bearer token-owner' },
    });
    assert.equal(ownerAdminList.status, 200);
    const listData = (await ownerAdminList.json()) as {
      users: Array<{ userId: string; planTier: string; email: string }>;
    };
    assert.equal(listData.users.length, 1);
    // Legacy Pro subscriber remains untouched on USMLE Step 1 Pro
    assert.equal(listData.users[0].planTier, 'pro');

    const patchSubResp = await fetch(
      `${baseUrl}/api/admin/subscriptions/${STUDENT_UUID}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-owner',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          action: 'grant_plan',
          planName: 'Basic',
          status: 'active',
          expiresAt: FUTURE_ISO,
          reason: 'Phase 2 automated test grant',
        }),
      }
    );
    assert.equal(patchSubResp.status, 200);
    assert.equal(mock.state.auditLogs.length, 1);

    const historyResp = await fetch(
      `${baseUrl}/api/admin/subscriptions/${STUDENT_UUID}/history`,
      { headers: { Authorization: 'Bearer token-owner' } }
    );
    assert.equal(historyResp.status, 200);
    const historyData = (await historyResp.json()) as {
      auditLogs: Array<{ action: string; reason: string }>;
    };
    assert.equal(historyData.auditLogs.length, 1);
    assert.equal(historyData.auditLogs[0].action, 'grant_plan');

    // 6. SQLite inspection, validation failure rejection, non-destructive versioning & rollback
    const inspectBadResp = await fetch(`${baseUrl}/api/qbanks/inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        sqliteBase64: Buffer.from('corrupt-bytes').toString('base64'),
      }),
    });
    assert.equal(inspectBadResp.status, 200);
    const badInspect = (await inspectBadResp.json()) as { valid: boolean };
    assert.equal(badInspect.valid, false);

    const publishBadResp = await fetch(`${baseUrl}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'bad-qbank',
        sqliteBase64: Buffer.from('corrupt-bytes').toString('base64'),
      }),
    });
    assert.equal(publishBadResp.status, 400);

    const inspectGoodResp = await fetch(`${baseUrl}/api/qbanks/inspect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ sqliteBase64: validSqliteB64 }),
    });
    assert.equal(inspectGoodResp.status, 200);
    const goodInspect = (await inspectGoodResp.json()) as {
      valid: boolean;
      meta: { questionCount: number };
      previewQuestions: Array<{ id: string }>;
    };
    assert.equal(goodInspect.valid, true);
    assert.ok(goodInspect.meta.questionCount > 0);
    assert.ok(goodInspect.previewQuestions.length > 0);

    // Publish v1.0.0
    const pubV1 = await fetch(`${baseUrl}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'step1-cardiology',
        version: '1.0.0',
        requiredPlan: 'basic',
        sqliteBase64: validSqliteB64,
      }),
    });
    assert.equal(pubV1.status, 200);

    // Modify existing stored version hash to simulate conflict when overwriting without flag
    mock.state.versions[0].sha256 = '0'.repeat(64);
    const conflictPub = await fetch(`${baseUrl}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'step1-cardiology',
        version: '1.0.0',
        requiredPlan: 'basic',
        sqliteBase64: validSqliteB64,
      }),
    });
    assert.equal(conflictPub.status, 409);

    // Publish v1.1.0 non-destructively
    const pubV2 = await fetch(`${baseUrl}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        slug: 'step1-cardiology',
        version: '1.1.0',
        requiredPlan: 'basic',
        sqliteBase64: validSqliteB64,
      }),
    });
    assert.equal(pubV2.status, 200);

    const versionsResp = await fetch(
      `${baseUrl}/api/qbanks/step1-cardiology/versions`,
      { headers: { Authorization: 'Bearer token-owner' } }
    );
    assert.equal(versionsResp.status, 200);
    const versionsJson = (await versionsResp.json()) as {
      versions: Array<{ version: string }>;
      catalog: { version: string };
    };
    assert.equal(versionsJson.versions.length, 2);
    assert.equal(versionsJson.catalog.version, '1.1.0');

    // Roll back to v1.0.0
    const rollbackResp = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/config`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ activateVersion: '1.0.0' }),
    });
    assert.equal(rollbackResp.status, 200);
    const rollbackJson = (await rollbackResp.json()) as {
      catalog: { version: string; active_version: string };
    };
    assert.equal(rollbackJson.catalog.version, '1.0.0');
    assert.equal(rollbackJson.catalog.active_version, '1.0.0');
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mock.server.close(() => resolve()));
  }
});

test('Phase 2 SQL migration & schema.sql remain non-destructive, idempotent, and enforce RLS privileges', async () => {
  const migrationSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/migrations/20261212_phase2_platform.sql'),
    'utf8'
  );
  const schemaSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf8'
  );

  for (const table of [
    'subscription_audit_logs',
    'payment_transactions',
    'payment_webhook_events',
    'qbank_versions',
  ]) {
    assert.ok(migrationSql.includes(`create table if not exists public.${table}`));
    assert.ok(schemaSql.includes(`create table if not exists public.${table}`));
    assert.ok(
      migrationSql.includes(
        `revoke all privileges on table public.${table} from public, anon, authenticated;`
      )
    );
    assert.ok(
      migrationSql.includes(`alter table public.${table} enable row level security;`)
    );
  }

  // Must never bulk-downgrade existing Pro users
  assert.equal(/\bupdate\s+public\.user_subscriptions\b/i.test(migrationSql), false);
  // Preserves Free signup trigger
  assert.ok(
    migrationSql.includes("values (new.id, new.email, 'Free', 'active', '{}'::text[], null)")
  );
});
