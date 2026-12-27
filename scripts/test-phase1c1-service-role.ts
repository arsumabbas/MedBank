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
import type { User } from '@supabase/supabase-js';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const USER_A_ID = '22222222-2222-4222-8222-222222222224';
const USER_B_ID = '22222222-2222-4222-8222-222222222225';

const FUTURE_ISO = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

function makeJwt(payload: Record<string, unknown>): string {
  return [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify(payload)).toString('base64url'),
    'mock-sig',
  ].join('.');
}

const VALID_SERVICE_ROLE_JWT = makeJwt({ role: 'service_role', iss: 'test-mock' });
const INVALID_PUBLISHABLE_KEY = 'sb_publishable_not_a_secret_key';
const INVALID_ANON_JWT = makeJwt({ role: 'anon', iss: 'test-mock' });
const INVALID_AUTH_JWT = makeJwt({ role: 'authenticated', iss: 'test-mock' });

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
  'tok-user-a': makeUser(USER_A_ID, 'user-a@example.com'),
  'tok-user-b': makeUser(USER_B_ID, 'user-b@example.com'),
};

interface RecordedRequest {
  method: string;
  pathname: string;
  authorization: string;
}

async function startMockSupabaseServer(cardioBytes: Buffer): Promise<{
  server: http.Server;
  baseUrl: string;
  requests: RecordedRequest[];
  storageObjects: Map<string, Buffer>;
}> {
  const requests: RecordedRequest[] = [];
  const storageObjects = new Map<string, Buffer>([
    ['qbanks/step1-cardiology.sqlite', cardioBytes],
    ['qbanks/my_bank.v1.sqlite', cardioBytes],
    [
      `qbanks/progress/${USER_B_ID}/study-progress.json`,
      Buffer.from(JSON.stringify({ userId: USER_B_ID, secretNote: 'user-b-private' })),
    ],
  ]);

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const auth = String(req.headers.authorization || '');

      if (url.pathname === '/auth/v1/user') {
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

      requests.push({
        method: req.method || 'GET',
        pathname: url.pathname,
        authorization: auth,
      });

      if (url.pathname === '/rest/v1/user_subscriptions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            plan_name: 'Basic',
            status: 'active',
            allowed_qbanks: [],
            expires_at: FUTURE_ISO,
          })
        );
        return;
      }

      if (url.pathname === '/rest/v1/qbank_catalog') {
        const slugFilter = url.searchParams.get('slug') || '';
        if (slugFilter === 'eq.step1-cardiology') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              slug: 'step1-cardiology',
              name: 'Cardiology',
              step: 'Step 1',
              required_plan: 'basic',
              is_published: true,
              storage_path: 'step1-cardiology.sqlite',
            })
          );
          return;
        }
        if (slugFilter === 'eq.my_bank.v1') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              slug: 'my_bank.v1',
              name: 'Dot Underscore Bank',
              step: 'Step 1',
              required_plan: 'basic',
              is_published: true,
              storage_path: 'my_bank.v1.sqlite',
            })
          );
          return;
        }
        if (slugFilter === 'eq.poisoned-path') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              slug: 'poisoned-path',
              name: 'Poisoned',
              step: 'Step 1',
              required_plan: 'basic',
              is_published: true,
              storage_path: `progress/${USER_B_ID}/study-progress.json`,
            })
          );
          return;
        }
        if (req.method === 'POST' || req.method === 'PATCH') {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ slug: 'ok' }]));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            {
              slug: 'step1-cardiology',
              name: 'Cardiology',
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
          res.end(JSON.stringify({ message: 'Object not found' }));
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
      const addr = server.address() as AddressInfo;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        requests,
        storageObjects,
      });
    });
  });
}

test('Phase 1C-1 enforces strict service-role requirement, zero user fallback, strict download slugs, and progress isolation', async () => {
  const cardioBytes = await fs.readFile(
    path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite')
  );
  const mock = await startMockSupabaseServer(cardioBytes);

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = mock.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.OWNER_USER_IDS = '';

  const { createApiApp, isValidQBankDownloadSlug } = await import('../server.ts');
  const app = createApiApp();

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const apiPort = (apiServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  const privilegedCalls: Array<{
    name: string;
    method: 'GET' | 'POST';
    path: string;
    token: string;
    body?: Record<string, unknown>;
  }> = [
    {
      name: 'GET /api/qbanks',
      method: 'GET',
      path: '/api/qbanks',
      token: 'tok-user-a',
    },
    {
      name: 'GET /api/qbanks/:slug/download',
      method: 'GET',
      path: '/api/qbanks/step1-cardiology/download',
      token: 'tok-user-a',
    },
    {
      name: 'POST /api/qbanks/publish',
      method: 'POST',
      path: '/api/qbanks/publish',
      token: 'tok-owner',
      body: {
        slug: 'test-bank',
        sqliteBase64: cardioBytes.toString('base64'),
      },
    },
    {
      name: 'POST /api/qbanks/sync-questions',
      method: 'POST',
      path: '/api/qbanks/sync-questions',
      token: 'tok-owner',
      body: {
        slug: 'test-bank',
        questions: [
          {
            id: 'Q1',
            stem: 'Test',
            options: [{ id: 'A', text: 'Opt' }],
            correctOptionId: 'A',
            educationalObjective: 'Obj',
            explanation: 'Exp',
            system: 'Cardiovascular System',
            subject: 'Pathology',
            highYieldTopic: 'Topic',
          },
        ],
      },
    },
    {
      name: 'POST /api/qbanks/seed-uworld-sample',
      method: 'POST',
      path: '/api/qbanks/seed-uworld-sample',
      token: 'tok-owner',
      body: {},
    },
    {
      name: 'POST /api/qbanks/upload-media',
      method: 'POST',
      path: '/api/qbanks/upload-media',
      token: 'tok-owner',
      body: {
        filename: 'img.png',
        base64Data: Buffer.from('png').toString('base64'),
      },
    },
    {
      name: 'GET /api/progress/sync',
      method: 'GET',
      path: '/api/progress/sync',
      token: 'tok-user-a',
    },
    {
      name: 'POST /api/progress/sync',
      method: 'POST',
      path: '/api/progress/sync',
      token: 'tok-user-a',
      body: {
        sqliteProgress: { q1: { isSubmitted: true } },
      },
    },
  ];

  try {
    // 1. Missing or invalid SUPABASE_SERVICE_ROLE_KEY -> HTTP 503 and ZERO DB/Storage fallback requests
    for (const badKey of [
      '',
      '   ',
      INVALID_PUBLISHABLE_KEY,
      'sb_secret_',
      'sb_secret_with whitespace',
      INVALID_ANON_JWT,
      INVALID_AUTH_JWT,
      'not-a-valid-key',
    ]) {
      process.env.SUPABASE_SERVICE_ROLE_KEY = badKey;
      mock.requests.length = 0;

      for (const call of privilegedCalls) {
        const resp = await fetch(`${baseUrl}${call.path}`, {
          method: call.method,
          headers: {
            Authorization: `Bearer ${call.token}`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: call.body ? JSON.stringify(call.body) : undefined,
        });
        assert.equal(
          resp.status,
          503,
          `Expected 503 for ${call.name} with invalid/missing service key (${badKey || '<empty>'}), got ${resp.status}`
        );
        const bodyText = await resp.text();
        assert.equal(bodyText.includes('sb_'), false);
        assert.equal(bodyText.includes(VALID_SERVICE_ROLE_JWT), false);
        assert.equal(bodyText.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
      }

      assert.equal(
        mock.requests.length,
        0,
        `Expected 0 upstream DB/Storage requests when service-role key is invalid (${badKey || '<empty>'}), saw ${mock.requests.length}`
      );
    }

    // Auth & owner checks still run before service-role 503
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
    const unauthResp = await fetch(`${baseUrl}/api/qbanks`);
    assert.equal(unauthResp.status, 401);
    const nonOwnerPublish = await fetch(`${baseUrl}/api/qbanks/publish`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok-user-a',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ slug: 'x', sqliteBase64: 'QQ==' }),
    });
    assert.equal(nonOwnerPublish.status, 403);

    // 2. Enable valid service-role key -> all 8 routes use ONLY service-role Bearer header (never user JWT)
    process.env.SUPABASE_SERVICE_ROLE_KEY = VALID_SERVICE_ROLE_JWT;
    mock.requests.length = 0;

    for (const call of privilegedCalls) {
      const resp = await fetch(`${baseUrl}${call.path}`, {
        method: call.method,
        headers: {
          Authorization: `Bearer ${call.token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: call.body ? JSON.stringify(call.body) : undefined,
      });
      assert.equal(
        resp.status,
        200,
        `Expected 200 for ${call.name} with valid service-role key, got ${resp.status}`
      );
    }

    assert.ok(mock.requests.length >= 8);
    for (const recorded of mock.requests) {
      assert.equal(
        recorded.authorization,
        `Bearer ${VALID_SERVICE_ROLE_JWT}`,
        `Upstream call ${recorded.method} ${recorded.pathname} did not use service_role JWT`
      );
      assert.equal(recorded.authorization.includes('tok-user-a'), false);
      assert.equal(recorded.authorization.includes('tok-owner'), false);
    }

    // 3. Strict QBank download slug validation
    assert.equal(isValidQBankDownloadSlug('step1-cardiology'), true);
    assert.equal(isValidQBankDownloadSlug('my_bank.v1'), true);
    for (const badSlug of [
      '',
      '.',
      '..',
      '.hidden',
      'a..b',
      '../step1-cardiology',
      'foo/bar',
      'foo\\bar',
      'Step1-Cardiology',
      'step1 cardiology',
      'progress',
      'progress-123',
      'progress_backup',
      'progress.json',
      `progress/${USER_B_ID}/study-progress.json`,
    ]) {
      assert.equal(
        isValidQBankDownloadSlug(badSlug),
        false,
        `Expected slug "${badSlug}" to be rejected`
      );
    }

    // HTTP check for encoded traversal, uppercase, and progress-prefixed slugs
    for (const rawPathSlug of ['%2E', '%2E%2E']) {
      mock.requests.length = 0;
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: apiPort,
            path: `/api/qbanks/${rawPathSlug}/download`,
            method: 'GET',
            headers: { Authorization: 'Bearer tok-owner' },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode || 0);
          }
        );
        req.on('error', reject);
        req.end();
      });
      assert.equal(
        status,
        400,
        `Expected 400 for raw dot-segment download slug "${rawPathSlug}", got ${status}`
      );
      assert.equal(mock.requests.length, 0);
    }

    for (const encodedSlug of [
      '..%2Fstep1-cardiology',
      'foo%2Fbar',
      'foo%5Cbar',
      '.hidden',
      'step1..cardiology',
      'Step1-Cardiology',
      'progress',
      'progress-test',
      `progress%2F${USER_B_ID}%2Fstudy-progress.json`,
    ]) {
      mock.requests.length = 0;
      const resp = await fetch(`${baseUrl}/api/qbanks/${encodedSlug}/download`, {
        headers: { Authorization: 'Bearer tok-owner' },
      });
      assert.equal(
        resp.status,
        400,
        `Expected 400 for invalid download slug "${encodedSlug}", got ${resp.status}`
      );
      assert.equal(
        mock.requests.length,
        0,
        `Rejected slug "${encodedSlug}" must not trigger Supabase requests`
      );
    }

    // Valid [a-z0-9._-] slug works
    const validDotUnderscoreResp = await fetch(
      `${baseUrl}/api/qbanks/my_bank.v1/download`,
      { headers: { Authorization: 'Bearer tok-user-a' } }
    );
    assert.equal(validDotUnderscoreResp.status, 200);

    // Defense-in-depth: poisoned catalogRow.storage_path pointing into progress/ is never downloaded
    mock.requests.length = 0;
    const poisonedCatalogResp = await fetch(
      `${baseUrl}/api/qbanks/poisoned-path/download`,
      { headers: { Authorization: 'Bearer tok-user-a' } }
    );
    assert.equal(poisonedCatalogResp.status, 404);
    assert.equal(
      mock.requests.some((r) => r.pathname.includes('/storage/v1/object/qbanks/progress/')),
      false
    );

    // 4. Progress sync stays strictly isolated to authenticated user's own ID
    mock.requests.length = 0;
    const saveAResp = await fetch(`${baseUrl}/api/progress/sync`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok-user-a',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        userId: USER_B_ID, // Attempted spoofed userId in body must be ignored
        sqliteProgress: { q99: { selectedOptionId: 'B', isSubmitted: true } },
      }),
    });
    assert.equal(saveAResp.status, 200);
    assert.equal(
      mock.requests.some(
        (r) =>
          r.pathname === `/storage/v1/object/qbanks/progress/${USER_A_ID}/study-progress.json`
      ),
      true
    );
    assert.equal(
      mock.requests.some((r) => r.pathname.includes(USER_B_ID)),
      false
    );

    // User B's stored progress remains untouched and User A only reads User A's progress
    const userBStored = JSON.parse(
      mock.storageObjects
        .get(`qbanks/progress/${USER_B_ID}/study-progress.json`)!
        .toString('utf8')
    ) as { secretNote?: string };
    assert.equal(userBStored.secretNote, 'user-b-private');

    const getAResp = await fetch(`${baseUrl}/api/progress/sync?userId=${USER_B_ID}`, {
      headers: { Authorization: 'Bearer tok-user-a' },
    });
    assert.equal(getAResp.status, 200);
    const getAData = (await getAResp.json()) as {
      found: boolean;
      progress: { userId?: string; secretNote?: string };
    };
    assert.equal(getAData.found, true);
    assert.equal(getAData.progress.userId, USER_A_ID);
    assert.equal(getAData.progress.secretNote, undefined);

    // 5. Auth session still works cleanly and never leaks raw tokens (Phase 1C-3)
    const sessionResp = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: 'Bearer tok-user-a' },
    });
    assert.equal(sessionResp.status, 200);
    const sessionData = (await sessionResp.json()) as {
      authenticated: boolean;
      accessToken?: string;
      refreshToken?: string;
      user?: { id: string; isOwner: boolean };
    };
    assert.equal(sessionData.authenticated, true);
    assert.equal(sessionData.accessToken, undefined);
    assert.equal(sessionData.refreshToken, undefined);
    assert.equal(sessionData.user?.id, USER_A_ID);
    assert.equal(sessionData.user?.isOwner, false);
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mock.server.close(() => resolve()));
  }
});
