/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import {
  addCalendarMonths,
  calculateManualQuote,
  formatMinorUnits,
  loadBankTransferConfig,
  loadManualPricingConfig,
  loadQBankAddonPricing,
  parseDecimalToMinorUnits,
} from '../server/manualPricing.ts';
import {
  generateCryptographicSerialCode,
  hashSerialCode,
  maskSerialPrefix,
  normalizeSerialInput,
  resetSerialAttemptLockoutsForTests,
} from '../server/serials.ts';
import {
  buildUserEntitlement,
  normalizePlanTier,
  normalizeSubscriptionRecord,
} from '../server/entitlements.ts';
import { redactSensitiveData, resetOperationalTelemetryForTests } from '../server/monitoring.ts';
import { setEmailAdapterForTests, type EmailMessagePayload } from '../server/email.ts';

const OWNER_EMAIL = 'owner@coursology-test.example';
const OWNER_UUID = '11111111-1111-4111-8111-111111111111';
const STAFF_UUID = '22222222-2222-4222-8222-222222222222';
const STUDENT1_UUID = '33333333-3333-4333-8333-333333333333';
const STUDENT2_UUID = '44444444-4444-4444-8444-444444444444';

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
    user_metadata: { full_name: 'Site Owner' },
  },
  'tok-staff': {
    id: STAFF_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'staff@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Verification Assistant' },
  },
  'tok-student1': {
    id: STUDENT1_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student1@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Student One' },
  },
  'tok-student2': {
    id: STUDENT2_UUID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student2@coursology-test.example',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    confirmed_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
    user_metadata: { full_name: 'Student Two' },
  },
};

const MINI_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function startManualLicensingMockSupabase(): Promise<{
  server: http.Server;
  baseUrl: string;
  state: {
    catalog: Array<Record<string, unknown>>;
    staffRoles: Array<Record<string, unknown>>;
    bankConfig: Array<Record<string, unknown>>;
    manualPricing: Array<Record<string, unknown>>;
    addonPricing: Array<Record<string, unknown>>;
    pricingHistory: Array<Record<string, unknown>>;
    paymentRequests: Array<Record<string, unknown>>;
    verificationLogs: Array<Record<string, unknown>>;
    serials: Array<Record<string, unknown>>;
    qbankEntitlements: Array<Record<string, unknown>>;
    renewalHistory: Array<Record<string, unknown>>;
    subscriptions: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    emailNotifications: Array<Record<string, unknown>>;
    operationalEvents: Array<Record<string, unknown>>;
    storageObjects: Map<string, { contentType: string; bytes: Buffer }>;
  };
}> {
  const nowIso = new Date().toISOString();
  const state = {
    catalog: [
      { slug: 'step1-cardiology', name: 'Step 1 Cardiology', step: 'Step 1', question_count: 150, required_plan: 'basic', is_published: true },
      { slug: 'step1-pulmonary', name: 'Step 1 Pulmonary', step: 'Step 1', question_count: 120, required_plan: 'basic', is_published: true },
      { slug: 'step1-neurology', name: 'Step 1 Neurology', step: 'Step 1', question_count: 140, required_plan: 'basic', is_published: true },
      { slug: 'step1-renal', name: 'Step 1 Renal Add-on', step: 'Step 1', question_count: 110, required_plan: 'pro', is_published: true },
    ] as Array<Record<string, unknown>>,
    staffRoles: [] as Array<Record<string, unknown>>,
    bankConfig: [
      {
        id: 'default',
        bank_name: '',
        account_title: '',
        account_number_or_iban: '',
        branch_or_routing: '',
        transfer_instructions: '',
        supported_methods: ['Bank Transfer / IBFT', 'RAAST'],
        reference_instructions: 'Include Request ID',
        support_contact: '',
        payment_qr_image_url: null,
        updated_at: nowIso,
      },
    ] as Array<Record<string, unknown>>,
    manualPricing: [
      {
        id: 'default',
        currency: 'PKR',
        minor_unit_scale: 100,
        price_6m_minor: null,
        price_1y_minor: null,
        price_2y_minor: null,
        duration_6m_enabled: true,
        duration_1y_enabled: true,
        duration_2y_enabled: true,
        included_qbank_slugs: [],
        renewal_policy: 'extend_from_expiry',
        version: 1,
        updated_at: nowIso,
      },
    ] as Array<Record<string, unknown>>,
    addonPricing: [] as Array<Record<string, unknown>>,
    pricingHistory: [] as Array<Record<string, unknown>>,
    paymentRequests: [] as Array<Record<string, unknown>>,
    verificationLogs: [] as Array<Record<string, unknown>>,
    serials: [] as Array<Record<string, unknown>>,
    qbankEntitlements: [] as Array<Record<string, unknown>>,
    renewalHistory: [] as Array<Record<string, unknown>>,
    subscriptions: [
      {
        user_id: OWNER_UUID,
        email: OWNER_EMAIL,
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        updated_at: nowIso,
      },
      {
        user_id: STAFF_UUID,
        email: 'staff@coursology-test.example',
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        updated_at: nowIso,
      },
      {
        user_id: STUDENT1_UUID,
        email: 'student1@coursology-test.example',
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        updated_at: nowIso,
      },
      {
        user_id: STUDENT2_UUID,
        email: 'student2@coursology-test.example',
        plan_name: 'Free',
        status: 'active',
        allowed_qbanks: [],
        expires_at: null,
        updated_at: nowIso,
      },
    ] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    emailNotifications: [] as Array<Record<string, unknown>>,
    operationalEvents: [] as Array<Record<string, unknown>>,
    storageObjects: new Map<string, { contentType: string; bytes: Buffer }>(),
  };

  function getTable(name: string): Array<Record<string, unknown>> {
    switch (name) {
      case 'qbank_catalog':
        return state.catalog;
      case 'staff_roles':
        return state.staffRoles;
      case 'bank_transfer_config':
        return state.bankConfig;
      case 'manual_pricing_config':
        return state.manualPricing;
      case 'qbank_addon_pricing':
        return state.addonPricing;
      case 'manual_pricing_history':
        return state.pricingHistory;
      case 'manual_payment_requests':
        return state.paymentRequests;
      case 'payment_verification_logs':
        return state.verificationLogs;
      case 'subscription_serials':
        return state.serials;
      case 'subscription_qbank_entitlements':
        return state.qbankEntitlements;
      case 'subscription_renewal_history':
        return state.renewalHistory;
      case 'user_subscriptions':
        return state.subscriptions;
      case 'subscription_audit_logs':
        return state.auditLogs;
      case 'email_notifications':
        return state.emailNotifications;
      case 'app_operational_events':
        return state.operationalEvents;
      default:
        return [];
    }
  }

  function applyFilters(rows: Array<Record<string, unknown>>, url: URL) {
    let out = [...rows];
    for (const [k, rawVal] of url.searchParams.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        const inner = rawVal.replace(/^\(/, '').replace(/\)$/, '');
        const clauses = inner.split(',');
        out = out.filter((row) =>
          clauses.some((clause) => {
            const mEq = clause.match(/^([^.]+)\.eq\.(.+)$/);
            if (mEq) return String(row[mEq[1]] ?? '') === mEq[2];
            const mIlike = clause.match(/^([^.]+)\.ilike\.(.+)$/);
            if (mIlike) {
              const needle = mIlike[2].replace(/%/g, '').toLowerCase();
              return String(row[mIlike[1]] ?? '').toLowerCase().includes(needle);
            }
            return false;
          })
        );
        continue;
      }
      if (rawVal.startsWith('eq.')) {
        const val = rawVal.slice(3);
        out = out.filter((r) => String(r[k] ?? '') === val);
      } else if (rawVal.startsWith('ilike.')) {
        const needle = rawVal.slice(6).replace(/%/g, '').toLowerCase();
        out = out.filter((r) => String(r[k] ?? '').toLowerCase() === needle);
      } else if (rawVal.startsWith('in.(') && rawVal.endsWith(')')) {
        const items = rawVal
          .slice(4, -1)
          .split(',')
          .map((s) => s.replace(/^"|"$/g, ''));
        out = out.filter((r) => items.includes(String(r[k] ?? '')));
      }
    }
    const orderParam = url.searchParams.get('order');
    if (orderParam) {
      const [col, dir] = orderParam.split('.');
      out.sort((a, b) => {
        const cmp = String(a[col] ?? '').localeCompare(String(b[col] ?? ''));
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    const limitParam = url.searchParams.get('limit');
    if (limitParam) {
      const n = Number(limitParam);
      if (Number.isFinite(n) && n > 0) out = out.slice(0, n);
    }
    return out;
  }

  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const rawBuf = Buffer.concat(chunks);
      const rawBody = rawBuf.toString('utf8');

      // Auth endpoints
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

      if (req.method === 'GET' && url.pathname === '/auth/v1/admin/users') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ users: Object.values(USERS_BY_TOKEN) }));
        return;
      }

      if (url.pathname.startsWith('/auth/v1/admin/users/')) {
        const uid = url.pathname.split('/').pop() || '';
        const found = Object.values(USERS_BY_TOKEN).find((u) => u.id === uid);
        res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found ? { user: found } : { error: 'Not found' }));
        return;
      }

      // Mock Storage endpoints (/storage/v1/object/...)
      if (url.pathname.startsWith('/storage/v1/object/')) {
        const rel = url.pathname.replace('/storage/v1/object/', '');
        if (rel.startsWith('public/')) {
          const objKey = rel.slice('public/'.length);
          const stored = state.storageObjects.get(objKey);
          if (!stored) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not found' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': stored.contentType });
          res.end(stored.bytes);
          return;
        }
        if (req.method === 'POST' || req.method === 'PUT') {
          state.storageObjects.set(rel, {
            contentType: String(req.headers['content-type'] || 'application/octet-stream'),
            bytes: rawBuf,
          });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ Key: rel }));
          return;
        }
        if (req.method === 'GET') {
          const stored = state.storageObjects.get(rel);
          if (!stored) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Object not found' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': stored.contentType });
          res.end(stored.bytes);
          return;
        }
      }

      // Force REST fallback in serials.ts so concurrency/CAS/expiry logic executes deterministically
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'PGRST202', message: 'RPC mocked out to exercise CAS fallback' }));
        return;
      }

      if (url.pathname.startsWith('/rest/v1/')) {
        const tableName = url.pathname.replace('/rest/v1/', '');
        const table = getTable(tableName);
        const accept = String(req.headers.accept || '');
        const single = accept.includes('application/vnd.pgrst.object+json');
        const prefer = String(req.headers.prefer || '');

        if (req.method === 'GET' || req.method === 'HEAD') {
          const filtered = applyFilters(table, url);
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
              const conflictKeys = conflictCol.split(',').map((s) => s.trim());
              const existingIdx = table.findIndex((r) =>
                conflictKeys.every((ck) => String(r[ck] ?? '') === String(row[ck] ?? ''))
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
            // Enforce partial unique constraint: one active/redeemed serial per payment_request_id
            if (
              tableName === 'subscription_serials' &&
              row.payment_request_id &&
              ['generated', 'issued', 'redeemed'].includes(String(row.status)) &&
              table.some(
                (r) =>
                  r.payment_request_id === row.payment_request_id &&
                  ['generated', 'issued', 'redeemed'].includes(String(r.status))
              )
            ) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ code: '23505', message: 'duplicate active serial for payment request' }));
              return;
            }
            if (
              tableName === 'subscription_serials' &&
              table.some((r) => r.serial_hash === row.serial_hash)
            ) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ code: '23505', message: 'duplicate serial hash' }));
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
          const targets = applyFilters(table, url);
          for (const t of targets) {
            Object.assign(t, patch);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(single ? targets[0] || null : targets));
          return;
        }

        if (req.method === 'DELETE') {
          const targets = applyFilters(table, url);
          const targetSet = new Set(targets);
          for (let i = table.length - 1; i >= 0; i -= 1) {
            if (targetSet.has(table[i])) table.splice(i, 1);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(targets));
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

test('pure integer pricing parser, calendar month math, and bundle entitlements work accurately', () => {
  assert.equal(parseDecimalToMinorUnits('15000.50', 100), 1500050);
  assert.equal(parseDecimalToMinorUnits('15000', 1), 15000);
  assert.equal(parseDecimalToMinorUnits('15.50', 1), null);
  assert.equal(parseDecimalToMinorUnits('15.999', 100), null);
  assert.equal(formatMinorUnits(1500000, 'PKR', 100), 'PKR 15,000');
  assert.equal(formatMinorUnits(1500050, 'PKR', 100), 'PKR 15,000.50');

  // Month-end clamping across standard & leap years
  const jan31NonLeap = new Date('2025-01-31T10:15:00.000Z');
  assert.equal(
    addCalendarMonths(jan31NonLeap, 1).toISOString(),
    '2025-02-28T10:15:00.000Z'
  );
  assert.equal(
    addCalendarMonths(jan31NonLeap, 6).toISOString(),
    '2025-07-31T10:15:00.000Z'
  );
  const jan31Leap = new Date('2024-01-31T10:15:00.000Z');
  assert.equal(
    addCalendarMonths(jan31Leap, 1).toISOString(),
    '2024-02-29T10:15:00.000Z'
  );
  assert.equal(
    addCalendarMonths(new Date('2024-02-29T12:00:00.000Z'), 12).toISOString(),
    '2025-02-28T12:00:00.000Z'
  );

  // Entitlement rules for 'bundle' tier + preservation of 'pro'
  assert.equal(normalizePlanTier('Standard Bundle'), 'bundle');
  assert.equal(normalizePlanTier('Pro'), 'pro');
  const futureExpiry = new Date(Date.now() + 90 * 86400_000).toISOString();
  const bundleUser = USERS_BY_TOKEN['tok-student1'];
  const bundleEnt = buildUserEntitlement({
    user: bundleUser,
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'Standard Bundle',
      status: 'active',
      allowed_qbanks: ['step1-cardiology', 'step1-pulmonary'],
      expires_at: futureExpiry,
    }),
  });
  assert.equal(
    bundleEnt.canAccessQbank('step1-cardiology', {
      slug: 'step1-cardiology',
      is_published: true,
      access_type: 'paid',
      required_plan: 'pro',
    }),
    true
  );
  assert.equal(
    bundleEnt.canAccessQbank('step1-neurology', {
      slug: 'step1-neurology',
      is_published: true,
      access_type: 'paid',
      required_plan: 'basic',
    }),
    false
  );
  const proEnt = buildUserEntitlement({
    user: bundleUser,
    isOwner: false,
    subscription: normalizeSubscriptionRecord({
      plan_name: 'Pro',
      status: 'active',
      allowed_qbanks: [],
      expires_at: futureExpiry,
    }),
  });
  assert.equal(
    proEnt.canAccessQbank('step1-cardiology', {
      slug: 'step1-cardiology',
      is_published: true,
      access_type: 'paid',
      required_plan: 'basic',
    }),
    true
  );

  // Server quote validation: rejects overlapping add-ons and missing 3 included QBanks
  const quoteBadIncluded = calculateManualQuote({
    config: {
      currency: 'PKR',
      minorUnitScale: 100,
      price6mMinor: 1000000,
      price1yMinor: 1800000,
      price2yMinor: 3000000,
      duration6mEnabled: true,
      duration1yEnabled: true,
      duration2yEnabled: true,
      includedQbankSlugs: ['step1-cardiology', 'step1-pulmonary'],
      renewalPolicy: 'extend_from_expiry',
      version: 1,
      updatedAt: null,
    },
    addonPricing: [],
    requestType: 'new',
    durationCode: '1y',
  });
  assert.equal(quoteBadIncluded.ok, false);

  const quoteGood = calculateManualQuote({
    config: {
      currency: 'PKR',
      minorUnitScale: 100,
      price6mMinor: 1000000,
      price1yMinor: 1800000,
      price2yMinor: 3000000,
      duration6mEnabled: true,
      duration1yEnabled: true,
      duration2yEnabled: true,
      includedQbankSlugs: ['step1-cardiology', 'step1-pulmonary', 'step1-neurology'],
      renewalPolicy: 'extend_from_expiry',
      version: 2,
      updatedAt: null,
    },
    addonPricing: [
      {
        qbankSlug: 'step1-renal',
        addonPriceMinor: 400000,
        isAvailable: true,
        isAddonEnabled: true,
        requiredPlan: 'pro',
        isActive: true,
      },
    ],
    requestType: 'new',
    durationCode: '1y',
    selectedAddonSlugs: ['step1-renal'],
  });
  assert.equal(quoteGood.ok, true);
  assert.equal(quoteGood.baseAmountMinor, 1800000);
  assert.equal(quoteGood.addonsAmountMinor, 400000);
  assert.equal(quoteGood.totalAmountMinor, 2200000);
});

test('cryptographic serial generation, normalization, hashing, and log redaction', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    const s = generateCryptographicSerialCode();
    assert.match(s, /^QB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.equal(seen.has(s), false);
    seen.add(s);

    const normalized = normalizeSerialInput(s.toLowerCase().replace(/-/g, ' '));
    assert.equal(normalized, s);
    assert.notEqual(hashSerialCode(s), s);
    assert.ok(maskSerialPrefix(s).includes('****-****'));
  }

  // Monitoring redaction masks raw serials but keeps serialPrefix
  const sampleSerial = generateCryptographicSerialCode();
  const masked = redactSensitiveData({
    serialPrefix: maskSerialPrefix(sampleSerial),
    serialCode: sampleSerial,
    account_number_or_iban: 'PK00MEZN000123456',
    detail: `Issued ${sampleSerial} cleanly`,
  }) as Record<string, unknown>;
  assert.equal(masked.serialCode, '[REDACTED]');
  assert.equal(masked.account_number_or_iban, '[REDACTED]');
  assert.equal(String(masked.serialPrefix).includes('****'), true);
  assert.equal(String(masked.detail).includes(sampleSerial), false);
});

test('end-to-end manual bank workflow, RBAC, serial issuance, concurrent race, reissue/revoke, and lockout', async () => {
  const mockSb = await startManualLicensingMockSupabase();
  const capturedEmails: EmailMessagePayload[] = [];
  setEmailAdapterForTests({
    name: 'mock-test-email',
    isConfigured: () => true,
    async send(msg) {
      capturedEmails.push(msg);
      return {
        configured: true,
        sent: true,
        statusCode: 200,
        provider: 'mock-test-email',
        messageId: `mock-${capturedEmails.length}`,
        message: 'Sent via mock email transport',
      };
    },
  });
  resetOperationalTelemetryForTests();
  resetSerialAttemptLockoutsForTests();

  process.env.NODE_ENV = 'test';
  process.env.COURSOLOGY_TEST_NO_LISTEN = '1';
  process.env.COURSOLOGY_SILENT_LOGS = '1';
  process.env.SUPABASE_URL = mockSb.baseUrl;
  process.env.SUPABASE_ANON_KEY = 'anon-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_ROLE_JWT;
  process.env.APP_OWNER_EMAIL = OWNER_EMAIL;
  process.env.OWNER_EMAILS = OWNER_EMAIL;
  process.env.SESSION_SECRET = 'manual-bank-serials-test-session-secret-32c!!';
  process.env.SERIAL_HMAC_SECRET = 'manual-bank-serials-hmac-secret-32c!!';
  process.env.EMAIL_PROVIDER = 'resend';
  process.env.EMAIL_FROM_ADDRESS = 'noreply@coursology-test.example';

  const { createApiApp } = await import('../server.ts');
  const app = createApiApp();
  const appServer = http.createServer(app);
  await new Promise<void>((resolve) => appServer.listen(0, '127.0.0.1', () => resolve()));
  const appBaseUrl = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;

  const apiCall = async (
    routePath: string,
    opts: { method?: string; token?: string; body?: unknown } = {}
  ) => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${appBaseUrl}${routePath}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await resp.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: resp.status, json, headers: resp.headers };
  };

  try {
    // 1. Assign payment_staff role (Owner-only) & verify student is denied 403
    const studentTryStaff = await apiCall('/api/admin/staff', {
      method: 'POST',
      token: 'tok-student1',
      body: { email: 'staff@coursology-test.example' },
    });
    assert.equal(studentTryStaff.status, 403);

    const ownerAssignStaff = await apiCall('/api/admin/staff', {
      method: 'POST',
      token: 'tok-owner',
      body: {
        email: 'staff@coursology-test.example',
        permissions: {
          reviewPayments: true,
          issueSerials: true,
          assignSerials: true,
          revokeSerials: true,
        },
      },
    });
    assert.equal(ownerAssignStaff.status, 201);

    // 2. Payment Staff is STRICTLY DENIED 403 on owner-only endpoints (pricing, bank, staff, QBank publish)
    for (const [method, endpoint, body] of [
      ['PUT', '/api/admin/manual-pricing', { currency: 'PKR', includedQbankSlugs: [] }],
      ['PUT', '/api/admin/bank-config', { bankName: 'Hack' }],
      ['GET', '/api/admin/staff', undefined],
      ['GET', '/api/admin/manual-payments/export', undefined],
      ['POST', '/api/qbanks/publish', { slug: 'evil' }],
    ] as const) {
      const denied = await apiCall(endpoint, { method, token: 'tok-staff', body });
      assert.equal(denied.status, 403, `Expected 403 for payment_staff on ${method} ${endpoint}`);
    }

    // 3. Owner enforces exact 3 included QBanks and saves valid pricing + bank details
    const badIncluded = await apiCall('/api/admin/manual-pricing', {
      method: 'PUT',
      token: 'tok-owner',
      body: {
        currency: 'PKR',
        price1yMinor: 2000000,
        includedQbankSlugs: ['step1-cardiology', 'step1-pulmonary'],
      },
    });
    assert.equal(badIncluded.status, 400);

    const savePricing = await apiCall('/api/admin/manual-pricing', {
      method: 'PUT',
      token: 'tok-owner',
      body: {
        currency: 'PKR',
        minorUnitScale: 100,
        price6mMinor: 1200000,
        price1yMinor: 2000000,
        price2yMinor: 3500000,
        includedQbankSlugs: ['step1-cardiology', 'step1-pulmonary', 'step1-neurology'],
        renewalPolicy: 'extend_from_expiry',
      },
    });
    assert.equal(savePricing.status, 200);

    const saveAddon = await apiCall('/api/admin/addon-pricing/step1-renal', {
      method: 'PUT',
      token: 'tok-owner',
      body: {
        addonPriceMinor: 500000,
        isAvailable: true,
        isAddonEnabled: true,
      },
    });
    assert.equal(saveAddon.status, 200);

    const saveBank = await apiCall('/api/admin/bank-config', {
      method: 'PUT',
      token: 'tok-owner',
      body: {
        bankName: 'Meezan Bank',
        accountTitle: 'Coursology Medical Ed',
        accountNumberOrIban: 'PK42MEZN0001122334455',
        branchOrRouting: '0102 Main',
        transferInstructions: 'Send IBFT and upload screenshot.',
      },
    });
    assert.equal(saveBank.status, 200);

    // Unauthenticated config must hide bank IBAN; authenticated gets full bank details
    const guestCfg = await apiCall('/api/billing/manual/config');
    assert.equal(guestCfg.status, 200);
    assert.equal(guestCfg.json.bankConfig.accountNumberOrIban, '');
    const authedCfg = await apiCall('/api/billing/manual/config', { token: 'tok-student1' });
    assert.equal(authedCfg.json.bankConfig.accountNumberOrIban, 'PK42MEZN0001122334455');

    // 4. Student request tampering check + valid proof & receipt submission
    const tampered = await apiCall('/api/billing/manual/requests', {
      method: 'POST',
      token: 'tok-student1',
      body: {
        requestType: 'new',
        durationCode: '1y',
        addonSlugs: ['step1-renal'],
        submittedAmountMinor: 100, // tampered!
        transactionReference: 'IBFT-TAMPER-1',
        paymentDate: '2026-12-10',
      },
    });
    assert.equal(tampered.status, 400);

    const submitOk = await apiCall('/api/billing/manual/requests', {
      method: 'POST',
      token: 'tok-student1',
      body: {
        requestType: 'new',
        durationCode: '1y',
        addonSlugs: ['step1-renal'],
        submittedAmountMinor: 2500000,
        transactionReference: 'IBFT-99001122',
        paymentDate: '2026-12-10',
        senderName: 'Student One',
        receiptBase64: MINI_PNG_BASE64,
      },
    });
    assert.equal(submitOk.status, 201);
    const req1Id = submitOk.json.request.id;
    assert.equal(submitOk.json.request.calculated_total_minor, 2500000);
    for (let attempt = 0; attempt < 25; attempt += 1) {
      if (capturedEmails.some((e) => e.to === 'student1@coursology-test.example')) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(capturedEmails.some((e) => e.to === 'student1@coursology-test.example'));

    // Duplicate reference detection across second user
    const dupSubmit = await apiCall('/api/billing/manual/requests', {
      method: 'POST',
      token: 'tok-student2',
      body: {
        requestType: 'new',
        durationCode: '6m',
        submittedAmountMinor: 1200000,
        transactionReference: 'IBFT-99001122',
        paymentDate: '2026-12-10',
      },
    });
    assert.equal(dupSubmit.status, 201);
    assert.equal(dupSubmit.json.request.duplicate_ref_flagged, true);

    // Receipt auth boundary: Student2 denied 403; Staff allowed 200
    const s2Receipt = await apiCall(`/api/billing/manual/requests/${req1Id}/receipt`, {
      token: 'tok-student2',
    });
    assert.equal(s2Receipt.status, 403);
    const staffReceipt = await apiCall(`/api/billing/manual/requests/${req1Id}/receipt`, {
      token: 'tok-staff',
    });
    assert.equal(staffReceipt.status, 200);

    // 5. Student CANNOT review or issue serial (403); Staff CANNOT issue before approval (400)
    const studentSelfApprove = await apiCall(`/api/staff/payment-requests/${req1Id}/review`, {
      method: 'POST',
      token: 'tok-student1',
      body: { decision: 'approve' },
    });
    assert.equal(studentSelfApprove.status, 403);

    const earlySerial = await apiCall(`/api/staff/payment-requests/${req1Id}/issue-serial`, {
      method: 'POST',
      token: 'tok-staff',
    });
    assert.equal(earlySerial.status, 400);

    // Staff workflow: under_review -> more_info_required -> student resubmit -> approve -> issue
    assert.equal(
      (
        await apiCall(`/api/staff/payment-requests/${req1Id}/review`, {
          method: 'POST',
          token: 'tok-staff',
          body: { decision: 'under_review' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiCall(`/api/staff/payment-requests/${req1Id}/review`, {
          method: 'POST',
          token: 'tok-staff',
          body: { decision: 'more_info_required', moreInfoMessage: 'Confirm bank sender name' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiCall(`/api/billing/manual/requests/${req1Id}/resubmit`, {
          method: 'POST',
          token: 'tok-student1',
          body: { senderName: 'Student One Verified' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiCall(`/api/staff/payment-requests/${req1Id}/review`, {
          method: 'POST',
          token: 'tok-staff',
          body: { decision: 'approve', staffNotes: 'Verified in bank statement' },
        })
      ).status,
      200
    );

    const issued = await apiCall(`/api/staff/payment-requests/${req1Id}/issue-serial`, {
      method: 'POST',
      token: 'tok-staff',
      body: { sendEmail: true },
    });
    assert.equal(issued.status, 201);
    const plainSerial = issued.json.serialCode as string;
    assert.match(plainSerial, /^QB-[2-9A-HJ-NP-Z]{4}-/);

    // Verify staff serial listing never exposes plaintext code or raw hash
    const staffSerialList = await apiCall('/api/staff/serials', { token: 'tok-staff' });
    assert.equal(staffSerialList.status, 200);
    assert.equal(JSON.stringify(staffSerialList.json).includes(plainSerial), false);

    // 6. Account binding & Concurrent Double-Redemption Race
    const wrongAccountValidate = await apiCall('/api/serials/validate', {
      method: 'POST',
      token: 'tok-student2',
      body: { serialCode: plainSerial },
    });
    assert.equal(wrongAccountValidate.status, 403);

    const preview = await apiCall('/api/serials/validate', {
      method: 'POST',
      token: 'tok-student1',
      body: { serialCode: plainSerial },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.preview.durationMonths, 12);

    const [redeemA, redeemB] = await Promise.all([
      apiCall('/api/serials/redeem', {
        method: 'POST',
        token: 'tok-student1',
        body: { serialCode: plainSerial },
      }),
      apiCall('/api/serials/redeem', {
        method: 'POST',
        token: 'tok-student1',
        body: { serialCode: plainSerial },
      }),
    ]);
    const statuses = [redeemA.status, redeemB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const s1Dash = await apiCall('/api/subscriptions/dashboard', { token: 'tok-student1' });
    assert.equal(s1Dash.status, 200);
    assert.equal(s1Dash.json.subscription.isActive, true);
    assert.equal(s1Dash.json.subscription.allowedQbanks.includes('step1-renal'), true);
    assert.equal(s1Dash.json.subscription.allowedQbanks.includes('step1-cardiology'), true);
    const firstExpiryMs = Date.parse(s1Dash.json.subscription.expiresAt);
    assert.ok(firstExpiryMs > Date.now());

    // 7. Reissue unused serial & verify old serial revoked + replacement renews from existing expiry
    const renewReq = await apiCall('/api/billing/manual/requests', {
      method: 'POST',
      token: 'tok-student1',
      body: {
        requestType: 'renewal',
        durationCode: '6m',
        submittedAmountMinor: 1200000,
        transactionReference: 'IBFT-RENEW-6M',
        paymentDate: '2026-12-10',
      },
    });
    assert.equal(renewReq.status, 201);
    const renewId = renewReq.json.request.id;
    await apiCall(`/api/staff/payment-requests/${renewId}/review`, {
      method: 'POST',
      token: 'tok-staff',
      body: { decision: 'approve' },
    });
    const issuedRenew = await apiCall(`/api/staff/payment-requests/${renewId}/issue-serial`, {
      method: 'POST',
      token: 'tok-staff',
    });
    const oldRenewSerial = issuedRenew.json.serialCode as string;
    const oldRenewId = issuedRenew.json.serial.id as string;

    const reissued = await apiCall(`/api/staff/serials/${oldRenewId}/reissue`, {
      method: 'POST',
      token: 'tok-staff',
    });
    assert.equal(reissued.status, 201);
    const newRenewSerial = reissued.json.serialCode as string;
    assert.notEqual(newRenewSerial, oldRenewSerial);

    // Old reissued serial is revoked and fails
    const tryOldRevoked = await apiCall('/api/serials/redeem', {
      method: 'POST',
      token: 'tok-student1',
      body: { serialCode: oldRenewSerial },
    });
    assert.equal(tryOldRevoked.status, 400);

    // Replacement serial succeeds and extends beyond firstExpiryMs cleanly (~6 months)
    const redeemRenew = await apiCall('/api/serials/redeem', {
      method: 'POST',
      token: 'tok-student1',
      body: { serialCode: newRenewSerial },
    });
    assert.equal(redeemRenew.status, 200);
    const extendedMs = Date.parse(redeemRenew.json.expiresAt);
    assert.ok(extendedMs > firstExpiryMs + 150 * 86400_000);

    // 8. Brute-force 5-attempt lockout on invalid serial guesses for student2
    resetSerialAttemptLockoutsForTests();
    for (let i = 0; i < 5; i += 1) {
      const badTry = await apiCall('/api/serials/validate', {
        method: 'POST',
        token: 'tok-student2',
        body: { serialCode: 'QB-2345-6789-ABCD-EFGH' },
      });
      assert.equal(badTry.status, 404);
    }
    const lockedOut = await apiCall('/api/serials/validate', {
      method: 'POST',
      token: 'tok-student2',
      body: { serialCode: 'QB-2345-6789-ABCD-EFGH' },
    });
    assert.equal(lockedOut.status, 429);

    // 9. Owner CSV Export works cleanly
    const csvResp = await apiCall('/api/admin/manual-payments/export', { token: 'tok-owner' });
    assert.equal(csvResp.status, 200);
    assert.ok(String(csvResp.json.raw || '').includes('IBFT-99001122'));
  } finally {
    await new Promise<void>((r) => appServer.close(() => r()));
    await new Promise<void>((r) => mockSb.server.close(() => r()));
    setEmailAdapterForTests(null);
  }
});
