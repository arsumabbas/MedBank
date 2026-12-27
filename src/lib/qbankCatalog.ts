/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LocalSQLiteQBank, RemoteQBankInfo, UnifiedQBankItem } from '../types.ts';

export type StepTrackFilter = 'all' | 'Step 1' | 'Step 2 CK' | 'Step 3';

export interface StandardQBankEdition {
  slug: string;
  name: string;
  step: 'Step 1' | 'Step 2 CK' | 'Step 3';
  provider: string;
  requiredPlan: 'basic' | 'pro' | 'king';
  description: string;
}

export const STANDARD_QBANK_EDITIONS: StandardQBankEdition[] = [
  {
    slug: 'uworld-usmle-step-1-2026',
    name: 'UWorld - USMLE STEP 1 2026',
    step: 'Step 1',
    provider: 'UWorld',
    requiredPlan: 'pro',
    description: 'Comprehensive USMLE Step 1 clinical vignettes and explanations (2026 edition).',
  },
  {
    slug: 'uworld-usmle-step-1-2025',
    name: 'UWorld - USMLE STEP 1 2025',
    step: 'Step 1',
    provider: 'UWorld',
    requiredPlan: 'basic',
    description: 'USMLE Step 1 clinical vignettes and explanations (2025 edition).',
  },
  {
    slug: 'amboss-step-1-2026',
    name: 'Amboss STEP 1 2026',
    step: 'Step 1',
    provider: 'AMBOSS',
    requiredPlan: 'pro',
    description: 'AMBOSS USMLE Step 1 question bank (2026 edition).',
  },
  {
    slug: 'passmedicine-2025',
    name: 'PassMedicine 2025',
    step: 'Step 1',
    provider: 'PassMedicine',
    requiredPlan: 'basic',
    description: 'PassMedicine medical exam question bank (2025 edition).',
  },
  {
    slug: 'uworld-usmle-step-2-2026',
    name: 'UWorld - USMLE STEP 2 2026',
    step: 'Step 2 CK',
    provider: 'UWorld',
    requiredPlan: 'pro',
    description: 'UWorld USMLE Step 2 CK clerkship and clinical diagnosis bank (2026 edition).',
  },
  {
    slug: 'uworld-usmle-step-2-2025',
    name: 'UWorld - USMLE STEP 2 2025',
    step: 'Step 2 CK',
    provider: 'UWorld',
    requiredPlan: 'basic',
    description: 'UWorld USMLE Step 2 CK clinical management bank (2025 edition).',
  },
  {
    slug: 'amboss-step-2-2026',
    name: 'Amboss STEP 2 2026',
    step: 'Step 2 CK',
    provider: 'AMBOSS',
    requiredPlan: 'pro',
    description: 'AMBOSS USMLE Step 2 CK question bank (2026 edition).',
  },
  {
    slug: 'uworld-usmle-step-3-2026',
    name: 'UWorld - USMLE STEP 3 2026',
    step: 'Step 3',
    provider: 'UWorld',
    requiredPlan: 'king',
    description: 'UWorld USMLE Step 3 outpatient and inpatient clinical bank (2026 edition).',
  },
  {
    slug: 'amboss-step-3-2026',
    name: 'Amboss STEP 3 2026',
    step: 'Step 3',
    provider: 'AMBOSS',
    requiredPlan: 'king',
    description: 'AMBOSS USMLE Step 3 question bank (2026 edition).',
  },
];

export function normalizeStepTrack(step?: string | null): 'Step 1' | 'Step 2 CK' | 'Step 3' {
  const s = (step || '').trim().toLowerCase();
  if (s.includes('2')) return 'Step 2 CK';
  if (s.includes('3')) return 'Step 3';
  return 'Step 1';
}

export function formatCatalogBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getPlanLabel(plan?: string | null): string {
  switch ((plan || '').toLowerCase()) {
    case 'free':
      return 'Free';
    case 'basic':
      return 'Basic';
    case 'plus':
    case 'pro':
      return 'Pro';
    case 'premium':
    case 'king':
      return 'King';
    default:
      return 'Paid';
  }
}

export function mergeCatalogAndLocalQBanks(params: {
  remoteQbanks: RemoteQBankInfo[];
  localQbanks: LocalSQLiteQBank[];
  activeQBankSlug: string | null;
  isOwner?: boolean;
}): UnifiedQBankItem[] {
  const { remoteQbanks, localQbanks, activeQBankSlug, isOwner = false } = params;
  const localMap = new Map(localQbanks.map((b) => [b.slug.toLowerCase(), b]));
  const itemsBySlug = new Map<string, UnifiedQBankItem>();

  for (const remote of remoteQbanks) {
    const slugKey = remote.slug.toLowerCase();
    const local = localMap.get(slugKey);
    const inferredFree =
      typeof remote.isFree === 'boolean'
        ? remote.isFree
        : remote.requiredPlan === 'free' || slugKey === 'mock-usmle-step1';
    const inferredPaid =
      typeof remote.isPaid === 'boolean' ? remote.isPaid : !inferredFree;
    const entitled = isOwner || remote.isEntitled === true || inferredFree;
    const locked = isOwner
      ? false
      : typeof remote.isLocked === 'boolean'
      ? remote.isLocked
      : !entitled;

    itemsBySlug.set(slugKey, {
      slug: remote.slug,
      name: remote.name,
      step: normalizeStepTrack(remote.step || local?.step),
      description: remote.description || local?.description || '',
      version: remote.version || local?.version || '1.0.0',
      questionCount:
        remote.questionCount > 0 ? remote.questionCount : local?.questionCount || 0,
      sizeBytes: remote.sizeBytes ?? local?.sizeBytes,
      updatedAt: remote.updatedAt || local?.updatedAt || new Date().toISOString(),
      requiredPlan: remote.requiredPlan ?? local?.requiredPlan ?? (inferredFree ? 'free' : null),
      isFree: inferredFree,
      isPaid: inferredPaid,
      isLocked: locked,
      isEntitled: entitled,
      isLocalSaved: Boolean(local),
      isActive: activeQBankSlug?.toLowerCase() === slugKey,
      source: remote.source,
      accessReason: remote.accessReason,
    });
  }

  for (const local of localQbanks) {
    const slugKey = local.slug.toLowerCase();
    if (itemsBySlug.has(slugKey)) continue;

    const reqPlan = local.requiredPlan ?? (slugKey === 'mock-usmle-step1' ? 'free' : null);
    const isFree =
      slugKey === 'mock-usmle-step1' ||
      reqPlan === 'free' ||
      slugKey.startsWith('mock-');
    const isPaid = !isFree;

    itemsBySlug.set(slugKey, {
      slug: local.slug,
      name: local.name,
      step: normalizeStepTrack(local.step),
      description: local.description || 'Saved offline SQLite database',
      version: local.version || '1.0.0',
      questionCount: local.questionCount,
      sizeBytes: local.sizeBytes,
      updatedAt: local.updatedAt || local.downloadedAt,
      requiredPlan: reqPlan,
      isFree,
      isPaid,
      isLocked: false,
      isEntitled: true,
      isLocalSaved: true,
      isActive: activeQBankSlug?.toLowerCase() === slugKey,
      source: 'local-sqlite',
      accessReason: isFree ? 'free_qbank' : 'local_vault',
    });
  }

  return Array.from(itemsBySlug.values()).sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    if (a.isLocked !== b.isLocked) return a.isLocked ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}

export function buildDisplayCatalogWithEditions(
  items: UnifiedQBankItem[],
  isOwner = false
): UnifiedQBankItem[] {
  const existingSlugs = new Set(items.map((item) => item.slug.toLowerCase()));
  const existingNames = new Set(items.map((item) => item.name.trim().toLowerCase()));

  const additions: UnifiedQBankItem[] = [];
  for (const edition of STANDARD_QBANK_EDITIONS) {
    if (
      existingSlugs.has(edition.slug.toLowerCase()) ||
      existingNames.has(edition.name.trim().toLowerCase())
    ) {
      continue;
    }
    additions.push({
      slug: edition.slug,
      name: edition.name,
      step: edition.step,
      description: edition.description,
      version: '1.0.0',
      questionCount: 0,
      updatedAt: '',
      requiredPlan: edition.requiredPlan,
      isFree: false,
      isPaid: true,
      isLocked: !isOwner,
      isEntitled: isOwner,
      isLocalSaved: false,
      isActive: false,
      isComingSoon: true,
      source: 'supabase-table',
      accessReason: 'pending_upload',
    });
  }

  return [...items, ...additions];
}
