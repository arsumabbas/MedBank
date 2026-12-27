/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import initSqlJs from 'sql.js';
import type { User } from '@supabase/supabase-js';
import {
  buildUserEntitlement,
  normalizePlanTier,
  normalizeSubscriptionRecord,
} from '../server/entitlements.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_ID = '11111111-2222-4333-8444-555555555555';

const FUTURE_ISO = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST_ISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

function makeUser(id: string, email: string, userMetadata: Record<string, unknown> = {}): User {
  return {
    id,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: userMetadata,
  };
}

const TOKEN_USERS: Record<string, User> = {
  'tok-owner': makeUser(OWNER_ID, OWNER_EMAIL),
  'tok-free': makeUser('22222222-2222-4222-8222-222222222221', 'free@example.com'),
  'tok-missing': makeUser('22222222-2222-4222-8222-222222222222', 'missing@example.com'),
  'tok-dberror': makeUser('22222222-2222-4222-8222-222222222223', 'dberror@example.com'),
  'tok-basic-active': makeUser('22222222-2222-4222-8222-222222222224', 'basic@example.com'),
  'tok-basic-expired': makeUser('22222222-2222-4222-8222-222222222225', 'basic-exp@example.com'),
  'tok-pro-active': makeUser('22222222-2222-4222-8222-222222222226', 'pro@example.com'),
  'tok-pro-expired': makeUser('22222222-2222-4222-8222-222222222227', 'pro-exp@example.com'),
  'tok-canceled': makeUser('22222222-2222-4222-8222-222222222228', 'canceled@example.com'),
  'tok-invalid-status': makeUser('22222222-2222-4222-8222-222222222229', 'badstat@example.com'),
  'tok-forged-free': makeUser('22222222-2222-4222-8222-222222222230', 'forged@example.com', {
    planName: 'USMLE Step 1 Pro',
    status: 'active',
    expiresAt: FUTURE_ISO,
    allowedQbanks: ['step1-cardiology', 'uworld-sample'],
    role: 'owner',
    isOwner: true,
  }),
};

const SUBSCRIPTIONS_BY_USER: Record<
  string,
  Record<string, unknown> | 'MISSING' | 'DB_ERROR'
> = {
  [OWNER_ID]: {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: [],
    expires_at: null,
  },
  '22222222-2222-4222-8222-222222222221': {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: ['step1-cardiology'], // Leftover/attempted slug must NOT grant Free access
    expires_at: null,
  },
  '22222222-2222-4222-8222-222222222222': 'MISSING',
  '22222222-2222-4222-8222-222222222223': 'DB_ERROR',
  '22222222-2222-4222-8222-222222222224': {
    plan_name: 'Basic',
    status: 'active',
    allowed_qbanks: [],
    expires_at: FUTURE_ISO,
  },
  '22222222-2222-4222-8222-222222222225': {
    plan_name: 'Basic',
    status: 'active',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: PAST_ISO,
  },
  '22222222-2222-4222-8222-222222222226': {
    plan_name: 'USMLE Step 1 Pro',
    status: 'active',
    allowed_qbanks: [],
    expires_at: FUTURE_ISO,
  },
  '22222222-2222-4222-8222-222222222227': {
    plan_name: 'USMLE Step 1 Pro',
    status: 'expired',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: FUTURE_ISO,
  },
  '22222222-2222-4222-8222-222222222228': {
    plan_name: 'USMLE Step 1 Pro',
    status: 'canceled',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: FUTURE_ISO,
  },
  '22222222-2222-4222-8222-222222222229': {
    plan_name: 'USMLE Step 1 Pro',
    status: 'paused_hacked',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: FUTURE_ISO,
  },
  '22222222-2222-4222-8222-222222222230': {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: [],
    expires_at: null,
  },
};

const CATALOG_ROWS: Record<string, Record<string, unknown>> = {
  'step1-cardiology': {
    slug: 'step1-cardiology',
    name: 'USMLE Step 1 Cardiology QBank',
    step: 'Step 1',
    description: 'Cardiology QBank',
    version: '1.0.0',
    question_count: 5,
    storage_path: 'step1-cardiology.sqlite',
    size_bytes: 53248,
    required_plan: 'basic',
    is_published: true,
    updated_at: '2026-12-06T00:00:00Z',
  },
  'uworld-sample': {
    slug: 'uworld-sample',
    name: 'UWorld Sample QBank (Step 1)',
    step: 'Step 1',
    description: 'Sample QBank',
    version: '1.0.0',
    question_count: 32,
    storage_path: 'uworld-sample.sqlite',
    size_bytes: 100000,
    required_plan: null, // Unverified classification -> must NOT default to free
    is_published: true,
    updated_at: '2026-12-06T00:00:00Z',
  },
  'uworld-sample-poisoned-free': {
    slug: 'uworld-sample',
    name: 'UWorld Sample QBank',
    step: 'Step 1',
    required_plan: 'free',
    is_published: true,
  },
  'unpublished-cardio': {
    slug: 'unpublished-cardio',
    name: 'Draft QBank',
    step: 'Step 1',
    required_plan: 'basic',
    is_published: false,
    storage_path: 'unpublished-cardio.sqlite',
    updated_at: '2026-12-06T00:00:00Z',
  },
};

async function startMockSupabase(cardioBytes: Buffer): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (url.pathname === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const user = TOKEN_USERS[token];
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Invalid token' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(user));
        return;
      }

      if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}') as { email?: string };
          const newUserId = '33333333-3333-4333-8333-333333333333';
          const newUser = makeUser(newUserId, parsed.email || 'new@example.com');
          TOKEN_USERS['tok-new-signup'] = newUser;
          // Simulate updated Phase 1B Postgres trigger inserting Free tier
          SUBSCRIPTIONS_BY_USER[newUserId] = {
            plan_name: 'Free',
            status: 'active',
            allowed_qbanks: [],
            expires_at: null,
          };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: 'tok-new-signup',
              refresh_token: 'ref-new-signup',
              expires_in: 3600,
              user: newUser,
            })
          );
        });
        return;
      }

      if (url.pathname === '/rest/v1/user_subscriptions') {
        const userFilter = url.searchParams.get('user_id') || '';
        const userId = userFilter.startsWith('eq.') ? userFilter.slice(3) : '';
        const entry = SUBSCRIPTIONS_BY_USER[userId] ?? 'MISSING';
        if (entry === 'DB_ERROR') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Simulated database failure', code: '50000' }));
          return;
        }
        if (entry === 'MISSING') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(null));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(entry));
        return;
      }

      if (url.pathname === '/rest/v1/qbank_catalog') {
        const slugFilter = url.searchParams.get('slug') || '';
        if (slugFilter.startsWith('eq.')) {
          const slug = slugFilter.slice(3);
          const row = CATALOG_ROWS[slug] || null;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(row));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            CATALOG_ROWS['step1-cardiology'],
            CATALOG_ROWS['uworld-sample'],
            CATALOG_ROWS['unpublished-cardio'],
          ])
        );
        return;
      }

      if (url.pathname.startsWith('/storage/v1/object/list/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (url.pathname === '/storage/v1/object/qbanks/step1-cardiology.sqlite') {
        res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3' });
        res.end(cardioBytes);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not found' }));
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Fail-closed subscription normalization covers missing, DB error, expired, canceled, invalid status/plan/expiry, and uworld-sample rules', () => {
  assert.equal(normalizePlanTier('Free'), 'free');
  assert.equal(normalizePlanTier('Basic'), 'basic');
  assert.equal(normalizePlanTier('USMLE Step 1 Pro'), 'pro');
  assert.equal(normalizePlanTier('Premium'), 'premium');
  assert.equal(normalizePlanTier('hacked-unlimited'), 'invalid');

  // Missing row -> Free, no paid access
  const missing = normalizeSubscriptionRecord(null);
  assert.equal(missing.isActive, false);
  assert.equal(missing.planTier, 'free');
  assert.deepEqual(missing.allowedQbanks, []);

  // DB failure -> unavailable, no paid access
  const dbFail = normalizeSubscriptionRecord(
    { plan_name: 'USMLE Step 1 Pro', status: 'active', expires_at: FUTURE_ISO },
    { lookupFailed: true }
  );
  assert.equal(dbFail.isActive, false);
  assert.equal(dbFail.lookupError, true);
  assert.deepEqual(dbFail.allowedQbanks, []);

  // Expired Pro -> denied
  const expiredPro = normalizeSubscriptionRecord({
    plan_name: 'USMLE Step 1 Pro',
    status: 'active',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: PAST_ISO,
  });
  assert.equal(expiredPro.isActive, false);
  assert.equal(expiredPro.status, 'expired');
  assert.deepEqual(expiredPro.allowedQbanks, []);

  // Canceled -> denied
  const canceled = normalizeSubscriptionRecord({
    plan_name: 'USMLE Step 1 Pro',
    status: 'canceled',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: FUTURE_ISO,
  });
  assert.equal(canceled.isActive, false);

  // Invalid status / plan / expiry / malformed allowed_qbanks -> denied
  assert.equal(
    normalizeSubscriptionRecord({
      plan_name: 'USMLE Step 1 Pro',
      status: 'bogus',
      expires_at: FUTURE_ISO,
    }).isActive,
    false
  );
  assert.equal(
    normalizeSubscriptionRecord({
      plan_name: 'Nonexistent Plan',
      status: 'active',
      expires_at: FUTURE_ISO,
    }).isActive,
    false
  );
  assert.equal(
    normalizeSubscriptionRecord({
      plan_name: 'Basic',
      status: 'active',
      expires_at: 'not-a-date',
    }).isActive,
    false
  );
  assert.equal(
    normalizeSubscriptionRecord({
      plan_name: 'Basic',
      status: 'active',
      expires_at: null,
    }).isActive,
    false
  );
  assert.equal(
    normalizeSubscriptionRecord({
      plan_name: 'Basic',
      status: 'active',
      allowed_qbanks: 'not-an-array',
      expires_at: FUTURE_ISO,
    }).isActive,
    false
  );

  // uworld-sample is NEVER treated as free even if catalog row were poisoned with required_plan='free'
  const proEntitlement = buildUserEntitlement({
    user: TOKEN_USERS['tok-pro-active'],
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'USMLE Step 1 Pro',
      status: 'active',
      allowed_qbanks: [],
      expires_at: FUTURE_ISO,
    }),
  });
  assert.equal(
    proEntitlement.canAccessQbank('uworld-sample', CATALOG_ROWS['uworld-sample-poisoned-free']),
    false
  );
  assert.equal(
    proEntitlement.canAccessQbank('uworld-sample', CATALOG_ROWS['uworld-sample']),
    false
  );
  assert.equal(
    proEntitlement.canAccessQbank('step1-cardiology', CATALOG_ROWS['step1-cardiology']),
    true
  );
});

test('step1-cardiology always requires Basic or higher regardless of catalog required_plan override', () => {
  const basicActive = buildUserEntitlement({
    user: TOKEN_USERS['tok-basic-active'],
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'Basic',
      status: 'active',
      allowed_qbanks: [],
      expires_at: FUTURE_ISO,
    }),
  });

  const freeUser = buildUserEntitlement({
    user: TOKEN_USERS['tok-free'],
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'Free',
      status: 'active',
      allowed_qbanks: ['step1-cardiology'],
      expires_at: null,
    }),
  });

  const expiredBasic = buildUserEntitlement({
    user: TOKEN_USERS['tok-basic-expired'],
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'Basic',
      status: 'active',
      allowed_qbanks: ['step1-cardiology'],
      expires_at: PAST_ISO,
    }),
  });

  for (const planOverride of ['basic', 'pro', 'premium'] as const) {
    const catalogRow = {
      ...CATALOG_ROWS['step1-cardiology'],
      required_plan: planOverride,
    };

    const basicDecision = basicActive.evaluateQBankAccess('step1-cardiology', catalogRow);
    assert.equal(
      basicDecision.allowed,
      true,
      `Active Basic must access step1-cardiology when catalog required_plan=${planOverride}`
    );
    assert.equal(basicDecision.requiredPlan, 'basic');

    assert.equal(
      freeUser.canAccessQbank('step1-cardiology', catalogRow),
      false,
      `Free user must be denied step1-cardiology when catalog required_plan=${planOverride}`
    );
    assert.equal(
      expiredBasic.canAccessQbank('step1-cardiology', catalogRow),
      false,
      `Expired Basic user must be denied step1-cardiology when catalog required_plan=${planOverride}`
    );
  }
});

const MOCK_SERVICE_ROLE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
  'mock-sig',
].join('.');

test('Express signup, catalog, and download endpoints enforce Phase 1B subscription rules end-to-end', async () => {
  const cardioPath = path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite');
  const cardioBytes = await fs.readFile(cardioPath);
  const mockSupabase = await startMockSupabase(cardioBytes);

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = mockSupabase.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const port = (apiServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. New signup does not receive automatic Pro access
    const signupResp = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        email: 'newstudent@example.com',
        password: 'password123',
        name: 'New Student',
      }),
    });
    assert.equal(signupResp.status, 200);
    const signupData = (await signupResp.json()) as {
      user: {
        isOwner: boolean;
        expiresAt: string | null;
        subscription: {
          planName: string;
          planTier: string;
          isActive: boolean;
          allowedQbanks: string[];
        };
      };
    };
    assert.equal(signupData.user.isOwner, false);
    assert.equal(signupData.user.subscription.planTier, 'free');
    assert.equal(signupData.user.subscription.isActive, false);
    assert.deepEqual(signupData.user.subscription.allowedQbanks, []);
    assert.equal(signupData.user.expiresAt, null);

    // 14. Unauthenticated download -> HTTP 401
    const unauthDl = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/download`);
    assert.equal(unauthDl.status, 401);

    // 10, 2, 3, 4, 5, 11, 15. Unauthorized users on step1-cardiology -> HTTP 403
    for (const tok of [
      'tok-free',
      'tok-missing',
      'tok-dberror',
      'tok-basic-expired',
      'tok-pro-expired',
      'tok-canceled',
      'tok-invalid-status',
    ]) {
      const resp = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/download`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.equal(
        resp.status,
        403,
        `Expected HTTP 403 for ${tok} downloading step1-cardiology, got ${resp.status}`
      );
    }

    // 18. Client-forged plan, status, expiry, or allowedQbanks do NOT grant access
    const forgedResp = await fetch(
      `${baseUrl}/api/qbanks/step1-cardiology/download?planName=USMLE+Step+1+Pro&status=active&expiresAt=${encodeURIComponent(FUTURE_ISO)}&allowedQbanks=step1-cardiology`,
      {
        headers: {
          Authorization: 'Bearer tok-forged-free',
          'X-Plan-Name': 'USMLE Step 1 Pro',
          'X-Is-Owner': 'true',
        },
      }
    );
    assert.equal(forgedResp.status, 403);

    // 17. uworld-sample is NOT classified as free (denied for Free, Basic, Pro)
    for (const tok of ['tok-free', 'tok-basic-active', 'tok-pro-active']) {
      const resp = await fetch(`${baseUrl}/api/qbanks/uworld-sample/download`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.equal(
        resp.status,
        403,
        `Expected HTTP 403 for ${tok} on uworld-sample, got ${resp.status}`
      );
    }

    // Unpublished QBank denied for regular paid user, allowed for verified owner
    const unpubRegular = await fetch(`${baseUrl}/api/qbanks/unpublished-cardio/download`, {
      headers: { Authorization: 'Bearer tok-pro-active' },
    });
    assert.equal(unpubRegular.status, 403);

    // Unknown QBank denied (404) without touching Storage
    const unknownDl = await fetch(`${baseUrl}/api/qbanks/nonexistent-bank/download`, {
      headers: { Authorization: 'Bearer tok-pro-active' },
    });
    assert.equal(unknownDl.status, 404);

    // 9, 12, 13, 16. Active Basic, Active Pro, and Verified Owner can download valid SQLite step1-cardiology
    const SQL = await initSqlJs({
      locateFile: () =>
        path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    });

    for (const tok of ['tok-basic-active', 'tok-pro-active', 'tok-owner']) {
      const resp = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/download`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.equal(
        resp.status,
        200,
        `Expected HTTP 200 for ${tok} downloading step1-cardiology, got ${resp.status}`
      );
      const buf = new Uint8Array(await resp.arrayBuffer());
      assert.equal(
        Buffer.from(buf.subarray(0, 16)).toString('utf8'),
        'SQLite format 3\0'
      );
      const db = new SQL.Database(buf);
      try {
        const meta = db.exec('SELECT slug FROM qbank_meta LIMIT 1');
        assert.equal(String(meta[0].values[0][0]), 'step1-cardiology');
        const qCount = db.exec('SELECT COUNT(*) FROM questions');
        assert.equal(Number(qCount[0].values[0][0]), 5);
      } finally {
        db.close();
      }
    }

    // GET /api/qbanks hides unpublished banks from regular users and annotates entitlement accurately
    const listRegularResp = await fetch(`${baseUrl}/api/qbanks`, {
      headers: { Authorization: 'Bearer tok-basic-active' },
    });
    assert.equal(listRegularResp.status, 200);
    const listRegularData = (await listRegularResp.json()) as {
      qbanks: Array<{ slug: string; isEntitled?: boolean; requiredPlan?: string | null }>;
    };
    const slugs = listRegularData.qbanks.map((q) => q.slug);
    assert.equal(slugs.includes('unpublished-cardio'), false);
    const cardioEntry = listRegularData.qbanks.find((q) => q.slug === 'step1-cardiology');
    assert.equal(cardioEntry?.isEntitled, true);
    assert.equal(cardioEntry?.requiredPlan, 'basic');
    const uworldEntry = listRegularData.qbanks.find((q) => q.slug === 'uworld-sample');
    assert.equal(uworldEntry?.isEntitled, false);
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockSupabase.server.close(() => resolve()));
  }
});

test('Subscription security SQL and Phase 1B boundaries are properly enforced', async () => {
  const schemaSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf8'
  );
  const migrationSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/migrations/20261206_phase1b_subscriptions.sql'),
    'utf8'
  );

  // 6 & 7. Authenticated users cannot insert/update/delete subscriptions directly; trigger defaults to Free
  for (const sql of [schemaSql, migrationSql]) {
    assert.equal(sql.includes("values (new.id, new.email, 'Free', 'active', '{}'::text[], null)"), true);
    assert.equal(sql.includes("USMLE Step 1 Pro', 'active', now() + interval '365 days'"), false);
    assert.equal(
      sql.includes('revoke insert, update, delete on table public.user_subscriptions from anon, authenticated;'),
      true
    );
    assert.equal(
      sql.includes('create policy "Users can initialize own subscription"'),
      false
    );
  }

  // Phase 1B boundary: Storage RLS and catalog/questions RLS policies untouched in migration
  assert.equal(migrationSql.includes('storage.objects'), false);
  assert.equal(migrationSql.includes('on public.qbank_catalog'), false);
  assert.equal(migrationSql.includes('on public.questions'), false);

  // 19. Existing local import & activation workflow files remain intact
  const localVaultSrc = await fs.readFile(
    path.resolve(process.cwd(), 'src/lib/localVault.ts'),
    'utf8'
  );
  const vaultViewSrc = await fs.readFile(
    path.resolve(process.cwd(), 'src/components/QBankVaultView.tsx'),
    'utf8'
  );
  assert.equal(localVaultSrc.includes('saveLocalQBank'), true);
  assert.equal(localVaultSrc.includes('loadLocalQBankBytes'), true);
  assert.equal(vaultViewSrc.includes('handleImportSqliteFile'), true);
  assert.equal(vaultViewSrc.includes('handleActivateLocal'), true);
});
