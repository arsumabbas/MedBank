/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { isVerifiedOwner, parseOwnerConfig } from './ownerAuth.ts';

export type AppUserRole = 'owner' | 'payment_staff' | 'student';

export interface StaffPermissions {
  reviewPayments: boolean;
  issueSerials: boolean;
  assignSerials: boolean;
  revokeSerials: boolean;
}

export interface ResolvedActorRole {
  role: AppUserRole;
  isOwner: boolean;
  isPaymentStaff: boolean;
  permissions: StaffPermissions;
}

export interface StaffAuthedRequest extends Request {
  user?: User;
  accessToken?: string;
  actorRole?: ResolvedActorRole;
}

const DEFAULT_STAFF_PERMISSIONS: StaffPermissions = {
  reviewPayments: true,
  issueSerials: true,
  assignSerials: true,
  revokeSerials: true,
};

const NO_STAFF_PERMISSIONS: StaffPermissions = {
  reviewPayments: false,
  issueSerials: false,
  assignSerials: false,
  revokeSerials: false,
};

export function normalizeStaffPermissions(raw: unknown): StaffPermissions {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STAFF_PERMISSIONS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    reviewPayments:
      typeof obj.reviewPayments === 'boolean'
        ? obj.reviewPayments
        : typeof obj.review_payments === 'boolean'
        ? obj.review_payments
        : true,
    issueSerials:
      typeof obj.issueSerials === 'boolean'
        ? obj.issueSerials
        : typeof obj.issue_serials === 'boolean'
        ? obj.issue_serials
        : true,
    assignSerials:
      typeof obj.assignSerials === 'boolean'
        ? obj.assignSerials
        : typeof obj.assign_serials === 'boolean'
        ? obj.assign_serials
        : true,
    revokeSerials:
      typeof obj.revokeSerials === 'boolean'
        ? obj.revokeSerials
        : typeof obj.revoke_serials === 'boolean'
        ? obj.revoke_serials
        : true,
  };
}

/**
 * Authoritatively resolves an authenticated user's role on the server.
 * Never trusts client-supplied metadata, headers, or body claims.
 */
export async function resolveActorRole(
  serviceClient: SupabaseClient | null,
  user: User | null | undefined
): Promise<ResolvedActorRole> {
  if (!user || !user.id) {
    return {
      role: 'student',
      isOwner: false,
      isPaymentStaff: false,
      permissions: { ...NO_STAFF_PERMISSIONS },
    };
  }

  const ownerConfig = parseOwnerConfig(process.env);
  if (isVerifiedOwner(user, ownerConfig)) {
    return {
      role: 'owner',
      isOwner: true,
      isPaymentStaff: false,
      permissions: { ...DEFAULT_STAFF_PERMISSIONS },
    };
  }

  if (serviceClient) {
    try {
      const { data, error } = await serviceClient
        .from('staff_roles')
        .select('role, is_active, permissions')
        .eq('user_id', user.id)
        .maybeSingle();

      if (
        !error &&
        data &&
        data.is_active === true &&
        String(data.role || '').toLowerCase() === 'payment_staff'
      ) {
        return {
          role: 'payment_staff',
          isOwner: false,
          isPaymentStaff: true,
          permissions: normalizeStaffPermissions(data.permissions),
        };
      }
    } catch {
      // Fail closed as student if staff_roles lookup fails or table does not exist yet
    }
  }

  return {
    role: 'student',
    isOwner: false,
    isPaymentStaff: false,
    permissions: { ...NO_STAFF_PERMISSIONS },
  };
}

export function createRequireStaffOrOwnerMiddleware(
  getServiceClient: () => SupabaseClient | null
) {
  return async (
    req: StaffAuthedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.user || !req.user.id || !req.accessToken) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({
        error: 'Staff authorization service requires SUPABASE_SERVICE_ROLE_KEY.',
      });
      return;
    }

    const ownerConfig = parseOwnerConfig(process.env);
    if (!ownerConfig.isValid) {
      res.status(500).json({ error: 'Owner authorization is misconfigured on the server.' });
      return;
    }

    const resolved = await resolveActorRole(serviceClient, req.user);
    if (!resolved.isOwner && !resolved.isPaymentStaff) {
      res.status(403).json({
        error: 'Payment verification staff or owner privileges are required for this action.',
      });
      return;
    }

    req.actorRole = resolved;
    next();
  };
}
