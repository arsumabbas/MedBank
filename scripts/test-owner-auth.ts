/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import { isVerifiedOwner, parseOwnerConfig } from '../server/ownerAuth.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_UUID = '11111111-2222-4333-8444-555555555555';
const REGULAR_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const UNVERIFIED_UUID = '99999999-8888-4777-8666-555555555555';
const FORGED_UUID = '77777777-6666-4555-8444-333333333333';

const USERS_BY_TOKEN: Record<string, User> = {
  'token-owner-confirmed': {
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
  'token-owner-unconfirmed': {
    id: UNVERIFIED_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: OWNER_EMAIL,
    email_confirmed_at: undefined,
    confirmed_at: undefined,
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Unconfirmed Owner', email_verified: true },
  },
  'token-regular': {
    id: REGULAR_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Regular Student' },
  },
  'token-forged-metadata': {
    id: FORGED_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'attacker@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: { role: 'owner', isOwner: true },
    user_metadata: { role: 'owner', isOwner: true, admin: true },
  },
};

const PROTECTED_ENDPOINTS: Array<{
  path: string;
  validBody: Record<string, unknown>;
}> = [
  {
    path: '/api/qbanks/publish',
    validBody: {
      slug: 'step1-cardiology',
      sqliteBase64: fsSync
        .readFileSync(path.resolve(process.cwd(), 'qbank-output/step1-cardiology.sqlite'))
        .toString('base64'),
      overwriteVersion: true,
      isOwner: true,
    },
  },
  {
    path: '/api/qbanks/sync-questions',
    validBody: {
      slug: 'test-qbank',
      questions: [
        {
          id: 'Q1',
          stem: 'Test stem',
          options: [{ id: 'A', text: 'Option A', peerPercentage: 0 }],
          correctOptionId: 'A',
          educationalObjective: 'Obj',
          explanation: 'Exp',
          incorrectExplanations: {},
          system: 'Cardiovascular System',
          subject: 'Pathology',
          difficulty: 'Medium',
          highYieldTopic: 'Topic',
        },
      ],
      isOwner: true,
    },
  },
  {
    path: '/api/qbanks/seed-uworld-sample',
    validBody: { isOwner: true },
  },
  {
    path: '/api/qbanks/upload-media',
    validBody: {
      filename: 'test.png',
      base64Data: Buffer.from('png').toString('base64'),
      isOwner: true,
    },
  },
];

function startMockSupabaseServer(): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = req.url || '/';

      if (reqUrl.startsWith('/auth/v1/user')) {
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const user = USERS_BY_TOKEN[token];
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Invalid JWT' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(user));
        return;
      }

      if (reqUrl.startsWith('/rest/v1/user_subscriptions')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(null));
        return;
      }

      if (reqUrl.startsWith('/rest/v1/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (reqUrl.startsWith('/storage/v1/object/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Key: 'mock/object' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Owner identity helper enforces normalization, confirmation, fail-closed config, and ignores metadata', () => {
  const emptyConfig = parseOwnerConfig({ OWNER_EMAILS: '', OWNER_USER_IDS: '' });
  assert.equal(emptyConfig.isValid, true);
  assert.equal(emptyConfig.isConfigured, false);
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-confirmed'], emptyConfig),
    false
  );

  const malformedEmailConfig = parseOwnerConfig({
    OWNER_EMAILS: `not-an-email, ${OWNER_EMAIL}`,
    OWNER_USER_IDS: '',
  });
  assert.equal(malformedEmailConfig.isValid, false);
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-confirmed'], malformedEmailConfig),
    false
  );

  const malformedUuidConfig = parseOwnerConfig({
    OWNER_EMAILS: OWNER_EMAIL,
    OWNER_USER_IDS: 'not-a-uuid',
  });
  assert.equal(malformedUuidConfig.isValid, false);
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-confirmed'], malformedUuidConfig),
    false
  );

  const emailConfig = parseOwnerConfig({
    OWNER_EMAILS: `  ${OWNER_EMAIL.toUpperCase()}  , other@coursology-test.example `,
    OWNER_USER_IDS: '',
  });
  assert.equal(emailConfig.isValid, true);
  assert.equal(emailConfig.isConfigured, true);
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-confirmed'], emailConfig),
    true
  );
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-unconfirmed'], emailConfig),
    false
  );
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-forged-metadata'], emailConfig),
    false
  );

  const uuidConfig = parseOwnerConfig({
    OWNER_EMAILS: '',
    OWNER_USER_IDS: `  ${OWNER_UUID.toUpperCase()}  `,
  });
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-owner-confirmed'], uuidConfig),
    true
  );
  assert.equal(
    isVerifiedOwner(USERS_BY_TOKEN['token-regular'], uuidConfig),
    false
  );
});

const MOCK_SERVICE_ROLE_JWT = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test-mock' })).toString('base64url'),
  'mock-sig',
].join('.');

test('Express authorization middleware protects all 4 admin endpoints end-to-end', async () => {
  const mockSupabase = await startMockSupabaseServer();

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.SUPABASE_URL = mockSupabase.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.OWNER_EMAILS = '';
  process.env.OWNER_USER_IDS = '';

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();

  const apiServer = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const apiPort = (apiServer.address() as AddressInfo).port;
  const apiBaseUrl = `http://127.0.0.1:${apiPort}`;

  const callEndpoint = async (
    endpointPath: string,
    token?: string,
    body: Record<string, unknown> = {}
  ) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Is-Owner': 'true',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`${apiBaseUrl}${endpointPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  };

  try {
    // 1. Unauthenticated requests -> HTTP 401 on every protected endpoint
    for (const ep of PROTECTED_ENDPOINTS) {
      const resp = await callEndpoint(ep.path, undefined, ep.validBody);
      assert.equal(resp.status, 401, `Expected 401 for unauthenticated ${ep.path}`);
    }

    // 4. Missing OWNER_EMAILS and OWNER_USER_IDS -> nobody gets owner privileges
    process.env.OWNER_EMAILS = '';
    process.env.OWNER_USER_IDS = '';
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-owner-confirmed' },
      });
      assert.equal(sessionResp.status, 200);
      const sessionData = (await sessionResp.json()) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, false);

      for (const ep of PROTECTED_ENDPOINTS) {
        const resp = await callEndpoint(
          ep.path,
          'token-owner-confirmed',
          ep.validBody
        );
        assert.equal(
          resp.status,
          403,
          `Expected 403 when owner config missing for ${ep.path}`
        );
      }
    }

    // Invalid owner configuration -> fail closed (HTTP 500 on protected routes, isOwner=false)
    process.env.OWNER_EMAILS = 'invalid-email-entry';
    process.env.OWNER_USER_IDS = '';
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-owner-confirmed' },
      });
      const sessionData = (await sessionResp.json()) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, false);

      const resp = await callEndpoint(
        '/api/qbanks/publish',
        'token-owner-confirmed',
        PROTECTED_ENDPOINTS[0].validBody
      );
      assert.equal(resp.status, 500);
    }

    // Configure valid normalized OWNER_EMAILS
    process.env.OWNER_EMAILS = `  ${OWNER_EMAIL.toUpperCase()}  `;
    process.env.OWNER_USER_IDS = '';

    // 2. Authenticated regular user -> HTTP 403 on every protected endpoint & isOwner=false
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-regular' },
      });
      const sessionText = await sessionResp.text();
      assert.equal(sessionText.includes(OWNER_EMAIL), false);
      const sessionData = JSON.parse(sessionText) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, false);

      for (const ep of PROTECTED_ENDPOINTS) {
        const resp = await callEndpoint(ep.path, 'token-regular', ep.validBody);
        assert.equal(resp.status, 403, `Expected 403 for regular user on ${ep.path}`);
      }
    }

    // 5. Unverified owner email -> HTTP 403 on every protected endpoint & isOwner=false
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-owner-unconfirmed' },
      });
      const sessionData = (await sessionResp.json()) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, false);

      for (const ep of PROTECTED_ENDPOINTS) {
        const resp = await callEndpoint(
          ep.path,
          'token-owner-unconfirmed',
          ep.validBody
        );
        assert.equal(
          resp.status,
          403,
          `Expected 403 for unverified owner email on ${ep.path}`
        );
      }
    }

    // 6. Forged user_metadata/app_metadata role or client isOwner=true -> HTTP 403 & isOwner=false
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-forged-metadata' },
      });
      const sessionData = (await sessionResp.json()) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, false);

      for (const ep of PROTECTED_ENDPOINTS) {
        const resp = await callEndpoint(ep.path, 'token-forged-metadata', {
          ...ep.validBody,
          isOwner: true,
          userId: OWNER_UUID,
        });
        assert.equal(
          resp.status,
          403,
          `Expected 403 for forged metadata/body on ${ep.path}`
        );
      }
    }

    // 3. Authenticated configured owner (confirmed email) -> passes owner middleware
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-owner-confirmed' },
      });
      const sessionText = await sessionResp.text();
      assert.equal(sessionText.includes('OWNER_EMAILS'), false);
      assert.equal(sessionText.includes('OWNER_USER_IDS'), false);
      const sessionData = JSON.parse(sessionText) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, true);

      for (const ep of PROTECTED_ENDPOINTS) {
        const resp = await callEndpoint(
          ep.path,
          'token-owner-confirmed',
          ep.validBody
        );
        assert.equal(
          resp.status,
          200,
          `Expected 200 for verified owner on ${ep.path}, got ${resp.status}`
        );
      }
    }

    // 3b. Authenticated configured owner via OWNER_USER_IDS (even when OWNER_EMAILS is empty)
    process.env.OWNER_EMAILS = '';
    process.env.OWNER_USER_IDS = OWNER_UUID;
    {
      const sessionResp = await fetch(`${apiBaseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer token-owner-confirmed' },
      });
      const sessionData = (await sessionResp.json()) as {
        user: { isOwner?: boolean };
      };
      assert.equal(sessionData.user.isOwner, true);

      const resp = await callEndpoint(
        '/api/qbanks/publish',
        'token-owner-confirmed',
        PROTECTED_ENDPOINTS[0].validBody
      );
      assert.equal(resp.status, 200);
    }
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) =>
      mockSupabase.server.close(() => resolve())
    );
  }
});

test('Ordinary user login no longer triggers automatic shared QBank seeding in src/App.tsx', async () => {
  const appSource = await fs.readFile(
    path.resolve(process.cwd(), 'src/App.tsx'),
    'utf8'
  );
  assert.equal(appSource.includes('ensureUWorldSampleInSupabase'), false);
  assert.equal(appSource.includes('/api/qbanks/seed-uworld-sample'), false);
  // Paid public SQLite banks are no longer auto-fetched anonymously on boot
  assert.equal(appSource.includes("fetch('/uworld-sample.sqlite')"), false);
});
