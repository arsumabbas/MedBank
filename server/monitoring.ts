/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

export const ERROR_CODES = {
  AUTH_UNAUTHENTICATED: 'ERR_AUTH_UNAUTHENTICATED',
  AUTH_FORBIDDEN: 'ERR_AUTH_FORBIDDEN',
  PAY_UNCONFIGURED: 'ERR_PAY_UNCONFIGURED',
  PAY_SIGNATURE_INVALID: 'ERR_PAY_SIGNATURE_INVALID',
  PAY_AMOUNT_MISMATCH: 'ERR_PAY_AMOUNT_MISMATCH',
  PAY_CURRENCY_MISMATCH: 'ERR_PAY_CURRENCY_MISMATCH',
  PAY_DUPLICATE_EVENT: 'ERR_PAY_DUPLICATE_EVENT',
  PAY_OUT_OF_ORDER: 'ERR_PAY_OUT_OF_ORDER',
  PAY_CHECKOUT_FAILED: 'ERR_PAY_CHECKOUT_FAILED',
  SERIAL_VALIDATION: 'ERR_SERIAL_VALIDATION',
  SERIAL_REDEEM_FAILED: 'ERR_SERIAL_REDEEM_FAILED',
  SERIAL_RATE_LIMITED: 'ERR_SERIAL_RATE_LIMITED',
  MANUAL_PAY_VALIDATION: 'ERR_MANUAL_PAY_VALIDATION',
  MANUAL_PAY_STAFF_FORBIDDEN: 'ERR_MANUAL_PAY_STAFF_FORBIDDEN',
  EMAIL_UNCONFIGURED: 'ERR_EMAIL_UNCONFIGURED',
  EMAIL_DELIVERY: 'ERR_EMAIL_DELIVERY',
  QBANK_ENTITLEMENT: 'ERR_QBANK_ENTITLEMENT',
  STORAGE_UNAVAILABLE: 'ERR_STORAGE_UNAVAILABLE',
  CLIENT_RUNTIME: 'ERR_CLIENT_RUNTIME',
  INTERNAL_SERVER: 'ERR_INTERNAL_SERVER',
} as const;

export type ErrorCodeValue = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface OperationalEventRecord {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  category: string;
  errorCode: string | null;
  message: string;
  requestId: string | null;
  route: string | null;
  details: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|token|secret|cookie|authorization|api[_-]?key|service[_-]?role|credential|signature|rawbody|private[_-]?key|dsn|stem|explanation|notes?|serial[_-]?code|plaintext[_-]?serial|plain[_-]?serial|account[_-]?number|iban/i;

const MAX_BUFFER_EVENTS = 250;
const recentEvents: OperationalEventRecord[] = [];
const errorCounters = new Map<string, number>();
let serverStartedAt = new Date().toISOString();
let totalRequestsObserved = 0;
let total5xxObserved = 0;

export function maskEmail(email: string): string {
  const clean = email.trim();
  const at = clean.indexOf('@');
  if (at <= 1) return '***';
  return `${clean.slice(0, 2)}***${clean.slice(at)}`;
}

export function sanitizeStringSecrets(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, 'sb_[REDACTED]')
    .replace(/\bQB-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, 'QB-****-****-****-****')
    .slice(0, 800);
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeStringSecrets(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else if (/email/i.test(k) && typeof v === 'string') {
        out[k] = maskEmail(v);
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function resolveMonitoringDsnStatus(): {
  configured: boolean;
  provider: 'sentry_compatible' | 'none';
} {
  const dsn = (process.env.SENTRY_DSN || process.env.MONITORING_DSN || '').trim();
  if (!dsn || !dsn.startsWith('http')) {
    return { configured: false, provider: 'none' };
  }
  return { configured: true, provider: 'sentry_compatible' };
}

async function forwardToExternalMonitor(event: OperationalEventRecord): Promise<void> {
  if (event.level !== 'error') return;
  const dsn = (process.env.SENTRY_DSN || process.env.MONITORING_DSN || '').trim();
  if (!dsn || !dsn.startsWith('http')) return;
  try {
    const parsed = new URL(dsn);
    const projectId = parsed.pathname.replace(/\//g, '');
    const publicKey = parsed.username;
    if (!projectId || !publicKey) return;
    const storeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/store/`;
    await fetch(storeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=coursology-server/1.0`,
      },
      body: JSON.stringify({
        event_id: event.id.replace(/-/g, '').slice(0, 32),
        timestamp: event.timestamp,
        platform: 'node',
        level: event.level,
        environment: process.env.NODE_ENV || 'development',
        message: `${event.errorCode ? `[${event.errorCode}] ` : ''}${event.message}`,
        tags: {
          category: event.category,
          route: event.route || 'unknown',
        },
        extra: event.details,
      }),
    });
  } catch {
    // Monitoring forwarding must never break request execution
  }
}

export function recordOperationalEvent(params: {
  level: 'info' | 'warn' | 'error';
  category: string;
  errorCode?: string | null;
  message: string;
  requestId?: string | null;
  route?: string | null;
  details?: Record<string, unknown>;
  serviceClient?: SupabaseClient | null;
}): OperationalEventRecord {
  const sanitizedDetails = (redactSensitiveData(params.details || {}) || {}) as Record<
    string,
    unknown
  >;
  const event: OperationalEventRecord = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level: params.level,
    category: params.category,
    errorCode: params.errorCode || null,
    message: sanitizeStringSecrets(params.message),
    requestId: params.requestId || null,
    route: params.route || null,
    details: sanitizedDetails,
  };

  recentEvents.unshift(event);
  if (recentEvents.length > MAX_BUFFER_EVENTS) {
    recentEvents.length = MAX_BUFFER_EVENTS;
  }

  if (event.errorCode) {
    errorCounters.set(event.errorCode, (errorCounters.get(event.errorCode) || 0) + 1);
  }

  if (process.env.COURSOLOGY_SILENT_LOGS !== '1') {
    const line = JSON.stringify({
      ts: event.timestamp,
      lvl: event.level,
      cat: event.category,
      code: event.errorCode,
      reqId: event.requestId,
      route: event.route,
      msg: event.message,
      details: event.details,
    });
    if (event.level === 'error') {
      console.error(line);
    } else if (event.level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  if (params.serviceClient) {
    void Promise.resolve(
      params.serviceClient.from('app_operational_events').insert({
        level: event.level,
        category: event.category,
        error_code: event.errorCode,
        message: event.message,
        request_id: event.requestId,
        route: event.route,
        details: event.details,
        created_at: event.timestamp,
      })
    ).catch(() => {
      // Ignore if table not migrated yet
    });
  }

  void forwardToExternalMonitor(event);
  return event;
}

export function requestCorrelationMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID();
  (req as Request & { requestId?: string }).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  totalRequestsObserved += 1;
  const startedAt = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 500) {
      total5xxObserved += 1;
      recordOperationalEvent({
        level: 'error',
        category: 'http_5xx',
        errorCode: ERROR_CODES.INTERNAL_SERVER,
        message: `HTTP ${res.statusCode} on ${req.method} ${req.path}`,
        requestId,
        route: req.path,
        details: {
          method: req.method,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
        },
      });
    }
  });
  next();
}

export function getOperationalStatusSnapshot(): {
  startedAt: string;
  uptimeSeconds: number;
  totalRequests: number;
  total5xx: number;
  externalMonitoring: { configured: boolean; provider: string };
  errorCountsByCode: Record<string, number>;
  recentEvents: OperationalEventRecord[];
} {
  return {
    startedAt: serverStartedAt,
    uptimeSeconds: Math.floor(process.uptime()),
    totalRequests: totalRequestsObserved,
    total5xx: total5xxObserved,
    externalMonitoring: resolveMonitoringDsnStatus(),
    errorCountsByCode: Object.fromEntries(errorCounters.entries()),
    recentEvents: [...recentEvents],
  };
}

export function resetOperationalTelemetryForTests(): void {
  recentEvents.length = 0;
  errorCounters.clear();
  serverStartedAt = new Date().toISOString();
  totalRequestsObserved = 0;
  total5xxObserved = 0;
}
