/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NextFunction, Request, Response } from 'express';

function parseAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const addUrlOrigin = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      try {
        origins.add(new URL(cleaned).origin.toLowerCase());
      } catch {
        // ignore invalid origin strings
      }
    }
  };
  addUrlOrigin(process.env.ALLOWED_ORIGINS);
  addUrlOrigin(process.env.APP_URL);
  return origins;
}

export function isOriginAllowed(req: Request, originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin.toLowerCase();
  } catch {
    return false;
  }

  const configured = parseAllowedOrigins();
  if (configured.has(parsedOrigin)) {
    return true;
  }

  const hostHeader = (
    (req.headers['x-forwarded-host'] as string | undefined) ||
    req.headers.host ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (hostHeader) {
    try {
      if (new URL(parsedOrigin).host.toLowerCase() === hostHeader) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

const PUBLIC_PWA_CORS_PATHS = new Set([
  '/manifest.webmanifest',
  '/manifest.json',
  '/sw.js',
  '/dev-sw.js',
  '/.well-known/assetlinks.json',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
]);

function isPublicPwaAssetPath(reqPath: string): boolean {
  const lower = reqPath.toLowerCase();
  return PUBLIC_PWA_CORS_PATHS.has(lower) || lower.startsWith('/screenshots/');
}

export function strictCorsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (
    (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') &&
    isPublicPwaAssetPath(req.path)
  ) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  if (!isOriginAllowed(req, origin)) {
    if (req.path.startsWith('/api/')) {
      res.status(403).json({ error: 'Cross-origin request denied by CORS policy.' });
      return;
    }
    next();
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With'
  );
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PATCH, PUT, DELETE, OPTIONS'
  );

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export function staticQBankGuardMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const cleanPath = req.path.toLowerCase();
  if (cleanPath.startsWith('/api/')) {
    next();
    return;
  }

  if (
    /\.(sqlite|sqlite3|db)$/i.test(cleanPath) ||
    cleanPath.startsWith('/qbank-output/') ||
    cleanPath.startsWith('/scripts/')
  ) {
    res.status(403).json({
      error:
        'Direct static access to QBank database files is disabled. Use authenticated API endpoints.',
    });
    return;
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  getMax: () => number;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const max = options.getMax();
    if (!Number.isFinite(max) || max <= 0) {
      next();
      return;
    }

    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) buckets.delete(key);
      }
    }

    const ip =
      ((req.headers['x-forwarded-for'] as string | undefined) || '')
        .split(',')[0]
        .trim() ||
      req.ip ||
      'unknown';
    const key = `${options.name}:${ip}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
