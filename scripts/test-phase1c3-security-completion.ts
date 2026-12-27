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
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from '@supabase/supabase-js';
import { QBankVaultView } from '../src/components/QBankVaultView.tsx';
import type { AuthUser, ExamQuestion, LocalSQLiteQBank } from '../src/types.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const BASIC_ID = '22222222-2222-4222-8222-222222222241';
const FREE_ID = '22222222-2222-4222-8222-222222222242';
const EXPIRED_BASIC_ID = '22222222-2222-4222-8222-222222222243';
const PRO_ID = '22222222-2222-4222-8222-222222222244';

const FUTURE_ISO = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST_ISO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

function makeJwt(payload: Record<string, unknown>): string {
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify(payload)).toString('base64url'),
    'mock-sig',
  ].join('.');
}

const VALID_SERVICE_ROLE_JWT = makeJwt({ role: 'service_role', iss: 'test-mock' });

function makeUser(
  id: string,
  email: string,
  extraMeta: Record<string, unknown> = {}
): User {
  return {
    id,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: extraMeta,
    user_metadata: extraMeta,
  };
}

const USERS_BY_EMAIL: Record<string, { user: User; token: string }> = {
  [OWNER_EMAIL]: {
    user: makeUser(OWNER_ID, OWNER_EMAIL),
    token: 'tok-owner-cookie',
  },
  'basic@example.com': {
    user: makeUser(BASIC_ID, 'basic@example.com', { isOwner: true, role: 'owner' }),
    token: 'tok-basic-cookie',
  },
  'free@example.com': {
    user: makeUser(FREE_ID, 'free@example.com', { isOwner: true, role: 'owner' }),
    token: 'tok-free-cookie',
  },
  'expired@example.com': {
    user: makeUser(EXPIRED_BASIC_ID, 'expired@example.com'),
    token: 'tok-expired-cookie',
  },
  'pro@example.com': {
    user: makeUser(PRO_ID, 'pro@example.com'),
    token: 'tok-pro-cookie',
  },
};

const TOKEN_TO_USER: Record<string, User> = Object.fromEntries(
  Object.values(USERS_BY_EMAIL).map(({ token, user }) => [token, user])
);

const SUBSCRIPTIONS_BY_USER: Record<string, Record<string, unknown>> = {
  [OWNER_ID]: {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: [],
    expires_at: null,
  },
  [BASIC_ID]: {
    plan_name: 'Basic',
    status: 'active',
    allowed_qbanks: [],
    expires_at: FUTURE_ISO,
  },
  [FREE_ID]: {
    plan_name: 'Free',
    status: 'active',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: null,
  },
  [EXPIRED_BASIC_ID]: {
    plan_name: 'Basic',
    status: 'active',
    allowed_qbanks: ['step1-cardiology'],
    expires_at: PAST_ISO,
  },
  [PRO_ID]: {
    plan_name: 'USMLE Step 1 Pro',
    status: 'active',
    allowed_qbanks: [],
    expires_at: FUTURE_ISO,
  },
};

function extractSessionCookie(setCookieHeaders: string[]): string {
  for (const h of setCookieHeaders) {
    const first = h.split(';')[0].trim();
    if (first.startsWith('coursology_sb_session=') && !first.endsWith('=')) {
      return first;
    }
  }
  return '';
}

function assertNoRawTokens(payloadText: string): void {
  const parsed = JSON.parse(payloadText) as Record<string, unknown>;
  assert.equal('accessToken' in parsed, false);
  assert.equal('refreshToken' in parsed, false);
  assert.equal('access_token' in parsed, false);
  assert.equal('refresh_token' in parsed, false);
  for (const secretStr of [
    'tok-owner-cookie',
    'tok-basic-cookie',
    'tok-free-cookie',
    'tok-expired-cookie',
    'tok-pro-cookie',
    'tok-new-signup',
    'refresh-mock-',
    VALID_SERVICE_ROLE_JWT,
  ]) {
    assert.equal(
      payloadText.includes(secretStr),
      false,
      `Response leaked sensitive token string: ${secretStr}`
    );
  }
}

async function startMockSupabase(cardioBytes: Buffer): Promise<{
  server: http.Server;
  baseUrl: string;
  probeLog: string[];
}> {
  const probeLog: string[] = [];
  const storageObjects = new Map<string, Buffer>([
    ['qbanks/step1-cardiology.sqlite', cardioBytes],
  ]);

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (url.pathname === '/auth/v1/settings') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ external: { email: true } }));
        return;
      }

      if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}') as { email?: string };
          const entry = USERS_BY_EMAIL[String(parsed.email || '').trim().toLowerCase()];
          if (!entry) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error_description: 'Invalid login credentials' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: entry.token,
              refresh_token: `refresh-mock-${entry.user.id}`,
              expires_in: 3600,
              token_type: 'bearer',
              user: entry.user,
            })
          );
        });
        return;
      }

      if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}') as { email?: string };
          const newId = '33333333-3333-4333-8333-333333333399';
          const newUser = makeUser(newId, parsed.email || 'signup@example.com');
          TOKEN_TO_USER['tok-new-signup'] = newUser;
          SUBSCRIPTIONS_BY_USER[newId] = {
            plan_name: 'Free',
            status: 'active',
            allowed_qbanks: [],
            expires_at: null,
          };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: 'tok-new-signup',
              refresh_token: `refresh-mock-${newId}`,
              expires_in: 3600,
              token_type: 'bearer',
              user: newUser,
            })
          );
        });
        return;
      }

      if (url.pathname === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const user = TOKEN_TO_USER[token];
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Invalid JWT' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(user));
        return;
      }

      if (url.pathname === '/auth/v1/logout') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (url.pathname === '/rest/v1/user_subscriptions') {
        const filter = url.searchParams.get('user_id') || '';
        const uid = filter.startsWith('eq.') ? filter.slice(3) : '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(SUBSCRIPTIONS_BY_USER[uid] ?? null));
        return;
      }

      if (url.pathname === '/rest/v1/qbank_catalog') {
        probeLog.push('rest:qbank_catalog');
        const slugFilter = url.searchParams.get('slug') || '';
        if (slugFilter === 'eq.step1-cardiology') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              slug: 'step1-cardiology',
              name: 'USMLE Step 1 Cardiology QBank',
              step: 'Step 1',
              required_plan: 'basic',
              is_published: true,
              storage_path: 'step1-cardiology.sqlite',
            })
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            {
              slug: 'step1-cardiology',
              name: 'USMLE Step 1 Cardiology QBank',
              step: 'Step 1',
              required_plan: 'basic',
              is_published: true,
              storage_path: 'step1-cardiology.sqlite',
            },
          ])
        );
        return;
      }

      if (url.pathname === '/rest/v1/questions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (url.pathname.startsWith('/storage/v1/object/list/')) {
        probeLog.push('storage:list');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (url.pathname.startsWith('/storage/v1/object/')) {
        const keyPath = url.pathname.replace('/storage/v1/object/', '');
        if (req.method === 'POST' || req.method === 'PUT') {
          const chunks: Buffer[] = [];
          req.on('data', (c) => chunks.push(Buffer.from(c)));
          req.on('end', () => {
            storageObjects.set(keyPath, Buffer.concat(chunks));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ Key: keyPath }));
          });
          return;
        }
        const stored = storageObjects.get(keyPath);
        if (!stored) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(stored);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not found' }));
    });

    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        probeLog,
      });
    });
  });
}

test('Phase 1C-3 cookie authentication, health protection, authorization, and entitlement flows', async () => {
  const cardioBytes = await fs.readFile(
    path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite')
  );
  const mock = await startMockSupabase(cardioBytes);

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = mock.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = VALID_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;

  const cookieLogin = async (email: string) => {
    const resp = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email, password: 'password123' }),
    });
    assert.equal(resp.status, 200);
    const bodyText = await resp.text();
    assertNoRawTokens(bodyText);
    const setCookies = resp.headers.getSetCookie();
    assert.equal(
      setCookies.some((c) => c.includes('HttpOnly') && c.startsWith('coursology_sb_session=')),
      true,
      'Login must set HttpOnly coursology_sb_session cookie'
    );
    const cookie = extractSessionCookie(setCookies);
    assert.ok(cookie);
    return { cookie, data: JSON.parse(bodyText) as { user: AuthUser } };
  };

  try {
    // 1. Signup omits raw access/refresh tokens and sets HttpOnly session cookie
    const signupResp = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        email: 'fresh-student@example.com',
        password: 'password123',
        name: 'Fresh Student',
      }),
    });
    assert.equal(signupResp.status, 200);
    const signupText = await signupResp.text();
    assertNoRawTokens(signupText);
    const signupCookie = extractSessionCookie(signupResp.headers.getSetCookie());
    assert.ok(signupCookie);

    // 2. Login with Basic, Free, Expired Basic, Pro, and Owner -> no tokens in JSON
    const basicSession = await cookieLogin('basic@example.com');
    assert.equal(basicSession.data.user.isOwner, false);
    const freeSession = await cookieLogin('free@example.com');
    assert.equal(freeSession.data.user.isOwner, false);
    const expiredSession = await cookieLogin('expired@example.com');
    const proSession = await cookieLogin('pro@example.com');
    const ownerSession = await cookieLogin(OWNER_EMAIL);
    assert.equal(ownerSession.data.user.isOwner, true);

    // 3. Session restoration works strictly via HttpOnly cookie without Authorization header
    const restoredResp = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Cookie: basicSession.cookie },
    });
    assert.equal(restoredResp.status, 200);
    const restoredText = await restoredResp.text();
    assertNoRawTokens(restoredText);
    const restoredData = JSON.parse(restoredText) as {
      authenticated: boolean;
      user: AuthUser;
    };
    assert.equal(restoredData.authenticated, true);
    assert.equal(restoredData.user.id, BASIC_ID);
    assert.equal(restoredData.user.isOwner, false);

    // 4. Missing or tampered cookies are rejected cleanly
    const unauthSessionResp = await fetch(`${baseUrl}/api/auth/session`);
    assert.equal(unauthSessionResp.status, 200);
    const unauthSessionData = (await unauthSessionResp.json()) as {
      authenticated: boolean;
      user: AuthUser | null;
    };
    assert.equal(unauthSessionData.authenticated, false);
    assert.equal(unauthSessionData.user, null);

    const forgedCookieQbanks = await fetch(`${baseUrl}/api/qbanks`, {
      headers: { Cookie: 'coursology_sb_session=tampered.invalid.cookie' },
    });
    assert.equal(forgedCookieQbanks.status, 401);

    // 5. Health endpoint protection
    // 5a. Unauthenticated -> rejected with 401, exposing zero config/host/bucket/schema fields
    const unauthHealth = await fetch(`${baseUrl}/api/supabase/health`);
    assert.equal(unauthHealth.status, 401);
    const unauthHealthText = await unauthHealth.text();
    assert.equal(unauthHealthText.includes('urlHost'), false);
    assert.equal(unauthHealthText.includes('bucketReady'), false);
    assert.equal(unauthHealthText.includes('schemaReady'), false);

    // 5b. Authenticated regular user -> 200 minimal confirmation only, zero owner diagnostics or probes
    mock.probeLog.length = 0;
    const regularHealth = await fetch(`${baseUrl}/api/supabase/health`, {
      headers: { Cookie: basicSession.cookie },
    });
    assert.equal(regularHealth.status, 200);
    const regularHealthData = (await regularHealth.json()) as Record<string, unknown>;
    assert.equal(regularHealthData.authenticated, true);
    assert.equal('urlHost' in regularHealthData, false);
    assert.equal('schemaReady' in regularHealthData, false);
    assert.equal('tableSyncReady' in regularHealthData, false);
    assert.equal('bucketReady' in regularHealthData, false);
    assert.equal('serviceRoleReady' in regularHealthData, false);
    assert.equal('missingVars' in regularHealthData, false);
    assert.equal(mock.probeLog.length, 0);

    // 5c. Authenticated owner -> 200 full diagnostics
    const ownerHealth = await fetch(`${baseUrl}/api/supabase/health`, {
      headers: { Cookie: ownerSession.cookie },
    });
    assert.equal(ownerHealth.status, 200);
    const ownerHealthData = (await ownerHealth.json()) as Record<string, unknown>;
    assert.equal(ownerHealthData.authenticated, true);
    assert.equal(ownerHealthData.schemaReady, true);
    assert.equal(ownerHealthData.tableSyncReady, true);
    assert.equal(ownerHealthData.bucketReady, true);
    assert.equal(ownerHealthData.serviceRoleReady, true);
    assert.ok(ownerHealthData.urlHost);

    // 6. Authorization enforcement via cookie sessions (client-supplied isOwner/metadata ignored)
    const adminRequests: Array<{ path: string; body: Record<string, unknown> }> = [
      {
        path: '/api/qbanks/publish',
        body: {
          slug: 'test-bank',
          sqliteBase64: cardioBytes.toString('base64'),
          isOwner: true,
          userId: OWNER_ID,
        },
      },
      {
        path: '/api/qbanks/sync-questions',
        body: {
          slug: 'test-bank',
          questions: [
            {
              id: 'Q1',
              stem: 'Stem',
              options: [{ id: 'A', text: 'Opt' }],
              correctOptionId: 'A',
              educationalObjective: 'Obj',
              explanation: 'Exp',
              system: 'Cardiovascular System',
              subject: 'Pathology',
              highYieldTopic: 'Topic',
            },
          ],
          isOwner: true,
        },
      },
      {
        path: '/api/qbanks/seed-uworld-sample',
        body: { isOwner: true },
      },
      {
        path: '/api/qbanks/upload-media',
        body: {
          filename: 'ecg.png',
          base64Data: Buffer.from('png').toString('base64'),
          isOwner: true,
        },
      },
    ];

    for (const ep of adminRequests) {
      const regResp = await fetch(`${baseUrl}${ep.path}`, {
        method: 'POST',
        headers: {
          Cookie: basicSession.cookie,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Is-Owner': 'true',
        },
        body: JSON.stringify(ep.body),
      });
      assert.equal(
        regResp.status,
        403,
        `Non-owner cookie session must be denied on ${ep.path}`
      );

      const ownerResp = await fetch(`${baseUrl}${ep.path}`, {
        method: 'POST',
        headers: {
          Cookie: ownerSession.cookie,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(ep.body),
      });
      assert.equal(
        ownerResp.status,
        200,
        `Verified owner cookie session must succeed on ${ep.path}, got ${ownerResp.status}`
      );
    }

    // 7. Cookie-based Entitlements verification: Active Basic & Pro allowed Cardiology; Free & Expired Basic denied
    for (const allowedCookie of [basicSession.cookie, proSession.cookie]) {
      const dlResp = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/download`, {
        headers: { Cookie: allowedCookie },
      });
      assert.equal(dlResp.status, 200);
      const buf = Buffer.from(await dlResp.arrayBuffer());
      assert.equal(buf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');
    }

    for (const deniedCookie of [freeSession.cookie, expiredSession.cookie]) {
      const dlResp = await fetch(`${baseUrl}/api/qbanks/step1-cardiology/download`, {
        headers: { Cookie: deniedCookie },
      });
      assert.equal(dlResp.status, 403);
    }

    // Verify Pro subscription remains active without automatic downgrade
    assert.equal(proSession.data.user.subscription?.planName, 'USMLE Step 1 Pro');
    assert.equal(proSession.data.user.subscription?.isActive, true);

    // 8. Logout clears cookie and invalidates replay of previous cookie
    const logoutResp = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: basicSession.cookie,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    assert.equal(logoutResp.status, 200);
    const clearedHeaders = logoutResp.headers.getSetCookie();
    assert.equal(
      clearedHeaders.some((c) => c.startsWith('coursology_sb_session=;') && c.includes('Max-Age=0')),
      true,
      'Logout must expire coursology_sb_session cookie'
    );

    const replaySessionResp = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Cookie: basicSession.cookie },
    });
    const replaySessionData = (await replaySessionResp.json()) as {
      authenticated: boolean;
    };
    assert.equal(replaySessionData.authenticated, false);

    const replayDownloadResp = await fetch(
      `${baseUrl}/api/qbanks/step1-cardiology/download`,
      { headers: { Cookie: basicSession.cookie } }
    );
    assert.equal(replayDownloadResp.status, 401);
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mock.server.close(() => resolve()));
  }
});

test('Phase 1C-3 UI hides owner-only controls from regular users, preserves owner controls and student workflows', () => {
  const localBanks: LocalSQLiteQBank[] = [
    {
      slug: 'uworld-sample',
      name: 'UWorld Sample QBank',
      step: 'Step 1',
      description: 'Local sample bank',
      version: '1.0.0',
      questionCount: 32,
      sizeBytes: 65536,
      downloadedAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const sampleQuestions: ExamQuestion[] = [];

  const commonProps = {
    supabaseConfigured: true,
    localQBanks: localBanks,
    activeQBankSlug: 'uworld-sample',
    currentQuestions: sampleQuestions,
    selectedStep: 'Step 1' as const,
    onOpenAuth: () => {},
    onLogout: () => {},
    onRefreshLocalVault: async () => {},
    onActivateQBank: () => {},
    onNotify: () => {},
  };

  const regularUser: AuthUser = {
    id: BASIC_ID,
    email: 'basic@example.com',
    name: 'Basic Student',
    isOwner: false,
    subscription: {
      planName: 'Basic',
      planTier: 'basic',
      status: 'active',
      isActive: true,
      expiresAt: FUTURE_ISO,
    },
  };

  const regularHtml = renderToStaticMarkup(
    React.createElement(QBankVaultView, {
      ...commonProps,
      authUser: regularUser,
    })
  );

  // Owner-only buttons hidden from regular users
  assert.equal(regularHtml.includes('Upload uworld-sample.sqlite'), false);
  assert.equal(regularHtml.includes('Sync QBank to Supabase'), false);
  assert.equal(regularHtml.includes('Push to Supabase'), false);
  assert.equal(regularHtml.includes('Private Bucket (qbanks)'), false);
  assert.equal(regularHtml.includes('Import .sqlite'), false);
  assert.equal(regularHtml.includes('Save Active Bank as SQLite'), false);

  // Student local & remote QBank workflows remain available
  assert.equal(regularHtml.includes('Refresh Catalog'), true);
  assert.equal(regularHtml.includes('Reload Bank'), true);

  const ownerUser: AuthUser = {
    id: OWNER_ID,
    email: OWNER_EMAIL,
    name: 'Owner',
    isOwner: true,
  };

  const ownerHtml = renderToStaticMarkup(
    React.createElement(QBankVaultView, {
      ...commonProps,
      authUser: ownerUser,
    })
  );

  assert.equal(ownerHtml.includes('Upload uworld-sample.sqlite'), true);
  assert.equal(ownerHtml.includes('Sync QBank to Supabase'), true);
  assert.equal(ownerHtml.includes('Push to Supabase'), true);
  assert.equal(ownerHtml.includes('Import .sqlite'), true);
  assert.equal(ownerHtml.includes('Save Active Bank as SQLite'), true);
});

test('Phase 1C-2 migration, schema.sql, and frontend sources satisfy all security invariants', async () => {
  const migrationSql = await fs.readFile(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261211_phase1c2_qbank_access_lockdown.sql'
    ),
    'utf8'
  );
  const schemaSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf8'
  );

  for (const sql of [migrationSql, schemaSql]) {
    assert.equal(
      sql.includes('revoke all privileges on table public.qbank_catalog from public, anon, authenticated;'),
      true
    );
    assert.equal(
      sql.includes('revoke all privileges on table public.questions from public, anon, authenticated;'),
      true
    );
    assert.equal(sql.includes('grant all privileges on table public.qbank_catalog to service_role;'), true);
    assert.equal(sql.includes('grant all privileges on table public.questions to service_role;'), true);
    assert.equal(sql.includes('alter table public.qbank_catalog enable row level security;'), true);
    assert.equal(sql.includes('alter table public.questions enable row level security;'), true);
    assert.equal(sql.includes('create policy "Authenticated users can read qbank catalog"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can read questions"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can download qbank sqlite files"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can upload qbank sqlite files"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can update qbank sqlite files"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can upload qbank media images"'), false);
    assert.equal(sql.includes('create policy "Authenticated users can update qbank media images"'), false);
    assert.equal(sql.includes('create policy "Public can view qbank media images"'), true);
    assert.equal(sql.includes("values ('qbanks', 'qbanks', false)"), true);
    assert.equal(sql.includes('on conflict (id) do update set public = false;'), true);
    assert.equal(sql.includes('create policy "Users can read own subscription"'), true);
  }

  // Frontend sources must never handle raw Supabase tokens
  for (const relPath of [
    'src/lib/authClient.ts',
    'src/components/AuthModal.tsx',
    'src/components/QBankVaultView.tsx',
    'src/App.tsx',
  ]) {
    const src = await fs.readFile(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(src.includes('accessToken'), false, `${relPath} must not reference accessToken`);
    assert.equal(src.includes('refreshToken'), false, `${relPath} must not reference refreshToken`);
    assert.equal(
      src.includes('setAuthAccessToken'),
      false,
      `${relPath} must not reference setAuthAccessToken`
    );
    assert.equal(
      src.includes('getAuthAccessToken'),
      false,
      `${relPath} must not reference getAuthAccessToken`
    );
  }
});
