/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NextFunction, Request, Response } from 'express';
import type { User } from '@supabase/supabase-js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OwnerConfig {
  emails: Set<string>;
  userIds: Set<string>;
  isValid: boolean;
  isConfigured: boolean;
  invalidReasons: string[];
}

export interface OwnerAuthedRequest extends Request {
  user?: User;
  accessToken?: string;
}

export function parseOwnerConfig(env: {
  OWNER_EMAILS?: string;
  OWNER_USER_IDS?: string;
} = process.env): OwnerConfig {
  const emails = new Set<string>();
  const userIds = new Set<string>();
  const invalidReasons: string[] = [];

  const rawEmails =
    typeof env.OWNER_EMAILS === 'string' ? env.OWNER_EMAILS.trim() : '';
  const rawUserIds =
    typeof env.OWNER_USER_IDS === 'string' ? env.OWNER_USER_IDS.trim() : '';

  if (rawEmails.length > 0) {
    const tokens = rawEmails
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0);

    if (tokens.length === 0) {
      invalidReasons.push('OWNER_EMAILS contains no valid email entries.');
    } else {
      for (const token of tokens) {
        if (!EMAIL_PATTERN.test(token)) {
          invalidReasons.push('OWNER_EMAILS contains a malformed email address.');
          break;
        }
        emails.add(token);
      }
    }
  }

  if (rawUserIds.length > 0) {
    const tokens = rawUserIds
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0);

    if (tokens.length === 0) {
      invalidReasons.push('OWNER_USER_IDS contains no valid UUID entries.');
    } else {
      for (const token of tokens) {
        if (!UUID_PATTERN.test(token)) {
          invalidReasons.push('OWNER_USER_IDS contains a malformed UUID.');
          break;
        }
        userIds.add(token);
      }
    }
  }

  const isValid = invalidReasons.length === 0;
  const isConfigured = isValid && (emails.size > 0 || userIds.size > 0);

  if (!isValid) {
    emails.clear();
    userIds.clear();
  }

  return {
    emails,
    userIds,
    isValid,
    isConfigured,
    invalidReasons,
  };
}

export function isVerifiedOwner(
  user: User | null | undefined,
  config: OwnerConfig = parseOwnerConfig(process.env)
): boolean {
  if (!user || !config.isValid || !config.isConfigured) {
    return false;
  }

  const verifiedUserId =
    typeof user.id === 'string' ? user.id.trim().toLowerCase() : '';
  if (
    verifiedUserId &&
    UUID_PATTERN.test(verifiedUserId) &&
    config.userIds.has(verifiedUserId)
  ) {
    return true;
  }

  const verifiedEmail =
    typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  const emailConfirmedAt =
    typeof user.email_confirmed_at === 'string'
      ? user.email_confirmed_at.trim()
      : '';

  if (verifiedEmail && emailConfirmedAt.length > 0 && config.emails.has(verifiedEmail)) {
    return true;
  }

  return false;
}

export function requireOwnerAuth(
  req: OwnerAuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user || !req.user.id || !req.accessToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const config = parseOwnerConfig(process.env);
  if (!config.isValid) {
    console.error('Invalid server owner authorization configuration:', config.invalidReasons.join(' '));
    res.status(500).json({ error: 'Owner authorization is misconfigured on the server.' });
    return;
  }

  if (!isVerifiedOwner(req.user, config)) {
    res.status(403).json({ error: 'Owner privileges are required for this action.' });
    return;
  }

  next();
}
