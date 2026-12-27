/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import {
  buildDisplayCatalogWithEditions,
  mergeCatalogAndLocalQBanks,
  normalizeStepTrack,
} from '../src/lib/qbankCatalog.ts';

const OWNER_EMAIL = 'owner@coursology-catalog.example';
const OWNER_ID = 'aaaa1111-2222-4333-8444-555555555555';
const FUTURE_ISO = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

function makeUser(id: string, email: string): User {
  return {
    id,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: {},
  };
}

const TOKEN_USERS: Record<string, User> = {
  'tok-owner': makeUser(OWNER_ID, OWNER_EMAIL),
  'tok-free': makeUser('bbbb1111-2222-4333-8444-555555555551', 'free-cat@example.com'),
  'tok-basic': makeUser('bbbb1111-2222-4333-8444-555555555552', 'basic-cat@example.com'),
};

const SUBSCRIPTIONS: Record<string, Record<string, unknown>> = {
  [OWNER_ID]: { plan_name: 'Free', status: 'active', allowed_qbanks: [], expires_at: null },
  'bbbb1111-2222-4333-8444-555555555551': {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: [],
    expires_at: null,
  },
  'bbbb1111-2222-4333-8444-555555555552': {
    plan_name: 'Basic',
    status: 'active',
    allowed_qbanks: [],
    expires_at: FUTURE_ISO,
  },
};

const CATALOG_ROWS = [
  {
    slug: 'free-intro-bank',
    name: 'Free Intro Step 1 Bank',
    step: 'Step 1',
    description: 'Open sample vignettes',
    version: '1.0.0',
    question_count: 15,
    storage_path: 'free-intro-bank.sqlite',
    size_bytes: 32768,
    required_plan: 'free',
    is_published: true,
    updated_at: '2026-12-10T00:00:00Z',
  },
  {
    slug: 'step1-cardiology',
    name: 'USMLE Step 1 Cardiology QBank',
    step: 'Step 1',
    description: 'High-yield Cardiology deck',
    version: '1.2.0',
    question_count: 250,
    storage_path: 'step1-cardiology.sqlite',
    size_bytes: 53248,
    required_plan: 'basic',
    is_published: true,
    updated_at: '2026-12-11T00:00:00Z',
  },
  {
    slug: 'step2-surgery',
    name: 'USMLE Step 2 CK Surgery QBank',
    step: 'Step 2 CK',
    description: 'Clinical surgery clerkship bank',
    version: '1.0.0',
    question_count: 420,
    storage_path: 'step2-surgery.sqlite',
    size_bytes: 98304,
    required_plan: 'premium',
    is_published: true,
    updated_at: '2026-12-12T00:00:00Z',
  },
  {
    slug: 'uworld-sample',
    name: 'UWorld Sample QBank (Step 1)',
    step: 'Step 1',
    description: 'Restricted sample QBank',
    version: '1.0.0',
    question_count: 32,
    storage_path: 'uworld-sample.sqlite',
    size_bytes: 100000,
    required_plan: null,
    is_published: true,
    updated_at: '2026-12-12T00:00:00Z',
  },
  {
    slug: 'unpublished-draft',
    name: 'Hidden Draft QBank',
    step: 'Step 3',
    description: 'Not yet released',
    version: '0.1.0',
    question_count: 10,
    storage_path: 'unpublished-draft.sqlite',
    size_bytes: 12000,
    required_plan: 'pro',
    is_published: false,
    updated_at: '2026-12-13T00:00:00Z',
  },
];

async function startMockSupabase(): Promise<{ server: http.Server; baseUrl: string }> {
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

      if (url.pathname === '/rest/v1/user_subscriptions') {
        const userFilter = url.searchParams.get('user_id') || '';
        const userId = userFilter.startsWith('eq.') ? userFilter.slice(3) : '';
        const sub = SUBSCRIPTIONS[userId] || null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(sub));
        return;
      }

      if (url.pathname === '/rest/v1/qbank_catalog') {
        const selectParam = url.searchParams.get('select') || '';
        assert.equal(
          selectParam.includes('access_type'),
          false,
          'Must not select non-existent access_type column from qbank_catalog'
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(CATALOG_ROWS));
        return;
      }

      if (url.pathname.startsWith('/storage/v1/object/list/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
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

const MOCK_SERVICE_ROLE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
  'mock-sig',
].join('.');

test('GET /api/qbanks/catalog returns accurate Free, Paid, and Locked tags across guest, free, basic, and owner roles', async () => {
  const mockSupabase = await startMockSupabase();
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
  const baseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;

  try {
    // 1. Unauthenticated guest sees published QBanks + local mock sample, no drafts, no secrets
    const guestResp = await fetch(`${baseUrl}/api/qbanks/catalog`);
    assert.equal(guestResp.status, 200);
    const guestJson = (await guestResp.json()) as {
      authenticated: boolean;
      qbanks: Array<Record<string, unknown>>;
    };
    assert.equal(guestJson.authenticated, false);
    const guestBySlug = new Map(guestJson.qbanks.map((q) => [String(q.slug), q]));

    assert.equal(guestBySlug.has('unpublished-draft'), false);
    assert.equal(guestBySlug.get('mock-usmle-step1')?.isFree, true);
    assert.equal(guestBySlug.get('mock-usmle-step1')?.isLocked, false);
    assert.equal(guestBySlug.get('free-intro-bank')?.isFree, true);
    assert.equal(guestBySlug.get('free-intro-bank')?.isLocked, false);
    assert.equal(guestBySlug.get('step1-cardiology')?.isPaid, true);
    assert.equal(guestBySlug.get('step1-cardiology')?.isLocked, true);
    assert.equal(guestBySlug.get('uworld-sample')?.isPaid, true);
    assert.equal(guestBySlug.get('uworld-sample')?.isLocked, true);
    assert.equal('storage_path' in (guestBySlug.get('step1-cardiology') || {}), false);

    // 2. Signed-in Free user still sees paid banks as Locked
    const freeResp = await fetch(`${baseUrl}/api/qbanks/catalog`, {
      headers: { Authorization: 'Bearer tok-free' },
    });
    assert.equal(freeResp.status, 200);
    const freeJson = (await freeResp.json()) as {
      authenticated: boolean;
      qbanks: Array<Record<string, unknown>>;
    };
    assert.equal(freeJson.authenticated, true);
    const freeBySlug = new Map(freeJson.qbanks.map((q) => [String(q.slug), q]));
    assert.equal(freeBySlug.get('free-intro-bank')?.isLocked, false);
    assert.equal(freeBySlug.get('step1-cardiology')?.isLocked, true);
    assert.equal(freeBySlug.get('step2-surgery')?.isLocked, true);

    // 3. Active Basic user unlocks Basic bank (step1-cardiology) while Premium bank stays Locked
    const basicResp = await fetch(`${baseUrl}/api/qbanks/catalog`, {
      headers: { Authorization: 'Bearer tok-basic' },
    });
    assert.equal(basicResp.status, 200);
    const basicJson = (await basicResp.json()) as { qbanks: Array<Record<string, unknown>> };
    const basicBySlug = new Map(basicJson.qbanks.map((q) => [String(q.slug), q]));
    assert.equal(basicBySlug.get('step1-cardiology')?.isPaid, true);
    assert.equal(basicBySlug.get('step1-cardiology')?.isLocked, false);
    assert.equal(basicBySlug.get('step1-cardiology')?.isEntitled, true);
    assert.equal(basicBySlug.get('step2-surgery')?.isPaid, true);
    assert.equal(basicBySlug.get('step2-surgery')?.isLocked, true);
    assert.equal(basicBySlug.get('uworld-sample')?.isLocked, true);

    // 4. Owner sees drafts and all banks unlocked
    const ownerResp = await fetch(`${baseUrl}/api/qbanks/catalog`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(ownerResp.status, 200);
    const ownerJson = (await ownerResp.json()) as { qbanks: Array<Record<string, unknown>> };
    const ownerBySlug = new Map(ownerJson.qbanks.map((q) => [String(q.slug), q]));
    assert.equal(ownerBySlug.get('unpublished-draft')?.isLocked, false);
    assert.equal(ownerBySlug.get('step2-surgery')?.isLocked, false);

    // 5. Export endpoint is strictly owner-only
    const guestExport = await fetch(`${baseUrl}/api/admin/qbanks/step1-cardiology/export`);
    assert.equal(guestExport.status, 401);
    const studentExport = await fetch(`${baseUrl}/api/admin/qbanks/step1-cardiology/export`, {
      headers: { Authorization: 'Bearer tok-basic' },
    });
    assert.equal(studentExport.status, 403);
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockSupabase.server.close(() => resolve()));
  }
});

test('mergeCatalogAndLocalQBanks merges remote catalog and offline local vault items cleanly', () => {
  const merged = mergeCatalogAndLocalQBanks({
    remoteQbanks: [
      {
        slug: 'step1-cardiology',
        name: 'Step 1 Cardiology',
        step: 'Step 1',
        description: 'Cardio',
        version: '1.0.0',
        questionCount: 250,
        source: 'supabase-storage',
        updatedAt: '2026-12-10T00:00:00Z',
        requiredPlan: 'basic',
        isFree: false,
        isPaid: true,
        isLocked: true,
        isEntitled: false,
      },
      {
        slug: 'mock-usmle-step1',
        name: 'Sample Step 1',
        step: 'Step 1',
        description: 'Free sample',
        version: '1.0.0',
        questionCount: 30,
        source: 'local-sample',
        updatedAt: '2026-12-10T00:00:00Z',
        requiredPlan: 'free',
        isFree: true,
        isPaid: false,
        isLocked: false,
        isEntitled: true,
      },
    ],
    localQbanks: [
      {
        slug: 'offline-custom-bank',
        name: 'Offline Custom Bank',
        step: 'Step 2 CK',
        description: 'Imported SQLite',
        version: '1.0.0',
        questionCount: 40,
        sizeBytes: 20480,
        downloadedAt: '2026-12-11T00:00:00Z',
        updatedAt: '2026-12-11T00:00:00Z',
        requiredPlan: 'pro',
      },
    ],
    activeQBankSlug: 'offline-custom-bank',
    isOwner: false,
  });

  assert.equal(merged.length, 3);
  assert.equal(merged[0].slug, 'offline-custom-bank');
  assert.equal(merged[0].isActive, true);
  assert.equal(merged[0].isLocalSaved, true);

  assert.equal(merged[1].slug, 'mock-usmle-step1');
  assert.equal(merged[1].isFree, true);
  assert.equal(merged[1].isLocked, false);

  assert.equal(merged[2].slug, 'step1-cardiology');
  assert.equal(merged[2].isPaid, true);
  assert.equal(merged[2].isLocked, true);
});

test('normalizeStepTrack and buildDisplayCatalogWithEditions cover Step 1, Step 2, and Step 3 QBank editions', () => {
  assert.equal(normalizeStepTrack('STEP 1'), 'Step 1');
  assert.equal(normalizeStepTrack('Step 2'), 'Step 2 CK');
  assert.equal(normalizeStepTrack('STEP 2 CK'), 'Step 2 CK');
  assert.equal(normalizeStepTrack('STEP 3'), 'Step 3');

  const display = buildDisplayCatalogWithEditions(
    [
      {
        slug: 'uworld-usmle-step-1-2026',
        name: 'UWorld - USMLE STEP 1 2026',
        step: 'Step 1',
        description: 'Live uploaded',
        version: '1.0.0',
        questionCount: 3600,
        updatedAt: '2026-12-10T00:00:00Z',
        requiredPlan: 'pro',
        isFree: false,
        isPaid: true,
        isLocked: false,
        isEntitled: true,
        isLocalSaved: false,
        isActive: false,
        source: 'supabase-storage',
      },
    ],
    false
  );

  const step1 = display.filter((q) => q.step === 'Step 1');
  const step2 = display.filter((q) => q.step === 'Step 2 CK');
  const step3 = display.filter((q) => q.step === 'Step 3');

  assert.equal(
    step1.filter((q) => q.slug === 'uworld-usmle-step-1-2026').length,
    1,
    'Uploaded edition must not be duplicated'
  );
  assert.equal(step1.some((q) => q.name === 'Amboss STEP 1 2026'), true);
  assert.equal(step1.some((q) => q.name === 'PassMedicine 2025'), true);
  assert.equal(step2.some((q) => q.name === 'UWorld - USMLE STEP 2 2026'), true);
  assert.equal(step3.some((q) => q.name === 'UWorld - USMLE STEP 3 2026'), true);
});
