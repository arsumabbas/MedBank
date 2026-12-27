/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import {
  resolveCatalogRequirement,
  resolveUserEntitlementFromClient,
  normalizePlanTier,
  normalizeSubscriptionRecord,
  type NormalizedSubscription,
  type UserEntitlement,
} from './server/entitlements.ts';
import { isVerifiedOwner, requireOwnerAuth } from './server/ownerAuth.ts';
import {
  createRequireStaffOrOwnerMiddleware,
  normalizeStaffPermissions,
  resolveActorRole,
  type StaffAuthedRequest,
} from './server/staffAuth.ts';
import {
  DURATION_LABELS,
  DURATION_MONTHS,
  calculateManualQuote,
  formatMinorUnits,
  loadBankTransferConfig,
  loadManualPricingConfig,
  loadQBankAddonPricing,
  normalizeCurrencyCode,
  type ManualRequestType,
  type RenewalPolicy,
  type SubscriptionDurationCode,
} from './server/manualPricing.ts';
import {
  SERIAL_PLAN_LABELS,
  generateCryptographicSerialCode,
  hashSerialCode,
  maskSerialPrefix,
  redeemSerialAtomic,
  resolveSerialPlanLabel,
  validateSerialForStudent,
} from './server/serials.ts';
import {
  SUBSCRIPTION_PLANS,
  applyVerifiedPaymentWebhookEvent,
  computeBillingOverview,
  formatMoneyCents,
  loadPricingCatalog,
  resolveBillingMode,
  resolveConfiguredPaymentProvider,
  serializeTransactionsCsv,
  type BillingInterval,
} from './server/payments.ts';
import {
  getPublicEmailConfigStatus,
  getPublicEmailSupportAddress,
  resolveConfiguredEmailProvider,
  runExpiryReminderJob,
  sendTransactionalEmail,
  verifyUnsubscribeToken,
} from './server/email.ts';
import {
  ERROR_CODES,
  getOperationalStatusSnapshot,
  recordOperationalEvent,
  requestCorrelationMiddleware,
} from './server/monitoring.ts';
import {
  createRateLimiter,
  securityHeadersMiddleware,
  staticQBankGuardMiddleware,
  strictCorsMiddleware,
} from './server/security.ts';
import {
  inspectAndValidateSqliteBuffer,
  MAX_SQLITE_UPLOAD_BYTES,
} from './server/sqliteValidator.ts';
import {
  MAX_APKG_UPLOAD_BYTES,
  parseApkgBuffer,
} from './server/apkgParser.ts';
import {
  deleteStoredApkgDeck,
  getStoredApkgDeck,
  listStoredApkgDecks,
  resolveStoredApkgMedia,
  saveParsedApkgResult,
} from './server/apkgStore.ts';
import {
  CREATE_SCHEMA_V2_SQL,
  inferMediaTypeFromMimeOrFilename,
  inferMimeTypeFromFilename,
  stripUserProgressFromSqliteBytes,
} from './src/lib/sqliteEngine.ts';
import type { QuestionMediaAttachment } from './src/types.ts';
import { PWA_MANIFEST } from './pwaManifest.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY?.trim() || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
const rawQbankBucket = process.env.SUPABASE_QBANK_BUCKET?.trim() || '';
const SUPABASE_QBANK_BUCKET =
  rawQbankBucket && !/^https?:\/\//i.test(rawQbankBucket) && !rawQbankBucket.includes('/')
    ? rawQbankBucket
    : 'qbanks';
const rawMediaBucket = process.env.SUPABASE_MEDIA_BUCKET?.trim() || '';
const SUPABASE_MEDIA_BUCKET =
  rawMediaBucket && !/^https?:\/\//i.test(rawMediaBucket) && !rawMediaBucket.includes('/')
    ? rawMediaBucket
    : 'qbank-media';
const AUTH_COOKIE_NAME = 'coursology_sb_token';
const SESSION_COOKIE_NAME = 'coursology_sb_session';

const EXPLICIT_SESSION_SECRET = (process.env.SESSION_SECRET || '').trim();
const HAS_EXPLICIT_SESSION_SECRET = EXPLICIT_SESSION_SECRET.length >= 16;
const SESSION_SECRET_MATERIAL = HAS_EXPLICIT_SESSION_SECRET
  ? EXPLICIT_SESSION_SECRET
  : SUPABASE_SERVICE_ROLE_KEY
  ? crypto
      .createHmac('sha256', SUPABASE_SERVICE_ROLE_KEY)
      .update('coursology:session-cookie-aes-256:v1')
      .digest('hex')
  : crypto.randomBytes(32).toString('hex');
const SESSION_AES_KEY = crypto
  .createHash('sha256')
  .update(SESSION_SECRET_MATERIAL)
  .digest();

const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes('your-project.supabase.co') &&
    !SUPABASE_ANON_KEY.includes('your-supabase-anon-key')
);

let serverSqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getServerSqlJs(): Promise<SqlJsStatic> {
  if (!serverSqlJsPromise) {
    const wasmPath = path.resolve(
      __dirname,
      'node_modules/sql.js/dist/sql-wasm.wasm'
    );
    serverSqlJsPromise = initSqlJs({
      locateFile: () => wasmPath,
    });
  }
  return serverSqlJsPromise;
}

function createAnonSupabaseClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function createUserSupabaseClient(accessToken: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function isValidServiceRoleKey(key: string): boolean {
  if (!key || /\s/.test(key)) return false;
  if (key.startsWith('sb_publishable_')) return false;
  if (key.startsWith('sb_secret_')) {
    return key.length > 'sb_secret_'.length;
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8')
      ) as { role?: string };
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}

function createServiceSupabaseClient(): SupabaseClient | null {
  const supabaseUrl = (process.env.SUPABASE_URL ?? SUPABASE_URL).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    !isValidServiceRoleKey(serviceRoleKey)
  ) {
    return null;
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function requireServiceSupabaseClient(res: Response): SupabaseClient | null {
  const serviceClient = createServiceSupabaseClient();
  if (!serviceClient) {
    res.status(503).json({
      error:
        'Server storage and catalog service is unavailable because service-role configuration is missing or invalid.',
    });
    return null;
  }
  return serviceClient;
}

const VALID_QBANK_SLUG_RE = /^[a-z0-9._-]+$/;

export function isValidQBankDownloadSlug(rawSlug: unknown): rawSlug is string {
  if (typeof rawSlug !== 'string' || rawSlug.length === 0 || rawSlug.length > 128) {
    return false;
  }
  if (rawSlug.includes('/') || rawSlug.includes('\\')) {
    return false;
  }
  if (
    rawSlug === '.' ||
    rawSlug === '..' ||
    rawSlug.includes('..') ||
    rawSlug.startsWith('.')
  ) {
    return false;
  }
  if (!VALID_QBANK_SLUG_RE.test(rawSlug)) {
    return false;
  }
  if (rawSlug.startsWith('progress')) {
    return false;
  }
  return true;
}

function isSupabasePermissionError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security')
  );
}

async function runWithSupabaseClients<T = Record<string, unknown>>(
  accessToken: string | null | undefined,
  op: (
    client: SupabaseClient
  ) => PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>
): Promise<{ data: T | null; error: { message: string; code?: string } | null; usedClient: SupabaseClient }> {
  const serviceClient = createServiceSupabaseClient();
  const userClient = accessToken ? createUserSupabaseClient(accessToken) : null;
  const clients = [serviceClient, userClient].filter(
    (c): c is SupabaseClient => Boolean(c)
  );

  if (clients.length === 0) {
    const anon = createAnonSupabaseClient();
    const res = await op(anon);
    return { ...res, usedClient: anon };
  }

  let lastResult = await op(clients[0]);
  if (!lastResult.error || clients.length === 1 || !isSupabasePermissionError(lastResult.error)) {
    return { ...lastResult, usedClient: clients[0] };
  }

  for (let i = 1; i < clients.length; i++) {
    const nextResult = await op(clients[i]);
    if (!nextResult.error) {
      return { ...nextResult, usedClient: clients[i] };
    }
    lastResult = nextResult;
  }

  return { ...lastResult, usedClient: clients[clients.length - 1] };
}

interface SealedSessionPayload {
  jti: string;
  at: string;
  rt: string;
  exp: number;
  iat: number;
}

interface ResolvedAuthSession {
  user: User;
  accessToken: string;
  jti?: string;
  refreshed?: boolean;
}

const revokedSessionIds = new Map<string, number>();
const activeSessionsByJti = new Map<
  string,
  { at: string; rt: string; exp: number }
>();
const refreshInFlightByJti = new Map<
  string,
  Promise<ResolvedAuthSession | null>
>();

function pruneSessionCaches(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedSessionIds.entries()) {
    if (exp < now) revokedSessionIds.delete(jti);
  }
  if (activeSessionsByJti.size > 5000) {
    const oldestKey = activeSessionsByJti.keys().next().value;
    if (oldestKey) activeSessionsByJti.delete(oldestKey);
  }
}

function sealSessionPayload(payload: SealedSessionPayload): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_AES_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${encrypted.toString('base64url')}.${tag.toString('base64url')}`;
}

function unsealSessionPayload(raw: string | undefined): SealedSessionPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const encrypted = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_AES_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as SealedSessionPayload;
    if (
      !parsed ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.rt !== 'string' ||
      revokedSessionIds.has(parsed.jti)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return null;
}

interface AuthedRequest extends Request {
  user?: User;
  accessToken?: string;
}

function hasValidCsrfOrBearer(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return true;
  }
  if (req.headers['x-requested-with']) {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const forwarded = String(req.headers.forwarded || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  const referer = String(req.headers.referer || '').toLowerCase();
  const host = String(
    (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || ''
  ).toLowerCase();
  const isLocalHost =
    host.startsWith('localhost') || host.startsWith('127.0.0.1');

  return (
    req.secure ||
    xfProto === 'https' ||
    forwarded.includes('proto=https') ||
    String(req.headers['x-forwarded-ssl'] || '').toLowerCase() === 'on' ||
    origin.startsWith('https://') ||
    referer.startsWith('https://') ||
    (!isLocalHost && String(process.env.APP_URL || '').toLowerCase().startsWith('https://'))
  );
}

function buildCookieString(
  req: Request,
  name: string,
  value: string,
  maxAgeSec: number
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (maxAgeSec === 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setSealedSessionCookie(
  req: Request,
  res: Response,
  payload: SealedSessionPayload
) {
  const maxAgeSec = 30 * 24 * 60 * 60; // 30 days refresh window
  const sealed = sealSessionPayload(payload);
  res.setHeader('Set-Cookie', [
    buildCookieString(req, SESSION_COOKIE_NAME, sealed, maxAgeSec),
    buildCookieString(req, AUTH_COOKIE_NAME, '', 0),
  ]);
}

function clearAuthCookie(req: Request, res: Response) {
  res.setHeader('Set-Cookie', [
    buildCookieString(req, SESSION_COOKIE_NAME, '', 0),
    buildCookieString(req, AUTH_COOKIE_NAME, '', 0),
  ]);
}

async function refreshSessionWithDedupe(
  req: Request,
  res: Response,
  jti: string,
  refreshToken: string
): Promise<ResolvedAuthSession | null> {
  if (revokedSessionIds.has(jti)) return null;

  const existingPromise = refreshInFlightByJti.get(jti);
  if (existingPromise) {
    const resolved = await existingPromise;
    const latest = activeSessionsByJti.get(jti);
    if (resolved && latest && !res.headersSent) {
      setSealedSessionCookie(req, res, { jti, ...latest, iat: Date.now() });
    }
    return resolved;
  }

  const refreshPromise = (async (): Promise<ResolvedAuthSession | null> => {
    try {
      const supabase = createAnonSupabaseClient();
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data.session || !data.user) {
        revokedSessionIds.set(jti, Date.now() + 30 * 24 * 60 * 60 * 1000);
        activeSessionsByJti.delete(jti);
        clearAuthCookie(req, res);
        return null;
      }

      const exp = data.session.expires_at
        ? data.session.expires_at * 1000
        : Date.now() + 3600 * 1000;
      const updated = {
        at: data.session.access_token,
        rt: data.session.refresh_token,
        exp,
      };
      activeSessionsByJti.set(jti, updated);
      setSealedSessionCookie(req, res, {
        jti,
        ...updated,
        iat: Date.now(),
      });

      return {
        user: data.user,
        accessToken: data.session.access_token,
        jti,
        refreshed: true,
      };
    } catch {
      return null;
    } finally {
      refreshInFlightByJti.delete(jti);
    }
  })();

  refreshInFlightByJti.set(jti, refreshPromise);
  return refreshPromise;
}

async function resolveAuthenticatedSession(
  req: Request,
  res: Response
): Promise<ResolvedAuthSession | null> {
  pruneSessionCaches();
  const cookies = parseCookies(req.headers.cookie);
  const sealed = unsealSessionPayload(cookies[SESSION_COOKIE_NAME]);
  const bearer = extractBearerToken(req);
  const supabase = createAnonSupabaseClient();

  if (bearer) {
    try {
      const { data, error } = await supabase.auth.getUser(bearer);
      if (!error && data.user) {
        return {
          user: data.user,
          accessToken: bearer,
          jti: sealed?.jti,
        };
      }
    } catch {
      // fall through to refresh token cookie if present
    }
  }

  if (sealed) {
    const cached = activeSessionsByJti.get(sealed.jti);
    const current = cached || {
      at: sealed.at,
      rt: sealed.rt,
      exp: sealed.exp,
    };

    if (current.at && Date.now() < current.exp - 60_000) {
      try {
        const { data, error } = await supabase.auth.getUser(current.at);
        if (!error && data.user) {
          return {
            user: data.user,
            accessToken: current.at,
            jti: sealed.jti,
          };
        }
      } catch {
        // fall through to refresh
      }
    }

    if (current.rt) {
      return refreshSessionWithDedupe(req, res, sealed.jti, current.rt);
    }
  }

  const legacyToken = cookies[AUTH_COOKIE_NAME];
  if (legacyToken) {
    try {
      const { data, error } = await supabase.auth.getUser(legacyToken);
      if (!error && data.user) {
        return {
          user: data.user,
          accessToken: legacyToken,
        };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

async function requireSupabaseAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!isSupabaseConfigured) {
    res.status(503).json({
      error:
        'Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in environment secrets.',
      supabaseConfigured: false,
    });
    return;
  }

  if (!hasValidCsrfOrBearer(req)) {
    res.status(403).json({ error: 'Invalid request origin or missing authorization.' });
    return;
  }

  try {
    const resolved = await resolveAuthenticatedSession(req, res);
    if (!resolved) {
      clearAuthCookie(req, res);
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.user = resolved.user;
    req.accessToken = resolved.accessToken;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

const ALLOWED_UPLOAD_MEDIA_MIMES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'video/mp4',
  'video/webm',
  'application/pdf',
]);

const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9._-]{1,180}$/;

function extractSafeMediaRelativePath(raw: string): string | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^media:\/\//i, '')
    .split(/[?#]/)[0]
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\\') || cleaned.includes('..') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned)) {
    return null;
  }
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || !SAFE_MEDIA_FILENAME_RE.test(seg)) {
      return null;
    }
  }
  return segments.join('/');
}

function extractSafeMediaFilename(raw: string): string | null {
  const trimmed = String(raw || '')
    .trim()
    .replace(/^media:\/\//i, '')
    .split(/[?#]/)[0];
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) {
    return null;
  }
  const cleaned = trimmed.split('/').pop();
  if (
    !cleaned ||
    cleaned === '.' ||
    cleaned === '..' ||
    !SAFE_MEDIA_FILENAME_RE.test(cleaned)
  ) {
    return null;
  }
  return cleaned;
}

function sanitizeMediaAttachmentForDb(
  att: QuestionMediaAttachment
): QuestionMediaAttachment {
  const { objectUrl: _omitObj, ...rest } = att as QuestionMediaAttachment & {
    binaryData?: unknown;
  };
  delete (rest as Record<string, unknown>).binaryData;

  const metaObj =
    rest.metadata && typeof rest.metadata === 'object'
      ? (rest.metadata as Record<string, unknown>)
      : null;
  const metaPublic =
    metaObj && typeof metaObj.publicUrl === 'string' && !metaObj.publicUrl.startsWith('blob:')
      ? metaObj.publicUrl.trim()
      : metaObj && typeof metaObj.url === 'string' && !metaObj.url.startsWith('blob:')
      ? metaObj.url.trim()
      : '';

  const rawUrl = typeof rest.url === 'string' ? rest.url.trim() : '';
  const safeFilename = extractSafeMediaFilename(rest.filename || '');
  const cleanedUrl =
    rawUrl && !rawUrl.startsWith('blob:')
      ? rawUrl
      : metaPublic || (safeFilename ? `media://${safeFilename}` : undefined);

  return {
    ...rest,
    ...(cleanedUrl ? { url: cleanedUrl } : { url: undefined }),
  };
}

function sanitizeQuestionImageUrlForDb(
  rawImageUrl: unknown,
  sanitizedMedia: QuestionMediaAttachment[]
): string | null {
  const raw = typeof rawImageUrl === 'string' ? rawImageUrl.trim() : '';
  if (raw && !raw.startsWith('blob:')) {
    return raw;
  }
  const stemVisual = sanitizedMedia.find(
    (m) => m.placement === 'stem' && (m.mediaType === 'image' || m.mediaType === 'diagram')
  );
  if (stemVisual) {
    if (stemVisual.url && !stemVisual.url.startsWith('blob:')) {
      return stemVisual.url;
    }
    const safeName = extractSafeMediaFilename(stemVisual.filename || '');
    if (safeName) {
      return `media://${safeName}`;
    }
  }
  return null;
}

async function readLocalStaticMediaAsset(
  filename: string
): Promise<{ bytes: Uint8Array; mimeType: string; filename: string } | null> {
  const safeName = extractSafeMediaFilename(filename);
  if (!safeName) return null;

  const baseDirs = [
    path.resolve(__dirname, 'public/images/questions'),
    path.resolve(__dirname, 'public/images'),
    path.resolve(__dirname, 'dist/images/questions'),
    path.resolve(__dirname, 'dist/images'),
  ];
  for (const baseDir of baseDirs) {
    const candidate = path.resolve(baseDir, safeName);
    if (!candidate.startsWith(baseDir + path.sep)) continue;
    try {
      const buf = await fs.readFile(candidate);
      if (buf.byteLength > 0) {
        return {
          bytes: new Uint8Array(buf),
          mimeType: inferMimeTypeFromFilename(safeName),
          filename: safeName,
        };
      }
    } catch {
      // Try next static directory
    }
  }
  return null;
}

async function downloadSupabaseMediaCandidates(
  serviceClient: SupabaseClient,
  candidatePaths: string[],
  filenameHint?: string | null,
  slugHint?: string | null
): Promise<Uint8Array | null> {
  const seen = new Set<string>();
  const uniquePaths = candidatePaths.filter((p) => {
    const clean = p.replace(/^\/+/, '').trim();
    if (!clean || clean.includes('..') || clean.includes('\\') || seen.has(clean)) {
      return false;
    }
    seen.add(clean);
    return true;
  });

  for (const storagePath of uniquePaths) {
    try {
      const { data: blob, error } = await serviceClient.storage
        .from(SUPABASE_MEDIA_BUCKET)
        .download(storagePath);
      if (!error && blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.byteLength > 0) {
          return bytes;
        }
      }
    } catch {
      // Try next path
    }
  }

  // Case-insensitive search fallback in root and slug folder
  const safeBase = extractSafeMediaFilename(filenameHint || '');
  if (safeBase) {
    const targetLower = safeBase.toLowerCase();
    const folders = [
      ...(slugHint ? [String(slugHint).trim().replace(/[^a-zA-Z0-9._-]/g, '')] : []),
      '',
      'images',
    ];
    for (const folder of folders) {
      try {
        const { data: entries } = await serviceClient.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .list(folder, { limit: 200 });
        if (!Array.isArray(entries)) continue;
        const match = entries.find(
          (e) => e.name && e.name.toLowerCase() === targetLower
        );
        if (match) {
          const fullPath = folder ? `${folder}/${match.name}` : match.name;
          const { data: blob, error } = await serviceClient.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .download(fullPath);
          if (!error && blob) {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            if (bytes.byteLength > 0) return bytes;
          }
        }
      } catch {
        // ignore listing fallback error
      }
    }
  }

  return null;
}

async function hydrateMediaAssetsFromSupabase(
  serviceClient: SupabaseClient,
  rows: Array<Record<string, unknown>>,
  fallbackSlug?: string
): Promise<Map<string, { bytes: Uint8Array; mimeType: string; filename: string }>> {
  const assets = new Map<string, { bytes: Uint8Array; mimeType: string; filename: string }>();
  const toFetch = new Map<
    string,
    {
      mediaId: string;
      filename: string;
      mimeType: string;
      slug: string;
      candidatePaths: string[];
    }
  >();

  const registerCandidatePaths = (
    rawUrl: string,
    filename: string,
    rowSlug: string,
    metaStoragePath: string
  ): string[] => {
    const paths: string[] = [];
    const pushPath = (p: string) => {
      const clean = p.replace(/^\/+/, '').trim();
      if (clean && !clean.includes('..') && !clean.includes('\\') && !paths.includes(clean)) {
        paths.push(clean);
      }
    };

    if (metaStoragePath) pushPath(decodeURIComponent(metaStoragePath));
    if (rawUrl.includes(`/object/public/${SUPABASE_MEDIA_BUCKET}/`)) {
      const extracted = rawUrl.split(`/object/public/${SUPABASE_MEDIA_BUCKET}/`).pop() || '';
      if (extracted) pushPath(decodeURIComponent(extracted.split(/[?#]/)[0]));
    }
    const safeRel = extractSafeMediaRelativePath(filename || rawUrl);
    if (safeRel) {
      if (rowSlug) pushPath(`${rowSlug}/${safeRel}`);
      pushPath(safeRel);
    }
    const safeName = extractSafeMediaFilename(filename || rawUrl);
    if (safeName) {
      if (rowSlug) pushPath(`${rowSlug}/${safeName}`);
      pushPath(safeName);
      pushPath(`images/${safeName}`);
      pushPath(`media/${safeName}`);
    }
    return paths;
  };

  for (const r of rows) {
    const rowSlug = String(r.qbank_slug || fallbackSlug || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');

    const rawMedia = r.media_json;
    const mediaList = Array.isArray(rawMedia)
      ? (rawMedia as QuestionMediaAttachment[])
      : typeof rawMedia === 'string' && rawMedia.trim()
      ? (() => {
          try {
            const p = JSON.parse(rawMedia);
            return Array.isArray(p) ? (p as QuestionMediaAttachment[]) : [];
          } catch {
            return [];
          }
        })()
      : [];

    for (const att of mediaList) {
      if (!att || !att.mediaId) continue;
      const metaStoragePath =
        att.metadata && typeof att.metadata.storagePath === 'string'
          ? att.metadata.storagePath.trim()
          : '';
      const rawUrl = typeof att.url === 'string' ? att.url.trim() : '';
      const safeRel = extractSafeMediaRelativePath(att.filename || rawUrl);
      const filename = safeRel || extractSafeMediaFilename(att.filename || rawUrl) || att.filename || `${att.mediaId}.bin`;
      const candidatePaths = registerCandidatePaths(rawUrl, filename, rowSlug, metaStoragePath);
      if (candidatePaths.length > 0 && !toFetch.has(att.mediaId)) {
        toFetch.set(att.mediaId, {
          mediaId: att.mediaId,
          filename,
          mimeType: att.mimeType || inferMimeTypeFromFilename(filename),
          slug: rowSlug,
          candidatePaths,
        });
      }
    }

    // Also hydrate legacy or hybrid image_url references (media://file.jpg, file.jpg, /object/public/qbank-media/...)
    const rawImageUrl = typeof r.image_url === 'string' ? r.image_url.trim() : '';
    if (rawImageUrl && !rawImageUrl.startsWith('blob:')) {
      const isInternalOrSupabaseMedia =
        rawImageUrl.startsWith('media://') ||
        rawImageUrl.includes(`/object/public/${SUPABASE_MEDIA_BUCKET}/`) ||
        (!rawImageUrl.includes('://') && !rawImageUrl.startsWith('data:'));

      const safeImgName = extractSafeMediaFilename(rawImageUrl);
      if (isInternalOrSupabaseMedia && safeImgName) {
        const key = `img_${safeImgName}`;
        if (!toFetch.has(key) && !toFetch.has(safeImgName)) {
          const candidatePaths = registerCandidatePaths(rawImageUrl, safeImgName, rowSlug, '');
          if (candidatePaths.length > 0) {
            toFetch.set(key, {
              mediaId: key,
              filename: safeImgName,
              mimeType: inferMimeTypeFromFilename(safeImgName),
              slug: rowSlug,
              candidatePaths,
            });
          }
        }
      }
    }
  }

  for (const item of toFetch.values()) {
    let bytes = await downloadSupabaseMediaCandidates(
      serviceClient,
      item.candidatePaths,
      item.filename,
      item.slug
    );
    if (!bytes || bytes.byteLength === 0) {
      const localAsset = await readLocalStaticMediaAsset(item.filename);
      if (localAsset) {
        bytes = localAsset.bytes;
      }
    }
    if (bytes && bytes.byteLength > 0) {
      const record = {
        bytes,
        mimeType: item.mimeType,
        filename: item.filename,
      };
      assets.set(item.mediaId, record);
      assets.set(item.filename, record);
      assets.set(item.filename.toLowerCase(), record);
    }
  }

  return assets;
}

export async function buildSqliteBufferFromSupabaseRows(
  meta: {
    slug: string;
    name: string;
    step: string;
    description: string;
    version: string;
    updated_at: string;
    created_at?: string;
  },
  rows: Array<Record<string, unknown>>,
  mediaAssets?: Map<string, { bytes: Uint8Array; mimeType?: string; filename?: string }>
): Promise<Uint8Array> {
  const SQL = await getServerSqlJs();
  const db = new SQL.Database();
  try {
    db.run(CREATE_SCHEMA_V2_SQL);

    const nowIso = meta.updated_at || new Date().toISOString();
    const createdAt = meta.created_at || nowIso;

    const mediaRecords = new Map<
      string,
      {
        mediaId: string;
        filename: string;
        mediaType: string;
        mimeType: string;
        bytes: Uint8Array;
        fileSize: number;
        sha256: string;
        createdAt: string;
      }
    >();
    const mediaByFilenameLower = new Map<string, string>();
    const usedFilenames = new Set<string>();
    const questionMediaLinks: Array<{
      id: string;
      questionId: string;
      mediaId: string;
      placement: string;
      optionId: string | null;
      caption: string | null;
      altText: string | null;
      transcript: string | null;
      sortOrder: number;
      duration: number | null;
      metadataJson: string | null;
    }> = [];
    const stemMediaIds = new Set<string>();
    const resolvedStemImageUrlByQid = new Map<string, string>();

    const parseJsonVal = <T>(v: unknown, fallback: T): T => {
      if (v == null) return fallback;
      if (typeof v !== 'string') return v as T;
      const trimmed = v.trim();
      if (!trimmed) return fallback;
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        return fallback;
      }
    };

    const lookupAsset = (idHint?: string | null, nameHint?: string | null) => {
      if (!mediaAssets) return undefined;
      if (idHint && mediaAssets.has(idHint)) return mediaAssets.get(idHint);
      if (nameHint) {
        if (mediaAssets.has(nameHint)) return mediaAssets.get(nameHint);
        const safe = extractSafeMediaFilename(nameHint);
        if (safe) {
          return mediaAssets.get(safe) ?? mediaAssets.get(safe.toLowerCase());
        }
      }
      return undefined;
    };

    for (const r of rows) {
      const qId = String(r.id);
      const rawMedia = parseJsonVal<QuestionMediaAttachment[]>(r.media_json, []);
      let hasStemLink = false;

      if (Array.isArray(rawMedia)) {
        rawMedia.forEach((att, idx) => {
          if (!att || !att.mediaId) return;
          const asset = lookupAsset(att.mediaId, att.filename || att.url);
          const inlineBytes = (att as QuestionMediaAttachment & { binaryData?: Uint8Array }).binaryData;
          const bytes =
            inlineBytes instanceof Uint8Array && inlineBytes.byteLength > 0
              ? inlineBytes
              : asset?.bytes;
          if (!bytes || bytes.byteLength === 0) return;

          const digest = crypto.createHash('sha256').update(bytes).digest('hex');
          const mediaId = String(att.mediaId);
          if (!mediaRecords.has(mediaId)) {
            let filename = String(att.filename || asset?.filename || `${mediaId}.bin`).trim();
            if (usedFilenames.has(filename)) {
              filename = `${mediaId}_${filename}`;
            }
            usedFilenames.add(filename);
            const mimeType =
              String(att.mimeType || asset?.mimeType || '').trim() ||
              inferMimeTypeFromFilename(filename);
            const mediaType =
              att.mediaType || inferMediaTypeFromMimeOrFilename(mimeType, filename);

            mediaRecords.set(mediaId, {
              mediaId,
              filename,
              mediaType,
              mimeType,
              bytes,
              fileSize: bytes.byteLength,
              sha256: digest,
              createdAt,
            });
            mediaByFilenameLower.set(filename.toLowerCase(), mediaId);
          }

          const placement = String(att.placement || 'stem');
          const optionId = placement === 'option' && att.optionId ? String(att.optionId) : null;
          if (placement === 'stem') {
            stemMediaIds.add(qId);
            hasStemLink = true;
            if (!resolvedStemImageUrlByQid.has(qId)) {
              const rec = mediaRecords.get(mediaId)!;
              if (rec.mediaType === 'image' || rec.mediaType === 'diagram') {
                resolvedStemImageUrlByQid.set(qId, `media://${rec.filename}`);
              }
            }
          }

          questionMediaLinks.push({
            id: `qm_${qId}_${mediaId}_${placement}_${optionId || 'none'}_${idx}`,
            questionId: qId,
            mediaId,
            placement,
            optionId,
            caption: att.caption ?? null,
            altText: att.altText ?? null,
            transcript: att.transcript ?? null,
            sortOrder: Number.isFinite(att.sortOrder) ? Number(att.sortOrder) : idx,
            duration:
              typeof att.durationSeconds === 'number' && Number.isFinite(att.durationSeconds)
                ? att.durationSeconds
                : null,
            metadataJson: att.metadata ? JSON.stringify(att.metadata) : null,
          });
        });
      }

      // Hydrate stem image_url into media + question_media if not already linked from media_json
      const rawImageUrl = typeof r.image_url === 'string' ? r.image_url.trim() : '';
      if (!hasStemLink && rawImageUrl && !rawImageUrl.startsWith('blob:')) {
        const safeImgName = extractSafeMediaFilename(rawImageUrl);
        const asset = lookupAsset(safeImgName ? `img_${safeImgName}` : null, rawImageUrl);
        if (asset && asset.bytes.byteLength > 0 && safeImgName) {
          const digest = crypto.createHash('sha256').update(asset.bytes).digest('hex');
          const existingMediaId = mediaByFilenameLower.get(safeImgName.toLowerCase());
          const mediaId = existingMediaId || `med_${digest.slice(0, 16)}`;
          if (!mediaRecords.has(mediaId)) {
            let filename = safeImgName;
            if (usedFilenames.has(filename)) {
              filename = `${mediaId}_${filename}`;
            }
            usedFilenames.add(filename);
            const mimeType =
              String(asset.mimeType || '').trim() || inferMimeTypeFromFilename(filename);
            const mediaType = inferMediaTypeFromMimeOrFilename(mimeType, filename);

            mediaRecords.set(mediaId, {
              mediaId,
              filename,
              mediaType,
              mimeType,
              bytes: asset.bytes,
              fileSize: asset.bytes.byteLength,
              sha256: digest,
              createdAt,
            });
            mediaByFilenameLower.set(filename.toLowerCase(), mediaId);
          }

          const finalFilename = mediaRecords.get(mediaId)!.filename;
          stemMediaIds.add(qId);
          resolvedStemImageUrlByQid.set(qId, `media://${finalFilename}`);
          questionMediaLinks.push({
            id: `qm_${qId}_${mediaId}_stem_img`,
            questionId: qId,
            mediaId,
            placement: 'stem',
            optionId: null,
            caption: r.image_caption ? String(r.image_caption) : null,
            altText: r.image_caption ? String(r.image_caption) : 'Clinical exhibit',
            transcript: null,
            sortOrder: 0,
            duration: null,
            metadataJson: null,
          });
        }
      }
    }

    const metaStmt = db.prepare(`
      INSERT OR REPLACE INTO qbank_meta (
        slug, name, step, description, version, schema_version,
        question_count, media_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    metaStmt.run([
      meta.slug,
      meta.name,
      meta.step || 'Step 1',
      meta.description || '',
      meta.version || '1.0.0',
      2,
      rows.length,
      mediaRecords.size,
      createdAt,
      nowIso,
    ]);
    metaStmt.free();

    const qStmt = db.prepare(`
      INSERT OR REPLACE INTO questions (
        id, qbank_slug, question_type, stem, clinical_vitals_json, lab_table_json,
        image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json,
        comparison_table_json, references_json, tags_json,
        system, subject, difficulty, high_yield_topic,
        media_in_stem, randomize_options, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of rows) {
      const serialize = (v: unknown) =>
        v == null ? null : typeof v === 'string' ? v : JSON.stringify(v);
      const qId = String(r.id);
      const rawCorrectId =
        r.correct_option_id != null
          ? String(r.correct_option_id).trim()
          : r.correctOptionId != null
          ? String(r.correctOptionId).trim()
          : '';
      if (!rawCorrectId) {
        throw new Error(`Question "${qId}" is missing required correct_option_id.`);
      }

      const rawImg = r.image_url ? String(r.image_url).trim() : '';
      const effectiveImg =
        resolvedStemImageUrlByQid.get(qId) ||
        (rawImg && !rawImg.startsWith('blob:') ? rawImg : null);

      qStmt.run([
        qId,
        meta.slug,
        String(r.question_type || 'single_best_answer'),
        String(r.stem || ''),
        serialize(r.clinical_vitals_json),
        serialize(r.lab_table_json),
        effectiveImg,
        r.image_caption ? String(r.image_caption) : null,
        serialize(r.options_json) || '[]',
        rawCorrectId,
        String(r.educational_objective || ''),
        String(r.explanation || ''),
        serialize(r.incorrect_explanations_json) || '{}',
        serialize(r.comparison_table_json),
        serialize(r.references_json),
        serialize(r.tags_json),
        String(r.system || 'General Principles'),
        String(r.subject || 'Pathology'),
        String(r.difficulty || 'Medium'),
        String(r.high_yield_topic || 'Clinical Medicine'),
        r.media_in_stem || stemMediaIds.has(qId) || Boolean(effectiveImg) ? 1 : 0,
        r.randomize_options ? 1 : 0,
        r.created_at ? String(r.created_at) : createdAt,
        r.updated_at ? String(r.updated_at) : nowIso,
      ]);
    }
    qStmt.free();

    if (mediaRecords.size > 0) {
      const mStmt = db.prepare(`
        INSERT OR REPLACE INTO media (
          media_id, filename, media_type, mime_type, data, file_size, sha256, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of mediaRecords.values()) {
        mStmt.run([
          m.mediaId,
          m.filename,
          m.mediaType,
          m.mimeType,
          m.bytes,
          m.fileSize,
          m.sha256,
          m.createdAt,
        ]);
      }
      mStmt.free();
    }

    if (questionMediaLinks.length > 0) {
      const qmStmt = db.prepare(`
        INSERT OR REPLACE INTO question_media (
          id, question_id, media_id, placement, option_id, caption, alt_text,
          transcript, sort_order, duration, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const link of questionMediaLinks) {
        qmStmt.run([
          link.id,
          link.questionId,
          link.mediaId,
          link.placement,
          link.optionId,
          link.caption,
          link.altText,
          link.transcript,
          link.sortOrder,
          link.duration,
          link.metadataJson,
        ]);
      }
      qmStmt.free();
    }

    // Shared QBank exports NEVER include private user_progress rows.
    return db.export();
  } finally {
    db.close();
  }
}

async function resolveRequestEntitlement(
  accessToken: string,
  user: User
): Promise<UserEntitlement> {
  const client =
    createServiceSupabaseClient() || createUserSupabaseClient(accessToken);
  return resolveUserEntitlementFromClient(client, user);
}

async function fetchUserSubscription(
  accessToken: string,
  user: User
): Promise<NormalizedSubscription> {
  const entitlement = await resolveRequestEntitlement(accessToken, user);
  return entitlement.subscription;
}

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestCorrelationMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(strictCorsMiddleware);
  app.use(staticQBankGuardMiddleware);
  app.use(
    express.json({
      limit: '80mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  const authRateLimiter = createRateLimiter({
    name: 'auth',
    windowMs: 15 * 60 * 1000,
    getMax: () => Number(process.env.AUTH_RATE_LIMIT_MAX || 60),
  });
  const adminRateLimiter = createRateLimiter({
    name: 'admin',
    windowMs: 15 * 60 * 1000,
    getMax: () => Number(process.env.ADMIN_RATE_LIMIT_MAX || 180),
  });
const SUPABASE_RECEIPT_BUCKET = 'payment-receipts';
const MAX_RECEIPT_UPLOAD_BYTES = 5 * 1024 * 1024;

function validateUploadedBinaryDocument(
  base64Data: string,
  options?: { allowPdf?: boolean }
): { ok: true; buffer: Buffer; mimeType: string; ext: string } | { ok: false; error: string } {
  const cleanB64 = base64Data.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    return { ok: false, error: 'Uploaded file payload is empty.' };
  }
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.byteLength === 0) {
    return { ok: false, error: 'Uploaded file payload is empty.' };
  }
  if (buffer.byteLength > MAX_RECEIPT_UPLOAD_BYTES) {
    return { ok: false, error: 'Uploaded file exceeds the 5 MB size limit.' };
  }

  // Magic-byte verification (strictly blocks HTML/SVG/scripts/executables)
  if (
    options?.allowPdf &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return { ok: true, buffer, mimeType: 'application/pdf', ext: 'pdf' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ok: true, buffer, mimeType: 'image/png', ext: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ok: true, buffer, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ok: true, buffer, mimeType: 'image/webp', ext: 'webp' };
  }

  return {
    ok: false,
    error: options?.allowPdf
      ? 'Unsupported file signature. Upload a genuine PNG, JPG, WebP, or PDF receipt.'
      : 'Unsupported image signature. Upload a genuine PNG, JPG, or WebP image.',
  };
}

function escapeCsvCellSafe(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function serializeManualPaymentsCsv(rows: Array<Record<string, unknown>>): string {
  const headers = [
    'request_code',
    'created_at',
    'user_email',
    'request_type',
    'duration_code',
    'currency',
    'calculated_total_minor',
    'submitted_amount_minor',
    'transaction_reference',
    'payment_date',
    'status',
    'duplicate_ref_flagged',
    'reviewed_by_email',
    'reviewed_at',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => escapeCsvCellSafe(r[h])).join(','));
  }
  return lines.join('\n');
}

  const downloadRateLimiter = createRateLimiter({
    name: 'download',
    windowMs: 15 * 60 * 1000,
    getMax: () => Number(process.env.DOWNLOAD_RATE_LIMIT_MAX || 180),
  });
  const serialRateLimiter = createRateLimiter({
    name: 'serial',
    windowMs: 15 * 60 * 1000,
    getMax: () => Number(process.env.SERIAL_RATE_LIMIT_MAX || 40),
  });
  const requireStaffOrOwner = createRequireStaffOrOwnerMiddleware(
    createServiceSupabaseClient
  );

  // =========================================================================
  // PWA DIGITAL ASSET LINKS (ANDROID TWA / PWABUILDER APK)
  // =========================================================================
  const ANDROID_PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
  const normalizeSha256Fingerprint = (raw: string): string | null => {
    const cleanHex = String(raw || '')
      .replace(/[^0-9a-fA-F]/g, '')
      .toUpperCase();
    if (cleanHex.length !== 64) return null;
    const pairs: string[] = [];
    for (let i = 0; i < 64; i += 2) {
      pairs.push(cleanHex.slice(i, i + 2));
    }
    return pairs.join(':');
  };

  let assetLinksCache: {
    expiresAt: number;
    packageName: string;
    fingerprints: string[];
    source: 'database' | 'file' | 'empty';
    updatedAt: string | null;
  } | null = null;

  const parseAssetLinksStatementArray = (
    parsed: unknown
  ): { packageName: string; fingerprints: string[] } | null => {
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const target = (item as { target?: unknown }).target as
        | { namespace?: unknown; package_name?: unknown; sha256_cert_fingerprints?: unknown }
        | undefined;
      if (
        target &&
        typeof target.package_name === 'string' &&
        ANDROID_PACKAGE_RE.test(target.package_name.trim()) &&
        Array.isArray(target.sha256_cert_fingerprints)
      ) {
        const fps = target.sha256_cert_fingerprints
          .map((fp) => normalizeSha256Fingerprint(String(fp || '')))
          .filter((fp): fp is string => Boolean(fp));
        if (fps.length > 0) {
          return {
            packageName: target.package_name.trim(),
            fingerprints: Array.from(new Set(fps)),
          };
        }
      }
    }
    return null;
  };

  const loadEffectiveAssetLinks = async (): Promise<{
    packageName: string;
    fingerprints: string[];
    source: 'env' | 'database' | 'file' | 'empty';
    updatedAt: string | null;
    statements: Array<{
      relation: string[];
      target: {
        namespace: string;
        package_name: string;
        sha256_cert_fingerprints: string[];
      };
    }>;
  }> => {
    const envPkg = (process.env.PWA_ANDROID_PACKAGE_NAME || '').trim();
    const envFps = (process.env.PWA_ANDROID_SHA256_FINGERPRINTS || '')
      .split(',')
      .map((s) => normalizeSha256Fingerprint(s))
      .filter((fp): fp is string => Boolean(fp));

    if (envPkg && ANDROID_PACKAGE_RE.test(envPkg) && envFps.length > 0) {
      const uniqueFps = Array.from(new Set(envFps));
      return {
        packageName: envPkg,
        fingerprints: uniqueFps,
        source: 'env',
        updatedAt: null,
        statements: [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: envPkg,
              sha256_cert_fingerprints: uniqueFps,
            },
          },
        ],
      };
    }

    if (assetLinksCache && assetLinksCache.expiresAt > Date.now()) {
      const hasValid =
        ANDROID_PACKAGE_RE.test(assetLinksCache.packageName) &&
        assetLinksCache.fingerprints.length > 0;
      return {
        packageName: assetLinksCache.packageName,
        fingerprints: assetLinksCache.fingerprints,
        source: assetLinksCache.source,
        updatedAt: assetLinksCache.updatedAt,
        statements: hasValid
          ? [
              {
                relation: ['delegate_permission/common.handle_all_urls'],
                target: {
                  namespace: 'android_app',
                  package_name: assetLinksCache.packageName,
                  sha256_cert_fingerprints: assetLinksCache.fingerprints,
                },
              },
            ]
          : [],
      };
    }

    const serviceClient = createServiceSupabaseClient();
    if (serviceClient) {
      try {
        const { data, error } = await serviceClient
          .from('pwa_android_assetlinks')
          .select('package_name, sha256_cert_fingerprints, updated_at')
          .eq('id', 'default')
          .maybeSingle();

        if (!error && data && typeof data.package_name === 'string') {
          const pkg = data.package_name.trim();
          const fps = Array.isArray(data.sha256_cert_fingerprints)
            ? data.sha256_cert_fingerprints
                .map((fp) => normalizeSha256Fingerprint(String(fp || '')))
                .filter((fp): fp is string => Boolean(fp))
            : [];
          if (ANDROID_PACKAGE_RE.test(pkg) && fps.length > 0) {
            const uniqueFps = Array.from(new Set(fps));
            const updatedAt =
              typeof data.updated_at === 'string' ? data.updated_at : null;
            assetLinksCache = {
              expiresAt: Date.now() + 30_000,
              packageName: pkg,
              fingerprints: uniqueFps,
              source: 'database',
              updatedAt,
            };
            return {
              packageName: pkg,
              fingerprints: uniqueFps,
              source: 'database',
              updatedAt,
              statements: [
                {
                  relation: ['delegate_permission/common.handle_all_urls'],
                  target: {
                    namespace: 'android_app',
                    package_name: pkg,
                    sha256_cert_fingerprints: uniqueFps,
                  },
                },
              ],
            };
          }
        }
      } catch {
        // Optional migration table may not exist yet; fall through cleanly to static files
      }
    }

    const candidates = [
      path.resolve(__dirname, 'public/.well-known/assetlinks.json'),
      path.resolve(__dirname, 'dist/.well-known/assetlinks.json'),
    ];
    for (const filePath of candidates) {
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        const parsed = parseAssetLinksStatementArray(JSON.parse(raw));
        if (parsed) {
          assetLinksCache = {
            expiresAt: Date.now() + 30_000,
            packageName: parsed.packageName,
            fingerprints: parsed.fingerprints,
            source: 'file',
            updatedAt: null,
          };
          return {
            packageName: parsed.packageName,
            fingerprints: parsed.fingerprints,
            source: 'file',
            updatedAt: null,
            statements: [
              {
                relation: ['delegate_permission/common.handle_all_urls'],
                target: {
                  namespace: 'android_app',
                  package_name: parsed.packageName,
                  sha256_cert_fingerprints: parsed.fingerprints,
                },
              },
            ],
          };
        }
      } catch {
        // try next fallback path
      }
    }

    assetLinksCache = {
      expiresAt: Date.now() + 15_000,
      packageName: '',
      fingerprints: [],
      source: 'empty',
      updatedAt: null,
    };
    return {
      packageName: '',
      fingerprints: [],
      source: 'empty',
      updatedAt: null,
      statements: [],
    };
  };

  app.get('/.well-known/assetlinks.json', async (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const effective = await loadEffectiveAssetLinks();
    res.status(200).json(effective.statements);
  });

  app.get(['/manifest.webmanifest', '/manifest.json'], (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(200).json(PWA_MANIFEST);
  });

  // =========================================================================
  // LIVENESS, READINESS, PUBLIC LAUNCH CONFIG & CLIENT ERROR TELEMETRY
  // =========================================================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'coursology-usmle-qbank',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ready', async (_req: Request, res: Response) => {
    const supabaseConfiguredNow = Boolean(
      (process.env.SUPABASE_URL ?? SUPABASE_URL).trim() &&
        (process.env.SUPABASE_ANON_KEY ?? SUPABASE_ANON_KEY).trim()
    );
    const serviceClient = createServiceSupabaseClient();

    if (!supabaseConfiguredNow) {
      res.status(200).json({
        ready: true,
        mode: 'local-offline-first',
        supabaseConfigured: false,
        databaseReachable: false,
      });
      return;
    }

    if (!serviceClient) {
      res.status(503).json({
        ready: false,
        supabaseConfigured: true,
        databaseReachable: false,
        errorCode: ERROR_CODES.STORAGE_UNAVAILABLE,
      });
      return;
    }

    try {
      const { error } = await serviceClient
        .from('qbank_catalog')
        .select('slug', { count: 'exact', head: true });
      if (error) {
        res.status(503).json({
          ready: false,
          supabaseConfigured: true,
          databaseReachable: false,
          errorCode: ERROR_CODES.STORAGE_UNAVAILABLE,
        });
        return;
      }
      res.status(200).json({
        ready: true,
        supabaseConfigured: true,
        databaseReachable: true,
      });
    } catch {
      res.status(503).json({
        ready: false,
        supabaseConfigured: true,
        databaseReachable: false,
        errorCode: ERROR_CODES.STORAGE_UNAVAILABLE,
      });
    }
  });

  app.get('/api/public/config', (_req: Request, res: Response) => {
    const paymentProvider = resolveConfiguredPaymentProvider();
    const billingMode = resolveBillingMode();
    const emailStatus = getPublicEmailConfigStatus();
    res.json({
      supportEmail: getPublicEmailSupportAddress(),
      legalEntityName: (process.env.LEGAL_ENTITY_NAME || '').trim() || null,
      legalBusinessAddress: (process.env.LEGAL_BUSINESS_ADDRESS || '').trim() || null,
      legalJurisdiction: (process.env.LEGAL_JURISDICTION || '').trim() || null,
      billing: {
        mode: billingMode,
        configured: paymentProvider.isConfigured(),
        provider: paymentProvider.isConfigured() ? paymentProvider.name : null,
        checkoutEnabled: paymentProvider.isConfigured() && billingMode !== 'disabled',
      },
      email: {
        configured: emailStatus.configured,
      },
    });
  });

  app.get('/api/pricing', async (_req: Request, res: Response) => {
    const provider = resolveConfiguredPaymentProvider();
    const mode = resolveBillingMode();
    const serviceClient = createServiceSupabaseClient();
    const plans = await loadPricingCatalog(serviceClient);
    res.json({
      configured: provider.isConfigured(),
      mode,
      provider: provider.isConfigured() ? provider.name : null,
      plans,
    });
  });

  app.post('/api/telemetry/client-error', authRateLimiter, (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      message?: string;
      route?: string;
      component?: string;
      kind?: string;
    };
    const msg = typeof body.message === 'string' ? body.message.trim().slice(0, 300) : '';
    if (!msg) {
      res.status(400).json({ error: 'message is required.' });
      return;
    }
    const reqId = (req as Request & { requestId?: string }).requestId || null;
    recordOperationalEvent({
      level: 'error',
      category: 'client_runtime',
      errorCode: ERROR_CODES.CLIENT_RUNTIME,
      message: msg,
      requestId: reqId,
      route: typeof body.route === 'string' ? body.route.slice(0, 120) : '/',
      details: {
        component: typeof body.component === 'string' ? body.component.slice(0, 80) : 'app',
        kind: typeof body.kind === 'string' ? body.kind.slice(0, 40) : 'error',
      },
      serviceClient: createServiceSupabaseClient(),
    });
    res.status(202).json({ recorded: true, requestId: reqId });
  });

  // =========================================================================
  // SUPABASE CONNECTIVITY HEALTH CHECK (AUTH-REQUIRED, OWNER DIAGNOSTICS)
  // =========================================================================
  app.get(
    '/api/supabase/health',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const ownerAccess = isVerifiedOwner(req.user);

      // Regular authenticated users receive only minimal sync readiness confirmation;
      // internal hostnames, env vars, schema state, and bucket diagnostics are owner-only.
      if (!ownerAccess) {
        res.json({
          configured: true,
          connected: true,
          authenticated: true,
          userEmail: req.user?.email || undefined,
          message: 'Authenticated cloud QBank sync session verified.',
        });
        return;
      }

      let urlHost = '';
      try {
        urlHost = new URL(SUPABASE_URL).host;
      } catch {
        res.json({
          configured: false,
          connected: false,
          authenticated: true,
          schemaReady: false,
          bucketReady: false,
          missingVars: ['SUPABASE_URL (invalid URL format)'],
          message: 'SUPABASE_URL is not a valid https:// URL.',
        });
        return;
      }

      try {
        const authPing = await fetch(
          `${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/settings`,
          {
            headers: { apikey: SUPABASE_ANON_KEY },
          }
        );
        const authReachable = authPing.ok;

        const serviceClient = createServiceSupabaseClient();
        if (!serviceClient) {
          res.json({
            configured: true,
            connected: authReachable,
            authenticated: true,
            userEmail: req.user?.email || undefined,
            urlHost,
            schemaReady: false,
            tableSyncReady: false,
            bucketReady: false,
            serviceRoleReady: false,
            missingVars: ['SUPABASE_SERVICE_ROLE_KEY'],
            message: authReachable
              ? `Connected to ${urlHost}, but valid server service-role configuration is required for catalog & Storage access.`
              : `Unable to reach Supabase Auth at ${urlHost}.`,
          });
          return;
        }

        const { error: catErr } = await serviceClient
          .from('qbank_catalog')
          .select('slug', { count: 'exact', head: true });

        const schemaMissing = Boolean(
          catErr &&
            (catErr.message.includes('does not exist') ||
              catErr.message.includes('Could not find the table'))
        );
        const schemaPermissionDenied = Boolean(
          catErr && isSupabasePermissionError(catErr)
        );
        const schemaReady = !schemaMissing;

        const { error: bucketErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .list('', { limit: 1 });
        const bucketReady = !bucketErr;

        let message = `Unable to reach Supabase Auth at ${urlHost}.`;
        if (authReachable) {
          if (!schemaReady) {
            message = `Connected to ${urlHost}, but apply supabase/schema.sql to create QBank tables.`;
          } else if (bucketReady && schemaPermissionDenied) {
            message = `Connected & verified (${SUPABASE_QBANK_BUCKET} bucket accessible; verify service_role grants on Postgres tables).`;
          } else if (bucketReady) {
            message = `Connected & verified (${SUPABASE_QBANK_BUCKET} bucket & Postgres catalog accessible)`;
          } else {
            message = `Owner verified, but "${SUPABASE_QBANK_BUCKET}" Storage bucket is missing or inaccessible.`;
          }
        }

        res.json({
          configured: true,
          connected: authReachable,
          authenticated: true,
          userEmail: req.user?.email || undefined,
          urlHost,
          schemaReady,
          tableSyncReady: !catErr,
          bucketReady,
          serviceRoleReady: true,
          missingVars: [],
          message,
        });
      } catch (err) {
        res.json({
          configured: true,
          connected: false,
          authenticated: true,
          urlHost,
          schemaReady: false,
          bucketReady: false,
          missingVars: [],
          message:
            err instanceof Error
              ? `Connection failed: ${err.message}`
              : 'Failed to reach Supabase.',
        });
      }
    }
  );

  // =========================================================================
  // AUTHENTICATION ROUTES (SUPABASE AUTH + REFRESH SESSION)
  // =========================================================================
  app.get('/api/auth/session', async (req: Request, res: Response) => {
    if (!isSupabaseConfigured) {
      res.json({
        supabaseConfigured: false,
        authenticated: false,
        user: null,
      });
      return;
    }

    try {
      const resolved = await resolveAuthenticatedSession(req, res);
      if (!resolved) {
        const cookies = parseCookies(req.headers.cookie);
        if (cookies[SESSION_COOKIE_NAME] || cookies[AUTH_COOKIE_NAME]) {
          clearAuthCookie(req, res);
        }
        res.json({
          supabaseConfigured: true,
          authenticated: false,
          user: null,
        });
        return;
      }

      const entitlement = await resolveRequestEntitlement(
        resolved.accessToken,
        resolved.user
      );
      const actorRole = await resolveActorRole(
        createServiceSupabaseClient(),
        resolved.user
      );

      res.json({
        supabaseConfigured: true,
        authenticated: true,
        user: {
          id: resolved.user.id,
          email: resolved.user.email || '',
          name:
            (resolved.user.user_metadata?.full_name as string | undefined) ||
            resolved.user.email?.split('@')[0] ||
            'Student',
          role: actorRole.role,
          isOwner: entitlement.isOwner,
          isStaff: actorRole.isPaymentStaff,
          staffPermissions: actorRole.permissions,
          expiresAt: entitlement.expiresAt,
          subscription: {
            planName: entitlement.subscription.planName,
            planTier: entitlement.subscription.planTier,
            status: entitlement.subscription.status,
            isActive: entitlement.subscription.isActive,
            allowedQbanks: entitlement.allowedQbanks,
            startsAt: entitlement.subscription.startsAt,
            expiresAt: entitlement.subscription.expiresAt,
            subscriptionSource: entitlement.subscription.subscriptionSource,
            updatedAt: entitlement.subscription.updatedAt,
          },
        },
      });
    } catch {
      res.json({
        supabaseConfigured: true,
        authenticated: false,
        user: null,
      });
    }
  });

  app.post('/api/auth/login', authRateLimiter, async (req: Request, res: Response) => {
    if (!isSupabaseConfigured) {
      res.status(503).json({
        error:
          'Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to your environment variables.',
      });
      return;
    }

    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    try {
      const supabase = createAnonSupabaseClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error || !data.session || !data.user) {
        res.status(401).json({
          error: error?.message || 'Invalid login credentials.',
        });
        return;
      }

      const jti = crypto.randomBytes(16).toString('base64url');
      const exp = data.session.expires_at
        ? data.session.expires_at * 1000
        : Date.now() + 3600 * 1000;
      const sessionState = {
        at: data.session.access_token,
        rt: data.session.refresh_token,
        exp,
      };
      activeSessionsByJti.set(jti, sessionState);
      setSealedSessionCookie(req, res, {
        jti,
        ...sessionState,
        iat: Date.now(),
      });

      const entitlement = await resolveRequestEntitlement(
        data.session.access_token,
        data.user
      );
      const actorRole = await resolveActorRole(
        createServiceSupabaseClient(),
        data.user
      );

      res.json({
        authenticated: true,
        user: {
          id: data.user.id,
          email: data.user.email || email.trim(),
          name:
            (data.user.user_metadata?.full_name as string | undefined) ||
            email.trim().split('@')[0],
          role: actorRole.role,
          isOwner: entitlement.isOwner,
          isStaff: actorRole.isPaymentStaff,
          staffPermissions: actorRole.permissions,
          expiresAt: entitlement.expiresAt,
          subscription: {
            planName: entitlement.subscription.planName,
            planTier: entitlement.subscription.planTier,
            status: entitlement.subscription.status,
            isActive: entitlement.subscription.isActive,
            allowedQbanks: entitlement.allowedQbanks,
            startsAt: entitlement.subscription.startsAt,
            expiresAt: entitlement.subscription.expiresAt,
            subscriptionSource: entitlement.subscription.subscriptionSource,
            updatedAt: entitlement.subscription.updatedAt,
          },
        },
      });
    } catch (err) {
      console.error('Supabase login failed:', err instanceof Error ? err.message : 'error');
      res.status(500).json({ error: 'Failed to authenticate with Supabase.' });
    }
  });

  app.post('/api/auth/signup', authRateLimiter, async (req: Request, res: Response) => {
    if (!isSupabaseConfigured) {
      res.status(503).json({
        error:
          'Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to your environment variables.',
      });
      return;
    }

    const { email, password, name } = req.body as {
      email?: string;
      password?: string;
      name?: string;
    };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    try {
      const supabase = createAnonSupabaseClient();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name?.trim() || email.trim().split('@')[0],
          },
        },
      });

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      if (data.session && data.user) {
        const jti = crypto.randomBytes(16).toString('base64url');
        const exp = data.session.expires_at
          ? data.session.expires_at * 1000
          : Date.now() + 3600 * 1000;
        const sessionState = {
          at: data.session.access_token,
          rt: data.session.refresh_token,
          exp,
        };
        activeSessionsByJti.set(jti, sessionState);
        setSealedSessionCookie(req, res, {
          jti,
          ...sessionState,
          iat: Date.now(),
        });

        const entitlement = await resolveRequestEntitlement(
          data.session.access_token,
          data.user
        );
        const actorRole = await resolveActorRole(
          createServiceSupabaseClient(),
          data.user
        );
        if (resolveConfiguredEmailProvider().isConfigured()) {
          void sendTransactionalEmail({
            serviceClient: createServiceSupabaseClient(),
            userId: data.user.id,
            toEmail: data.user.email || email.trim(),
            templateKey: 'welcome',
            dedupKey: `welcome:${data.user.id}`,
            vars: {
              name:
                (data.user.user_metadata?.full_name as string | undefined) ||
                email.trim().split('@')[0],
            },
          }).catch(() => {});
        }
        res.json({
          authenticated: true,
          needsEmailConfirmation: false,
          user: {
            id: data.user.id,
            email: data.user.email || email.trim(),
            name:
              (data.user.user_metadata?.full_name as string | undefined) ||
              email.trim().split('@')[0],
            role: actorRole.role,
            isOwner: entitlement.isOwner,
            isStaff: actorRole.isPaymentStaff,
            staffPermissions: actorRole.permissions,
            expiresAt: entitlement.expiresAt,
            subscription: {
              planName: entitlement.subscription.planName,
              planTier: entitlement.subscription.planTier,
              status: entitlement.subscription.status,
              isActive: entitlement.subscription.isActive,
              allowedQbanks: entitlement.allowedQbanks,
              startsAt: entitlement.subscription.startsAt,
              expiresAt: entitlement.subscription.expiresAt,
              subscriptionSource: entitlement.subscription.subscriptionSource,
              updatedAt: entitlement.subscription.updatedAt,
            },
          },
        });
        return;
      }

      if (data.user && resolveConfiguredEmailProvider().isConfigured()) {
        void sendTransactionalEmail({
          serviceClient: createServiceSupabaseClient(),
          userId: data.user.id,
          toEmail: data.user.email || email.trim(),
          templateKey: 'email_verification',
          dedupKey: `verify_email:${data.user.id}`,
          vars: {
            name:
              (data.user.user_metadata?.full_name as string | undefined) ||
              email.trim().split('@')[0],
          },
        }).catch(() => {});
      }

      res.json({
        authenticated: false,
        needsEmailConfirmation: true,
        message: 'Account created! Please check your email to confirm before signing in.',
      });
    } catch (err) {
      console.error('Supabase signup failed:', err instanceof Error ? err.message : 'error');
      res.status(500).json({ error: 'Failed to create Supabase account.' });
    }
  });

  app.post('/api/auth/forgot-password', authRateLimiter, async (req: Request, res: Response) => {
    if (!isSupabaseConfigured) {
      res.status(503).json({ error: 'Authentication service is not configured.' });
      return;
    }
    if (!hasValidCsrfOrBearer(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const { email } = req.body as { email?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    try {
      const supabase = createAnonSupabaseClient();
      const baseOrigin =
        process.env.APP_URL?.trim() ||
        `${isHttpsRequest(req) ? 'https' : 'http'}://${
          (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || 'localhost:3000'
        }`;
      await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${baseOrigin.replace(/\/$/, '')}/reset-password?reset=1`,
      });
      // Uniform response avoids account enumeration
      res.json({
        sent: true,
        message: 'If an account matches that email, a password reset link has been sent.',
      });
    } catch {
      res.json({
        sent: true,
        message: 'If an account matches that email, a password reset link has been sent.',
      });
    }
  });

  app.post('/api/auth/recovery-session', authRateLimiter, async (req: Request, res: Response) => {
    if (!isSupabaseConfigured) {
      res.status(503).json({ error: 'Authentication service is not configured.' });
      return;
    }
    if (!hasValidCsrfOrBearer(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const { accessToken, refreshToken } = (req.body || {}) as {
      accessToken?: string;
      refreshToken?: string;
    };
    const at = typeof accessToken === 'string' ? accessToken.trim() : '';
    const rt = typeof refreshToken === 'string' ? refreshToken.trim() : '';
    if (!at || at.length < 20) {
      res.status(400).json({ error: 'Recovery token is missing or invalid.' });
      return;
    }

    try {
      const supabase = createUserSupabaseClient(at);
      const { data, error } = await supabase.auth.getUser(at);
      if (error || !data?.user) {
        res.status(401).json({ error: 'Recovery link is invalid or has expired.' });
        return;
      }

      const jti = crypto.randomBytes(16).toString('base64url');
      const exp = Date.now() + 3600 * 1000;
      const sessionState = { at, rt, exp };
      activeSessionsByJti.set(jti, sessionState);
      setSealedSessionCookie(req, res, {
        jti,
        ...sessionState,
        iat: Date.now(),
      });

      const entitlement = await resolveRequestEntitlement(at, data.user);
      const actorRole = await resolveActorRole(createServiceSupabaseClient(), data.user);

      res.json({
        authenticated: true,
        user: {
          id: data.user.id,
          email: data.user.email || '',
          name:
            (data.user.user_metadata?.full_name as string | undefined) ||
            data.user.email?.split('@')[0] ||
            'Student',
          role: actorRole.role,
          isOwner: entitlement.isOwner,
          isStaff: actorRole.isPaymentStaff,
          staffPermissions: actorRole.permissions,
          expiresAt: entitlement.expiresAt,
          subscription: {
            planName: entitlement.subscription.planName,
            planTier: entitlement.subscription.planTier,
            status: entitlement.subscription.status,
            isActive: entitlement.subscription.isActive,
            allowedQbanks: entitlement.allowedQbanks,
            startsAt: entitlement.subscription.startsAt,
            expiresAt: entitlement.subscription.expiresAt,
            subscriptionSource: entitlement.subscription.subscriptionSource,
            updatedAt: entitlement.subscription.updatedAt,
          },
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to verify password recovery session.' });
    }
  });

  app.post(
    '/api/auth/update-password',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const { newPassword } = req.body as { newPassword?: string };
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }

      try {
        const cleanUrl = (process.env.SUPABASE_URL ?? SUPABASE_URL).trim().replace(/\/$/, '');
        const cleanAnon = (process.env.SUPABASE_ANON_KEY ?? SUPABASE_ANON_KEY).trim();
        const updateResp = await fetch(`${cleanUrl}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            apikey: cleanAnon,
            Authorization: `Bearer ${req.accessToken!}`,
          },
          body: JSON.stringify({ password: newPassword }),
        });
        const updateData = (await updateResp.json().catch(() => ({}))) as {
          msg?: string;
          message?: string;
          error_description?: string;
        };
        if (!updateResp.ok) {
          res.status(400).json({
            error:
              updateData.msg ||
              updateData.message ||
              updateData.error_description ||
              'Failed to update password.',
          });
          return;
        }
        if (req.user?.email && resolveConfiguredEmailProvider().isConfigured()) {
          void sendTransactionalEmail({
            serviceClient: createServiceSupabaseClient(),
            userId: req.user.id,
            toEmail: req.user.email,
            templateKey: 'security_notification',
            dedupKey: `pw_changed:${req.user.id}:${Math.floor(Date.now() / 60000)}`,
            vars: {
              detail: 'Your account password was updated successfully.',
            },
          }).catch(() => {});
        }
        res.json({ success: true, message: 'Password updated successfully.' });
      } catch {
        res.status(500).json({ error: 'Failed to update password.' });
      }
    }
  );

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    if (!hasValidCsrfOrBearer(req)) {
      res.status(403).json({ error: 'Invalid request origin or missing authorization.' });
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const sealed = unsealSessionPayload(cookies[SESSION_COOKIE_NAME]);
    const bearer = extractBearerToken(req);

    if (sealed?.jti) {
      revokedSessionIds.set(sealed.jti, Date.now() + 30 * 24 * 60 * 60 * 1000);
      activeSessionsByJti.delete(sealed.jti);
    }

    const tokenToRevoke = bearer || sealed?.at || cookies[AUTH_COOKIE_NAME];
    if (tokenToRevoke && isSupabaseConfigured) {
      try {
        await createUserSupabaseClient(tokenToRevoke).auth.signOut();
      } catch {
        // best-effort upstream revocation
      }
    }

    clearAuthCookie(req, res);
    res.json({ authenticated: false });
  });

  // =========================================================================
  // SUPABASE QBANK CATALOG & SQLITE DOWNLOAD ROUTES
  // =========================================================================
  app.get('/api/qbanks/catalog', async (req: Request, res: Response) => {
    const serviceClient = createServiceSupabaseClient();
    const resolvedSession = await resolveAuthenticatedSession(req, res).catch(() => null);

    let entitlement: UserEntitlement | null = null;
    if (serviceClient && resolvedSession?.user) {
      entitlement = await resolveUserEntitlementFromClient(
        serviceClient,
        resolvedSession.user
      ).catch(() => null);
    }

    const qbanksMap = new Map<
      string,
      {
        slug: string;
        name: string;
        step: string;
        description: string;
        version: string;
        questionCount: number;
        sizeBytes?: number;
        source: 'supabase-storage' | 'supabase-table' | 'local-sample';
        updatedAt: string;
        requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
        isPublished: boolean;
        isEntitled: boolean;
        isFree: boolean;
        isPaid: boolean;
        isLocked: boolean;
        accessReason: string;
      }
    >();

    if (serviceClient) {
      try {
        const { data: catalogRows, error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .select(
            'slug, name, step, description, version, question_count, size_bytes, storage_path, required_plan, is_published, updated_at'
          )
          .order('updated_at', { ascending: false });

        if (!catalogErr && Array.isArray(catalogRows)) {
          for (const row of catalogRows) {
            if (!entitlement?.isOwner && row.is_published === false) {
              continue;
            }
            const slug = String(row.slug || '').trim().toLowerCase();
            if (!slug) continue;

            const reqClass = resolveCatalogRequirement(slug, row as Record<string, unknown>);
            const isFree = reqClass.kind === 'free';
            const requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null =
              reqClass.kind === 'free'
                ? 'free'
                : reqClass.kind === 'paid'
                ? reqClass.requiredPlan
                : null;

            const access = entitlement
              ? entitlement.evaluateQBankAccess(slug, row as Record<string, unknown>)
              : {
                  allowed: isFree,
                  reason: isFree
                    ? 'free_qbank'
                    : reqClass.kind === 'paid'
                    ? `requires_${reqClass.requiredPlan}`
                    : 'sign_in_required',
                };

            qbanksMap.set(slug, {
              slug,
              name: String(row.name || slug),
              step: String(row.step || 'Step 1'),
              description: String(row.description || ''),
              version: String(row.version || '1.0.0'),
              questionCount: Number(row.question_count || 0),
              sizeBytes: row.size_bytes ? Number(row.size_bytes) : undefined,
              source: row.storage_path ? 'supabase-storage' : 'supabase-table',
              updatedAt: String(row.updated_at || new Date().toISOString()),
              requiredPlan,
              isPublished: row.is_published !== false,
              isEntitled: access.allowed,
              isFree,
              isPaid: !isFree,
              isLocked: !access.allowed,
              accessReason: access.reason,
            });
          }
        }

        if (entitlement?.isOwner) {
          const { data: storageFiles, error: storageErr } = await serviceClient.storage
            .from(SUPABASE_QBANK_BUCKET)
            .list('', { limit: 100 });

          if (!storageErr && Array.isArray(storageFiles)) {
            for (const file of storageFiles) {
              if (
                file.name.startsWith('progress/') ||
                (!file.name.endsWith('.sqlite') && !file.name.endsWith('.db'))
              ) {
                continue;
              }
              const slug = file.name.replace(/\.(sqlite|db)$/i, '').toLowerCase();
              const existing = qbanksMap.get(slug);
              const fileSize =
                typeof file.metadata?.size === 'number' ? file.metadata.size : undefined;
              if (existing) {
                existing.source = 'supabase-storage';
                if (fileSize && !existing.sizeBytes) existing.sizeBytes = fileSize;
              } else {
                qbanksMap.set(slug, {
                  slug,
                  name: slug
                    .split(/[-_]/)
                    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
                    .join(' '),
                  step: 'Step 1',
                  description: `Hosted SQLite database (${file.name})`,
                  version: '1.0.0',
                  questionCount: 0,
                  sizeBytes: fileSize,
                  source: 'supabase-storage',
                  updatedAt: file.updated_at || file.created_at || new Date().toISOString(),
                  requiredPlan: null,
                  isPublished: true,
                  isEntitled: true,
                  isFree: false,
                  isPaid: true,
                  isLocked: false,
                  accessReason: 'owner',
                });
              }
            }
          }
        }
      } catch (err) {
        console.error('Error building public QBank catalog:', err);
      }
    }

    // Ensure the built-in open sample QBank is always discoverable if present on disk
    if (!qbanksMap.has('mock-usmle-step1')) {
      try {
        const mockStat = await fs.stat(
          path.resolve(__dirname, 'public', 'mock-usmle-step1.sqlite')
        );
        if (mockStat.isFile()) {
          qbanksMap.set('mock-usmle-step1', {
            slug: 'mock-usmle-step1',
            name: 'StepFlow Sample USMLE Step 1',
            step: 'Step 1',
            description:
              'Locally authored USMLE Step 1 clinical vignettes available for instant offline study.',
            version: '1.0.0',
            questionCount: 0,
            sizeBytes: mockStat.size,
            source: 'local-sample',
            updatedAt: mockStat.mtime.toISOString(),
            requiredPlan: 'free',
            isPublished: true,
            isEntitled: true,
            isFree: true,
            isPaid: false,
            isLocked: false,
            accessReason: 'free_qbank',
          });
        }
      } catch {
        // optional static mock sqlite
      }
    }

    res.json({
      configured: Boolean(serviceClient),
      authenticated: Boolean(resolvedSession?.user),
      qbanks: Array.from(qbanksMap.values()),
    });
  });

  app.get(
    '/api/qbanks',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        const entitlement = await resolveUserEntitlementFromClient(
          serviceClient,
          req.user!
        );
        const qbanksMap = new Map<
          string,
          {
            slug: string;
            name: string;
            step: string;
            description: string;
            version: string;
            questionCount: number;
            sizeBytes?: number;
            source: 'supabase-storage' | 'supabase-table';
            updatedAt: string;
            requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
            isEntitled?: boolean;
            accessReason?: string;
          }
        >();

        // 1. Read catalog entries from Postgres `qbank_catalog` via service role
        const { data: catalogRows, error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .select('*')
          .order('updated_at', { ascending: false });

        if (catalogErr && !entitlement.isOwner) {
          res.status(503).json({ error: 'Unable to load QBank catalog right now.' });
          return;
        }

        if (!catalogErr && Array.isArray(catalogRows)) {
          for (const row of catalogRows) {
            if (!entitlement.isOwner && row.is_published === false) {
              continue;
            }
            const slug = String(row.slug);
            const access = entitlement.evaluateQBankAccess(
              slug,
              row as Record<string, unknown>
            );
            qbanksMap.set(slug, {
              slug,
              name: String(row.name || row.slug),
              step: String(row.step || 'Step 1'),
              description: String(row.description || ''),
              version: String(row.version || '1.0.0'),
              questionCount: Number(row.question_count || 0),
              sizeBytes: row.size_bytes ? Number(row.size_bytes) : undefined,
              source: row.storage_path ? 'supabase-storage' : 'supabase-table',
              updatedAt: String(row.updated_at || new Date().toISOString()),
              requiredPlan: access.requiredPlan,
              isEntitled: access.allowed,
              accessReason: access.reason,
            });
          }
        }

        // 2. Scan Supabase Storage bucket (only owners see uncatalogued Storage-only files)
        const { data: storageFiles, error: storageErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .list('', { limit: 100 });

        if (!storageErr && Array.isArray(storageFiles)) {
          for (const file of storageFiles) {
            if (
              file.name.startsWith('progress/') ||
              (!file.name.endsWith('.sqlite') && !file.name.endsWith('.db'))
            ) {
              continue;
            }
            const slug = file.name.replace(/\.(sqlite|db)$/i, '');
            const existing = qbanksMap.get(slug);
            const fileSize =
              typeof file.metadata?.size === 'number'
                ? file.metadata.size
                : undefined;

            if (existing) {
              existing.source = 'supabase-storage';
              if (fileSize && !existing.sizeBytes) {
                existing.sizeBytes = fileSize;
              }
            } else if (entitlement.isOwner) {
              qbanksMap.set(slug, {
                slug,
                name: slug
                  .split(/[-_]/)
                  .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
                  .join(' '),
                step: 'Step 1',
                description: `Hosted SQLite database (${file.name})`,
                version: '1.0.0',
                questionCount: 0,
                sizeBytes: fileSize,
                source: 'supabase-storage',
                updatedAt:
                  file.updated_at || file.created_at || new Date().toISOString(),
                requiredPlan: null,
                isEntitled: true,
                accessReason: 'owner',
              });
            }
          }
        }

        res.json({ qbanks: Array.from(qbanksMap.values()) });
      } catch (err) {
        console.error('Error listing Supabase QBanks:', err);
        res.status(500).json({ error: 'Failed to load QBanks from Supabase.' });
      }
    }
  );

  app.get(
    '/api/qbanks/:slug/download',
    downloadRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const rawSlug = req.params.slug;
      if (!isValidQBankDownloadSlug(rawSlug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }
      const slug = rawSlug;

      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        const entitlement = await resolveUserEntitlementFromClient(
          serviceClient,
          req.user!
        );

        // Check catalog metadata first via service role and fail closed on lookup failure
        const { data: catalogRow, error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .select('*')
          .eq('slug', slug)
          .maybeSingle();

        if (catalogErr && !entitlement.isOwner) {
          res.status(503).json({
            error: 'Unable to verify QBank entitlement right now.',
          });
          return;
        }

        const typedCatalogRow = (catalogRow ?? null) as Record<
          string,
          unknown
        > | null;
        const access = entitlement.evaluateQBankAccess(slug, typedCatalogRow);
        if (!access.allowed) {
          res.status(access.statusCode).json({
            error: access.message,
            reason: access.reason,
            requiredPlan: access.requiredPlan,
          });
          return;
        }

        // Try downloading raw .sqlite binary from Supabase Storage first (never progress/ paths)
        const rawStoragePath =
          typeof typedCatalogRow?.storage_path === 'string'
            ? typedCatalogRow.storage_path.trim()
            : '';
        const safeCatalogStoragePath =
          rawStoragePath &&
          !rawStoragePath.startsWith('/') &&
          !rawStoragePath.includes('\\') &&
          !rawStoragePath.includes('..') &&
          !rawStoragePath.toLowerCase().startsWith('progress/')
            ? rawStoragePath
            : null;
        const candidatePaths = [
          safeCatalogStoragePath,
          `${slug}.sqlite`,
          `${slug}.db`,
        ].filter((p): p is string => Boolean(p));

        for (const storagePath of candidatePaths) {
          const { data: blob, error: dlErr } = await serviceClient.storage
            .from(SUPABASE_QBANK_BUCKET)
            .download(storagePath);

          if (!dlErr && blob) {
            const arrayBuffer = await blob.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            res.setHeader('Content-Type', 'application/vnd.sqlite3');
            res.setHeader(
              'Content-Disposition',
              `attachment; filename="${slug}.sqlite"`
            );
            res.setHeader('Content-Length', String(buffer.length));
            res.send(buffer);
            return;
          }
        }

        // Fallback: Compile QBank from Supabase Postgres `questions` table into a real .sqlite binary
        const { data: questionRows, error: qErr } = await serviceClient
          .from('questions')
          .select('*')
          .eq('qbank_slug', slug);

        if (qErr) {
          res.status(500).json({ error: qErr.message });
          return;
        }

        if (!questionRows || questionRows.length === 0) {
          res.status(404).json({
            error: `No SQLite file or questions found on Supabase for "${slug}".`,
          });
          return;
        }

        const hydratedMedia = await hydrateMediaAssetsFromSupabase(
          serviceClient,
          questionRows as Array<Record<string, unknown>>,
          slug
        );

        const sqliteBytes = await buildSqliteBufferFromSupabaseRows(
          {
            slug,
            name: String(typedCatalogRow?.name || slug),
            step: String(typedCatalogRow?.step || 'Step 1'),
            description: String(typedCatalogRow?.description || ''),
            version: String(typedCatalogRow?.version || '1.0.0'),
            updated_at: String(
              typedCatalogRow?.updated_at || new Date().toISOString()
            ),
          },
          questionRows as Array<Record<string, unknown>>,
          hydratedMedia
        );

        const buffer = Buffer.from(sqliteBytes);
        res.setHeader('Content-Type', 'application/vnd.sqlite3');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${slug}.sqlite"`
        );
        res.setHeader('Content-Length', String(buffer.length));
        res.send(buffer);
      } catch (err) {
        console.error('Error downloading QBank SQLite from Supabase:', err);
        res
          .status(500)
          .json({ error: 'Failed to download QBank SQLite from Supabase.' });
      }
    }
  );

  // =========================================================================
  // PAYMENT-READY BILLING INTERFACE (FAIL-CLOSED WHEN UNCONFIGURED)
  // =========================================================================
  app.get('/api/payments/config', async (_req: Request, res: Response) => {
    const provider = resolveConfiguredPaymentProvider();
    const mode = resolveBillingMode();
    const plans = await loadPricingCatalog(createServiceSupabaseClient());
    res.json({
      configured: provider.isConfigured(),
      mode,
      provider: provider.isConfigured() ? provider.name : null,
      plans,
    });
  });

  app.post(
    '/api/payments/checkout',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const { planTier, idempotencyKey } = req.body as {
        planTier?: string;
        idempotencyKey?: string;
      };
      const cleanTier = typeof planTier === 'string' ? planTier.trim().toLowerCase() : '';
      if (!cleanTier || !['basic', 'pro', 'premium'].includes(cleanTier)) {
        res.status(400).json({
          error: 'Valid paid planTier (basic, pro, or premium) is required.',
        });
        return;
      }

      const serviceClient = createServiceSupabaseClient();
      const plans = await loadPricingCatalog(serviceClient);
      const selectedPlan = plans.find((p) => p.tier === cleanTier);
      const effectiveAmount =
        selectedPlan?.promotionalPriceCents !== null &&
        selectedPlan?.promotionalPriceCents !== undefined
          ? selectedPlan.promotionalPriceCents
          : selectedPlan?.priceCents ?? null;

      const provider = resolveConfiguredPaymentProvider();
      if (!provider.isConfigured()) {
        res.status(503).json({
          configured: false,
          mode: resolveBillingMode(),
          provider: null,
          statusCode: 503,
          message:
            'Online billing is not active yet. No live payment provider is connected; contact the site owner for manual subscription assignment or check back after checkout launches.',
        });
        return;
      }

      if (!selectedPlan || !selectedPlan.isActive || effectiveAmount === null || effectiveAmount <= 0) {
        res.status(400).json({
          configured: true,
          mode: provider.mode,
          error:
            'Checkout is currently disabled for this plan because authoritative pricing has not been activated by the owner.',
        });
        return;
      }

      if (!serviceClient) {
        res.status(503).json({
          error: 'Billing database is unavailable right now.',
        });
        return;
      }

      const txId = crypto.randomUUID();
      const cleanIdempotency =
        typeof idempotencyKey === 'string' && /^[a-zA-Z0-9._-]{8,96}$/.test(idempotencyKey.trim())
          ? `${req.user!.id}:${idempotencyKey.trim()}`
          : `chk:${req.user!.id}:${txId}`;

      const { data: existingIdem } = await serviceClient
        .from('payment_transactions')
        .select('id, provider_session_id, status, metadata')
        .eq('idempotency_key', cleanIdempotency)
        .maybeSingle();

      if (existingIdem) {
        res.status(200).json({
          configured: true,
          mode: provider.mode,
          provider: provider.name,
          transactionId: existingIdem.id,
          sessionId: existingIdem.provider_session_id,
          duplicate: true,
          statusCode: 200,
          message: 'Returned existing checkout session for this idempotency key.',
        });
        return;
      }

      const baseOrigin =
        process.env.APP_URL?.trim() ||
        `${isHttpsRequest(req) ? 'https' : 'http'}://${
          (req.headers['x-forwarded-host'] as string | undefined) ||
          req.headers.host ||
          'localhost:3000'
        }`;
      const cleanOrigin = baseOrigin.replace(/\/$/, '');

      const nowIso = new Date().toISOString();
      const { error: insertErr } = await serviceClient
        .from('payment_transactions')
        .insert({
          id: txId,
          user_id: req.user!.id,
          provider: provider.name,
          idempotency_key: cleanIdempotency,
          plan_name: selectedPlan.planName,
          plan_tier: selectedPlan.tier,
          billing_interval: selectedPlan.billingInterval,
          status: 'pending',
          amount_cents: effectiveAmount,
          expected_amount_cents: effectiveAmount,
          currency: selectedPlan.currency,
          payment_mode: provider.mode,
          metadata: {
            durationDays: selectedPlan.durationDays,
            initiatedFromEmail: req.user!.email || null,
          },
          created_at: nowIso,
          updated_at: nowIso,
        });

      if (insertErr) {
        res.status(500).json({ error: 'Unable to initialize pending checkout transaction.' });
        return;
      }

      const result = await provider.createCheckoutSession({
        transactionId: txId,
        idempotencyKey: cleanIdempotency,
        userId: req.user!.id,
        userEmail: req.user!.email || '',
        planTier: cleanTier as 'basic' | 'pro' | 'premium',
        planName: selectedPlan.planName,
        expectedAmountCents: effectiveAmount,
        currency: selectedPlan.currency,
        billingInterval: selectedPlan.billingInterval,
        durationDays: selectedPlan.durationDays,
        successUrl: `${cleanOrigin}/?checkout=success&tx=${encodeURIComponent(txId)}`,
        cancelUrl: `${cleanOrigin}/?checkout=canceled&tx=${encodeURIComponent(txId)}`,
      });

      if (!result.configured || result.statusCode >= 400) {
        await serviceClient
          .from('payment_transactions')
          .update({
            status: 'failed',
            failure_reason: result.message,
            updated_at: new Date().toISOString(),
          })
          .eq('id', txId);
      } else {
        await serviceClient
          .from('payment_transactions')
          .update({
            provider_session_id: result.sessionId || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', txId);

        if (req.user?.email && resolveConfiguredEmailProvider().isConfigured()) {
          void sendTransactionalEmail({
            serviceClient,
            userId: req.user.id,
            toEmail: req.user.email,
            templateKey: 'purchase_confirmation',
            dedupKey: `checkout:${txId}`,
            vars: {
              planName: selectedPlan.planName,
              amountFormatted: formatMoneyCents(effectiveAmount, selectedPlan.currency),
            },
          }).catch(() => {});
        }
      }

      res.status(result.statusCode).json(result);
    }
  );

  app.post(
    '/api/payments/verify',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const { sessionId } = req.body as { sessionId?: string };
      if (!sessionId || typeof sessionId !== 'string') {
        res.status(400).json({ error: 'sessionId is required.' });
        return;
      }
      const provider = resolveConfiguredPaymentProvider();
      if (!provider.isConfigured()) {
        const result = await provider.verifyCheckoutSession({
          userId: req.user!.id,
          sessionId: sessionId.trim(),
        });
        res.status(result.statusCode).json(result);
        return;
      }

      const serviceClient = createServiceSupabaseClient();
      if (serviceClient) {
        const { data: tx } = await serviceClient
          .from('payment_transactions')
          .select('id, status, plan_name, amount_cents, currency, paid_amount_cents')
          .eq('user_id', req.user!.id)
          .or(`provider_session_id.eq.${sessionId.trim()},id.eq.${sessionId.trim()}`)
          .maybeSingle();

        if (tx) {
          res.status(200).json({
            configured: true,
            verified: tx.status === 'completed',
            statusCode: 200,
            transactionStatus: tx.status,
            transaction: tx,
            message:
              tx.status === 'completed'
                ? 'Verified by webhook confirmation.'
                : 'Transaction is awaiting verified provider webhook confirmation.',
          });
          return;
        }
      }

      const result = await provider.verifyCheckoutSession({
        userId: req.user!.id,
        sessionId: sessionId.trim(),
      });
      res.status(result.statusCode).json(result);
    }
  );

  app.get(
    '/api/payments/history',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        const [{ data: txs, error: txErr }, { data: subRow }] = await Promise.all([
          serviceClient
            .from('payment_transactions')
            .select(
              'id, provider, plan_name, plan_tier, billing_interval, status, amount_cents, expected_amount_cents, paid_amount_cents, refunded_amount_cents, currency, payment_mode, failure_reason, dispute_status, created_at, updated_at'
            )
            .eq('user_id', req.user!.id)
            .order('created_at', { ascending: false })
            .limit(50),
          serviceClient
            .from('user_subscriptions')
            .select(
              'plan_name, status, starts_at, expires_at, subscription_source, cancel_at_period_end, canceled_at, auto_renew, email_unsubscribed, email_preferences'
            )
            .eq('user_id', req.user!.id)
            .maybeSingle(),
        ]);

        if (txErr) {
          res.status(500).json({ error: txErr.message });
          return;
        }

        res.json({
          transactions: txs || [],
          renewalState: subRow
            ? {
                planName: subRow.plan_name,
                status: subRow.status,
                startsAt: subRow.starts_at,
                expiresAt: subRow.expires_at,
                cancelAtPeriodEnd: Boolean(subRow.cancel_at_period_end),
                canceledAt: subRow.canceled_at || null,
                autoRenew: subRow.auto_renew !== false,
                emailUnsubscribed: Boolean(subRow.email_unsubscribed),
                emailPreferences: subRow.email_preferences || {
                  reminders: true,
                  billing: true,
                  security: true,
                },
              }
            : null,
        });
      } catch {
        res.status(500).json({ error: 'Unable to load payment history.' });
      }
    }
  );

  app.post(
    '/api/payments/cancel',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: subRow, error: subErr } = await serviceClient
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', req.user!.id)
        .maybeSingle();

      if (subErr || !subRow) {
        res.status(404).json({ error: 'No subscription record found for your account.' });
        return;
      }

      if (normalizePlanTier(String(subRow.plan_name || 'Free')) === 'free') {
        res.status(400).json({ error: 'Free plan does not have recurring paid billing.' });
        return;
      }

      const provider = resolveConfiguredPaymentProvider();
      let providerMessage = 'Recurring auto-renewal marked to stop at period end.';
      if (provider.isConfigured()) {
        const cancelResult = await provider.cancelSubscription({
          userId: req.user!.id,
          externalSubscriptionId:
            typeof subRow.external_subscription_id === 'string'
              ? subRow.external_subscription_id
              : null,
        });
        providerMessage = cancelResult.message;
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await serviceClient
        .from('user_subscriptions')
        .update({
          cancel_at_period_end: true,
          auto_renew: false,
          canceled_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', req.user!.id);

      if (updErr) {
        res.status(500).json({ error: updErr.message });
        return;
      }

      await serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        target_user_id: req.user!.id,
        target_email: req.user!.email || null,
        action: 'user_cancel_at_period_end',
        previous_state: subRow,
        new_state: {
          cancel_at_period_end: true,
          auto_renew: false,
          canceled_at: nowIso,
        },
        reason: 'Requested by subscriber in billing settings',
        created_at: nowIso,
      });

      if (req.user?.email && resolveConfiguredEmailProvider().isConfigured()) {
        void sendTransactionalEmail({
          serviceClient,
          userId: req.user.id,
          toEmail: req.user.email,
          templateKey: 'subscription_canceled',
          dedupKey: `user_cancel:${req.user.id}:${nowIso.slice(0, 10)}`,
          vars: {
            planName: String(subRow.plan_name || 'Subscription'),
            cancelAtPeriodEnd: true,
            expiresAtFormatted: subRow.expires_at
              ? new Date(String(subRow.expires_at)).toUTCString()
              : 'Immediately',
          },
        }).catch(() => {});
      }

      res.json({
        success: true,
        cancelAtPeriodEnd: true,
        expiresAt: subRow.expires_at || null,
        message: providerMessage,
      });
    }
  );

  app.post('/api/payments/webhook', async (req: Request, res: Response) => {
    const provider = resolveConfiguredPaymentProvider();
    if (!provider.isConfigured()) {
      res.status(503).json({
        configured: false,
        error: 'Payment webhooks are disabled because no payment provider is configured.',
      });
      return;
    }

    const serviceClient = requireServiceSupabaseClient(res);
    if (!serviceClient) return;

    const rawBody =
      (req as Request & { rawBody?: string }).rawBody ||
      JSON.stringify(req.body || {});
    const verification = await provider.verifyAndParseWebhook({
      rawBody,
      headers: req.headers,
    });
    if (!verification.valid || !verification.event) {
      recordOperationalEvent({
        level: 'warn',
        category: 'payment_webhook',
        errorCode: ERROR_CODES.PAY_SIGNATURE_INVALID,
        message: verification.message || 'Webhook signature verification failed',
        requestId: (req as Request & { requestId?: string }).requestId || null,
        route: req.path,
        serviceClient,
      });
      res.status(verification.statusCode || 401).json({ error: verification.message });
      return;
    }

    const outcome = await applyVerifiedPaymentWebhookEvent(
      serviceClient,
      provider.name,
      verification.event
    );
    if (outcome.error) {
      res.status(outcome.statusCode || 500).json({ error: outcome.error });
      return;
    }
    res.json({
      received: true,
      duplicate: outcome.duplicate,
      ignored: Boolean(outcome.ignored),
      applied: outcome.applied,
    });
  });

  // =========================================================================
  // NOTIFICATION PREFERENCES, UNSUBSCRIBE & SCHEDULER JOB ROUTES
  // =========================================================================
  app.get(
    '/api/notifications/preferences',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const { data } = await serviceClient
        .from('user_subscriptions')
        .select('email_unsubscribed, email_preferences')
        .eq('user_id', req.user!.id)
        .maybeSingle();

      res.json({
        emailUnsubscribed: Boolean(data?.email_unsubscribed),
        preferences: data?.email_preferences || {
          reminders: true,
          billing: true,
          security: true,
        },
      });
    }
  );

  app.patch(
    '/api/notifications/preferences',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const body = (req.body || {}) as {
        reminders?: boolean;
        emailUnsubscribed?: boolean;
      };

      const nextUnsub = body.emailUnsubscribed === true;
      const nextReminders =
        nextUnsub ? false : body.reminders !== undefined ? Boolean(body.reminders) : true;
      const nextPrefs = {
        reminders: nextReminders,
        billing: true,
        security: true,
        marketing: false,
      };

      const { error } = await serviceClient
        .from('user_subscriptions')
        .update({
          email_unsubscribed: nextUnsub,
          email_preferences: nextPrefs,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', req.user!.id);

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({
        success: true,
        emailUnsubscribed: nextUnsub,
        preferences: nextPrefs,
      });
    }
  );

  app.get('/api/notifications/unsubscribe', async (req: Request, res: Response) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const parsed = verifyUnsubscribeToken(token);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid or expired unsubscribe token.' });
      return;
    }
    const serviceClient = createServiceSupabaseClient();
    if (serviceClient) {
      await serviceClient
        .from('user_subscriptions')
        .update({
          email_unsubscribed: true,
          email_preferences: { reminders: false, billing: true, security: true, marketing: false },
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', parsed.userId);
    }
    res.json({
      unsubscribed: true,
      message: 'You have been unsubscribed from study and expiry reminder emails. Essential billing & security notifications remain active.',
    });
  });

  app.post('/api/jobs/expiry-reminders', async (req: Request, res: Response) => {
    const schedulerSecret = (process.env.SCHEDULER_SECRET || '').trim();
    const providedSecret = String(req.headers['x-scheduler-secret'] || '').trim();
    let authorized = false;

    if (schedulerSecret.length >= 16 && providedSecret) {
      const a = Buffer.from(schedulerSecret, 'utf8');
      const b = Buffer.from(providedSecret, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        authorized = true;
      }
    }

    if (!authorized) {
      const resolved = await resolveAuthenticatedSession(req, res).catch(() => null);
      if (resolved && isVerifiedOwner(resolved.user)) {
        authorized = true;
      }
    }

    if (!authorized) {
      res.status(403).json({
        error: 'Forbidden: Valid X-Scheduler-Secret header or verified Owner session is required.',
      });
      return;
    }

    const serviceClient = requireServiceSupabaseClient(res);
    if (!serviceClient) return;

    try {
      const dryRun = Boolean((req.body as { dryRun?: boolean } | undefined)?.dryRun);
      const summary = await runExpiryReminderJob(serviceClient, { dryRun });
      res.json({ success: true, dryRun, ...summary });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to execute expiry reminder job.',
      });
    }
  });

  // =========================================================================
  // MANUAL BANK PAYMENT, STUDENT DASHBOARD & ATOMIC SERIAL LICENSING ROUTES
  // =========================================================================
  app.get('/api/billing/manual/config', async (req: Request, res: Response) => {
    const serviceClient = createServiceSupabaseClient();
    const resolvedSession = await resolveAuthenticatedSession(req, res).catch(() => null);

    const pricingConfig = await loadManualPricingConfig(serviceClient);
    const [addonList, bankRaw, catalogRes] = await Promise.all([
      loadQBankAddonPricing(serviceClient, pricingConfig.includedQbankSlugs),
      loadBankTransferConfig(serviceClient),
      serviceClient
        ? serviceClient
            .from('qbank_catalog')
            .select('slug, name, step, description, question_count, required_plan, is_published')
            .eq('is_published', true)
            .order('name', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);

    const addonBySlug = new Map(addonList.map((a) => [a.qbankSlug, a]));
    const includedSet = new Set(pricingConfig.includedQbankSlugs);
    const catalogRows = (catalogRes.data || []) as Array<Record<string, unknown>>;
    const mergedSlugs = new Set<string>([
      ...catalogRows.map((r) => String(r.slug || '').trim().toLowerCase()),
      ...addonList.map((a) => a.qbankSlug),
    ]);

    const catalogQbanks = Array.from(mergedSlugs)
      .filter(Boolean)
      .map((slug) => {
        const cat = catalogRows.find((r) => String(r.slug || '').trim().toLowerCase() === slug);
        const addon = addonBySlug.get(slug);
        return {
          qbankSlug: slug,
          name: cat ? String(cat.name || slug) : slug,
          step: cat ? String(cat.step || 'Step 1') : 'Step 1',
          description: cat ? String(cat.description || '') : '',
          questionCount: cat ? Number(cat.question_count || 0) : 0,
          addonPriceMinor: addon?.addonPriceMinor ?? null,
          isAvailable: addon ? addon.isAvailable : true,
          isAddonEnabled: addon ? addon.isAddonEnabled : false,
          requiredPlan: (addon?.requiredPlan || (cat?.required_plan as any) || null),
          isActive: addon ? addon.isActive : true,
          isIncludedDefault: includedSet.has(slug),
          updatedAt: addon?.updatedAt || null,
        };
      });

    const bankConfig = resolvedSession
      ? bankRaw
      : {
          bankName: '',
          accountTitle: '',
          accountNumberOrIban: '',
          branchOrRouting: '',
          transferInstructions: 'Sign in to view bank transfer details and submit a payment request.',
          supportedMethods: bankRaw.supportedMethods,
          referenceInstructions: bankRaw.referenceInstructions,
          supportContact: bankRaw.supportContact,
          paymentQrImageUrl: null,
          configured: bankRaw.configured,
          updatedAt: bankRaw.updatedAt,
        };

    res.json({
      pricingConfig,
      catalogQbanks,
      bankConfig,
    });
  });

  app.post(
    '/api/billing/manual/quote',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        requestType?: string;
        durationCode?: string | null;
        addonSlugs?: string[];
      };

      const reqType = String(body.requestType || 'new').trim().toLowerCase();
      if (!['new', 'renewal', 'addon'].includes(reqType)) {
        res.status(400).json({ error: 'requestType must be new, renewal, or addon.' });
        return;
      }

      const [pricingConfig, catalogRes, entitlement] = await Promise.all([
        loadManualPricingConfig(serviceClient),
        serviceClient.from('qbank_catalog').select('slug, name').eq('is_published', true),
        resolveUserEntitlementFromClient(serviceClient, req.user!),
      ]);
      const addonList = await loadQBankAddonPricing(
        serviceClient,
        pricingConfig.includedQbankSlugs
      );
      const catalogNames = new Map<string, string>(
        ((catalogRes.data || []) as Array<Record<string, unknown>>).map((r) => [
          String(r.slug || '').trim().toLowerCase(),
          String(r.name || r.slug || ''),
        ])
      );

      const quote = calculateManualQuote({
        config: pricingConfig,
        addonPricing: addonList,
        catalogNamesBySlug: catalogNames,
        requestType: reqType as ManualRequestType,
        durationCode: (body.durationCode || null) as SubscriptionDurationCode | null,
        selectedAddonSlugs: Array.isArray(body.addonSlugs) ? body.addonSlugs : [],
        existingActive:
          entitlement.subscription.isActive &&
          entitlement.subscription.planTier !== 'free',
      });

      if (!quote.ok) {
        res.status(400).json(quote);
        return;
      }
      res.json(quote);
    }
  );

  app.get(
    '/api/billing/manual/requests',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const [reqRes, serialRes] = await Promise.all([
        serviceClient
          .from('manual_payment_requests')
          .select('*')
          .eq('user_id', req.user!.id)
          .order('created_at', { ascending: false })
          .limit(50),
        serviceClient
          .from('subscription_serials')
          .select(
            'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
          )
          .or(`intended_user_id.eq.${req.user!.id},redeemed_by.eq.${req.user!.id}`)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      res.json({
        requests: reqRes.error ? [] : reqRes.data || [],
        serials: serialRes.error ? [] : serialRes.data || [],
      });
    }
  );

  app.post(
    '/api/billing/manual/requests',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        requestType?: string;
        durationCode?: string | null;
        addonSlugs?: string[];
        submittedAmountMinor?: number;
        transactionReference?: string;
        paymentDate?: string;
        senderName?: string;
        studentNotes?: string;
        receiptBase64?: string;
        receiptFilename?: string;
      };

      const reqType = String(body.requestType || 'new').trim().toLowerCase();
      if (!['new', 'renewal', 'addon'].includes(reqType)) {
        res.status(400).json({ error: 'requestType must be new, renewal, or addon.' });
        return;
      }

      const txRef = typeof body.transactionReference === 'string' ? body.transactionReference.trim() : '';
      if (txRef.length < 4 || txRef.length > 100) {
        res.status(400).json({
          error: 'Transaction reference number must be between 4 and 100 characters.',
        });
        return;
      }

      const payDateStr = typeof body.paymentDate === 'string' ? body.paymentDate.trim() : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(payDateStr)) {
        res.status(400).json({ error: 'Valid payment date (YYYY-MM-DD) is required.' });
        return;
      }
      const parsedDate = Date.parse(`${payDateStr}T00:00:00Z`);
      if (!Number.isFinite(parsedDate) || parsedDate > Date.now() + 2 * 86400_000) {
        res.status(400).json({ error: 'Payment date cannot be in the far future.' });
        return;
      }

      const [pricingConfig, catalogRes, entitlement] = await Promise.all([
        loadManualPricingConfig(serviceClient),
        serviceClient.from('qbank_catalog').select('slug, name').eq('is_published', true),
        resolveUserEntitlementFromClient(serviceClient, req.user!),
      ]);
      const addonList = await loadQBankAddonPricing(
        serviceClient,
        pricingConfig.includedQbankSlugs
      );
      const catalogNames = new Map<string, string>(
        ((catalogRes.data || []) as Array<Record<string, unknown>>).map((r) => [
          String(r.slug || '').trim().toLowerCase(),
          String(r.name || r.slug || ''),
        ])
      );

      const quote = calculateManualQuote({
        config: pricingConfig,
        addonPricing: addonList,
        catalogNamesBySlug: catalogNames,
        requestType: reqType as ManualRequestType,
        durationCode: (body.durationCode || null) as SubscriptionDurationCode | null,
        selectedAddonSlugs: Array.isArray(body.addonSlugs) ? body.addonSlugs : [],
        existingActive:
          entitlement.subscription.isActive &&
          entitlement.subscription.planTier !== 'free',
      });

      if (!quote.ok) {
        res.status(400).json({ error: quote.error || 'Unable to price this request.' });
        return;
      }

      const submittedAmount =
        typeof body.submittedAmountMinor === 'number'
          ? Math.trunc(body.submittedAmountMinor)
          : quote.totalAmountMinor;
      if (submittedAmount !== quote.totalAmountMinor) {
        res.status(400).json({
          error: `Submitted amount does not match server-calculated package total (${formatMinorUnits(
            quote.totalAmountMinor,
            quote.currency,
            quote.minorUnitScale
          )}). Refresh pricing and resubmit.`,
        });
        return;
      }

      // Check duplicate transaction references across previous submissions
      const { data: dupRows } = await serviceClient
        .from('manual_payment_requests')
        .select('id, user_id, status')
        .ilike('transaction_reference', txRef);
      const duplicateRefFlagged = Array.isArray(dupRows) && dupRows.length > 0;
      const ownActiveDuplicate =
        Array.isArray(dupRows) &&
        dupRows.some(
          (r) =>
            String(r.user_id) === req.user!.id &&
            ['submitted', 'under_review', 'approved'].includes(String(r.status))
        );
      if (ownActiveDuplicate) {
        res.status(409).json({
          error: 'A payment request with this transaction reference already exists on your account.',
        });
        return;
      }

      const requestId = crypto.randomUUID();
      const requestCode = `REQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      let receiptPath: string | null = null;
      let receiptMime: string | null = null;
      let receiptSize: number | null = null;

      if (typeof body.receiptBase64 === 'string' && body.receiptBase64.trim()) {
        const validatedFile = validateUploadedBinaryDocument(body.receiptBase64, {
          allowPdf: true,
        });
        if (!validatedFile.ok) {
          res.status(400).json({ error: validatedFile.error });
          return;
        }
        receiptPath = `receipts/${req.user!.id}/${requestId}.${validatedFile.ext}`;
        receiptMime = validatedFile.mimeType;
        receiptSize = validatedFile.buffer.byteLength;

        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_RECEIPT_BUCKET)
          .upload(receiptPath, validatedFile.buffer, {
            contentType: validatedFile.mimeType,
            upsert: false,
          });
        if (uploadErr) {
          res.status(400).json({
            error: `Receipt upload failed: ${uploadErr.message}`,
          });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const studentName =
        (req.user!.user_metadata?.full_name as string | undefined) ||
        req.user!.email?.split('@')[0] ||
        'Student';

      const { data: inserted, error: insertErr } = await serviceClient
        .from('manual_payment_requests')
        .insert({
          id: requestId,
          request_code: requestCode,
          user_id: req.user!.id,
          user_email: req.user!.email || null,
          user_name: studentName,
          request_type: quote.requestType,
          duration_code: quote.durationCode,
          duration_months: quote.durationMonths,
          included_qbanks_snapshot: quote.includedQbanks,
          addon_qbanks_snapshot: quote.addonQbanks,
          pricing_snapshot: quote.snapshot,
          base_amount_minor: quote.baseAmountMinor,
          addons_amount_minor: quote.addonsAmountMinor,
          calculated_total_minor: quote.totalAmountMinor,
          submitted_amount_minor: submittedAmount,
          currency: quote.currency,
          transaction_reference: txRef,
          payment_date: payDateStr,
          sender_name:
            typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 120) : null,
          student_notes:
            typeof body.studentNotes === 'string' ? body.studentNotes.trim().slice(0, 500) : null,
          receipt_storage_path: receiptPath,
          receipt_mime_type: receiptMime,
          receipt_size_bytes: receiptSize,
          status: 'submitted',
          duplicate_ref_flagged: duplicateRefFlagged,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('*')
        .single();

      if (insertErr) {
        res.status(400).json({ error: insertErr.message });
        return;
      }

      await serviceClient.from('payment_verification_logs').insert({
        payment_request_id: requestId,
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        actor_role: 'student',
        action: 'submitted',
        previous_status: null,
        new_status: 'submitted',
        notes: duplicateRefFlagged
          ? 'Submitted by student (duplicate transaction reference flagged for manual inspection).'
          : 'Submitted by student for manual bank verification.',
        metadata: {
          requestCode,
          totalMinor: quote.totalAmountMinor,
          currency: quote.currency,
          hasReceipt: Boolean(receiptPath),
          duplicateRefFlagged,
        },
        created_at: nowIso,
      });

      if (req.user?.email && resolveConfiguredEmailProvider().isConfigured()) {
        void sendTransactionalEmail({
          serviceClient,
          userId: req.user.id,
          toEmail: req.user.email,
          templateKey: 'payment_request_received',
          dedupKey: `manual_req_submitted:${requestId}`,
          vars: {
            name: studentName,
            requestCode,
            planName: quote.durationCode
              ? `Standard Bundle (${DURATION_LABELS[quote.durationCode]})`
              : 'QBank Add-on',
            amountFormatted: formatMinorUnits(
              quote.totalAmountMinor,
              quote.currency,
              quote.minorUnitScale
            ),
          },
        }).catch(() => {});
      }

      res.status(201).json({
        success: true,
        request: inserted,
      });
    }
  );

  app.post(
    '/api/billing/manual/requests/:id/resubmit',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const requestId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: existing, error: fetchErr } = await serviceClient
        .from('manual_payment_requests')
        .select('*')
        .eq('id', requestId)
        .eq('user_id', req.user!.id)
        .maybeSingle();

      if (fetchErr || !existing) {
        res.status(404).json({ error: 'Payment request not found.' });
        return;
      }
      if (existing.status !== 'more_info_required') {
        res.status(400).json({
          error: 'Only requests marked "More Info Required" can be updated by the student.',
        });
        return;
      }

      const body = (req.body || {}) as {
        transactionReference?: string;
        paymentDate?: string;
        senderName?: string;
        studentNotes?: string;
        receiptBase64?: string;
      };

      const nowIso = new Date().toISOString();
      const updatePatch: Record<string, unknown> = {
        status: 'submitted',
        more_info_message: null,
        updated_at: nowIso,
      };
      if (typeof body.transactionReference === 'string' && body.transactionReference.trim().length >= 4) {
        updatePatch.transaction_reference = body.transactionReference.trim().slice(0, 100);
      }
      if (typeof body.paymentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.paymentDate.trim())) {
        updatePatch.payment_date = body.paymentDate.trim();
      }
      if (typeof body.senderName === 'string') {
        updatePatch.sender_name = body.senderName.trim().slice(0, 120);
      }
      if (typeof body.studentNotes === 'string') {
        updatePatch.student_notes = body.studentNotes.trim().slice(0, 500);
      }

      if (typeof body.receiptBase64 === 'string' && body.receiptBase64.trim()) {
        const validatedFile = validateUploadedBinaryDocument(body.receiptBase64, {
          allowPdf: true,
        });
        if (!validatedFile.ok) {
          res.status(400).json({ error: validatedFile.error });
          return;
        }
        const receiptPath = `receipts/${req.user!.id}/${requestId}-v${Date.now()}.${validatedFile.ext}`;
        const { error: upErr } = await serviceClient.storage
          .from(SUPABASE_RECEIPT_BUCKET)
          .upload(receiptPath, validatedFile.buffer, {
            contentType: validatedFile.mimeType,
            upsert: false,
          });
        if (upErr) {
          res.status(400).json({ error: upErr.message });
          return;
        }
        updatePatch.receipt_storage_path = receiptPath;
        updatePatch.receipt_mime_type = validatedFile.mimeType;
        updatePatch.receipt_size_bytes = validatedFile.buffer.byteLength;
      }

      const { data: updated, error: updErr } = await serviceClient
        .from('manual_payment_requests')
        .update(updatePatch)
        .eq('id', requestId)
        .eq('user_id', req.user!.id)
        .select('*')
        .single();

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }

      await serviceClient.from('payment_verification_logs').insert({
        payment_request_id: requestId,
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        actor_role: 'student',
        action: 'student_resubmitted',
        previous_status: 'more_info_required',
        new_status: 'submitted',
        notes: 'Student submitted requested clarification / updated proof.',
        created_at: nowIso,
      });

      res.json({ success: true, request: updated });
    }
  );

  app.post(
    '/api/billing/manual/requests/:id/cancel',
    authRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const requestId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: existing } = await serviceClient
        .from('manual_payment_requests')
        .select('id, user_id, status')
        .eq('id', requestId)
        .eq('user_id', req.user!.id)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Payment request not found.' });
        return;
      }
      if (!['awaiting_submission', 'submitted', 'more_info_required'].includes(String(existing.status))) {
        res.status(400).json({
          error: 'Only unverified pending requests can be cancelled.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await serviceClient
        .from('manual_payment_requests')
        .update({ status: 'cancelled', updated_at: nowIso })
        .eq('id', requestId)
        .eq('user_id', req.user!.id);

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }

      await serviceClient.from('payment_verification_logs').insert({
        payment_request_id: requestId,
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        actor_role: 'student',
        action: 'student_cancelled',
        previous_status: String(existing.status),
        new_status: 'cancelled',
        notes: 'Cancelled by student before verification.',
        created_at: nowIso,
      });

      res.json({ success: true });
    }
  );

  app.get(
    '/api/billing/manual/requests/:id/receipt',
    downloadRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const requestId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: reqRow, error: reqErr } = await serviceClient
        .from('manual_payment_requests')
        .select('id, user_id, receipt_storage_path, receipt_mime_type')
        .eq('id', requestId)
        .maybeSingle();

      if (reqErr || !reqRow) {
        res.status(404).json({ error: 'Payment request not found.' });
        return;
      }

      const actorRole = await resolveActorRole(serviceClient, req.user!);
      const allowed =
        actorRole.isOwner ||
        actorRole.isPaymentStaff ||
        String(reqRow.user_id) === req.user!.id;

      if (!allowed) {
        res.status(403).json({ error: 'You are not authorized to access this payment receipt.' });
        return;
      }

      const pathStr = typeof reqRow.receipt_storage_path === 'string' ? reqRow.receipt_storage_path.trim() : '';
      if (!pathStr || pathStr.includes('..') || !pathStr.startsWith('receipts/')) {
        res.status(404).json({ error: 'No receipt image or PDF was attached to this request.' });
        return;
      }

      const { data: blob, error: dlErr } = await serviceClient.storage
        .from(SUPABASE_RECEIPT_BUCKET)
        .download(pathStr);
      if (dlErr || !blob) {
        res.status(404).json({ error: 'Receipt file could not be retrieved.' });
        return;
      }

      const buffer = Buffer.from(await blob.arrayBuffer());
      const contentType = String(reqRow.receipt_mime_type || 'application/octet-stream');
      const ext = pathStr.split('.').pop() || 'bin';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="receipt-${requestId.slice(0, 8)}.${ext}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    }
  );

  app.get(
    '/api/subscriptions/dashboard',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const entitlement = await resolveUserEntitlementFromClient(serviceClient, req.user!);
      const pricingConfig = await loadManualPricingConfig(serviceClient);
      const [
        addonList,
        bankConfig,
        catalogRes,
        entRes,
        reqRes,
        serialRes,
        renewalRes,
      ] = await Promise.all([
        loadQBankAddonPricing(serviceClient, pricingConfig.includedQbankSlugs),
        loadBankTransferConfig(serviceClient),
        serviceClient
          .from('qbank_catalog')
          .select('slug, name, step, description, question_count, required_plan, is_published')
          .eq('is_published', true)
          .order('name', { ascending: true }),
        serviceClient
          .from('subscription_qbank_entitlements')
          .select('qbank_slug, source, status, starts_at, expires_at')
          .eq('user_id', req.user!.id)
          .order('updated_at', { ascending: false }),
        serviceClient
          .from('manual_payment_requests')
          .select('*')
          .eq('user_id', req.user!.id)
          .order('created_at', { ascending: false })
          .limit(50),
        serviceClient
          .from('subscription_serials')
          .select(
            'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
          )
          .or(`intended_user_id.eq.${req.user!.id},redeemed_by.eq.${req.user!.id}`)
          .order('created_at', { ascending: false })
          .limit(50),
        serviceClient
          .from('subscription_renewal_history')
          .select('id, event_type, duration_code, duration_months, previous_expires_at, new_starts_at, new_expires_at, renewal_policy, included_qbanks, addon_qbanks, notes, created_at')
          .eq('user_id', req.user!.id)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      const addonBySlug = new Map(addonList.map((a) => [a.qbankSlug, a]));
      const includedSet = new Set(pricingConfig.includedQbankSlugs);
      const catalogRows = (catalogRes.data || []) as Array<Record<string, unknown>>;
      const catalogQbanks = catalogRows.map((cat) => {
        const slug = String(cat.slug || '').trim().toLowerCase();
        const addon = addonBySlug.get(slug);
        return {
          qbankSlug: slug,
          name: String(cat.name || slug),
          step: String(cat.step || 'Step 1'),
          description: String(cat.description || ''),
          questionCount: Number(cat.question_count || 0),
          addonPriceMinor: addon?.addonPriceMinor ?? null,
          isAvailable: addon ? addon.isAvailable : true,
          isAddonEnabled: addon ? addon.isAddonEnabled : false,
          requiredPlan: (addon?.requiredPlan || (cat.required_plan as any) || null),
          isActive: addon ? addon.isActive : true,
          isIncludedDefault: includedSet.has(slug),
          updatedAt: addon?.updatedAt || null,
        };
      });

      const expMs = entitlement.expiresAt ? Date.parse(entitlement.expiresAt) : NaN;
      const daysRemaining =
        Number.isFinite(expMs) && expMs > Date.now()
          ? Math.max(1, Math.ceil((expMs - Date.now()) / 86400_000))
          : Number.isFinite(expMs)
          ? 0
          : null;

      res.json({
        subscription: entitlement.subscription,
        daysRemaining,
        pricingConfig,
        bankConfig,
        catalogQbanks,
        entitlements: entRes.error ? [] : entRes.data || [],
        paymentRequests: reqRes.error ? [] : reqRes.data || [],
        serials: serialRes.error ? [] : serialRes.data || [],
        renewalHistory: renewalRes.error ? [] : renewalRes.data || [],
      });
    }
  );

  app.post(
    '/api/serials/validate',
    serialRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const { serialCode } = (req.body || {}) as { serialCode?: string };
      const outcome = await validateSerialForStudent({
        serviceClient,
        rawSerial: serialCode,
        userId: req.user!.id,
        userEmail: req.user!.email || null,
      });
      if (!outcome.valid) {
        recordOperationalEvent({
          level: 'warn',
          category: 'serial_validation',
          errorCode:
            outcome.code === 'RATE_LIMITED'
              ? ERROR_CODES.SERIAL_RATE_LIMITED
              : ERROR_CODES.SERIAL_VALIDATION,
          message: `Serial validation rejected (${outcome.code})`,
          requestId: (req as Request & { requestId?: string }).requestId || null,
          route: req.path,
          details: { userId: req.user!.id, code: outcome.code },
          serviceClient,
        });
        res.status(outcome.statusCode).json({
          valid: false,
          code: outcome.code,
          error: outcome.message,
        });
        return;
      }
      res.json({
        valid: true,
        code: outcome.code,
        message: outcome.message,
        preview: outcome.preview,
      });
    }
  );

  app.post(
    '/api/serials/redeem',
    serialRateLimiter,
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const { serialCode } = (req.body || {}) as { serialCode?: string };
      const outcome = await redeemSerialAtomic({
        serviceClient,
        rawSerial: serialCode,
        userId: req.user!.id,
        userEmail: req.user!.email || null,
      });
      if (!outcome.ok) {
        recordOperationalEvent({
          level: 'warn',
          category: 'serial_redemption',
          errorCode:
            outcome.code === 'RATE_LIMITED'
              ? ERROR_CODES.SERIAL_RATE_LIMITED
              : ERROR_CODES.SERIAL_REDEEM_FAILED,
          message: `Serial redemption rejected (${outcome.code})`,
          requestId: (req as Request & { requestId?: string }).requestId || null,
          route: req.path,
          details: { userId: req.user!.id, code: outcome.code },
          serviceClient,
        });
        res.status(outcome.statusCode).json({
          success: false,
          code: outcome.code,
          error: outcome.message,
        });
        return;
      }

      if (req.user?.email && resolveConfiguredEmailProvider().isConfigured()) {
        const studentName =
          (req.user.user_metadata?.full_name as string | undefined) ||
          req.user.email.split('@')[0];
        void sendTransactionalEmail({
          serviceClient,
          userId: req.user.id,
          toEmail: req.user.email,
          templateKey:
            outcome.eventType === 'renewal' ? 'renewal_activated' : 'subscription_activation',
          dedupKey: `serial_redeemed:${outcome.serialId}`,
          vars: {
            name: studentName,
            planName: outcome.planName || 'Standard Bundle',
            expiresAtFormatted: outcome.expiresAt
              ? new Date(outcome.expiresAt).toUTCString()
              : '—',
          },
        }).catch(() => {});
      }

      res.json({
        success: true,
        ...outcome,
      });
    }
  );

  // =========================================================================
  // PAYMENT STAFF VERIFICATION & SERIAL ISSUANCE CONSOLE ROUTES
  // =========================================================================
  app.get(
    '/api/staff/payment-requests',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      const typeFilter = String(req.query.requestType || '').trim().toLowerCase();
      const searchQ = String(req.query.q || '').trim().toLowerCase();

      let query = serviceClient
        .from('manual_payment_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      if (typeFilter && typeFilter !== 'all') {
        query = query.eq('request_type', typeFilter);
      }

      const [reqRes, serialRes] = await Promise.all([
        query,
        serviceClient
          .from('subscription_serials')
          .select(
            'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
          )
          .order('created_at', { ascending: false })
          .limit(300),
      ]);

      if (reqRes.error) {
        res.status(500).json({ error: reqRes.error.message });
        return;
      }

      let requests = (reqRes.data || []) as Array<Record<string, unknown>>;
      if (searchQ) {
        requests = requests.filter((r) => {
          const haystack = [
            r.request_code,
            r.user_email,
            r.user_name,
            r.transaction_reference,
            r.sender_name,
          ]
            .map((v) => String(v || '').toLowerCase())
            .join(' ');
          return haystack.includes(searchQ);
        });
      }

      res.json({
        requests,
        serials: serialRes.error ? [] : serialRes.data || [],
        actorRole: req.actorRole,
      });
    }
  );

  app.get(
    '/api/staff/payment-requests/:id/logs',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      const requestId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data, error } = await serviceClient
        .from('payment_verification_logs')
        .select('*')
        .eq('payment_request_id', requestId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ logs: data || [] });
    }
  );

  app.post(
    '/api/staff/payment-requests/:id/review',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      if (!req.actorRole?.isOwner && !req.actorRole?.permissions.reviewPayments) {
        res.status(403).json({ error: 'Your staff role lacks payment review permission.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const requestId = String(req.params.id || '').trim();
      const body = (req.body || {}) as {
        decision?: 'under_review' | 'more_info_required' | 'reject' | 'approve';
        staffNotes?: string;
        rejectionReason?: string;
        moreInfoMessage?: string;
      };

      const decision = String(body.decision || '').trim().toLowerCase();
      if (!['under_review', 'more_info_required', 'reject', 'approve'].includes(decision)) {
        res.status(400).json({
          error: 'decision must be under_review, more_info_required, reject, or approve.',
        });
        return;
      }

      const { data: existing, error: fetchErr } = await serviceClient
        .from('manual_payment_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();

      if (fetchErr || !existing) {
        res.status(404).json({ error: 'Payment request not found.' });
        return;
      }

      const prevStatus = String(existing.status || '');
      if (prevStatus === 'cancelled') {
        res.status(400).json({ error: 'Cancelled payment requests cannot be reviewed.' });
        return;
      }
      if (prevStatus === 'approved' && decision === 'approve') {
        res.json({ success: true, request: existing });
        return;
      }
      if (prevStatus === 'rejected' && decision === 'approve') {
        res.status(400).json({
          error: 'Rejected payment requests cannot be approved directly. Ask the student to submit a new request.',
        });
        return;
      }

      if (decision === 'reject' && (!body.rejectionReason || !body.rejectionReason.trim())) {
        res.status(400).json({ error: 'A rejectionReason is required when rejecting a request.' });
        return;
      }
      if (
        decision === 'more_info_required' &&
        (!body.moreInfoMessage || !body.moreInfoMessage.trim())
      ) {
        res.status(400).json({
          error: 'A clear message explaining what additional details are needed is required.',
        });
        return;
      }

      const nextStatus =
        decision === 'approve'
          ? 'approved'
          : decision === 'reject'
          ? 'rejected'
          : decision;
      const nowIso = new Date().toISOString();

      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        reviewed_by: req.user!.id,
        reviewed_by_email: req.user!.email || null,
        reviewed_at: nowIso,
        updated_at: nowIso,
      };
      if (typeof body.staffNotes === 'string') {
        updatePayload.staff_notes = body.staffNotes.trim().slice(0, 500);
      }
      if (decision === 'reject') {
        updatePayload.rejection_reason = body.rejectionReason!.trim().slice(0, 500);
      }
      if (decision === 'more_info_required') {
        updatePayload.more_info_message = body.moreInfoMessage!.trim().slice(0, 500);
      }
      if (decision === 'approve') {
        updatePayload.verified_payment_at = nowIso;
      }

      const { data: updated, error: updErr } = await serviceClient
        .from('manual_payment_requests')
        .update(updatePayload)
        .eq('id', requestId)
        .select('*')
        .single();

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }

      await serviceClient.from('payment_verification_logs').insert({
        payment_request_id: requestId,
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        actor_role: req.actorRole.isOwner ? 'owner' : 'payment_staff',
        action: `marked_${nextStatus}`,
        previous_status: prevStatus,
        new_status: nextStatus,
        notes:
          decision === 'reject'
            ? body.rejectionReason?.trim()
            : decision === 'more_info_required'
            ? body.moreInfoMessage?.trim()
            : body.staffNotes?.trim() || null,
        created_at: nowIso,
      });

      const recipient = typeof existing.user_email === 'string' ? existing.user_email.trim() : '';
      if (recipient && resolveConfiguredEmailProvider().isConfigured()) {
        const tmpl =
          decision === 'approve'
            ? 'payment_approved'
            : decision === 'reject'
            ? 'payment_rejected'
            : decision === 'more_info_required'
            ? 'payment_more_info_requested'
            : 'payment_under_review';
        void sendTransactionalEmail({
          serviceClient,
          userId: String(existing.user_id),
          toEmail: recipient,
          templateKey: tmpl,
          dedupKey: `pay_review:${requestId}:${nextStatus}:${Date.now()}`,
          vars: {
            name: String(existing.user_name || recipient.split('@')[0] || 'Student'),
            requestCode: String(existing.request_code || ''),
            amountFormatted: formatMinorUnits(
              Number(existing.calculated_total_minor || 0),
              String(existing.currency || 'PKR')
            ),
            reason: body.rejectionReason?.trim(),
            detail: body.moreInfoMessage?.trim(),
          },
        }).catch(() => {});
      }

      res.json({ success: true, request: updated });
    }
  );

  app.post(
    '/api/staff/payment-requests/:id/issue-serial',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      if (!req.actorRole?.isOwner && !req.actorRole?.permissions.issueSerials) {
        res.status(403).json({ error: 'Your staff role lacks serial issuance permission.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const requestId = String(req.params.id || '').trim();
      const body = (req.body || {}) as {
        sendEmail?: boolean;
        serialExpiresInDays?: number | null;
      };

      const { data: reqRow, error: fetchErr } = await serviceClient
        .from('manual_payment_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();

      if (fetchErr || !reqRow) {
        res.status(404).json({ error: 'Payment request not found.' });
        return;
      }
      if (reqRow.status !== 'approved') {
        res.status(400).json({
          error:
            'Payment request must be marked Approved after verifying bank receipt before issuing a serial number.',
        });
        return;
      }

      const { data: existingSerial } = await serviceClient
        .from('subscription_serials')
        .select('id, serial_prefix, status')
        .eq('payment_request_id', requestId)
        .in('status', ['generated', 'issued', 'redeemed'])
        .maybeSingle();

      if (existingSerial) {
        res.status(409).json({
          error: `An active or redeemed serial (${existingSerial.serial_prefix}) is already linked to this verified payment. Use Reissue Unused if the student lost an unredeemed code.`,
        });
        return;
      }

      const plainSerial = generateCryptographicSerialCode();
      const serialHash = hashSerialCode(plainSerial);
      const serialPrefix = maskSerialPrefix(plainSerial);
      const nowIso = new Date().toISOString();
      const expDays =
        typeof body.serialExpiresInDays === 'number' &&
        Number.isInteger(body.serialExpiresInDays) &&
        body.serialExpiresInDays > 0 &&
        body.serialExpiresInDays <= 365
          ? body.serialExpiresInDays
          : 90;
      const serialExpiresAt = new Date(Date.now() + expDays * 86400_000).toISOString();

      const addonList = Array.isArray(reqRow.addon_qbanks_snapshot)
        ? (reqRow.addon_qbanks_snapshot as Array<{ slug?: string }>)
            .map((a) => String(a?.slug || '').trim().toLowerCase())
            .filter(Boolean)
        : [];
      const includedList = Array.isArray(reqRow.included_qbanks_snapshot)
        ? (reqRow.included_qbanks_snapshot as unknown[])
            .map((s) => String(s).trim().toLowerCase())
            .filter(Boolean)
        : [];

      const { data: insertedSerial, error: insErr } = await serviceClient
        .from('subscription_serials')
        .insert({
          serial_prefix: serialPrefix,
          serial_hash: serialHash,
          payment_request_id: requestId,
          verified_payment_ref: String(reqRow.transaction_reference || ''),
          request_type: reqRow.request_type,
          duration_code: reqRow.duration_code || null,
          duration_months: Number(reqRow.duration_months || 0),
          base_package: 'Standard Bundle',
          included_qbanks: includedList,
          addon_qbanks: addonList,
          approved_amount_minor: Number(reqRow.calculated_total_minor || 0),
          currency: String(reqRow.currency || 'PKR'),
          intended_user_id: reqRow.user_id,
          intended_user_email: reqRow.user_email || null,
          is_account_bound: true,
          status: 'issued',
          issued_by: req.user!.id,
          issued_by_email: req.user!.email || null,
          issued_at: nowIso,
          serial_expires_at: serialExpiresAt,
          created_at: nowIso,
        })
        .select(
          'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
        )
        .single();

      if (insErr) {
        res.status(insErr.code === '23505' ? 409 : 400).json({ error: insErr.message });
        return;
      }

      await serviceClient.from('payment_verification_logs').insert({
        payment_request_id: requestId,
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        actor_role: req.actorRole.isOwner ? 'owner' : 'payment_staff',
        action: 'serial_issued',
        previous_status: 'approved',
        new_status: 'approved',
        notes: `Issued single-use serial ${serialPrefix}`,
        metadata: { serialId: insertedSerial.id, serialPrefix },
        created_at: nowIso,
      });

      let emailResult: { sent: boolean; configured: boolean; message: string } | null = null;
      const recipient = typeof reqRow.user_email === 'string' ? reqRow.user_email.trim() : '';
      if (body.sendEmail !== false && recipient && resolveConfiguredEmailProvider().isConfigured()) {
        const durCode = reqRow.duration_code as SubscriptionDurationCode | null;
        const durationLabel =
          durCode && DURATION_LABELS[durCode] ? DURATION_LABELS[durCode] : 'Add-on Unlock';
        const resEmail = await sendTransactionalEmail({
          serviceClient,
          userId: String(reqRow.user_id),
          toEmail: recipient,
          templateKey: 'serial_number_issued',
          dedupKey: `serial_email:${insertedSerial.id}`,
          vars: {
            name: String(reqRow.user_name || recipient.split('@')[0] || 'Student'),
            planName:
              reqRow.request_type === 'addon'
                ? 'QBank Add-on Unlock'
                : 'Standard Bundle (3 QBanks)',
            serialCode: plainSerial,
            durationLabel,
            intendedEmail: recipient,
          },
        });
        emailResult = {
          sent: resEmail.sent,
          configured: resEmail.configured,
          message: resEmail.message,
        };
      }

      res.status(201).json({
        success: true,
        serialCode: plainSerial,
        serial: insertedSerial,
        emailResult,
      });
    }
  );

  app.get(
    '/api/staff/serials',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      let query = serviceClient
        .from('subscription_serials')
        .select(
          'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(200);

      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      const { data, error } = await query;
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ serials: data || [] });
    }
  );

  // Direct / Batch Serial Number Generator for off-app bank transfers (Owner or Staff with issueSerials)
  app.post(
    '/api/staff/serials/generate-batch',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      if (!req.actorRole?.isOwner && !req.actorRole?.permissions.issueSerials) {
        res.status(403).json({ error: 'Your staff role lacks serial issuance permission.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        planTier?: string;
        durationCode?: string;
        quantity?: number;
        intendedUserEmail?: string | null;
        verifiedPaymentRef?: string | null;
        approvedAmountMinor?: number | null;
        currency?: string | null;
        expiresInDays?: number | null;
        includedQbanks?: string[] | null;
      };

      const rawTier = String(body.planTier || '').trim().toLowerCase();
      if (rawTier === 'basic' || rawTier === 'free') {
        res.status(400).json({
          error: 'Basic is a free account and does not require a serial number. Choose Pro or King.',
        });
        return;
      }

      const planTier = resolveSerialPlanLabel(rawTier);
      if (!planTier) {
        res.status(400).json({ error: 'Invalid planTier. Choose "pro" or "king".' });
        return;
      }

      const rawDuration = String(body.durationCode || '').trim().toLowerCase();
      if (!(rawDuration in DURATION_MONTHS)) {
        res.status(400).json({
          error: 'Invalid durationCode. Choose "6m" (6 months), "1y" (1 year), or "2y" (2 years).',
        });
        return;
      }
      const durationCode = rawDuration as SubscriptionDurationCode;
      const durationMonths = DURATION_MONTHS[durationCode];

      const quantity = Number(body.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        res.status(400).json({ error: 'Quantity must be an integer between 1 and 50.' });
        return;
      }

      const rawEmail =
        typeof body.intendedUserEmail === 'string'
          ? body.intendedUserEmail.trim().toLowerCase()
          : '';
      if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        res.status(400).json({ error: 'Enter a valid recipient email address.' });
        return;
      }
      if (rawEmail && quantity > 1) {
        res.status(400).json({
          error: 'Email binding is only supported when generating 1 serial at a time. Leave email blank for multi-serial batches.',
        });
        return;
      }

      const verifiedPaymentRef =
        typeof body.verifiedPaymentRef === 'string' && body.verifiedPaymentRef.trim()
          ? body.verifiedPaymentRef.trim().slice(0, 120)
          : `DIRECT-${planTier.toUpperCase()}-${durationCode.toUpperCase()}`;

      const approvedAmountMinor =
        body.approvedAmountMinor === null || body.approvedAmountMinor === undefined
          ? 0
          : Number(body.approvedAmountMinor);
      if (!Number.isInteger(approvedAmountMinor) || approvedAmountMinor < 0) {
        res.status(400).json({ error: 'approvedAmountMinor must be a non-negative integer.' });
        return;
      }

      const currency = normalizeCurrencyCode(body.currency || 'PKR');

      let serialExpiresAt: string | null = null;
      if (body.expiresInDays === null) {
        serialExpiresAt = null;
      } else if (body.expiresInDays === undefined) {
        serialExpiresAt = new Date(Date.now() + 180 * 86400_000).toISOString();
      } else {
        const expDays = Number(body.expiresInDays);
        if (!Number.isInteger(expDays) || expDays < 1 || expDays > 365) {
          res.status(400).json({
            error: 'expiresInDays must be an integer between 1 and 365, or null for no expiry.',
          });
          return;
        }
        serialExpiresAt = new Date(Date.now() + expDays * 86400_000).toISOString();
      }

      let includedQbanks: string[] = [];
      if (Array.isArray(body.includedQbanks)) {
        includedQbanks = Array.from(
          new Set(
            body.includedQbanks
              .map((s) => String(s).trim().toLowerCase())
              .filter((s) => s && /^[a-z0-9._-]+$/.test(s))
          )
        );
      } else {
        const pricingCfg = await loadManualPricingConfig(serviceClient);
        includedQbanks = pricingCfg.includedQbankSlugs || [];
      }

      const basePackage = SERIAL_PLAN_LABELS[planTier];
      const nowIso = new Date().toISOString();
      const isAccountBound = Boolean(rawEmail);

      const generatedPlainCodes: string[] = [];
      const seenCodes = new Set<string>();
      while (generatedPlainCodes.length < quantity) {
        const candidate = generateCryptographicSerialCode();
        if (!seenCodes.has(candidate)) {
          seenCodes.add(candidate);
          generatedPlainCodes.push(candidate);
        }
      }

      const insertRows = generatedPlainCodes.map((plainCode) => ({
        serial_prefix: maskSerialPrefix(plainCode),
        serial_hash: hashSerialCode(plainCode),
        payment_request_id: null,
        verified_payment_ref: verifiedPaymentRef,
        request_type: 'new' as const,
        duration_code: durationCode,
        duration_months: durationMonths,
        base_package: basePackage,
        included_qbanks: includedQbanks,
        addon_qbanks: [] as string[],
        approved_amount_minor: approvedAmountMinor,
        currency,
        intended_user_id: null,
        intended_user_email: rawEmail || null,
        is_account_bound: isAccountBound,
        status: 'issued' as const,
        issued_by: req.user!.id,
        issued_by_email: req.user!.email || null,
        issued_at: nowIso,
        serial_expires_at: serialExpiresAt,
        created_at: nowIso,
      }));

      const { data: insertedRows, error: insErr } = await serviceClient
        .from('subscription_serials')
        .insert(insertRows)
        .select(
          'id, serial_prefix, verified_payment_ref, duration_code, duration_months, base_package, included_qbanks, approved_amount_minor, currency, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at'
        );

      if (insErr || !Array.isArray(insertedRows) || insertedRows.length !== insertRows.length) {
        res.status(insErr?.code === '23505' ? 409 : 400).json({
          error: insErr?.message || 'Failed to persist generated serial numbers.',
        });
        return;
      }

      const byPrefix = new Map<string, string[]>();
      generatedPlainCodes.forEach((code) => {
        const pfx = maskSerialPrefix(code);
        const list = byPrefix.get(pfx) || [];
        list.push(code);
        byPrefix.set(pfx, list);
      });

      const batch = insertedRows.map((row) => {
        const queue = byPrefix.get(String(row.serial_prefix || '')) || [];
        const serialCode = queue.shift() || '';
        return {
          id: String(row.id),
          serialCode,
          serialPrefix: String(row.serial_prefix),
          planTier,
          basePackage: String(row.base_package || basePackage),
          durationCode,
          durationMonths: Number(row.duration_months || durationMonths),
          durationLabel: DURATION_LABELS[durationCode],
          verifiedPaymentRef: String(row.verified_payment_ref || verifiedPaymentRef),
          includedQbanks: Array.isArray(row.included_qbanks) ? row.included_qbanks : includedQbanks,
          intendedUserEmail: row.intended_user_email || null,
          isAccountBound: Boolean(row.is_account_bound),
          serialExpiresAt: row.serial_expires_at || null,
          issuedAt: String(row.issued_at || nowIso),
        };
      });

      await serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        target_user_id: null,
        target_email: rawEmail || null,
        action: 'direct_serial_batch_issued',
        previous_state: {},
        new_state: {
          count: batch.length,
          plan_tier: planTier,
          base_package: basePackage,
          duration_code: durationCode,
          duration_months: durationMonths,
          is_account_bound: isAccountBound,
          verified_payment_ref: verifiedPaymentRef,
          serial_prefixes: batch.map((item) => item.serialPrefix),
        },
        reason: `Generated ${batch.length} direct ${basePackage} (${DURATION_LABELS[durationCode]}) activation serial(s) for bank transfer`,
        created_at: nowIso,
      });

      res.status(201).json({
        success: true,
        batch,
        summary: {
          count: batch.length,
          planTier,
          basePackage,
          durationCode,
          durationMonths,
          durationLabel: DURATION_LABELS[durationCode],
          isAccountBound,
          intendedUserEmail: rawEmail || null,
          verifiedPaymentRef,
          serialExpiresAt,
        },
      });
    }
  );

  app.post(
    '/api/staff/serials/:id/reissue',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      if (
        !req.actorRole?.isOwner &&
        (!req.actorRole?.permissions.issueSerials || !req.actorRole?.permissions.revokeSerials)
      ) {
        res.status(403).json({
          error: 'Both serial issuance and revocation permissions are required to reissue a serial.',
        });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const serialId = String(req.params.id || '').trim();
      const { data: oldRow, error: fetchErr } = await serviceClient
        .from('subscription_serials')
        .select('*')
        .eq('id', serialId)
        .maybeSingle();

      if (fetchErr || !oldRow) {
        res.status(404).json({ error: 'Serial record not found.' });
        return;
      }
      if (oldRow.status === 'redeemed') {
        res.status(409).json({
          error: 'Redeemed serial numbers cannot be reissued.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const { data: revokedRows } = await serviceClient
        .from('subscription_serials')
        .update({
          status: 'revoked',
          revoked_by: req.user!.id,
          revoked_at: nowIso,
          revoke_reason: 'Revoked for replacement serial reissue',
        })
        .eq('id', serialId)
        .in('status', ['generated', 'issued', 'expired', 'revoked'])
        .select('id');

      if (!Array.isArray(revokedRows) || revokedRows.length === 0) {
        res.status(409).json({ error: 'Serial was redeemed before reissue could complete.' });
        return;
      }

      const plainSerial = generateCryptographicSerialCode();
      const serialHash = hashSerialCode(plainSerial);
      const serialPrefix = maskSerialPrefix(plainSerial);
      const serialExpiresAt = new Date(Date.now() + 90 * 86400_000).toISOString();

      const { data: newRow, error: insErr } = await serviceClient
        .from('subscription_serials')
        .insert({
          serial_prefix: serialPrefix,
          serial_hash: serialHash,
          payment_request_id: oldRow.payment_request_id,
          verified_payment_ref: oldRow.verified_payment_ref,
          request_type: oldRow.request_type,
          duration_code: oldRow.duration_code,
          duration_months: oldRow.duration_months,
          base_package: oldRow.base_package,
          included_qbanks: oldRow.included_qbanks,
          addon_qbanks: oldRow.addon_qbanks,
          approved_amount_minor: oldRow.approved_amount_minor,
          currency: oldRow.currency,
          intended_user_id: oldRow.intended_user_id,
          intended_user_email: oldRow.intended_user_email,
          is_account_bound: oldRow.is_account_bound,
          status: 'issued',
          issued_by: req.user!.id,
          issued_by_email: req.user!.email || null,
          issued_at: nowIso,
          serial_expires_at: serialExpiresAt,
          reissued_from_serial_id: oldRow.id,
          created_at: nowIso,
        })
        .select(
          'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
        )
        .single();

      if (insErr) {
        res.status(400).json({ error: insErr.message });
        return;
      }

      if (oldRow.payment_request_id) {
        await serviceClient.from('payment_verification_logs').insert({
          payment_request_id: oldRow.payment_request_id,
          actor_user_id: req.user!.id,
          actor_email: req.user!.email || null,
          actor_role: req.actorRole.isOwner ? 'owner' : 'payment_staff',
          action: 'serial_reissued',
          notes: `Revoked ${oldRow.serial_prefix} and reissued ${serialPrefix}`,
          metadata: { oldSerialId: oldRow.id, newSerialId: newRow.id },
          created_at: nowIso,
        });
      }

      const recipient =
        typeof oldRow.intended_user_email === 'string'
          ? oldRow.intended_user_email.trim()
          : '';
      const sendEmail = (req.body as { sendEmail?: boolean } | undefined)?.sendEmail !== false;
      if (sendEmail && recipient && resolveConfiguredEmailProvider().isConfigured()) {
        const durCode = oldRow.duration_code as SubscriptionDurationCode | null;
        void sendTransactionalEmail({
          serviceClient,
          userId: oldRow.intended_user_id ? String(oldRow.intended_user_id) : null,
          toEmail: recipient,
          templateKey: 'serial_number_issued',
          dedupKey: `serial_email:${newRow.id}`,
          vars: {
            name: recipient.split('@')[0] || 'Student',
            planName:
              oldRow.request_type === 'addon'
                ? 'QBank Add-on Unlock'
                : 'Standard Bundle (3 QBanks)',
            serialCode: plainSerial,
            durationLabel:
              durCode && DURATION_LABELS[durCode] ? DURATION_LABELS[durCode] : 'Add-on Unlock',
            intendedEmail: recipient,
          },
        }).catch(() => {});
      }

      res.status(201).json({
        success: true,
        serialCode: plainSerial,
        serial: newRow,
      });
    }
  );

  app.post(
    '/api/staff/serials/:id/revoke',
    adminRateLimiter,
    requireSupabaseAuth,
    requireStaffOrOwner,
    async (req: StaffAuthedRequest, res: Response) => {
      if (!req.actorRole?.isOwner && !req.actorRole?.permissions.revokeSerials) {
        res.status(403).json({ error: 'Your staff role lacks serial revocation permission.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const serialId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9-]{6,64}$/.test(serialId)) {
        res.status(400).json({ error: 'Invalid serial ID.' });
        return;
      }
      const { reason, revokeSubscription = true } = (req.body || {}) as {
        reason?: string;
        revokeSubscription?: boolean;
      };

      const { data: oldRow } = await serviceClient
        .from('subscription_serials')
        .select('*')
        .eq('id', serialId)
        .maybeSingle();

      if (!oldRow) {
        res.status(404).json({ error: 'Serial record not found.' });
        return;
      }

      const wasRedeemed = oldRow.status === 'redeemed';
      if (wasRedeemed && !req.actorRole?.isOwner) {
        res.status(403).json({
          error: 'Only the app Owner can revoke an already-redeemed serial and adjust subscription access.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const cleanReason =
        typeof reason === 'string' && reason.trim()
          ? reason.trim().slice(0, 300)
          : wasRedeemed
          ? 'Revoked by owner (refund / terms violation)'
          : 'Revoked by billing staff';

      const { error: updErr } = await serviceClient
        .from('subscription_serials')
        .update({
          status: 'revoked',
          revoked_by: req.user!.id,
          revoked_at: nowIso,
          revoke_reason: cleanReason,
        })
        .eq('id', serialId);

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }

      let subscriptionRevoked = false;
      const redeemedUserId =
        typeof oldRow.redeemed_by === 'string' && oldRow.redeemed_by.trim()
          ? oldRow.redeemed_by.trim()
          : '';
      const redeemedEmail =
        typeof oldRow.redeemed_by_email === 'string' && oldRow.redeemed_by_email.trim()
          ? oldRow.redeemed_by_email.trim()
          : null;

      if (wasRedeemed && revokeSubscription && redeemedUserId) {
        if (redeemedUserId === req.user!.id) {
          res.status(400).json({
            error: 'Serial marked revoked, but owner cannot revoke their own account access.',
          });
          return;
        }

        const { data: existingSub } = await serviceClient
          .from('user_subscriptions')
          .select('*')
          .eq('user_id', redeemedUserId)
          .maybeSingle();

        const revokePayload = {
          user_id: redeemedUserId,
          ...(redeemedEmail ? { email: redeemedEmail } : {}),
          plan_name: 'Basic',
          status: 'suspended',
          allowed_qbanks: [] as string[],
          expires_at: null,
          updated_at: nowIso,
        };
        const extendedRevokePayload = {
          ...revokePayload,
          subscription_source: 'owner_revoked',
          admin_notes: cleanReason.slice(0, 500),
          cancel_at_period_end: false,
          canceled_at: nowIso,
        };

        let { error: subUpdErr } = await serviceClient
          .from('user_subscriptions')
          .upsert(extendedRevokePayload, { onConflict: 'user_id' });
        if (
          subUpdErr &&
          /subscription_source|admin_notes|cancel_at_period_end|canceled_at/i.test(
            subUpdErr.message
          )
        ) {
          const retry = await serviceClient
            .from('user_subscriptions')
            .upsert(revokePayload, { onConflict: 'user_id' });
          subUpdErr = retry.error;
        }

        if (!subUpdErr) {
          subscriptionRevoked = true;
          await serviceClient
            .from('subscription_qbank_entitlements')
            .update({ status: 'revoked', updated_at: nowIso })
            .eq('user_id', redeemedUserId);
        }

        await serviceClient.from('subscription_audit_logs').insert({
          actor_user_id: req.user!.id,
          actor_email: req.user!.email || null,
          target_user_id: redeemedUserId,
          target_email: redeemedEmail,
          action: 'owner_serial_and_subscription_revoked',
          previous_state: existingSub || {},
          new_state: {
            ...extendedRevokePayload,
            serial_id: serialId,
            serial_prefix: oldRow.serial_prefix,
          },
          reason: cleanReason,
          created_at: nowIso,
        });
      } else {
        await serviceClient.from('subscription_audit_logs').insert({
          actor_user_id: req.user!.id,
          actor_email: req.user!.email || null,
          target_user_id: redeemedUserId || oldRow.intended_user_id || null,
          target_email: redeemedEmail || oldRow.intended_user_email || null,
          action: 'serial_revoked',
          previous_state: { status: oldRow.status, serial_prefix: oldRow.serial_prefix },
          new_state: { status: 'revoked', serial_prefix: oldRow.serial_prefix },
          reason: cleanReason,
          created_at: nowIso,
        });
      }

      if (oldRow.payment_request_id) {
        await serviceClient.from('payment_verification_logs').insert({
          payment_request_id: oldRow.payment_request_id,
          actor_user_id: req.user!.id,
          actor_email: req.user!.email || null,
          actor_role: req.actorRole.isOwner ? 'owner' : 'payment_staff',
          action: wasRedeemed ? 'serial_and_subscription_revoked' : 'serial_revoked',
          notes: cleanReason,
          metadata: {
            serialId,
            serialPrefix: oldRow.serial_prefix,
            subscriptionRevoked,
          },
          created_at: nowIso,
        });
      }

      res.json({ success: true, wasRedeemed, subscriptionRevoked });
    }
  );

  // =========================================================================
  // OWNER-ONLY MANUAL PRICING, BANK CONFIG, STAFF ROLES & AUDIT CONSOLE
  // (payment_staff is strictly denied HTTP 403 via requireOwnerAuth)
  // =========================================================================
  app.get(
    '/api/admin/manual-pricing',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const pricingConfig = await loadManualPricingConfig(serviceClient);
      const [addonList, catalogRes, historyRes] = await Promise.all([
        loadQBankAddonPricing(serviceClient, pricingConfig.includedQbankSlugs),
        serviceClient
          .from('qbank_catalog')
          .select('slug, name, step, description, question_count, required_plan, is_published')
          .order('name', { ascending: true }),
        serviceClient
          .from('manual_pricing_history')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

      const addonBySlug = new Map(addonList.map((a) => [a.qbankSlug, a]));
      const includedSet = new Set(pricingConfig.includedQbankSlugs);
      const catalogQbanks = ((catalogRes.data || []) as Array<Record<string, unknown>>).map(
        (cat) => {
          const slug = String(cat.slug || '').trim().toLowerCase();
          const addon = addonBySlug.get(slug);
          return {
            qbankSlug: slug,
            name: String(cat.name || slug),
            step: String(cat.step || 'Step 1'),
            description: String(cat.description || ''),
            questionCount: Number(cat.question_count || 0),
            addonPriceMinor: addon?.addonPriceMinor ?? null,
            isAvailable: addon ? addon.isAvailable : true,
            isAddonEnabled: addon ? addon.isAddonEnabled : false,
            requiredPlan: addon?.requiredPlan || (cat.required_plan as any) || null,
            isActive: addon ? addon.isActive : true,
            isIncludedDefault: includedSet.has(slug),
            updatedAt: addon?.updatedAt || null,
          };
        }
      );

      res.json({
        pricingConfig,
        catalogQbanks,
        history: historyRes.error ? [] : historyRes.data || [],
      });
    }
  );

  app.put(
    '/api/admin/manual-pricing',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        currency?: string;
        minorUnitScale?: 1 | 100;
        price6mMinor?: number | null;
        price1yMinor?: number | null;
        price2yMinor?: number | null;
        duration6mEnabled?: boolean;
        duration1yEnabled?: boolean;
        duration2yEnabled?: boolean;
        includedQbankSlugs?: string[];
        renewalPolicy?: RenewalPolicy;
        changeReason?: string;
      };

      const includedSlugs = Array.from(
        new Set(
          (Array.isArray(body.includedQbankSlugs) ? body.includedQbankSlugs : [])
            .map((s) => String(s).trim().toLowerCase())
            .filter(Boolean)
        )
      );
      if (includedSlugs.length !== 3) {
        res.status(400).json({
          error: 'Select exactly 3 included QBanks for the base subscription package.',
        });
        return;
      }

      const validateMinor = (v: unknown, label: string): number | null | 'ERR' => {
        if (v === null || v === undefined) return null;
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return 'ERR';
        if (v === 0) return null;
        return v;
      };
      const p6 = validateMinor(body.price6mMinor, '6 months');
      const p1 = validateMinor(body.price1yMinor, '1 year');
      const p2 = validateMinor(body.price2yMinor, '2 years');
      if (p6 === 'ERR' || p1 === 'ERR' || p2 === 'ERR') {
        res.status(400).json({
          error: 'Duration prices must be positive integer minor-unit values (or null).',
        });
        return;
      }

      const current = await loadManualPricingConfig(serviceClient);
      const currency = normalizeCurrencyCode(body.currency || current.currency);
      const scale: 1 | 100 = body.minorUnitScale === 1 ? 1 : 100;
      const renewalPolicy: RenewalPolicy =
        body.renewalPolicy === 'start_immediately'
          ? 'start_immediately'
          : 'extend_from_expiry';
      const nextVersion = current.version + 1;
      const nowIso = new Date().toISOString();

      const { error: updErr } = await serviceClient.from('manual_pricing_config').upsert(
        {
          id: 'default',
          currency,
          minor_unit_scale: scale,
          price_6m_minor: p6,
          price_1y_minor: p1,
          price_2y_minor: p2,
          duration_6m_enabled:
            body.duration6mEnabled !== undefined ? Boolean(body.duration6mEnabled) : true,
          duration_1y_enabled:
            body.duration1yEnabled !== undefined ? Boolean(body.duration1yEnabled) : true,
          duration_2y_enabled:
            body.duration2yEnabled !== undefined ? Boolean(body.duration2yEnabled) : true,
          included_qbank_slugs: includedSlugs,
          renewal_policy: renewalPolicy,
          version: nextVersion,
          updated_by: req.user!.id,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }

      const addonsSnapshot = await loadQBankAddonPricing(serviceClient, includedSlugs);
      await serviceClient.from('manual_pricing_history').insert({
        currency,
        price_6m_minor: p6,
        price_1y_minor: p1,
        price_2y_minor: p2,
        included_qbank_slugs: includedSlugs,
        addon_prices_snapshot: addonsSnapshot,
        renewal_policy: renewalPolicy,
        changed_by: req.user!.id,
        changed_by_email: req.user!.email || null,
        change_reason:
          typeof body.changeReason === 'string' && body.changeReason.trim()
            ? body.changeReason.trim().slice(0, 300)
            : 'Updated package duration pricing and included QBanks',
        created_at: nowIso,
      });

      const refreshed = await loadManualPricingConfig(serviceClient);
      res.json({ success: true, pricingConfig: refreshed });
    }
  );

  app.put(
    '/api/admin/addon-pricing/:slug',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidQBankDownloadSlug(slug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        addonPriceMinor?: number | null;
        isAvailable?: boolean;
        isAddonEnabled?: boolean;
        requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
        isActive?: boolean;
      };

      if (
        body.addonPriceMinor !== undefined &&
        body.addonPriceMinor !== null &&
        (!Number.isInteger(body.addonPriceMinor) || body.addonPriceMinor < 0)
      ) {
        res.status(400).json({ error: 'addonPriceMinor must be a non-negative integer or null.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const { error: upErr } = await serviceClient.from('qbank_addon_pricing').upsert(
        {
          qbank_slug: slug,
          addon_price_minor: body.addonPriceMinor ?? null,
          is_available: body.isAvailable !== undefined ? Boolean(body.isAvailable) : true,
          is_addon_enabled:
            body.isAddonEnabled !== undefined ? Boolean(body.isAddonEnabled) : false,
          required_plan: body.requiredPlan ?? null,
          is_active: body.isActive !== undefined ? Boolean(body.isActive) : true,
          updated_by: req.user!.id,
          updated_at: nowIso,
        },
        { onConflict: 'qbank_slug' }
      );

      if (upErr) {
        res.status(400).json({ error: upErr.message });
        return;
      }

      const pricingConfig = await loadManualPricingConfig(serviceClient);
      const addonsSnapshot = await loadQBankAddonPricing(
        serviceClient,
        pricingConfig.includedQbankSlugs
      );
      await serviceClient.from('manual_pricing_history').insert({
        currency: pricingConfig.currency,
        price_6m_minor: pricingConfig.price6mMinor,
        price_1y_minor: pricingConfig.price1yMinor,
        price_2y_minor: pricingConfig.price2yMinor,
        included_qbank_slugs: pricingConfig.includedQbankSlugs,
        addon_prices_snapshot: addonsSnapshot,
        renewal_policy: pricingConfig.renewalPolicy,
        changed_by: req.user!.id,
        changed_by_email: req.user!.email || null,
        change_reason: `Updated add-on pricing configuration for ${slug}`,
        created_at: nowIso,
      });

      res.json({ success: true, addons: addonsSnapshot });
    }
  );

  app.get(
    '/api/admin/bank-config',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const bankConfig = await loadBankTransferConfig(serviceClient);
      res.json({ bankConfig });
    }
  );

  app.put(
    '/api/admin/bank-config',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        bankName?: string;
        accountTitle?: string;
        accountNumberOrIban?: string;
        branchOrRouting?: string;
        transferInstructions?: string;
        supportedMethods?: string[];
        referenceInstructions?: string;
        supportContact?: string;
        paymentQrImageUrl?: string | null;
        qrBase64?: string;
      };

      const bankName = String(body.bankName || '').trim().slice(0, 120);
      const accountTitle = String(body.accountTitle || '').trim().slice(0, 140);
      const accountNumberOrIban = String(body.accountNumberOrIban || '').trim().slice(0, 80);

      let qrUrl =
        typeof body.paymentQrImageUrl === 'string' && body.paymentQrImageUrl.trim()
          ? body.paymentQrImageUrl.trim()
          : null;

      if (typeof body.qrBase64 === 'string' && body.qrBase64.trim()) {
        const validated = validateUploadedBinaryDocument(body.qrBase64, { allowPdf: false });
        if (!validated.ok) {
          res.status(400).json({ error: validated.error });
          return;
        }
        const storagePath = `bank-qr/payment-qr-${Date.now()}.${validated.ext}`;
        const { error: upErr } = await serviceClient.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(storagePath, validated.buffer, {
            contentType: validated.mimeType,
            upsert: true,
          });
        if (upErr) {
          res.status(400).json({ error: `QR upload failed: ${upErr.message}` });
          return;
        }
        const { data: pubData } = serviceClient.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(storagePath);
        qrUrl = pubData.publicUrl;
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await serviceClient.from('bank_transfer_config').upsert(
        {
          id: 'default',
          bank_name: bankName,
          account_title: accountTitle,
          account_number_or_iban: accountNumberOrIban,
          branch_or_routing: String(body.branchOrRouting || '').trim().slice(0, 120),
          transfer_instructions: String(body.transferInstructions || '').trim().slice(0, 1500),
          supported_methods: Array.isArray(body.supportedMethods)
            ? body.supportedMethods.map((m) => String(m).trim()).filter(Boolean)
            : ['Bank Transfer / IBFT', 'RAAST'],
          reference_instructions: String(body.referenceInstructions || '').trim().slice(0, 400),
          support_contact: String(body.supportContact || '').trim().slice(0, 180),
          payment_qr_image_url: qrUrl,
          updated_by: req.user!.id,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }
      const bankConfig = await loadBankTransferConfig(serviceClient);
      res.json({ success: true, bankConfig });
    }
  );

  app.get(
    '/api/admin/pwa-assetlinks',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const effective = await loadEffectiveAssetLinks();
      res.json({
        configured: effective.statements.length > 0,
        source: effective.source,
        packageName: effective.packageName,
        sha256Fingerprints: effective.fingerprints,
        updatedAt: effective.updatedAt,
        statements: effective.statements,
      });
    }
  );

  app.put(
    '/api/admin/pwa-assetlinks',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const body = (req.body || {}) as {
        assetlinksJson?: string;
        packageName?: string;
        sha256Fingerprints?: string | string[];
      };

      let resolvedPkg = '';
      let resolvedFps: string[] = [];

      if (typeof body.assetlinksJson === 'string' && body.assetlinksJson.trim()) {
        let parsedRaw: unknown;
        try {
          parsedRaw = JSON.parse(body.assetlinksJson.trim());
        } catch {
          res.status(400).json({
            error:
              'Invalid JSON pasted for assetlinks.json. Paste the complete JSON array from PWABuilder or fill package name & SHA-256 directly.',
          });
          return;
        }
        const extracted = parseAssetLinksStatementArray(parsedRaw);
        if (!extracted) {
          res.status(400).json({
            error:
              'Could not find a valid target.package_name and 64-hex SHA-256 fingerprint in assetlinks.json.',
          });
          return;
        }
        resolvedPkg = extracted.packageName;
        resolvedFps = extracted.fingerprints;
      } else {
        resolvedPkg = String(body.packageName || '').trim();
        if (!ANDROID_PACKAGE_RE.test(resolvedPkg)) {
          res.status(400).json({
            error:
              'Invalid Android package name (expected e.g. com.coursology.usmleqbank).',
          });
          return;
        }
        const rawList = Array.isArray(body.sha256Fingerprints)
          ? body.sha256Fingerprints
          : String(body.sha256Fingerprints || '')
              .split(/[\n,;]+/)
              .map((s) => s.trim())
              .filter(Boolean);
        for (const item of rawList) {
          const normalized = normalizeSha256Fingerprint(item);
          if (!normalized) {
            res.status(400).json({
              error: `Invalid SHA-256 fingerprint "${item}". Must be 32 hex bytes (64 hex chars).`,
            });
            return;
          }
          resolvedFps.push(normalized);
        }
        resolvedFps = Array.from(new Set(resolvedFps));
        if (resolvedFps.length === 0) {
          res.status(400).json({
            error: 'Provide at least one valid SHA-256 certificate fingerprint.',
          });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const statements = [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: resolvedPkg,
            sha256_cert_fingerprints: resolvedFps,
          },
        },
      ];

      let persistedToDb = false;
      const serviceClient = createServiceSupabaseClient();
      if (serviceClient) {
        try {
          const { error: dbErr } = await serviceClient
            .from('pwa_android_assetlinks')
            .upsert(
              {
                id: 'default',
                package_name: resolvedPkg,
                sha256_cert_fingerprints: resolvedFps,
                updated_by: req.user!.id,
                updated_at: nowIso,
              },
              { onConflict: 'id' }
            );
          if (!dbErr) persistedToDb = true;
        } catch {
          // Optional table may not be migrated yet; write to local fallback + warm cache
        }
      }

      // Best-effort sync to static fallback paths for immediate single-instance persistence
      const serialized = JSON.stringify(statements, null, 2) + '\n';
      const diskPaths = [
        path.resolve(__dirname, 'public/.well-known/assetlinks.json'),
        path.resolve(__dirname, 'dist/.well-known/assetlinks.json'),
      ];
      for (const filePath of diskPaths) {
        try {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, serialized, 'utf8');
        } catch {
          // Ignore read-only dist directory in containers where only public/ is writable
        }
      }

      assetLinksCache = {
        expiresAt: Date.now() + 30_000,
        packageName: resolvedPkg,
        fingerprints: resolvedFps,
        source: persistedToDb ? 'database' : 'file',
        updatedAt: nowIso,
      };

      res.json({
        success: true,
        configured: true,
        persistedToDb,
        source: persistedToDb ? 'database' : 'file',
        packageName: resolvedPkg,
        sha256Fingerprints: resolvedFps,
        updatedAt: nowIso,
        statements,
      });
    }
  );

  app.get(
    '/api/admin/staff',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const [staffRes, activityRes] = await Promise.all([
        serviceClient
          .from('staff_roles')
          .select('*')
          .order('created_at', { ascending: false }),
        serviceClient
          .from('payment_verification_logs')
          .select('*')
          .in('actor_role', ['payment_staff', 'owner'])
          .order('created_at', { ascending: false })
          .limit(80),
      ]);

      if (staffRes.error) {
        res.status(500).json({ error: staffRes.error.message });
        return;
      }
      res.json({
        staff: (staffRes.data || []).map((row) => ({
          ...row,
          permissions: normalizeStaffPermissions(row.permissions),
        })),
        activityLogs: activityRes.error ? [] : activityRes.data || [],
      });
    }
  );

  app.post(
    '/api/admin/staff',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        email?: string;
        createPassword?: string;
        fullName?: string;
        notes?: string;
        permissions?: Record<string, boolean>;
      };

      const cleanEmail = String(body.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'Valid staff email address is required.' });
        return;
      }

      let targetUser: User | null = null;
      if (serviceClient.auth?.admin?.listUsers) {
        const { data: listed } = await serviceClient.auth.admin.listUsers({
          page: 1,
          perPage: 500,
        });
        targetUser =
          (listed?.users || []).find(
            (u) => String(u.email || '').trim().toLowerCase() === cleanEmail
          ) || null;
      }

      if (!targetUser) {
        if (!body.createPassword || body.createPassword.length < 8) {
          res.status(404).json({
            error:
              'No existing user account found with that email. Provide an initial temporary password (>= 8 characters) to create a new staff account.',
          });
          return;
        }
        const { data: created, error: createErr } = await serviceClient.auth.admin.createUser({
          email: cleanEmail,
          password: body.createPassword,
          email_confirm: true,
          user_metadata: {
            full_name: body.fullName?.trim() || cleanEmail.split('@')[0],
          },
        });
        if (createErr || !created?.user) {
          res.status(400).json({ error: createErr?.message || 'Unable to create staff account.' });
          return;
        }
        targetUser = created.user;
      }

      if (isVerifiedOwner(targetUser)) {
        res.status(400).json({
          error: 'Account is already an application Owner; owner access is configured separately.',
        });
        return;
      }

      const perms = normalizeStaffPermissions(body.permissions);
      const nowIso = new Date().toISOString();
      const { data: saved, error: upsertErr } = await serviceClient
        .from('staff_roles')
        .upsert(
          {
            user_id: targetUser.id,
            email: cleanEmail,
            role: 'payment_staff',
            is_active: true,
            permissions: {
              review_payments: perms.reviewPayments,
              issue_serials: perms.issueSerials,
              assign_serials: perms.assignSerials,
              revoke_serials: perms.revokeSerials,
            },
            notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : null,
            created_by: req.user!.id,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        )
        .select('*')
        .single();

      if (upsertErr) {
        res.status(400).json({ error: upsertErr.message });
        return;
      }

      res.status(201).json({
        success: true,
        staff: {
          ...saved,
          permissions: normalizeStaffPermissions(saved.permissions),
        },
      });
    }
  );

  app.patch(
    '/api/admin/staff/:id',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const staffRoleId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        isActive?: boolean;
        notes?: string;
        permissions?: Record<string, boolean>;
      };

      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (typeof body.isActive === 'boolean') {
        patch.is_active = body.isActive;
      }
      if (typeof body.notes === 'string') {
        patch.notes = body.notes.trim().slice(0, 300);
      }
      if (body.permissions) {
        const p = normalizeStaffPermissions(body.permissions);
        patch.permissions = {
          review_payments: p.reviewPayments,
          issue_serials: p.issueSerials,
          assign_serials: p.assignSerials,
          revoke_serials: p.revokeSerials,
        };
      }

      const { data: updated, error } = await serviceClient
        .from('staff_roles')
        .update(patch)
        .eq('id', staffRoleId)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({
        success: true,
        staff: {
          ...updated,
          permissions: normalizeStaffPermissions(updated.permissions),
        },
      });
    }
  );

  app.delete(
    '/api/admin/staff/:id',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const staffRoleId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { error } = await serviceClient.from('staff_roles').delete().eq('id', staffRoleId);
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ success: true });
    }
  );

  app.get(
    '/api/admin/serials/history',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const [serialRes, renewalRes] = await Promise.all([
        serviceClient
          .from('subscription_serials')
          .select(
            'id, serial_prefix, payment_request_id, verified_payment_ref, request_type, duration_code, duration_months, base_package, included_qbanks, addon_qbanks, approved_amount_minor, currency, intended_user_id, intended_user_email, is_account_bound, status, issued_by_email, issued_at, serial_expires_at, redeemed_by_email, redeemed_at, revoked_at, revoke_reason, created_at'
          )
          .order('created_at', { ascending: false })
          .limit(250),
        serviceClient
          .from('subscription_renewal_history')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      res.json({
        serials: serialRes.error ? [] : serialRes.data || [],
        renewals: renewalRes.error ? [] : renewalRes.data || [],
      });
    }
  );

  app.get(
    '/api/admin/manual-payments/export',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data, error } = await serviceClient
        .from('manual_payment_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      const csv = serializeManualPaymentsCsv((data || []) as Array<Record<string, unknown>>);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="coursology-manual-payments-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    }
  );

  // =========================================================================
  // OWNER SUBSCRIPTION MANAGEMENT & AUDIT LOGS
  // =========================================================================
  app.get(
    '/api/admin/subscriptions',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const query = String(req.query.q || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim().toLowerCase();

      try {
        const authUsersMap = new Map<
          string,
          { email: string; name: string; createdAt: string; emailConfirmed: boolean }
        >();

        if (serviceClient.auth?.admin?.listUsers) {
          try {
            const { data: listed } = await serviceClient.auth.admin.listUsers({
              page: 1,
              perPage: 200,
            });
            for (const u of listed?.users || []) {
              authUsersMap.set(u.id, {
                email: u.email || '',
                name:
                  (u.user_metadata?.full_name as string | undefined) ||
                  u.email?.split('@')[0] ||
                  '',
                createdAt: u.created_at || '',
                emailConfirmed: Boolean(u.email_confirmed_at || u.confirmed_at),
              });
            }
          } catch {
            // fallback cleanly to user_subscriptions table
          }
        }

        const { data: subRows, error: subErr } = await serviceClient
          .from('user_subscriptions')
          .select('*')
          .order('updated_at', { ascending: false });

        if (subErr) {
          res.status(500).json({ error: subErr.message });
          return;
        }

        const mergedByUserId = new Map<string, Record<string, unknown>>();
        for (const row of (subRows || []) as Array<Record<string, unknown>>) {
          const uid = String(row.user_id || '');
          if (!uid) continue;
          const authMeta = authUsersMap.get(uid);
          const normalized = normalizeSubscriptionRecord(row);
          mergedByUserId.set(uid, {
            userId: uid,
            email: String(row.email || authMeta?.email || ''),
            fullName: authMeta?.name || String(row.email || '').split('@')[0] || 'Student',
            planName: normalized.planName,
            planTier: normalized.planTier,
            status: normalized.status,
            rawStatus: String(row.status || ''),
            isActive: normalized.isActive,
            startsAt: normalized.startsAt,
            expiresAt: normalized.expiresAt,
            allowedQbanks: normalized.allowedQbanks,
            subscriptionSource: normalized.subscriptionSource,
            adminNotes: typeof row.admin_notes === 'string' ? row.admin_notes : '',
            updatedAt: normalized.updatedAt || String(row.updated_at || ''),
            denyReason: normalized.denyReason || null,
          });
        }

        for (const [uid, authMeta] of authUsersMap.entries()) {
          if (!mergedByUserId.has(uid)) {
            mergedByUserId.set(uid, {
              userId: uid,
              email: authMeta.email,
              fullName: authMeta.name || 'Student',
              planName: 'Free',
              planTier: 'free',
              status: 'free',
              rawStatus: 'active',
              isActive: false,
              startsAt: null,
              expiresAt: null,
              allowedQbanks: [],
              subscriptionSource: 'missing_row',
              adminNotes: '',
              updatedAt: authMeta.createdAt,
              denyReason: 'subscription_missing',
            });
          }
        }

        let results = Array.from(mergedByUserId.values());
        if (query) {
          results = results.filter(
            (item) =>
              String(item.email || '').toLowerCase().includes(query) ||
              String(item.userId || '').toLowerCase().includes(query) ||
              String(item.fullName || '').toLowerCase().includes(query)
          );
        }
        if (statusFilter && statusFilter !== 'all') {
          results = results.filter(
            (item) => String(item.status || '').toLowerCase() === statusFilter
          );
        }

        res.json({ users: results });
      } catch (err) {
        console.error('Failed to list subscriptions:', err instanceof Error ? err.message : 'error');
        res.status(500).json({ error: 'Failed to load user subscriptions.' });
      }
    }
  );

  app.get(
    '/api/admin/subscriptions/:userId/history',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      if (!/^[a-zA-Z0-9-]{6,64}$/.test(targetUserId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        const [auditRes, txRes] = await Promise.all([
          serviceClient
            .from('subscription_audit_logs')
            .select('*')
            .eq('target_user_id', targetUserId)
            .order('created_at', { ascending: false })
            .limit(100),
          serviceClient
            .from('payment_transactions')
            .select('*')
            .eq('user_id', targetUserId)
            .order('created_at', { ascending: false })
            .limit(50),
        ]);

        res.json({
          auditLogs: auditRes.error ? [] : auditRes.data || [],
          transactions: txRes.error ? [] : txRes.data || [],
          warnings: [
            ...(auditRes.error ? [auditRes.error.message] : []),
            ...(txRes.error ? [txRes.error.message] : []),
          ],
        });
      } catch {
        res.status(500).json({ error: 'Failed to load subscription audit history.' });
      }
    }
  );

  app.patch(
    '/api/admin/subscriptions/:userId',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      if (!/^[a-zA-Z0-9-]{6,64}$/.test(targetUserId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = req.body as {
        planName?: string;
        status?: string;
        startsAt?: string | null;
        expiresAt?: string | null;
        allowedQbanks?: string[];
        grantQbanks?: string[];
        revokeQbanks?: string[];
        action?: string;
        reason?: string;
      };

      const { data: existingRow, error: fetchErr } = await serviceClient
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', targetUserId)
        .maybeSingle();

      if (fetchErr) {
        res.status(500).json({ error: fetchErr.message });
        return;
      }

      let targetEmail: string | null =
        existingRow && typeof existingRow.email === 'string' ? existingRow.email : null;
      if (!targetEmail && serviceClient.auth?.admin?.getUserById) {
        try {
          const { data: userLookup } = await serviceClient.auth.admin.getUserById(targetUserId);
          targetEmail = userLookup?.user?.email || null;
        } catch {
          // ignore
        }
      }

      const prevState = existingRow ? { ...existingRow } : {};
      const resolvedPlanName =
        typeof body.planName === 'string' && body.planName.trim()
          ? body.planName.trim()
          : String(existingRow?.plan_name || 'Free');
      const planTier = normalizePlanTier(resolvedPlanName);
      if (planTier === 'invalid') {
        res.status(400).json({ error: 'Invalid planName. Choose Free, Basic, Pro, or Premium.' });
        return;
      }

      const allowedStatuses = new Set([
        'active',
        'trial',
        'expired',
        'canceled',
        'suspended',
        'pending',
      ]);
      const requestedStatus =
        typeof body.status === 'string' && body.status.trim()
          ? body.status.trim().toLowerCase()
          : body.action === 'suspend'
          ? 'suspended'
          : body.action === 'cancel'
          ? 'canceled'
          : body.action === 'reactivate'
          ? 'active'
          : String(existingRow?.status || 'active').toLowerCase();

      if (!allowedStatuses.has(requestedStatus)) {
        res.status(400).json({
          error:
            'Invalid status. Allowed: active, trial, expired, canceled, suspended, pending.',
        });
        return;
      }

      let nextStartsAt: string | null =
        existingRow && typeof existingRow.starts_at === 'string'
          ? existingRow.starts_at
          : new Date().toISOString();
      if (body.startsAt !== undefined) {
        if (body.startsAt === null || body.startsAt === '') {
          nextStartsAt = null;
        } else {
          const ms = Date.parse(body.startsAt);
          if (!Number.isFinite(ms)) {
            res.status(400).json({ error: 'Invalid startsAt timestamp.' });
            return;
          }
          nextStartsAt = new Date(ms).toISOString();
        }
      }

      let nextExpiresAt: string | null =
        existingRow && typeof existingRow.expires_at === 'string'
          ? existingRow.expires_at
          : null;
      if (body.expiresAt !== undefined) {
        if (body.expiresAt === null || body.expiresAt === '') {
          nextExpiresAt = null;
        } else {
          const ms = Date.parse(body.expiresAt);
          if (!Number.isFinite(ms)) {
            res.status(400).json({ error: 'Invalid expiresAt timestamp.' });
            return;
          }
          nextExpiresAt = new Date(ms).toISOString();
        }
      }

      if (planTier === 'free') {
        nextExpiresAt = null;
      } else if (
        (requestedStatus === 'active' || requestedStatus === 'trial') &&
        !nextExpiresAt
      ) {
        res.status(400).json({
          error:
            'Paid plans (Basic, Pro, Premium) require an explicit expiration date (expiresAt) to be active.',
        });
        return;
      }

      const currentAllowed = Array.isArray(existingRow?.allowed_qbanks)
        ? (existingRow.allowed_qbanks as string[]).map((s) => String(s).trim().toLowerCase())
        : [];
      const allowedSet = new Set(
        Array.isArray(body.allowedQbanks)
          ? body.allowedQbanks.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
          : currentAllowed
      );
      if (Array.isArray(body.grantQbanks)) {
        for (const s of body.grantQbanks) {
          const clean = String(s).trim().toLowerCase();
          if (clean) allowedSet.add(clean);
        }
      }
      if (Array.isArray(body.revokeQbanks)) {
        for (const s of body.revokeQbanks) {
          allowedSet.delete(String(s).trim().toLowerCase());
        }
      }
      for (const s of allowedSet) {
        if (!isValidQBankDownloadSlug(s)) {
          res.status(400).json({ error: `Invalid QBank slug in allowedQbanks: "${s}".` });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const baseUpdatePayload = {
        user_id: targetUserId,
        ...(targetEmail ? { email: targetEmail } : {}),
        plan_name: resolvedPlanName,
        status: requestedStatus,
        allowed_qbanks: Array.from(allowedSet),
        expires_at: nextExpiresAt,
        updated_at: nowIso,
      };
      const extendedUpdatePayload = {
        ...baseUpdatePayload,
        starts_at: nextStartsAt,
        subscription_source: 'manual_owner',
        ...(typeof body.reason === 'string' && body.reason.trim()
          ? { admin_notes: body.reason.trim().slice(0, 500) }
          : {}),
      };

      let { error: upsertErr } = await serviceClient
        .from('user_subscriptions')
        .upsert(extendedUpdatePayload, { onConflict: 'user_id' });

      if (
        upsertErr &&
        /starts_at|subscription_source|admin_notes/i.test(upsertErr.message)
      ) {
        const retry = await serviceClient
          .from('user_subscriptions')
          .upsert(baseUpdatePayload, { onConflict: 'user_id' });
        upsertErr = retry.error;
      }

      if (upsertErr) {
        res.status(400).json({ error: upsertErr.message });
        return;
      }

      const auditAction =
        typeof body.action === 'string' && body.action.trim()
          ? body.action.trim()
          : 'update';
      const auditPayload = {
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        target_user_id: targetUserId,
        target_email: targetEmail,
        action: auditAction,
        previous_state: prevState,
        new_state: extendedUpdatePayload,
        reason: typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : null,
        created_at: nowIso,
      };

      const { error: auditErr } = await serviceClient
        .from('subscription_audit_logs')
        .insert(auditPayload);

      const normalized = normalizeSubscriptionRecord(extendedUpdatePayload);
      res.json({
        success: true,
        subscription: normalized,
        auditLogged: !auditErr,
        ...(auditErr ? { warning: `Audit log warning: ${auditErr.message}` } : {}),
      });
    }
  );

  // Owner-only instant subscription revocation (downgrades user to Basic, clears QBank access, and optionally revokes redeemed serials)
  app.post(
    '/api/admin/subscriptions/:userId/revoke',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      if (!/^[a-zA-Z0-9-]{6,64}$/.test(targetUserId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (targetUserId === req.user!.id) {
        res.status(400).json({ error: 'You cannot revoke your own owner account.' });
        return;
      }

      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { reason, revokeSerials = true } = (req.body || {}) as {
        reason?: string;
        revokeSerials?: boolean;
      };
      const cleanReason =
        typeof reason === 'string' && reason.trim()
          ? reason.trim().slice(0, 500)
          : 'Revoked by owner (refund / terms violation)';
      const nowIso = new Date().toISOString();

      const { data: existingRow, error: fetchErr } = await serviceClient
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', targetUserId)
        .maybeSingle();
      if (fetchErr) {
        res.status(500).json({ error: fetchErr.message });
        return;
      }

      let targetEmail: string | null =
        existingRow && typeof existingRow.email === 'string' ? existingRow.email : null;
      if (!targetEmail && serviceClient.auth?.admin?.getUserById) {
        try {
          const { data: userLookup } = await serviceClient.auth.admin.getUserById(targetUserId);
          targetEmail = userLookup?.user?.email || null;
        } catch {
          // ignore
        }
      }

      const basePayload = {
        user_id: targetUserId,
        ...(targetEmail ? { email: targetEmail } : {}),
        plan_name: 'Basic',
        status: 'suspended',
        allowed_qbanks: [] as string[],
        expires_at: null,
        updated_at: nowIso,
      };
      const extendedPayload = {
        ...basePayload,
        subscription_source: 'owner_revoked',
        admin_notes: cleanReason,
        cancel_at_period_end: false,
        canceled_at: nowIso,
      };

      let { error: upsertErr } = await serviceClient
        .from('user_subscriptions')
        .upsert(extendedPayload, { onConflict: 'user_id' });
      if (
        upsertErr &&
        /subscription_source|admin_notes|cancel_at_period_end|canceled_at/i.test(
          upsertErr.message
        )
      ) {
        const retry = await serviceClient
          .from('user_subscriptions')
          .upsert(basePayload, { onConflict: 'user_id' });
        upsertErr = retry.error;
      }
      if (upsertErr) {
        res.status(400).json({ error: upsertErr.message });
        return;
      }

      // Immediately revoke per-QBank entitlements
      await serviceClient
        .from('subscription_qbank_entitlements')
        .update({ status: 'revoked', updated_at: nowIso })
        .eq('user_id', targetUserId);

      // Optionally mark any redeemed serials for this user as revoked
      let revokedSerialCount = 0;
      if (revokeSerials) {
        const { data: updatedSerials } = await serviceClient
          .from('subscription_serials')
          .update({
            status: 'revoked',
            revoked_by: req.user!.id,
            revoked_at: nowIso,
            revoke_reason: cleanReason.slice(0, 300),
          })
          .eq('redeemed_by', targetUserId)
          .eq('status', 'redeemed')
          .select('id');
        revokedSerialCount = Array.isArray(updatedSerials) ? updatedSerials.length : 0;
      }

      await serviceClient.from('subscription_audit_logs').insert({
        actor_user_id: req.user!.id,
        actor_email: req.user!.email || null,
        target_user_id: targetUserId,
        target_email: targetEmail,
        action: 'owner_subscription_revoked',
        previous_state: existingRow || {},
        new_state: { ...extendedPayload, revoked_serial_count: revokedSerialCount },
        reason: cleanReason,
        created_at: nowIso,
      });

      res.json({
        success: true,
        revokedSerialCount,
        subscription: normalizeSubscriptionRecord(extendedPayload),
      });
    }
  );

  // =========================================================================
  // OWNER BILLING, PRICING CONFIG, EMAIL CONSOLE & OPERATIONS TELEMETRY
  // =========================================================================
  app.patch(
    '/api/admin/pricing/:tier',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const tier = String(req.params.tier || '').trim().toLowerCase();
      if (!['free', 'basic', 'pro', 'premium'].includes(tier)) {
        res.status(400).json({ error: 'Invalid pricing tier.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = (req.body || {}) as {
        planName?: string;
        tagline?: string;
        priceCents?: number | null;
        promotionalPriceCents?: number | null;
        currency?: string;
        billingInterval?: BillingInterval;
        durationDays?: number;
        trialDays?: number;
        includedQbanks?: string[];
        features?: string[];
        isActive?: boolean;
      };

      if (body.priceCents !== undefined && body.priceCents !== null) {
        if (!Number.isInteger(body.priceCents) || body.priceCents < 0) {
          res.status(400).json({ error: 'priceCents must be a non-negative integer or null.' });
          return;
        }
        if (tier !== 'free' && body.priceCents === 0 && body.isActive) {
          res.status(400).json({ error: 'Active paid tiers must have priceCents > 0.' });
          return;
        }
      }

      if (
        body.promotionalPriceCents !== undefined &&
        body.promotionalPriceCents !== null &&
        (!Number.isInteger(body.promotionalPriceCents) || body.promotionalPriceCents < 0)
      ) {
        res.status(400).json({
          error: 'promotionalPriceCents must be a non-negative integer or null.',
        });
        return;
      }

      const allowedIntervals = new Set<BillingInterval>([
        'free',
        'monthly',
        'quarterly',
        'annual',
        'one_time',
      ]);
      if (
        body.billingInterval !== undefined &&
        !allowedIntervals.has(body.billingInterval)
      ) {
        res.status(400).json({ error: 'Invalid billingInterval.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = {
        tier,
        updated_at: nowIso,
        updated_by: req.user!.id,
      };
      if (typeof body.planName === 'string' && body.planName.trim()) {
        patch.plan_name = body.planName.trim().slice(0, 60);
      }
      if (typeof body.tagline === 'string') {
        patch.tagline = body.tagline.trim().slice(0, 220);
      }
      if (body.priceCents !== undefined) {
        patch.price_cents = tier === 'free' ? 0 : body.priceCents;
      }
      if (body.promotionalPriceCents !== undefined) {
        patch.promotional_price_cents = tier === 'free' ? null : body.promotionalPriceCents;
      }
      if (typeof body.currency === 'string' && /^[A-Za-z]{3}$/.test(body.currency.trim())) {
        patch.currency = body.currency.trim().toUpperCase();
      }
      if (body.billingInterval !== undefined) {
        patch.billing_interval = tier === 'free' ? 'free' : body.billingInterval;
      }
      if (typeof body.durationDays === 'number' && Number.isInteger(body.durationDays) && body.durationDays >= 0) {
        patch.duration_days = tier === 'free' ? 0 : body.durationDays;
      }
      if (typeof body.trialDays === 'number' && Number.isInteger(body.trialDays) && body.trialDays >= 0) {
        patch.trial_days = tier === 'free' ? 0 : body.trialDays;
      }
      if (Array.isArray(body.includedQbanks)) {
        const cleanSlugs = body.includedQbanks
          .map((s) => String(s).trim().toLowerCase())
          .filter(Boolean);
        // Protect step1-cardiology core paid capability rule
        if (tier !== 'free' && !cleanSlugs.includes('step1-cardiology')) {
          cleanSlugs.push('step1-cardiology');
        }
        patch.included_qbanks = cleanSlugs;
      }
      if (Array.isArray(body.features)) {
        patch.features = body.features.map((f) => String(f).trim()).filter(Boolean).slice(0, 12);
      }
      if (typeof body.isActive === 'boolean') {
        patch.is_active = tier === 'free' ? true : body.isActive;
      }

      const { error: upsertErr } = await serviceClient
        .from('pricing_plans')
        .upsert(patch, { onConflict: 'tier' });

      if (upsertErr) {
        res.status(400).json({ error: upsertErr.message });
        return;
      }

      const updatedPlans = await loadPricingCatalog(serviceClient);
      res.json({ success: true, plans: updatedPlans });
    }
  );

  app.get(
    '/api/admin/billing/overview',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      try {
        const overview = await computeBillingOverview(serviceClient);
        const provider = resolveConfiguredPaymentProvider();
        res.json({
          billingMode: resolveBillingMode(),
          providerConfigured: provider.isConfigured(),
          providerName: provider.isConfigured() ? provider.name : null,
          emailConfig: getPublicEmailConfigStatus(),
          overview,
        });
      } catch {
        res.status(500).json({ error: 'Unable to compute billing overview.' });
      }
    }
  );

  app.get(
    '/api/admin/billing/transactions',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      const q = String(req.query.q || '').trim().toLowerCase();
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();

      let query = serviceClient
        .from('payment_transactions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300);

      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      if (from && Number.isFinite(Date.parse(from))) {
        query = query.gte('created_at', new Date(from).toISOString());
      }
      if (to && Number.isFinite(Date.parse(to))) {
        query = query.lte('created_at', new Date(to).toISOString());
      }

      const { data, error } = await query;
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      let rows = (data || []) as Array<Record<string, unknown>>;
      if (q) {
        rows = rows.filter(
          (r) =>
            String(r.id || '').toLowerCase().includes(q) ||
            String(r.user_id || '').toLowerCase().includes(q) ||
            String(r.plan_name || '').toLowerCase().includes(q) ||
            String(r.provider_session_id || '').toLowerCase().includes(q) ||
            String(r.provider_payment_id || '').toLowerCase().includes(q)
        );
      }
      res.json({ transactions: rows });
    }
  );

  app.post(
    '/api/admin/billing/transactions/:id/reconcile',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const txId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: tx, error } = await serviceClient
        .from('payment_transactions')
        .select('*')
        .eq('id', txId)
        .maybeSingle();

      if (error || !tx) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
      }

      const provider = resolveConfiguredPaymentProvider();
      const sessionOrPayId = String(
        tx.provider_payment_id || tx.provider_session_id || tx.id
      );
      if (!provider.isConfigured()) {
        // Stale pending checkout older than 24h can safely be canceled without granting access
        const ageMs = Date.now() - Date.parse(String(tx.created_at || ''));
        if (tx.status === 'pending' && Number.isFinite(ageMs) && ageMs > 24 * 60 * 60 * 1000) {
          await serviceClient
            .from('payment_transactions')
            .update({
              status: 'canceled',
              failure_reason: 'Expired stale pending checkout reconciled by owner',
              reconciled_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('id', txId);
          res.json({
            reconciled: true,
            status: 'canceled',
            message: 'Marked expired stale pending checkout as canceled without activating access.',
          });
          return;
        }
        res.status(503).json({
          error:
            'No live payment provider configured to query remote payment status.',
        });
        return;
      }

      const statusRes = await provider.getTransactionStatus(sessionOrPayId);
      await serviceClient
        .from('payment_transactions')
        .update({
          reconciled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', txId);

      res.json({
        reconciled: true,
        remote: statusRes,
        localStatus: tx.status,
      });
    }
  );

  app.post(
    '/api/admin/billing/transactions/:id/refund',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const txId = String(req.params.id || '').trim();
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { amountCents, reason, manualConfirmed } = (req.body || {}) as {
        amountCents?: number;
        reason?: string;
        manualConfirmed?: boolean;
      };

      const { data: tx, error } = await serviceClient
        .from('payment_transactions')
        .select('*')
        .eq('id', txId)
        .maybeSingle();

      if (error || !tx) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
      }
      if (tx.status !== 'completed' && tx.status !== 'partially_refunded') {
        res.status(400).json({ error: 'Only completed transactions can be refunded.' });
        return;
      }

      const maxRefundable = Number(tx.paid_amount_cents ?? tx.amount_cents ?? 0);
      const refundAmount =
        typeof amountCents === 'number' && Number.isInteger(amountCents) && amountCents > 0
          ? Math.min(amountCents, maxRefundable)
          : maxRefundable;

      const provider = resolveConfiguredPaymentProvider();
      let providerRefundId: string | null = null;
      if (provider.supportsRefunds && provider.isConfigured()) {
        const providerOutcome = await provider.refundPayment({
          transactionId: txId,
          providerPaymentId:
            typeof tx.provider_payment_id === 'string' ? tx.provider_payment_id : null,
          amountCents: refundAmount,
          currency: String(tx.currency || 'USD'),
          reason,
        });
        if (!providerOutcome.refunded) {
          res.status(providerOutcome.statusCode).json({ error: providerOutcome.message });
          return;
        }
        providerRefundId = providerOutcome.providerRefundId || null;
      } else if (!manualConfirmed) {
        res.status(501).json({
          error:
            'Configured provider does not support API refunds yet. Refund in your provider portal first, then submit with manualConfirmed: true to record and revoke access.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const totalRefunded = Number(tx.refunded_amount_cents || 0) + refundAmount;
      const isFull = totalRefunded >= maxRefundable;

      await serviceClient
        .from('payment_transactions')
        .update({
          status: isFull ? 'refunded' : 'partially_refunded',
          refunded_amount_cents: totalRefunded,
          provider_refund_id: providerRefundId || tx.provider_refund_id || 'manual_owner_refund',
          updated_at: nowIso,
        })
        .eq('id', txId);

      if (isFull) {
        const { data: prevSub } = await serviceClient
          .from('user_subscriptions')
          .select('*')
          .eq('user_id', String(tx.user_id))
          .maybeSingle();
        if (prevSub) {
          const nextSub = {
            status: 'canceled',
            auto_renew: false,
            canceled_at: nowIso,
            updated_at: nowIso,
          };
          await serviceClient
            .from('user_subscriptions')
            .update(nextSub)
            .eq('user_id', String(tx.user_id));
          await serviceClient.from('subscription_audit_logs').insert({
            actor_user_id: req.user!.id,
            actor_email: req.user!.email || null,
            target_user_id: String(tx.user_id),
            target_email: typeof prevSub.email === 'string' ? prevSub.email : null,
            action: 'owner_refund_revoke',
            previous_state: prevSub,
            new_state: nextSub,
            reason: reason || `Refund recorded on transaction ${txId}`,
            created_at: nowIso,
          });
        }
      }

      res.json({
        success: true,
        status: isFull ? 'refunded' : 'partially_refunded',
        refundedAmountCents: totalRefunded,
      });
    }
  );

  app.get(
    '/api/admin/billing/webhooks',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      let query = serviceClient
        .from('payment_webhook_events')
        .select('*')
        .order('processed_at', { ascending: false })
        .limit(150);
      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      const { data, error } = await query;
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ events: data || [] });
    }
  );

  app.get(
    '/api/admin/billing/export',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const format = String(req.query.format || 'csv').trim().toLowerCase();
      const { data, error } = await serviceClient
        .from('payment_transactions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      const rows = (data || []) as Array<Record<string, unknown>>;
      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="coursology-billing-export-${new Date().toISOString().slice(0, 10)}.json"`
        );
        res.send(JSON.stringify({ exportedAt: new Date().toISOString(), transactions: rows }, null, 2));
        return;
      }

      const csv = serializeTransactionsCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="coursology-billing-export-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    }
  );

  app.get(
    '/api/admin/email/logs',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      const { data, error } = await serviceClient
        .from('email_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      res.json({
        config: getPublicEmailConfigStatus(),
        logs: error ? [] : data || [],
      });
    }
  );

  app.post(
    '/api/admin/email/test',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      const { toEmail, templateKey } = (req.body || {}) as {
        toEmail?: string;
        templateKey?: string;
      };
      const targetEmail = (toEmail || req.user?.email || '').trim();
      const result = await sendTransactionalEmail({
        serviceClient,
        userId: req.user?.id || null,
        toEmail: targetEmail,
        templateKey: (templateKey as any) || 'welcome',
        dedupKey: `owner_test:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`,
        vars: {
          name: req.user?.email?.split('@')[0] || 'Owner',
          planName: 'Pro',
          amountFormatted: '$0.00',
          expiresAtFormatted: new Date(Date.now() + 7 * 86400_000).toUTCString(),
          stage: '7d',
          transactionId: 'TEST-TX',
          detail: 'Owner test notification email verification.',
        },
      });
      res.status(result.statusCode).json(result);
    }
  );

  app.get(
    '/api/admin/operations',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const snapshot = getOperationalStatusSnapshot();
      const serviceClient = createServiceSupabaseClient();
      let persistedEvents: Array<Record<string, unknown>> = [];
      let dbConnected = false;

      if (serviceClient) {
        try {
          const { error: pingErr } = await serviceClient
            .from('qbank_catalog')
            .select('slug', { count: 'exact', head: true });
          dbConnected = !pingErr;

          const { data: evRows } = await serviceClient
            .from('app_operational_events')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(40);
          persistedEvents = (evRows || []) as Array<Record<string, unknown>>;
        } catch {
          dbConnected = false;
        }
      }

      res.json({
        health: 'ok',
        dbConnected,
        billingMode: resolveBillingMode(),
        paymentProviderConfigured: resolveConfiguredPaymentProvider().isConfigured(),
        emailConfig: getPublicEmailConfigStatus(),
        runtime: snapshot,
        persistedEvents,
      });
    }
  );

  // =========================================================================
  // OWNER TOOLS — UNIFIED METRICS, EXPIRY WATCH, USER USAGE & AUDIT OVERVIEW
  // (Strictly Owner-only via requireOwnerAuth)
  // =========================================================================
  app.get(
    '/api/admin/owner-tools/overview',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const nowMs = Date.now();
      const dayMs = 86400_000;
      const nowIso = new Date(nowMs).toISOString();

      try {
        // 1. Gather core datasets in parallel (fail-soft per optional table)
        const [authListRes, subsRes, serialsRes, qbanksRes, paymentsRes, auditRes] =
          await Promise.all([
            serviceClient.auth?.admin?.listUsers
              ? serviceClient.auth.admin
                  .listUsers({ page: 1, perPage: 1000 })
                  .catch(() => ({ data: { users: [] }, error: null }))
              : Promise.resolve({ data: { users: [] }, error: null }),
            serviceClient
              .from('user_subscriptions')
              .select('*')
              .order('updated_at', { ascending: false }),
            serviceClient
              .from('subscription_serials')
              .select(
                'id, serial_prefix, base_package, duration_code, duration_months, status, intended_user_email, redeemed_by_email, issued_at, redeemed_at, revoked_at, serial_expires_at, created_at'
              )
              .order('created_at', { ascending: false })
              .limit(1000),
            serviceClient
              .from('qbank_catalog')
              .select('slug, name, required_plan, question_count, status'),
            serviceClient
              .from('manual_payment_requests')
              .select('id, status')
              .limit(1000),
            serviceClient
              .from('subscription_audit_logs')
              .select(
                'id, actor_email, target_email, target_user_id, action, reason, created_at'
              )
              .order('created_at', { ascending: false })
              .limit(40),
          ]);

        const authUsers = ((authListRes as { data?: { users?: Array<Record<string, unknown>> } })
          ?.data?.users || []) as Array<{
          id: string;
          email?: string;
          created_at?: string;
          last_sign_in_at?: string | null;
          email_confirmed_at?: string | null;
          confirmed_at?: string | null;
          user_metadata?: Record<string, unknown>;
        }>;

        const authMap = new Map<
          string,
          {
            email: string;
            fullName: string;
            createdAt: string | null;
            lastSignInAt: string | null;
            emailConfirmed: boolean;
          }
        >();

        let verifiedEmails = 0;
        let newSignups7d = 0;
        let newSignups30d = 0;
        let activeUsers24h = 0;
        let activeUsers7d = 0;
        let activeUsers30d = 0;

        for (const u of authUsers) {
          const email = u.email || '';
          const fullName =
            (typeof u.user_metadata?.full_name === 'string' && u.user_metadata.full_name.trim()) ||
            email.split('@')[0] ||
            'Student';
          const createdAt = typeof u.created_at === 'string' ? u.created_at : null;
          const lastSignInAt =
            typeof u.last_sign_in_at === 'string' ? u.last_sign_in_at : null;
          const emailConfirmed = Boolean(u.email_confirmed_at || u.confirmed_at);
          if (emailConfirmed) verifiedEmails += 1;

          if (createdAt) {
            const cMs = Date.parse(createdAt);
            if (Number.isFinite(cMs)) {
              if (nowMs - cMs <= 7 * dayMs) newSignups7d += 1;
              if (nowMs - cMs <= 30 * dayMs) newSignups30d += 1;
            }
          }
          if (lastSignInAt) {
            const sMs = Date.parse(lastSignInAt);
            if (Number.isFinite(sMs)) {
              if (nowMs - sMs <= dayMs) activeUsers24h += 1;
              if (nowMs - sMs <= 7 * dayMs) activeUsers7d += 1;
              if (nowMs - sMs <= 30 * dayMs) activeUsers30d += 1;
            }
          }

          authMap.set(u.id, { email, fullName, createdAt, lastSignInAt, emailConfirmed });
        }

        // 2. Merge user accounts & subscriptions
        const subRows = (subsRes.error ? [] : subsRes.data || []) as Array<
          Record<string, unknown>
        >;
        const userRowsMap = new Map<
          string,
          {
            userId: string;
            email: string;
            fullName: string;
            planName: string;
            planTier: string;
            displayPlan: 'Basic' | 'Pro' | 'King';
            status: string;
            isActive: boolean;
            startsAt: string | null;
            expiresAt: string | null;
            daysUntilExpiry: number | null;
            allowedQbanks: string[];
            subscriptionSource: string;
            adminNotes: string;
            createdAt: string | null;
            lastSignInAt: string | null;
            emailConfirmed: boolean;
            usage: {
              questionsAnswered: number;
              correctAnswers: number;
              accuracyPct: number | null;
              testsCompleted: number;
              syncedAt: string | null;
            } | null;
          }
        >();

        const mapToDisplayPlan = (tier: string, isActive: boolean): 'Basic' | 'Pro' | 'King' => {
          if (!isActive) return 'Basic';
          if (tier === 'king' || tier === 'premium') return 'King';
          if (tier === 'pro' || tier === 'plus') return 'Pro';
          return 'Basic';
        };

        for (const row of subRows) {
          const uid = String(row.user_id || '');
          if (!uid) continue;
          const authMeta = authMap.get(uid);
          const norm = normalizeSubscriptionRecord(row, { nowMs });
          const expMs = norm.expiresAt ? Date.parse(norm.expiresAt) : NaN;
          const daysUntilExpiry = Number.isFinite(expMs)
            ? Math.ceil((expMs - nowMs) / dayMs)
            : null;
          const displayPlan = mapToDisplayPlan(norm.planTier, norm.isActive);

          userRowsMap.set(uid, {
            userId: uid,
            email: String(row.email || authMeta?.email || ''),
            fullName:
              authMeta?.fullName ||
              String(row.email || '').split('@')[0] ||
              'Student',
            planName: norm.planName || displayPlan,
            planTier: norm.planTier,
            displayPlan,
            status: norm.status,
            isActive: norm.isActive,
            startsAt: norm.startsAt,
            expiresAt: norm.expiresAt,
            daysUntilExpiry,
            allowedQbanks: norm.allowedQbanks,
            subscriptionSource: norm.subscriptionSource,
            adminNotes: typeof row.admin_notes === 'string' ? row.admin_notes : '',
            createdAt: authMeta?.createdAt || null,
            lastSignInAt: authMeta?.lastSignInAt || null,
            emailConfirmed: authMeta?.emailConfirmed ?? false,
            usage: null,
          });
        }

        for (const [uid, authMeta] of authMap.entries()) {
          if (!userRowsMap.has(uid)) {
            userRowsMap.set(uid, {
              userId: uid,
              email: authMeta.email,
              fullName: authMeta.fullName,
              planName: 'Basic',
              planTier: 'free',
              displayPlan: 'Basic',
              status: 'free',
              isActive: false,
              startsAt: null,
              expiresAt: null,
              daysUntilExpiry: null,
              allowedQbanks: [],
              subscriptionSource: 'signup',
              adminNotes: '',
              createdAt: authMeta.createdAt,
              lastSignInAt: authMeta.lastSignInAt,
              emailConfirmed: authMeta.emailConfirmed,
              usage: null,
            });
          }
        }

        const allUsers = Array.from(userRowsMap.values());

        // 3. Subscription counts & expiry buckets
        let activePaidTotal = 0;
        let proActiveCount = 0;
        let kingActiveCount = 0;
        let basicCount = 0;
        let expiredCount = 0;
        let suspendedCount = 0;
        let expiring7dCount = 0;
        let expiring30dCount = 0;
        let expiring90dCount = 0;

        for (const u of allUsers) {
          if (u.status === 'suspended' || u.status === 'canceled') {
            suspendedCount += 1;
          } else if (u.status === 'expired') {
            expiredCount += 1;
          }
          if (u.isActive && (u.displayPlan === 'Pro' || u.displayPlan === 'King')) {
            activePaidTotal += 1;
            if (u.displayPlan === 'King') kingActiveCount += 1;
            else proActiveCount += 1;

            if (u.daysUntilExpiry !== null && u.daysUntilExpiry >= 0) {
              if (u.daysUntilExpiry <= 7) expiring7dCount += 1;
              if (u.daysUntilExpiry <= 30) expiring30dCount += 1;
              if (u.daysUntilExpiry <= 90) expiring90dCount += 1;
            }
          } else {
            basicCount += 1;
          }
        }

        // 4. Sample real study usage from Supabase Storage (capped to keep response fast)
        const usersToSample = [...allUsers]
          .sort((a, b) => {
            const aTime = Date.parse(a.lastSignInAt || a.createdAt || '') || 0;
            const bTime = Date.parse(b.lastSignInAt || b.createdAt || '') || 0;
            return bTime - aTime;
          })
          .slice(0, 40);

        let usersWithUsage = 0;
        let totalQuestionsAnswered = 0;
        let totalCorrectAnswers = 0;
        let totalTestsCompleted = 0;

        if (serviceClient.storage?.from) {
          const bucket = serviceClient.storage.from(SUPABASE_QBANK_BUCKET);
          const batchSize = 8;
          for (let i = 0; i < usersToSample.length; i += batchSize) {
            const slice = usersToSample.slice(i, i + batchSize);
            await Promise.all(
              slice.map(async (u) => {
                if (!/^[a-zA-Z0-9-]+$/.test(u.userId)) return;
                try {
                  const { data: blob, error: dlErr } = await bucket.download(
                    `progress/${u.userId}/study-progress.json`
                  );
                  if (dlErr || !blob) return;
                  const parsed = JSON.parse(await blob.text()) as {
                    sqliteProgress?: Record<
                      string,
                      { selectedOptionId?: string | null; isCorrect?: boolean }
                    >;
                    sessionSummaries?: Array<{ isFinished?: boolean }>;
                    updatedAt?: string;
                  };
                  const progressEntries = Object.values(parsed.sqliteProgress || {});
                  const answered = progressEntries.filter(
                    (p) => p && typeof p.selectedOptionId === 'string' && p.selectedOptionId.length > 0
                  );
                  const correct = answered.filter((p) => Boolean(p.isCorrect)).length;
                  const testsCompleted = Array.isArray(parsed.sessionSummaries)
                    ? parsed.sessionSummaries.filter((s) => s && s.isFinished !== false).length
                    : 0;
                  const accuracyPct =
                    answered.length > 0 ? Math.round((correct / answered.length) * 100) : null;

                  u.usage = {
                    questionsAnswered: answered.length,
                    correctAnswers: correct,
                    accuracyPct,
                    testsCompleted,
                    syncedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
                  };
                  if (answered.length > 0 || testsCompleted > 0) {
                    usersWithUsage += 1;
                    totalQuestionsAnswered += answered.length;
                    totalCorrectAnswers += correct;
                    totalTestsCompleted += testsCompleted;
                  }
                } catch {
                  // fail-soft if user has no cloud sync file yet
                }
              })
            );
          }
        }

        const avgQuestionsPerActiveUser =
          usersWithUsage > 0 ? Math.round(totalQuestionsAnswered / usersWithUsage) : 0;
        const avgTestsPerActiveUser =
          usersWithUsage > 0
            ? Math.round((totalTestsCompleted / usersWithUsage) * 10) / 10
            : 0;
        const avgAccuracyPct =
          totalQuestionsAnswered > 0
            ? Math.round((totalCorrectAnswers / totalQuestionsAnswered) * 100)
            : null;

        // 5. Serial inventory stats
        const serialRows = (serialsRes.error ? [] : serialsRes.data || []) as Array<
          Record<string, unknown>
        >;
        const serialStats = {
          total: serialRows.length,
          unused: 0,
          redeemed: 0,
          revoked: 0,
          expired: 0,
          byPlan: { pro: 0, king: 0 },
          byDuration: { '6m': 0, '1y': 0, '2y': 0 },
        };
        for (const s of serialRows) {
          const st = String(s.status || '').toLowerCase();
          if (st === 'issued' || st === 'generated') serialStats.unused += 1;
          else if (st === 'redeemed') serialStats.redeemed += 1;
          else if (st === 'revoked') serialStats.revoked += 1;
          else if (st === 'expired') serialStats.expired += 1;

          const pkg = String(s.base_package || '').toLowerCase();
          if (pkg.includes('king')) serialStats.byPlan.king += 1;
          else if (pkg.includes('pro')) serialStats.byPlan.pro += 1;

          const dur = String(s.duration_code || '').toLowerCase();
          if (dur === '6m') serialStats.byDuration['6m'] += 1;
          else if (dur === '1y') serialStats.byDuration['1y'] += 1;
          else if (dur === '2y') serialStats.byDuration['2y'] += 1;
        }

        // 6. QBank catalog stats
        const qbankRows = (qbanksRes.error ? [] : qbanksRes.data || []) as Array<
          Record<string, unknown>
        >;
        let totalQuestions = 0;
        let publishedQbanks = 0;
        const qbanksByPlan = { basic: 0, pro: 0, king: 0 };
        for (const q of qbankRows) {
          const st = String(q.status || 'published').toLowerCase();
          if (st === 'published' || st === 'active' || !q.status) {
            publishedQbanks += 1;
          }
          totalQuestions += Number(q.question_count || 0) || 0;
          const reqPlan = String(q.required_plan || 'basic').toLowerCase();
          if (reqPlan === 'king' || reqPlan === 'premium') qbanksByPlan.king += 1;
          else if (reqPlan === 'pro' || reqPlan === 'plus') qbanksByPlan.pro += 1;
          else qbanksByPlan.basic += 1;
        }

        // 7. Pending bank transfer payment proofs
        const paymentRows = (paymentsRes.error ? [] : paymentsRes.data || []) as Array<
          Record<string, unknown>
        >;
        let pendingPayments = 0;
        let approvedPayments = 0;
        let rejectedPayments = 0;
        for (const p of paymentRows) {
          const st = String(p.status || '').toLowerCase();
          if (st === 'pending' || st === 'under_review' || st === 'submitted') pendingPayments += 1;
          else if (st === 'approved' || st === 'verified') approvedPayments += 1;
          else if (st === 'rejected' || st === 'declined') rejectedPayments += 1;
        }

        // 8. Sort users for clean presentation (active paid first, then expiring soon, then newest)
        allUsers.sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          if (a.isActive && b.isActive) {
            return (a.daysUntilExpiry ?? 99999) - (b.daysUntilExpiry ?? 99999);
          }
          const aT = Date.parse(a.lastSignInAt || a.createdAt || '') || 0;
          const bT = Date.parse(b.lastSignInAt || b.createdAt || '') || 0;
          return bT - aT;
        });

        const expiringSoon = allUsers
          .filter(
            (u) =>
              u.isActive &&
              (u.displayPlan === 'Pro' || u.displayPlan === 'King') &&
              u.daysUntilExpiry !== null &&
              u.daysUntilExpiry <= 90
          )
          .sort((a, b) => (a.daysUntilExpiry ?? 9999) - (b.daysUntilExpiry ?? 9999));

        res.json({
          generatedAt: nowIso,
          kpis: {
            totalUsers: allUsers.length,
            verifiedEmails,
            newSignups7d,
            newSignups30d,
            activeUsers24h,
            activeUsers7d,
            activeUsers30d,
            activePaidTotal,
            proActiveCount,
            kingActiveCount,
            basicCount,
            expiredCount,
            suspendedCount,
            expiring7dCount,
            expiring30dCount,
            expiring90dCount,
          },
          usage: {
            sampledUsers: usersToSample.length,
            usersWithUsage,
            totalQuestionsAnswered,
            totalTestsCompleted,
            avgQuestionsPerActiveUser,
            avgTestsPerActiveUser,
            avgAccuracyPct,
          },
          serials: serialStats,
          qbanks: {
            total: qbankRows.length,
            published: publishedQbanks,
            totalQuestions,
            byPlan: qbanksByPlan,
          },
          payments: {
            pending: pendingPayments,
            approved: approvedPayments,
            rejected: rejectedPayments,
          },
          expiringSoon,
          users: allUsers,
          auditLogs: auditRes.error ? [] : auditRes.data || [],
        });
      } catch (err) {
        console.error(
          'Failed to load owner tools overview:',
          err instanceof Error ? err.message : 'error'
        );
        res.status(500).json({ error: 'Could not load Owner Tools overview.' });
      }
    }
  );

  app.get(
    '/api/admin/backup/catalog-snapshot',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;
      try {
        const [catRes, verRes, priceRes, subRes] = await Promise.all([
          serviceClient.from('qbank_catalog').select('*'),
          serviceClient.from('qbank_versions').select('*'),
          serviceClient.from('pricing_plans').select('*'),
          serviceClient
            .from('user_subscriptions')
            .select(
              'user_id, email, plan_name, status, allowed_qbanks, starts_at, expires_at, subscription_source, cancel_at_period_end, auto_renew, updated_at'
            ),
        ]);
        const snapshot = {
          exportedAt: new Date().toISOString(),
          qbankCatalog: catRes.data || [],
          qbankVersions: verRes.data || [],
          pricingPlans: priceRes.data || [],
          subscriptions: subRes.data || [],
        };
        res.setHeader('Content-Type', 'application/json');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="coursology-metadata-backup-${new Date().toISOString().slice(0, 10)}.json"`
        );
        res.send(JSON.stringify(snapshot, null, 2));
      } catch {
        res.status(500).json({ error: 'Unable to export backup snapshot.' });
      }
    }
  );

  // =========================================================================
  // OWNER QBANK INSPECTION, VALIDATION, VERSIONING & CONFIGURATION
  // =========================================================================
  app.post(
    '/api/qbanks/inspect',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const { sqliteBase64, slug, name, step, description, version } = req.body as {
        sqliteBase64?: string;
        slug?: string;
        name?: string;
        step?: string;
        description?: string;
        version?: string;
      };

      if (!sqliteBase64 || typeof sqliteBase64 !== 'string') {
        res.status(400).json({ error: 'sqliteBase64 is required.' });
        return;
      }

      try {
        const buffer = Buffer.from(sqliteBase64, 'base64');
        if (buffer.byteLength > MAX_SQLITE_UPLOAD_BYTES) {
          res.status(413).json({
            error: 'Uploaded SQLite database exceeds 50 MB server limit.',
          });
          return;
        }
        const SQL = await getServerSqlJs();
        const report = await inspectAndValidateSqliteBuffer(SQL, buffer, {
          slug,
          name,
          step,
          description,
          version,
        });
        res.json({
          valid: report.valid,
          sha256: report.sha256,
          sizeBytes: report.sizeBytes,
          integrityCheck: report.integrityCheck,
          schemaVersion: report.schemaVersion,
          journalMode: report.journalMode,
          foreignKeyIssues: report.foreignKeyIssues,
          stats: report.stats,
          meta: report.meta,
          fieldsPresent: report.fieldsPresent,
          errors: report.errors,
          warnings: report.warnings,
          previewQuestions: report.previewQuestions,
        });
      } catch {
        res.status(400).json({ error: 'Unable to inspect uploaded SQLite payload.' });
      }
    }
  );

  app.get(
    '/api/qbanks/:slug/versions',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidQBankDownloadSlug(slug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        const [{ data: catalogRow }, { data: versions, error: verErr }] = await Promise.all([
          serviceClient.from('qbank_catalog').select('*').eq('slug', slug).maybeSingle(),
          serviceClient
            .from('qbank_versions')
            .select('*')
            .eq('qbank_slug', slug)
            .order('created_at', { ascending: false }),
        ]);

        res.json({
          slug,
          catalog: catalogRow || null,
          versions: verErr ? [] : versions || [],
          ...(verErr ? { warning: verErr.message } : {}),
        });
      } catch {
        res.status(500).json({ error: 'Failed to load QBank versions.' });
      }
    }
  );

  app.patch(
    '/api/qbanks/:slug/config',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidQBankDownloadSlug(slug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const body = req.body as {
        name?: string;
        description?: string;
        step?: string;
        requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king';
        isPublished?: boolean;
        activateVersion?: string;
      };

      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
        updated_by: req.user!.id,
      };
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
      if (typeof body.description === 'string') patch.description = body.description.trim();
      if (typeof body.step === 'string' && body.step.trim()) patch.step = body.step.trim();
      if (typeof body.isPublished === 'boolean') patch.is_published = body.isPublished;
      if (body.requiredPlan) {
        if (!['free', 'basic', 'plus', 'pro', 'premium', 'king'].includes(body.requiredPlan)) {
          res.status(400).json({ error: 'Invalid requiredPlan value.' });
          return;
        }
        if ((slug === 'step1-cardiology' || slug === 'uworld-sample') && body.requiredPlan === 'free') {
          res.status(400).json({
            error: `"${slug}" cannot be configured as a Free QBank.`,
          });
          return;
        }
        patch.required_plan = body.requiredPlan;
      }

      if (typeof body.activateVersion === 'string' && body.activateVersion.trim()) {
        const { data: verRow } = await serviceClient
          .from('qbank_versions')
          .select('*')
          .eq('qbank_slug', slug)
          .eq('version', body.activateVersion.trim())
          .maybeSingle();
        if (!verRow) {
          res.status(404).json({ error: `Version "${body.activateVersion}" not found for "${slug}".` });
          return;
        }
        patch.version = verRow.version;
        patch.active_version = verRow.version;
        patch.storage_path = verRow.storage_path;
        patch.sha256 = verRow.sha256;
        patch.size_bytes = verRow.size_bytes;
        patch.question_count = verRow.question_count;
      }

      const { data: updated, error } = await serviceClient
        .from('qbank_catalog')
        .update(patch)
        .eq('slug', slug)
        .select('*')
        .maybeSingle();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ success: true, catalog: updated });
    }
  );

  app.get(
    '/api/admin/qbanks/:slug/export',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidQBankDownloadSlug(slug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { data: catalogRow } = await serviceClient
        .from('qbank_catalog')
        .select('*')
        .eq('slug', slug)
        .maybeSingle();

      const rawPath =
        catalogRow && typeof catalogRow.storage_path === 'string'
          ? catalogRow.storage_path.trim()
          : `${slug}.sqlite`;
      if (
        !rawPath ||
        rawPath.startsWith('/') ||
        rawPath.includes('\\') ||
        rawPath.includes('..') ||
        rawPath.toLowerCase().startsWith('progress/')
      ) {
        res.status(400).json({ error: 'Invalid QBank storage path.' });
        return;
      }
      const { data: blob, error } = await serviceClient.storage
        .from(SUPABASE_QBANK_BUCKET)
        .download(rawPath);

      if (error || !blob) {
        res.status(404).json({ error: 'QBank SQLite file not found in Storage.' });
        return;
      }
      const buffer = Buffer.from(await blob.arrayBuffer());
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.sqlite"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    }
  );

  // Publish / upload a validated .sqlite QBank package with non-destructive versioning
  app.post(
    '/api/qbanks/publish',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const {
        slug,
        name,
        step,
        description,
        version,
        sqliteBase64,
        questionCount,
        questions,
        requiredPlan,
        isPublished,
        overwriteVersion,
      } = req.body as {
        slug?: string;
        name?: string;
        step?: string;
        description?: string;
        version?: string;
        sqliteBase64?: string;
        questionCount?: number;
        questions?: Array<Record<string, unknown>>;
        requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king';
        isPublished?: boolean;
        overwriteVersion?: boolean;
      };

      if (!slug || !sqliteBase64) {
        res.status(400).json({ error: 'slug and sqliteBase64 are required.' });
        return;
      }

      const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
      if (!isValidQBankDownloadSlug(cleanSlug)) {
        res.status(400).json({ error: 'Invalid QBank slug.' });
        return;
      }

      const fileBuffer = Buffer.from(sqliteBase64, 'base64');
      if (fileBuffer.byteLength > MAX_SQLITE_UPLOAD_BYTES) {
        res.status(413).json({ error: 'Uploaded SQLite database exceeds 50 MB server limit.' });
        return;
      }

      if (
        requiredPlan &&
        !['free', 'basic', 'plus', 'pro', 'premium', 'king'].includes(requiredPlan)
      ) {
        res.status(400).json({ error: 'requiredPlan must be free, basic, plus, pro, premium, or king.' });
        return;
      }
      if (
        (cleanSlug === 'step1-cardiology' || cleanSlug === 'uworld-sample') &&
        requiredPlan === 'free'
      ) {
        res.status(400).json({ error: `"${cleanSlug}" cannot be published as Free.` });
        return;
      }

      try {
        const SQL = await getServerSqlJs();
        const inspection = await inspectAndValidateSqliteBuffer(SQL, fileBuffer, {
          slug: cleanSlug,
          name,
          step,
          description,
          version,
        });

        if (!inspection.valid) {
          res.status(400).json({
            error: inspection.errors[0] || 'Uploaded SQLite file failed validation.',
            validationErrors: inspection.errors,
            warnings: inspection.warnings,
          });
          return;
        }

        // Ensure shared QBank packages uploaded to Supabase Storage never retain private user_progress rows
        const strippedProgress = await stripUserProgressFromSqliteBytes(
          new Uint8Array(fileBuffer),
          SQL
        );
        const cleanFileBuffer =
          strippedProgress.removedRows > 0
            ? Buffer.from(strippedProgress.bytes)
            : fileBuffer;
        const cleanSha256 =
          strippedProgress.removedRows > 0
            ? crypto.createHash('sha256').update(cleanFileBuffer).digest('hex')
            : inspection.sha256;

        const resolvedVersion = version?.trim() || inspection.meta.version || '1.0.0';
        const safeVersionToken = resolvedVersion.replace(/[^a-zA-Z0-9._-]/g, '_');
        const shortHash = cleanSha256.slice(0, 8);
        const versionedStoragePath = `${cleanSlug}/v${safeVersionToken}-${shortHash}.sqlite`;

        // Non-destructive versioning conflict check if qbank_versions is available
        const { data: existingVersionRow } = await serviceClient
          .from('qbank_versions')
          .select('version, sha256')
          .eq('qbank_slug', cleanSlug)
          .eq('version', resolvedVersion)
          .maybeSingle();

        if (
          existingVersionRow &&
          existingVersionRow.sha256 !== cleanSha256 &&
          !overwriteVersion
        ) {
          res.status(409).json({
            error: `Version "${resolvedVersion}" already exists for "${cleanSlug}". Increment the version string to publish a non-destructive update.`,
          });
          return;
        }

        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .upload(versionedStoragePath, cleanFileBuffer, {
            contentType: 'application/vnd.sqlite3',
            upsert: Boolean(overwriteVersion),
          });

        if (uploadErr) {
          res.status(400).json({ error: uploadErr.message });
          return;
        }

        const warnings: string[] = [...inspection.warnings];
        const nowIso = new Date().toISOString();
        const resolvedPlan =
          requiredPlan ||
          (cleanSlug === 'step1-cardiology' ? 'basic' : 'pro');
        const resolvedPublished = typeof isPublished === 'boolean' ? isPublished : true;
        const resolvedCount =
          inspection.meta.questionCount || questionCount || questions?.length || 0;
        const resolvedSchemaVersion = inspection.schemaVersion || 1;
        const resolvedMediaCount = inspection.stats?.totalMediaFiles || 0;

        let catalogSynced = false;
        const baseCatalogRecord = {
          slug: cleanSlug,
          name: name?.trim() || inspection.meta.name || cleanSlug,
          step: step?.trim() || inspection.meta.step || 'Step 1',
          description: description ?? inspection.meta.description ?? '',
          version: resolvedVersion,
          question_count: resolvedCount,
          storage_path: versionedStoragePath,
          size_bytes: cleanFileBuffer.length,
          required_plan: resolvedPlan,
          is_published: resolvedPublished,
          updated_at: nowIso,
        };
        const phase2CatalogRecord = {
          ...baseCatalogRecord,
          active_version: resolvedVersion,
          sha256: cleanSha256,
          updated_by: req.user!.id,
        };
        const v2CatalogRecord = {
          ...phase2CatalogRecord,
          schema_version: resolvedSchemaVersion,
          media_count: resolvedMediaCount,
        };

        let { error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .upsert(v2CatalogRecord, { onConflict: 'slug' });

        if (catalogErr && /schema_version|media_count/i.test(catalogErr.message)) {
          const retryPhase2 = await serviceClient
            .from('qbank_catalog')
            .upsert(phase2CatalogRecord, { onConflict: 'slug' });
          catalogErr = retryPhase2.error;
        }

        if (
          catalogErr &&
          /active_version|sha256|updated_by/i.test(catalogErr.message)
        ) {
          const retry = await serviceClient
            .from('qbank_catalog')
            .upsert(baseCatalogRecord, { onConflict: 'slug' });
          catalogErr = retry.error;
        }

        if (catalogErr) {
          warnings.push(
            `Catalog table sync skipped (${catalogErr.message}). Apply the latest Supabase migration for full catalog sync.`
          );
        } else {
          catalogSynced = true;
        }

        let versionRecorded = false;
        if (catalogSynced) {
          const baseVersionRecord = {
            qbank_slug: cleanSlug,
            version: resolvedVersion,
            storage_path: versionedStoragePath,
            sha256: cleanSha256,
            size_bytes: cleanFileBuffer.length,
            question_count: resolvedCount,
            required_plan: resolvedPlan,
            is_published: resolvedPublished,
            created_by: req.user!.id,
            created_at: nowIso,
          };
          let { error: verInsertErr } = await serviceClient
            .from('qbank_versions')
            .upsert(
              {
                ...baseVersionRecord,
                schema_version: resolvedSchemaVersion,
                media_count: resolvedMediaCount,
              },
              { onConflict: 'qbank_slug,version' }
            );
          if (verInsertErr && /schema_version|media_count/i.test(verInsertErr.message)) {
            const retryVer = await serviceClient
              .from('qbank_versions')
              .upsert(baseVersionRecord, { onConflict: 'qbank_slug,version' });
            verInsertErr = retryVer.error;
          }
          if (verInsertErr) {
            warnings.push(`Version history table not updated (${verInsertErr.message}).`);
          } else {
            versionRecorded = true;
          }
        }

        const questionsSource: Array<Record<string, unknown>> =
          Array.isArray(questions) && questions.length > 0
            ? questions.map((q) => {
                const rawCorrect =
                  q.correctOptionId != null ? String(q.correctOptionId).trim() : '';
                if (!rawCorrect) {
                  throw new Error(
                    `Published question "${String(q.id)}" is missing correctOptionId.`
                  );
                }
                const sanitizedMedia = Array.isArray(q.media)
                  ? q.media.map((m) =>
                      sanitizeMediaAttachmentForDb(m as QuestionMediaAttachment)
                    )
                  : [];
                const sanitizedImageUrl = sanitizeQuestionImageUrlForDb(
                  q.imageUrl,
                  sanitizedMedia
                );
                return {
                  id: String(q.id),
                  qbank_slug: cleanSlug,
                  question_type: String(q.questionType || 'single_best_answer'),
                  stem: String(q.stem || ''),
                  clinical_vitals_json: q.clinicalVitals ?? null,
                  lab_table_json: q.labTable ?? null,
                  image_url: sanitizedImageUrl,
                  image_caption: q.imageCaption ? String(q.imageCaption) : null,
                  options_json: q.options ?? [],
                  correct_option_id: rawCorrect,
                  educational_objective: String(q.educationalObjective || ''),
                  explanation: String(q.explanation || ''),
                  incorrect_explanations_json: q.incorrectExplanations ?? {},
                  comparison_table_json: q.comparisonTable ?? null,
                  ...(q.references ? { references_json: q.references } : {}),
                  tags_json: Array.isArray(q.tags) ? q.tags : [],
                  media_json: sanitizedMedia,
                  media_in_stem: Boolean(q.mediaInStem || sanitizedImageUrl || sanitizedMedia.some((m) => m.placement === 'stem')),
                  randomize_options: q.randomizeOptions === true,
                  system: String(q.system || 'General Principles'),
                  subject: String(q.subject || 'Pathology'),
                  difficulty: String(q.difficulty || 'Medium'),
                  high_yield_topic: String(q.highYieldTopic || 'Clinical Medicine'),
                  updated_at: nowIso,
                };
              })
            : inspection.extractedQuestions.map((row): Record<string, unknown> => {
                const base: Record<string, unknown> = {
                  ...row,
                  updated_at: row.updated_at || nowIso,
                };
                if (row.references_json == null) {
                  delete base.references_json;
                }
                return base;
              });

        let syncedQuestionsCount = 0;
        if (questionsSource.length > 0 && catalogSynced) {
          const CHUNK_SIZE = 500;
          let questionsErrMsg: string | null = null;
          for (let i = 0; i < questionsSource.length; i += CHUNK_SIZE) {
            let chunk = questionsSource.slice(i, i + CHUNK_SIZE);
            let { error: qUpsertErr } = await serviceClient
              .from('questions')
              .upsert(chunk, { onConflict: 'id' });

            if (
              qUpsertErr &&
              /question_type|tags_json|media_json|media_in_stem|randomize_options|updated_at/i.test(
                qUpsertErr.message
              )
            ) {
              chunk = chunk.map((r) => {
                const {
                  question_type: _qt,
                  tags_json: _tj,
                  media_json: _mj,
                  media_in_stem: _ms,
                  randomize_options: _ro,
                  updated_at: _ua,
                  ...rest
                } = r;
                return rest;
              });
              const retryV1 = await serviceClient
                .from('questions')
                .upsert(chunk, { onConflict: 'id' });
              qUpsertErr = retryV1.error;
            }

            if (qUpsertErr && /references_json/i.test(qUpsertErr.message)) {
              const stripped = chunk.map((r) => {
                const { references_json: _omit, ...rest } = r;
                return rest;
              });
              const retry = await serviceClient
                .from('questions')
                .upsert(stripped, { onConflict: 'id' });
              qUpsertErr = retry.error;
            }
            if (qUpsertErr) {
              questionsErrMsg = qUpsertErr.message;
              break;
            }
            syncedQuestionsCount += chunk.length;
          }

          if (questionsErrMsg) {
            warnings.push(
              `Questions table sync skipped (${questionsErrMsg}). Apply the GRANT statements in supabase/schema.sql if you want Postgres questions sync.`
            );
          }
        }

        res.json({
          success: true,
          slug: cleanSlug,
          version: resolvedVersion,
          schemaVersion: resolvedSchemaVersion,
          mediaCount: resolvedMediaCount,
          sha256: cleanSha256,
          storagePath: versionedStoragePath,
          sizeBytes: cleanFileBuffer.length,
          questionCount: resolvedCount,
          requiredPlan: resolvedPlan,
          isPublished: resolvedPublished,
          catalogSynced,
          versionRecorded,
          syncedQuestionsCount,
          strippedUserProgressRows: strippedProgress.removedRows,
          stats: inspection.stats,
          warnings,
        });
      } catch (err) {
        console.error(
          'Error publishing SQLite QBank to Supabase:',
          err instanceof Error ? err.message : 'error'
        );
        res
          .status(500)
          .json({ error: 'Failed to publish QBank SQLite to Supabase.' });
      }
    }
  );

  // Compile QBank questions into .sqlite on server & sync catalog + questions + Storage to Supabase
  app.post(
    '/api/qbanks/sync-questions',
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { slug, name, step, description, version, questions } = req.body as {
        slug?: string;
        name?: string;
        step?: string;
        description?: string;
        version?: string;
        questions?: Array<Record<string, unknown>>;
      };

      if (!slug || !Array.isArray(questions) || questions.length === 0) {
        res
          .status(400)
          .json({ error: 'slug and a non-empty questions array are required.' });
        return;
      }

      const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const nowIso = new Date().toISOString();

      try {
        const rows: Array<Record<string, unknown>> = [];
        for (const q of questions) {
          const rawCorrect =
            q.correctOptionId != null ? String(q.correctOptionId).trim() : '';
          if (!rawCorrect) {
            res.status(400).json({
              error: `Question "${String(q.id || '')}" is missing required correctOptionId.`,
            });
            return;
          }
          const sanitizedMedia = Array.isArray(q.media)
            ? q.media.map((m) =>
                sanitizeMediaAttachmentForDb(m as QuestionMediaAttachment)
              )
            : [];
          const sanitizedImageUrl = sanitizeQuestionImageUrlForDb(
            q.imageUrl,
            sanitizedMedia
          );
          rows.push({
            id: String(q.id),
            qbank_slug: cleanSlug,
            question_type: String(q.questionType || 'single_best_answer'),
            stem: String(q.stem || ''),
            clinical_vitals_json: q.clinicalVitals ?? null,
            lab_table_json: q.labTable ?? null,
            image_url: sanitizedImageUrl,
            image_caption: q.imageCaption ? String(q.imageCaption) : null,
            options_json: q.options ?? [],
            correct_option_id: rawCorrect,
            educational_objective: String(q.educationalObjective || ''),
            explanation: String(q.explanation || ''),
            incorrect_explanations_json: q.incorrectExplanations ?? {},
            comparison_table_json: q.comparisonTable ?? null,
            ...(q.references ? { references_json: q.references } : {}),
            tags_json: Array.isArray(q.tags) ? q.tags : [],
            media_json: sanitizedMedia,
            media_in_stem: Boolean(q.mediaInStem || sanitizedImageUrl || sanitizedMedia.some((m) => m.placement === 'stem')),
            randomize_options: q.randomizeOptions === true,
            system: String(q.system || 'General Principles'),
            subject: String(q.subject || 'Pathology'),
            difficulty: String(q.difficulty || 'Medium'),
            high_yield_topic: String(q.highYieldTopic || 'Clinical Medicine'),
            updated_at: nowIso,
          });
        }

        const hydratedMedia = await hydrateMediaAssetsFromSupabase(
          serviceClient,
          rows,
          cleanSlug
        );

        // 1. Build genuine Schema v2 .sqlite binary server-side (zero user_progress rows)
        const sqliteBytes = await buildSqliteBufferFromSupabaseRows(
          {
            slug: cleanSlug,
            name: name || cleanSlug,
            step: step || 'Step 1',
            description: description || '',
            version: version || '1.1.0',
            updated_at: nowIso,
          },
          rows,
          hydratedMedia
        );
        const fileBuffer = Buffer.from(sqliteBytes);
        const storagePath = `${cleanSlug}.sqlite`;

        // 2. Upload .sqlite binary to Supabase Storage bucket
        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .upload(storagePath, fileBuffer, {
            contentType: 'application/vnd.sqlite3',
            upsert: true,
          });

        if (uploadErr) {
          res.status(400).json({
            error: `Storage upload failed: ${uploadErr.message}. Run the latest supabase/schema.sql in Supabase SQL Editor.`,
          });
          return;
        }

        // 3. Upsert catalog metadata (graceful fallback if schema_version/media_count columns aren't applied yet)
        const baseCatRow = {
          slug: cleanSlug,
          name: name || cleanSlug,
          step: step || 'Step 1',
          description: description || '',
          version: version || '1.1.0',
          question_count: rows.length,
          storage_path: storagePath,
          size_bytes: fileBuffer.length,
          updated_at: nowIso,
        };
        let { error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .upsert(
            {
              ...baseCatRow,
              schema_version: 2,
              media_count: hydratedMedia.size,
            },
            { onConflict: 'slug' }
          );

        if (catalogErr && /schema_version|media_count/i.test(catalogErr.message)) {
          const retryCat = await serviceClient
            .from('qbank_catalog')
            .upsert(baseCatRow, { onConflict: 'slug' });
          catalogErr = retryCat.error;
        }

        if (catalogErr) {
          res.status(400).json({
            error: `Catalog upsert failed: ${catalogErr.message}. Run the latest supabase/schema.sql in Supabase SQL Editor.`,
          });
          return;
        }

        // 4. Upsert all questions into Postgres `questions` table in batches of 500
        const CHUNK_SIZE = 500;
        for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
          let chunk = rows.slice(i, i + CHUNK_SIZE);
          let { error: qUpsertErr } = await serviceClient
            .from('questions')
            .upsert(chunk, { onConflict: 'id' });

          if (
            qUpsertErr &&
            /question_type|tags_json|media_json|media_in_stem|randomize_options|updated_at/i.test(
              qUpsertErr.message
            )
          ) {
            chunk = chunk.map((r) => {
              const {
                question_type: _qt,
                tags_json: _tj,
                media_json: _mj,
                media_in_stem: _ms,
                randomize_options: _ro,
                updated_at: _ua,
                ...rest
              } = r;
              return rest;
            });
            const retryQ = await serviceClient
              .from('questions')
              .upsert(chunk, { onConflict: 'id' });
            qUpsertErr = retryQ.error;
          }

          if (qUpsertErr && /references_json/i.test(qUpsertErr.message)) {
            chunk = chunk.map((r) => {
              const { references_json: _ref, ...rest } = r;
              return rest;
            });
            const retryRef = await serviceClient
              .from('questions')
              .upsert(chunk, { onConflict: 'id' });
            qUpsertErr = retryRef.error;
          }

          if (qUpsertErr) {
            res.status(400).json({
              error: `Questions table upsert failed at batch ${i}: ${qUpsertErr.message}. Run the latest supabase/schema.sql in Supabase SQL Editor.`,
            });
            return;
          }
        }

        res.json({
          success: true,
          slug: cleanSlug,
          schemaVersion: 2,
          mediaCount: hydratedMedia.size,
          questionCount: rows.length,
          sizeBytes: fileBuffer.length,
          storagePath,
        });
      } catch (err) {
        console.error('Error syncing questions to Supabase:', err);
        res
          .status(500)
          .json({ error: 'Failed to sync questions to Supabase.' });
      }
    }
  );

  // Seed / publish the bundled public/uworld-sample.sqlite into Supabase Storage + Catalog + Questions table
  app.post(
    '/api/qbanks/seed-uworld-sample',
    requireSupabaseAuth,
    requireOwnerAuth,
    async (_req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      try {
        let samplePath = path.resolve(__dirname, 'public/uworld-sample.sqlite');
        try {
          await fs.access(samplePath);
        } catch {
          samplePath = path.resolve(__dirname, 'dist/uworld-sample.sqlite');
        }
        const fileBuffer = await fs.readFile(samplePath);
        const SQL = await getServerSqlJs();
        const db = new SQL.Database(new Uint8Array(fileBuffer));

        let slug = 'uworld-sample';
        let name = 'UWorld Sample QBank (Step 1)';
        let step = 'Step 1';
        let description =
          'UWorld-style USMLE Step 1 sample SQLite QBank across all 10 Subjects & 14 Organ Systems';
        let version = '1.0.0';
        const rows: Array<Record<string, unknown>> = [];

        try {
          const metaRes = db.exec(
            'SELECT slug, name, step, description, version FROM qbank_meta LIMIT 1'
          );
          if (metaRes.length > 0 && metaRes[0].values.length > 0) {
            const m = metaRes[0].values[0];
            slug = String(m[0] || slug);
            name = String(m[1] || name);
            step = String(m[2] || step);
            description = String(m[3] || description);
            version = String(m[4] || version);
          }

          const stmt = db.prepare('SELECT * FROM questions');
          const safeParse = (val: unknown, fallback: unknown) => {
            if (typeof val !== 'string' || !val.trim()) return fallback;
            try {
              return JSON.parse(val);
            } catch {
              return fallback;
            }
          };

          while (stmt.step()) {
            const r = stmt.getAsObject() as Record<string, unknown>;
            const rawCorrect =
              r.correct_option_id != null ? String(r.correct_option_id).trim() : '';
            if (!rawCorrect) continue;
            rows.push({
              id: String(r.id),
              qbank_slug: slug,
              stem: String(r.stem || ''),
              clinical_vitals_json: safeParse(r.clinical_vitals_json, null),
              lab_table_json: safeParse(r.lab_table_json, null),
              image_url: r.image_url ? String(r.image_url) : null,
              image_caption: r.image_caption ? String(r.image_caption) : null,
              options_json: safeParse(r.options_json, []),
              correct_option_id: rawCorrect,
              educational_objective: String(r.educational_objective || ''),
              explanation: String(r.explanation || ''),
              incorrect_explanations_json: safeParse(
                r.incorrect_explanations_json,
                {}
              ),
              comparison_table_json: safeParse(r.comparison_table_json, null),
              system: String(r.system || 'General Principles'),
              subject: String(r.subject || 'Pathology'),
              difficulty: String(r.difficulty || 'Medium'),
              high_yield_topic: String(r.high_yield_topic || 'Clinical Medicine'),
            });
          }
          stmt.free();
        } finally {
          db.close();
        }

        const storagePath = `${slug}.sqlite`;
        const nowIso = new Date().toISOString();

        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .upload(storagePath, fileBuffer, {
            contentType: 'application/vnd.sqlite3',
            upsert: true,
          });

        if (uploadErr) {
          res.status(400).json({
            error: `Storage upload failed: ${uploadErr.message}. Run supabase/schema.sql in Supabase SQL Editor first.`,
          });
          return;
        }

        const { error: catalogErr } = await serviceClient
          .from('qbank_catalog')
          .upsert(
            {
              slug,
              name,
              step,
              description,
              version,
              question_count: rows.length,
              storage_path: storagePath,
              size_bytes: fileBuffer.length,
              updated_at: nowIso,
            },
            { onConflict: 'slug' }
          );

        if (catalogErr) {
          res.status(400).json({
            error: `Catalog upsert failed: ${catalogErr.message}. Run supabase/schema.sql in Supabase SQL Editor first.`,
          });
          return;
        }

        const CHUNK_SIZE = 500;
        for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
          const chunk = rows.slice(i, i + CHUNK_SIZE);
          const { error: qUpsertErr } = await serviceClient
            .from('questions')
            .upsert(chunk, { onConflict: 'id' });
          if (qUpsertErr) {
            res.status(400).json({
              error: `Questions upsert failed: ${qUpsertErr.message}`,
            });
            return;
          }
        }

        res.json({
          success: true,
          slug,
          name,
          step,
          questionCount: rows.length,
          sizeBytes: fileBuffer.length,
          storagePath,
        });
      } catch (err) {
        console.error('Error seeding uworld-sample.sqlite to Supabase:', err);
        res
          .status(500)
          .json({ error: 'Failed to seed uworld-sample.sqlite to Supabase.' });
      }
    }
  );

  // Upload clinical media (Images, Audio, Video, PDF, SVG) to Supabase Storage bucket `qbank-media`
  app.post(
    '/api/qbanks/upload-media',
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const { filename, mimeType, base64Data, folder } = req.body as {
        filename?: string;
        mimeType?: string;
        base64Data?: string;
        folder?: string;
      };

      if (!filename || !base64Data) {
        res
          .status(400)
          .json({ error: 'filename and base64Data are required.' });
        return;
      }

      const safeName = filename
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '');
      if (!safeName || safeName === '.' || safeName === '..') {
        res.status(400).json({ error: 'Invalid media filename.' });
        return;
      }
      const resolvedMime = (mimeType?.trim() || inferMimeTypeFromFilename(safeName)).toLowerCase();
      if (!ALLOWED_UPLOAD_MEDIA_MIMES.has(resolvedMime)) {
        res.status(400).json({
          error: `Unsupported media MIME type "${resolvedMime}". Allowed: images, audio, video, and PDF.`,
        });
        return;
      }

      const safeFolder = folder
        ? folder.replace(/[^a-zA-Z0-9_-]/g, '') + '/'
        : '';
      const storagePath = `${safeFolder}${safeName}`;
      const cleanB64 = base64Data.replace(/^data:[^;]+;base64,/, '').trim();
      const buffer = Buffer.from(cleanB64, 'base64');
      if (buffer.byteLength === 0) {
        res.status(400).json({ error: 'Uploaded media payload is empty.' });
        return;
      }
      const MAX_MEDIA_UPLOAD_BYTES = 25 * 1024 * 1024;
      if (buffer.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
        res.status(413).json({ error: 'Uploaded media file exceeds 25 MB limit.' });
        return;
      }
      if (resolvedMime === 'image/svg+xml') {
        const svgText = buffer.toString('utf8');
        if (/<script[\s>]|javascript:|on[a-z]+\s*=/i.test(svgText)) {
          res.status(400).json({
            error: 'SVG upload rejected because it contains active script content.',
          });
          return;
        }
      }

      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const mediaType = inferMediaTypeFromMimeOrFilename(resolvedMime, safeName);

      try {
        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(storagePath, buffer, {
            contentType: resolvedMime,
            upsert: true,
          });

        if (uploadErr) {
          res.status(400).json({ error: uploadErr.message });
          return;
        }

        const { data: pubData } = serviceClient.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(storagePath);

        res.json({
          success: true,
          path: storagePath,
          publicUrl: pubData.publicUrl,
          mimeType: resolvedMime,
          mediaType,
          fileSize: buffer.byteLength,
          sha256,
        });
      } catch (err) {
        console.error('Error uploading media to Supabase:', err);
        res
          .status(500)
          .json({ error: 'Failed to upload media attachment to Supabase.' });
      }
    }
  );

  // Public clinical media resolver for media:// and bare filenames backed by static assets or Supabase qbank-media bucket
  app.get('/api/media/asset', downloadRateLimiter, async (req: Request, res: Response) => {
    const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : '';
    const safeName = extractSafeMediaFilename(rawFilename);
    const safeRel = extractSafeMediaRelativePath(rawFilename);
    if (!safeName) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }

    const rawSlug = typeof req.query.slug === 'string' ? req.query.slug.trim().toLowerCase() : '';
    const safeSlug =
      rawSlug && /^[a-z0-9._-]+$/.test(rawSlug) && !rawSlug.includes('..') ? rawSlug : '';

    const sendAsset = (bytes: Uint8Array, mimeType: string) => {
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (mimeType === 'image/svg+xml') {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'"
        );
      }
      res.send(Buffer.from(bytes));
    };

    try {
      const localAsset = await readLocalStaticMediaAsset(safeName);
      if (localAsset) {
        sendAsset(localAsset.bytes, localAsset.mimeType);
        return;
      }

      const serviceClient = createServiceSupabaseClient();
      if (serviceClient) {
        const candidatePaths = [
          ...(safeSlug && safeRel ? [`${safeSlug}/${safeRel}`] : []),
          ...(safeRel ? [safeRel] : []),
          ...(safeSlug ? [`${safeSlug}/${safeName}`] : []),
          safeName,
          `images/${safeName}`,
          `media/${safeName}`,
        ];
        const remoteBytes = await downloadSupabaseMediaCandidates(
          serviceClient,
          candidatePaths,
          safeName,
          safeSlug || null
        );
        if (remoteBytes && remoteBytes.byteLength > 0) {
          sendAsset(remoteBytes, inferMimeTypeFromFilename(safeName));
          return;
        }
      }

      res.status(404).json({ error: `Media asset "${safeName}" not found.` });
    } catch (err) {
      console.error('Media asset resolution error:', err instanceof Error ? err.message : 'error');
      res.status(500).json({ error: 'Failed to resolve media asset.' });
    }
  });

  // Sync per-user study progress JSON (answers, bookmarks, notes, timings) to private Supabase Storage
  app.get(
    '/api/progress/sync',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const userId = req.user?.id;
      if (!userId || !/^[a-zA-Z0-9-]+$/.test(userId)) {
        res.status(401).json({ error: 'Authentication required. Please sign in.' });
        return;
      }

      try {
        const progressPath = `progress/${userId}/study-progress.json`;
        const { data: blob, error } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .download(progressPath);

        if (error || !blob) {
          res.json({ found: false, progress: null });
          return;
        }

        const text = await blob.text();
        const parsed = JSON.parse(text);
        res.json({ found: true, progress: parsed });
      } catch {
        res.json({ found: false, progress: null });
      }
    }
  );

  app.post(
    '/api/progress/sync',
    requireSupabaseAuth,
    async (req: AuthedRequest, res: Response) => {
      const serviceClient = requireServiceSupabaseClient(res);
      if (!serviceClient) return;

      const userId = req.user?.id;
      if (!userId || !/^[a-zA-Z0-9-]+$/.test(userId)) {
        res.status(401).json({ error: 'Authentication required. Please sign in.' });
        return;
      }

      const { activeQBankSlug, sqliteProgress, sessionSummaries, updatedAt } =
        req.body as {
          activeQBankSlug?: string | null;
          sqliteProgress?: Record<string, unknown>;
          sessionSummaries?: Array<Record<string, unknown>>;
          updatedAt?: string;
        };

      if (
        !sqliteProgress ||
        typeof sqliteProgress !== 'object' ||
        Array.isArray(sqliteProgress)
      ) {
        res.status(400).json({ error: 'Valid sqliteProgress object is required.' });
        return;
      }

      const payload = {
        userId,
        activeQBankSlug:
          typeof activeQBankSlug === 'string'
            ? activeQBankSlug.slice(0, 120)
            : null,
        sqliteProgress,
        sessionSummaries: Array.isArray(sessionSummaries)
          ? sessionSummaries.slice(0, 100)
          : [],
        updatedAt:
          typeof updatedAt === 'string' ? updatedAt : new Date().toISOString(),
      };

      const encoded = Buffer.from(JSON.stringify(payload), 'utf8');
      if (encoded.byteLength > 2 * 1024 * 1024) {
        res.status(413).json({ error: 'Progress payload exceeds 2 MB limit.' });
        return;
      }

      try {
        const progressPath = `progress/${userId}/study-progress.json`;
        const { error: uploadErr } = await serviceClient.storage
          .from(SUPABASE_QBANK_BUCKET)
          .upload(progressPath, encoded, {
            contentType: 'application/json',
            upsert: true,
          });

        if (uploadErr) {
          res.status(400).json({ error: uploadErr.message });
          return;
        }

        res.json({ success: true, updatedAt: payload.updatedAt });
      } catch (err) {
        console.error('Error syncing user progress to Supabase:', err);
        res.status(500).json({ error: 'Failed to sync progress to Supabase.' });
      }
    }
  );

  // Public binary download endpoint for mock-usmle-step1.sqlite
  app.get('/api/mock-qbank/download', async (_req: Request, res: Response) => {
    const mockFilePath = path.resolve(
      __dirname,
      'public',
      'mock-usmle-step1.sqlite'
    );
    try {
      const stat = await fs.stat(mockFilePath);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'mock-usmle-step1.sqlite not found.' });
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="mock-usmle-step1.sqlite"'
      );
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const stream = createReadStream(mockFilePath);
      stream.on('error', (streamErr) => {
        console.error('Error streaming mock-usmle-step1.sqlite:', streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to stream mock SQLite database.' });
        } else {
          res.destroy(streamErr);
        }
      });
      stream.pipe(res);
    } catch {
      res.status(404).json({ error: 'mock-usmle-step1.sqlite not found.' });
    }
  });

  // Server-side Gemini USMLE item generation endpoint (never expose GEMINI_API_KEY to browser)
  app.post(
    '/api/gemini/generate-question',
    authRateLimiter,
    async (req: Request, res: Response) => {
      if (!hasValidCsrfOrBearer(req)) {
        res.status(403).json({ error: 'Invalid request origin or missing authorization.' });
        return;
      }
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        fallbackRecommended: true,
      });
      return;
    }

    const body = (req.body || {}) as {
      topic?: string;
      system?: string;
      subject?: string;
      difficulty?: string;
      step?: string;
      optionCount?: number;
      tags?: string[];
    };

    const topic = String(body.topic || '').trim();
    if (!topic) {
      res.status(400).json({ error: 'Topic is required.' });
      return;
    }

    const system = String(body.system || 'Cardiovascular System').trim();
    const subject = String(body.subject || 'Pathology').trim();
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(body.difficulty || ''))
      ? String(body.difficulty)
      : 'Hard';
    const step = String(body.step || 'Step 1').trim();
    const requestedCount = Number.isInteger(body.optionCount)
      ? Math.min(12, Math.max(2, Number(body.optionCount)))
      : 5;
    const requestedTags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
      : [];

    const exampleOptions = Array.from({ length: requestedCount }, (_, idx) => ({
      id: `opt_${String(idx + 1).padStart(2, '0')}`,
      text: `Clinical option ${idx + 1}`,
      peerPercentage: null,
    }));

    const prompt = `You are a senior USMLE item writer for board-style medical question banks.
Generate a high-yield medical multiple-choice question on: "${topic}".
System: ${system}
Subject: ${subject}
Difficulty: ${difficulty}
Target Exam: ${step}
Exact number of answer options required: ${requestedCount} (IDs must be opt_01 through opt_${String(requestedCount).padStart(2, '0')}).
Do not invent fake peer statistics — set every option's "peerPercentage" to null.
${requestedTags.length > 0 ? `Include relevant tags such as: ${requestedTags.join(', ')}` : ''}

Return strictly valid JSON with keys:
{
  "id": "Q-${Math.floor(10000 + Math.random() * 90000)}",
  "questionType": "single_best_answer",
  "stem": "Detailed clinical vignette ending with a clear clinical question.",
  "clinicalVitals": { "bp": "110/70 mm Hg", "hr": "96/min", "rr": "18/min", "temp": "37.0 C", "spo2": "98% on room air" },
  "options": ${JSON.stringify(exampleOptions)},
  "correctOptionId": "opt_02",
  "educationalObjective": "1-2 sentence high-yield board takeaway.",
  "explanation": "Detailed pathophysiology and management rationale.",
  "incorrectExplanations": { "opt_01": "Why opt_01 is incorrect", "...": "Explain every incorrect option" },
  "tags": ${JSON.stringify(requestedTags.length > 0 ? requestedTags : [subject.toLowerCase()])},
  "highYieldTopic": "${topic.slice(0, 60).replace(/"/g, '\\"')}"
}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        response_format: { type: 'text', mime_type: 'application/json' },
        store: false,
      });

      const rawText = String(interaction.output_text || '').trim();

      if (!rawText) {
        res.status(502).json({ error: 'Empty response from Gemini Interactions API.', fallbackRecommended: true });
        return;
      }

      const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleanJson) as Record<string, unknown>;
      const rawOpts = Array.isArray(parsed.options) ? parsed.options : [];

      const normalizedOptions = rawOpts.slice(0, requestedCount).map((o, idx) => {
        const rec = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
        const id =
          typeof rec.id === 'string' && rec.id.trim().length > 0
            ? rec.id.trim()
            : `opt_${String(idx + 1).padStart(2, '0')}`;
        const pctRaw = rec.peerPercentage;
        const pct =
          typeof pctRaw === 'number' && Number.isFinite(pctRaw) && pctRaw >= 0 && pctRaw <= 100
            ? pctRaw
            : null;
        return {
          id,
          text: String(rec.text || `Option ${idx + 1}`).trim(),
          peerPercentage: pct,
        };
      });

      while (normalizedOptions.length < requestedCount) {
        const idx = normalizedOptions.length;
        normalizedOptions.push({
          id: `opt_${String(idx + 1).padStart(2, '0')}`,
          text: `Additional differential diagnosis #${idx + 1}`,
          peerPercentage: null,
        });
      }

      const rawCorrect = String(parsed.correctOptionId || '').trim();
      const correctOptionId = normalizedOptions.some((o) => o.id === rawCorrect)
        ? rawCorrect
        : normalizedOptions[0].id;

      const rawIncorrect =
        parsed.incorrectExplanations && typeof parsed.incorrectExplanations === 'object'
          ? (parsed.incorrectExplanations as Record<string, unknown>)
          : {};
      const incorrectExplanations: Record<string, string> = {};
      for (const opt of normalizedOptions) {
        if (opt.id !== correctOptionId) {
          const rationale = String(rawIncorrect[opt.id] || '').trim();
          incorrectExplanations[opt.id] =
            rationale || `Option ${opt.text} does not best account for the clinical presentation.`;
        }
      }

      res.json({
        question: {
          ...parsed,
          id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : `Q-${Date.now()}`,
          questionType:
            typeof parsed.questionType === 'string' && parsed.questionType.trim()
              ? parsed.questionType.trim()
              : 'single_best_answer',
          options: normalizedOptions,
          correctOptionId,
          incorrectExplanations,
          tags: Array.isArray(parsed.tags)
            ? parsed.tags.map((t) => String(t).trim()).filter(Boolean)
            : requestedTags,
          system,
          subject,
          difficulty,
        },
      });
    } catch (err) {
      console.error('Gemini question generation error:', err instanceof Error ? err.message : 'error');
      res.status(502).json({
        error: 'Failed to generate question via Gemini API.',
        fallbackRecommended: true,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Anki .apkg Imported Flashcards (READ: all users | IMPORT/DELETE: OWNER ONLY)
  // ---------------------------------------------------------------------------
  app.get('/api/apkg/decks', async (_req: Request, res: Response) => {
    try {
      const decks = await listStoredApkgDecks();
      res.json({ decks });
    } catch (err) {
      console.error('Failed to list imported .apkg decks:', err);
      res.status(500).json({ error: 'Failed to load imported decks.' });
    }
  });

  app.get('/api/apkg/decks/:deckId', async (req: Request, res: Response) => {
    const deckId = String(req.params.deckId || '').trim();
    try {
      const stored = await getStoredApkgDeck(deckId);
      if (!stored) {
        res.status(404).json({ error: 'Imported deck not found.' });
        return;
      }
      res.json(stored);
    } catch (err) {
      console.error('Failed to read imported .apkg deck:', err);
      res.status(500).json({ error: 'Failed to load deck cards.' });
    }
  });

  app.get('/api/apkg/media/:importId/:filename', async (req: Request, res: Response) => {
    const importId = String(req.params.importId || '').trim();
    const filename = String(req.params.filename || '').trim();
    try {
      const resolved = await resolveStoredApkgMedia(importId, filename);
      if (!resolved) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      createReadStream(resolved.filePath).pipe(res);
    } catch {
      res.status(404).end();
    }
  });

  app.post(
    '/api/admin/apkg/import',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    express.raw({
      type: ['application/octet-stream', 'application/zip', 'application/x-anki-package'],
      limit: `${Math.round(MAX_APKG_UPLOAD_BYTES / (1024 * 1024))}mb`,
    }),
    async (req: AuthedRequest, res: Response) => {
      try {
        let rawBuffer: Buffer | null = null;
        let fileName = 'imported-deck.apkg';
        let customDeckName = '';

        if (Buffer.isBuffer(req.body) && req.body.byteLength > 0) {
          rawBuffer = req.body;
          const headerName = req.headers['x-apkg-filename'];
          if (typeof headerName === 'string' && headerName.trim()) {
            try {
              fileName = decodeURIComponent(headerName.trim());
            } catch {
              fileName = headerName.trim();
            }
          }
          const headerDeckName = req.headers['x-apkg-deck-name'];
          if (typeof headerDeckName === 'string' && headerDeckName.trim()) {
            try {
              customDeckName = decodeURIComponent(headerDeckName.trim());
            } catch {
              customDeckName = headerDeckName.trim();
            }
          }
        } else if (req.body && typeof req.body === 'object') {
          const bodyObj = req.body as {
            fileName?: string;
            base64Data?: string;
            customDeckName?: string;
          };
          if (typeof bodyObj.fileName === 'string' && bodyObj.fileName.trim()) {
            fileName = bodyObj.fileName.trim();
          }
          if (typeof bodyObj.customDeckName === 'string' && bodyObj.customDeckName.trim()) {
            customDeckName = bodyObj.customDeckName.trim();
          }
          if (typeof bodyObj.base64Data === 'string' && bodyObj.base64Data.trim()) {
            const cleanB64 = bodyObj.base64Data.replace(/^data:[^;]+;base64,/, '').trim();
            rawBuffer = Buffer.from(cleanB64, 'base64');
          }
        }

        if (!rawBuffer || rawBuffer.byteLength === 0) {
          res.status(400).json({ error: 'No .apkg file payload received.' });
          return;
        }
        if (!fileName.toLowerCase().endsWith('.apkg')) {
          res.status(400).json({ error: 'Only .apkg Anki deck packages are accepted.' });
          return;
        }
        if (rawBuffer.byteLength > MAX_APKG_UPLOAD_BYTES) {
          res.status(413).json({
            error: `File exceeds maximum size limit (${Math.round(MAX_APKG_UPLOAD_BYTES / (1024 * 1024))} MB).`,
          });
          return;
        }

        const sqlJs = await getServerSqlJs();
        const parsed = await parseApkgBuffer(new Uint8Array(rawBuffer), {
          fileName,
          importedBy: req.user?.email || req.user?.id || 'owner',
          customDeckName: customDeckName || undefined,
          sqlJs,
        });

        const savedDecks = await saveParsedApkgResult(parsed);

        res.status(201).json({
          ok: true,
          importId: parsed.importId,
          fileName: parsed.fileName,
          deckCount: savedDecks.length,
          totalCards: parsed.totalCards,
          totalNotes: parsed.totalNotes,
          mediaCount: parsed.mediaCount,
          decks: savedDecks,
          warnings: parsed.warnings,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not import .apkg file.';
        console.error('Owner .apkg import failed:', message);
        res.status(400).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/admin/apkg/decks/:deckId',
    adminRateLimiter,
    requireSupabaseAuth,
    requireOwnerAuth,
    async (req: AuthedRequest, res: Response) => {
      const deckId = String(req.params.deckId || '').trim();
      try {
        const deleted = await deleteStoredApkgDeck(deckId);
        if (!deleted) {
          res.status(404).json({ error: 'Imported deck not found.' });
          return;
        }
        res.json({ ok: true, deletedDeckId: deckId });
      } catch (err) {
        console.error('Failed to delete imported .apkg deck:', err);
        res.status(500).json({ error: 'Failed to delete imported deck.' });
      }
    }
  );

  return app;
}

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    if (!HAS_EXPLICIT_SESSION_SECRET) {
      console.warn(
        SUPABASE_SERVICE_ROLE_KEY
          ? 'Production notice: SESSION_SECRET is not set; using domain-separated session encryption key derived from SUPABASE_SERVICE_ROLE_KEY.'
          : 'Production notice: SESSION_SECRET is not set; using ephemeral per-instance session encryption key.'
      );
    }
    if (!isSupabaseConfigured || !createServiceSupabaseClient()) {
      console.warn(
        'Production notice: Supabase credentials (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) are incomplete; cloud QBank/auth routes will fail closed (HTTP 503).'
      );
    }
  }

  const app = createApiApp();

  // =========================================================================
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC HOSTING
  // =========================================================================
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith(`${path.sep}manifest.webmanifest`)) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            res.setHeader('Access-Control-Allow-Origin', '*');
          } else if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            res.setHeader('Access-Control-Allow-Origin', '*');
          } else if (
            filePath.endsWith('.png') ||
            filePath.endsWith('.jpg') ||
            filePath.endsWith('.svg')
          ) {
            res.setHeader('Access-Control-Allow-Origin', '*');
          }
        },
      })
    );
    app.get('*', async (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      try {
        const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const serverInstance = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`StepFlow server listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const handleShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down StepFlow HTTP server gracefully...`);
    serverInstance.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(1);
    }, 10_000).unref();
  };
  process.once('SIGTERM', () => handleShutdown('SIGTERM'));
  process.once('SIGINT', () => handleShutdown('SIGINT'));
}

if (process.env.COURSOLOGY_TEST_NO_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
