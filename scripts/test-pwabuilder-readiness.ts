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
import { PWA_MANIFEST } from '../pwaManifest.ts';

test('Web App Manifest and public assets meet PWABuilder Android APK requirements', async () => {
  assert.equal(PWA_MANIFEST.id, '/');
  assert.equal(PWA_MANIFEST.start_url, '/stepflow');
  assert.equal(PWA_MANIFEST.scope, '/');
  assert.equal(PWA_MANIFEST.display, 'standalone');
  assert.equal(PWA_MANIFEST.prefer_related_applications, false);
  assert.ok(PWA_MANIFEST.short_name.length <= 12);

  // Separate 'any' and 'maskable' icons including 192x192 & 512x512
  const any192 = PWA_MANIFEST.icons.find(
    (i) => i.sizes === '192x192' && i.purpose === 'any'
  );
  const any512 = PWA_MANIFEST.icons.find(
    (i) => i.sizes === '512x512' && i.purpose === 'any'
  );
  const mask512 = PWA_MANIFEST.icons.find(
    (i) => i.sizes === '512x512' && i.purpose === 'maskable'
  );
  assert.ok(any192);
  assert.ok(any512);
  assert.ok(mask512);

  // Narrow & wide screenshots required for richer install / PWABuilder scoring
  const narrowShot = PWA_MANIFEST.screenshots.find(
    (s) => s.form_factor === 'narrow'
  );
  const wideShot = PWA_MANIFEST.screenshots.find(
    (s) => s.form_factor === 'wide'
  );
  assert.ok(narrowShot);
  assert.ok(wideShot);
  assert.ok(PWA_MANIFEST.shortcuts.length >= 2);

  // Ensure every referenced asset file exists inside public/
  const publicDir = path.resolve(process.cwd(), 'public');
  const assetRelPaths = [
    ...PWA_MANIFEST.icons.map((i) => i.src),
    ...PWA_MANIFEST.screenshots.map((s) => s.src),
    ...PWA_MANIFEST.shortcuts.flatMap((sc) => sc.icons.map((i) => i.src)),
    '/apple-touch-icon.png',
    '/icon.svg',
    '/.well-known/assetlinks.json',
  ];
  for (const rel of assetRelPaths) {
    const abs = path.join(publicDir, rel.replace(/^\//, ''));
    const stat = await fs.stat(abs);
    assert.ok(stat.isFile() && stat.size > 0, `Missing PWA asset: ${rel}`);
  }
});

test('built dist/manifest.webmanifest and dist/sw.js preserve PWABuilder configuration', async () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  const rawManifest = await fs.readFile(path.join(distDir, 'manifest.webmanifest'), 'utf8');
  const parsed = JSON.parse(rawManifest) as Record<string, unknown>;
  assert.equal(parsed.id, '/');
  assert.equal(parsed.display, 'standalone');
  assert.equal(parsed.prefer_related_applications, false);
  assert.ok(Array.isArray(parsed.screenshots) && parsed.screenshots.length >= 2);
  assert.ok(Array.isArray(parsed.shortcuts) && parsed.shortcuts.length >= 2);

  const swCode = await fs.readFile(path.join(distDir, 'sw.js'), 'utf8');
  assert.ok(
    swCode.includes('well-known'),
    'Service worker navigateFallbackDenylist must exclude /.well-known/'
  );
});

test('Digital Asset Links endpoint and Owner APK configuration routes work end-to-end', async () => {
  const OWNER_EMAIL = 'owner-pwa-test@coursology-test.example';
  const MOCK_SERVICE_JWT = [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ role: 'service_role', iss: 'test' })).toString('base64url'),
    'sig',
  ].join('.');

  const mockUsers: Record<string, Record<string, unknown>> = {
    'tok-owner': {
      id: '11111111-1111-4111-8111-111111111111',
      aud: 'authenticated',
      role: 'authenticated',
      email: OWNER_EMAIL,
      email_confirmed_at: '2026-01-01T00:00:00Z',
    },
    'tok-student': {
      id: '22222222-2222-4222-8222-222222222222',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'student-pwa@coursology-test.example',
      email_confirmed_at: '2026-01-01T00:00:00Z',
    },
  };
  let storedAssetLinksRow: Record<string, unknown> | null = null;

  const mockSb = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const rawBody = Buffer.concat(chunks).toString('utf8');

    if (req.method === 'GET' && url.pathname === '/auth/v1/user') {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const u = mockUsers[tok];
      res.writeHead(u ? 200 : 401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(u || { message: 'Invalid token' }));
      return;
    }

    if (url.pathname === '/rest/v1/pwa_android_assetlinks') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(storedAssetLinksRow ? storedAssetLinksRow : null));
        return;
      }
      if (req.method === 'POST' || req.method === 'PATCH') {
        const parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
        storedAssetLinksRow = Array.isArray(parsed) ? parsed[0] : parsed;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([storedAssetLinksRow]));
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });
  await new Promise<void>((resolve) => mockSb.listen(0, '127.0.0.1', () => resolve()));
  const mockSbUrl = `http://127.0.0.1:${(mockSb.address() as AddressInfo).port}`;

  const publicAssetLinksPath = path.resolve(process.cwd(), 'public/.well-known/assetlinks.json');
  const distAssetLinksPath = path.resolve(process.cwd(), 'dist/.well-known/assetlinks.json');
  const prevPublicAssetLinks = await fs.readFile(publicAssetLinksPath, 'utf8').catch(() => '[]\n');
  const prevDistAssetLinks = await fs.readFile(distAssetLinksPath, 'utf8').catch(() => null);

  const prevEnv = {
    COURSOLOGY_TEST_NO_LISTEN: process.env.COURSOLOGY_TEST_NO_LISTEN,
    COURSOLOGY_SILENT_LOGS: process.env.COURSOLOGY_SILENT_LOGS,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    APP_OWNER_EMAIL: process.env.APP_OWNER_EMAIL,
    OWNER_EMAILS: process.env.OWNER_EMAILS,
    SESSION_SECRET: process.env.SESSION_SECRET,
    PWA_ANDROID_PACKAGE_NAME: process.env.PWA_ANDROID_PACKAGE_NAME,
    PWA_ANDROID_SHA256_FINGERPRINTS: process.env.PWA_ANDROID_SHA256_FINGERPRINTS,
  };

  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.COURSOLOGY_SILENT_LOGS = '1';
  process.env.SUPABASE_URL = mockSbUrl;
  process.env.SUPABASE_ANON_KEY = 'anon-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_JWT;
  process.env.APP_OWNER_EMAIL = OWNER_EMAIL;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.SESSION_SECRET = 'pwa-readiness-test-session-secret-32c!';
  delete process.env.PWA_ANDROID_PACKAGE_NAME;
  delete process.env.PWA_ANDROID_SHA256_FINGERPRINTS;

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // 0. Manifest endpoint serves name, short_name, and description cleanly with manifest+json MIME + CORS
    for (const manifestPath of ['/manifest.webmanifest', '/manifest.json']) {
      const resManifest = await fetch(`${baseUrl}${manifestPath}`, {
        headers: { Origin: 'https://www.pwabuilder.com' },
      });
      assert.equal(resManifest.status, 200);
      assert.equal(resManifest.headers.get('access-control-allow-origin'), '*');
      assert.match(
        String(resManifest.headers.get('content-type') || ''),
        /application\/manifest\+json/
      );
      const manifestJson = (await resManifest.json()) as {
        name?: string;
        short_name?: string;
        description?: string;
      };
      assert.equal(manifestJson.name, 'StepFlow');
      assert.equal(manifestJson.short_name, 'StepFlow');
      assert.ok(
        typeof manifestJson.description === 'string' && manifestJson.description.length > 20
      );
    }

    // 1. Default empty assetlinks.json when env/db/file not yet configured
    const resDefault = await fetch(`${baseUrl}/.well-known/assetlinks.json`, {
      headers: { Origin: 'https://www.pwabuilder.com' },
    });
    assert.equal(resDefault.status, 200);
    assert.equal(resDefault.headers.get('access-control-allow-origin'), '*');
    assert.match(String(resDefault.headers.get('content-type') || ''), /application\/json/);
    assert.deepEqual(await resDefault.json(), []);

    // 2. Non-owner is blocked 403 from GET/PUT /api/admin/pwa-assetlinks
    const resStudentGet = await fetch(`${baseUrl}/api/admin/pwa-assetlinks`, {
      headers: { Authorization: 'Bearer tok-student' },
    });
    assert.equal(resStudentGet.status, 403);

    const resStudentPut = await fetch(`${baseUrl}/api/admin/pwa-assetlinks`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok-student',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        packageName: 'com.coursology.usmleqbank',
        sha256Fingerprints:
          'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
      }),
    });
    assert.equal(resStudentPut.status, 403);

    // 3. Invalid SHA-256 fingerprint & malformed raw JSON return 400
    const resBadFp = await fetch(`${baseUrl}/api/admin/pwa-assetlinks`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok-owner',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        packageName: 'com.coursology.usmleqbank',
        sha256Fingerprints: 'NOT-A-VALID-SHA256',
      }),
    });
    assert.equal(resBadFp.status, 400);

    // 4. Owner saves pasted raw PWABuilder assetlinks.json -> immediately served on /.well-known/assetlinks.json
    const sampleRawAssetLinks = JSON.stringify([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.coursology.qbank',
          sha256_cert_fingerprints: [
            '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
          ],
        },
      },
    ]);
    const resOwnerPut = await fetch(`${baseUrl}/api/admin/pwa-assetlinks`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok-owner',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ assetlinksJson: sampleRawAssetLinks }),
    });
    assert.equal(resOwnerPut.status, 200);
    const putPayload = (await resOwnerPut.json()) as {
      configured: boolean;
      packageName: string;
      sha256Fingerprints: string[];
    };
    assert.equal(putPayload.configured, true);
    assert.equal(putPayload.packageName, 'com.coursology.qbank');
    assert.equal(
      putPayload.sha256Fingerprints[0],
      '11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF:11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF'
    );

    const resAfterOwnerPut = await fetch(`${baseUrl}/.well-known/assetlinks.json`);
    assert.equal(resAfterOwnerPut.status, 200);
    const servedAfterPut = (await resAfterOwnerPut.json()) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    assert.equal(servedAfterPut.length, 1);
    assert.equal(servedAfterPut[0].target.package_name, 'com.coursology.qbank');

    // 5. Env override takes precedence when configured
    process.env.PWA_ANDROID_PACKAGE_NAME = 'com.coursology.usmleqbank';
    process.env.PWA_ANDROID_SHA256_FINGERPRINTS =
      'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';

    const resDynamic = await fetch(`${baseUrl}/.well-known/assetlinks.json`);
    assert.equal(resDynamic.status, 200);
    const body = (await resDynamic.json()) as Array<{
      relation: string[];
      target: {
        namespace: string;
        package_name: string;
        sha256_cert_fingerprints: string[];
      };
    }>;
    assert.equal(body.length, 1);
    assert.deepEqual(body[0].relation, ['delegate_permission/common.handle_all_urls']);
    assert.equal(body[0].target.namespace, 'android_app');
    assert.equal(body[0].target.package_name, 'com.coursology.usmleqbank');
    assert.equal(body[0].target.sha256_cert_fingerprints.length, 1);
  } finally {
    await fs.writeFile(publicAssetLinksPath, prevPublicAssetLinks, 'utf8');
    if (prevDistAssetLinks !== null) {
      await fs.writeFile(distAssetLinksPath, prevDistAssetLinks, 'utf8');
    }
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockSb.close(() => resolve()));
  }
});
