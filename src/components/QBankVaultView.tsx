/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Database,
  CloudDownload,
  CheckCircle2,
  Trash2,
  Upload,
  Download,
  RefreshCw,
  LogIn,
  LogOut,
  HardDrive,
  Layers,
  Send,
  Activity,
  Lock,
  ShieldCheck,
  History,
  Settings,
  Users,
  Search,
  AlertTriangle,
  Sparkles,
  FileCheck2,
  CreditCard,
  KeyRound,
  X,
} from 'lucide-react';
import {
  AdminSubscriptionUser,
  AuthUser,
  ExamQuestion,
  LocalSQLiteQBank,
  PaymentConfigResponse,
  QBankVersionEntry,
  RemoteQBankInfo,
  SqliteInspectReport,
  SubscriptionAuditLogEntry,
} from '../types';
import {
  ParsedSQLiteQBank,
  buildQBankSqliteBytes,
  parseQBankSqliteBytes,
  stripUserProgressFromSqliteBytes,
} from '../lib/sqliteEngine';
import {
  saveLocalQBank,
  loadLocalQBankBytes,
  deleteLocalQBank,
  estimateVaultStorage,
} from '../lib/localVault';
import { authFetch } from '../lib/authClient';
import { OwnerBillingPanel } from './OwnerBillingPanel';
import { OwnerManualAdminPanel } from './OwnerManualAdminPanel';
import { getPlanLabel } from '../lib/qbankCatalog';
import { PlanTierBadge } from './PlanTierBadge';

interface QBankVaultViewProps {
  authUser: AuthUser | null;
  supabaseConfigured: boolean;
  localQBanks: LocalSQLiteQBank[];
  activeQBankSlug: string | null;
  currentQuestions: ExamQuestion[];
  selectedStep: 'Step 1' | 'Step 2 CK' | 'Step 3';
  onOpenAuth: () => void;
  onLogout: () => void;
  onSessionInvalid?: () => void;
  onRefreshLocalVault: () => Promise<void>;
  onActivateQBank: (
    slug: string,
    questions: ExamQuestion[],
    name: string,
    progress?: ParsedSQLiteQBank['progress']
  ) => void;
  onStartStudying?: () => void;
  onOpenSubscription?: () => void;
  onNotify: (msg: string) => void;
  isDark?: boolean;
  initialInspectReport?: SqliteInspectReport | null;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function readResponseBytesWithProgress(
  resp: Response,
  onProgress: (loadedBytes: number, totalBytes: number | null) => void
): Promise<Uint8Array> {
  const lenHeader = resp.headers.get('Content-Length');
  const totalBytes = lenHeader ? Number(lenHeader) : null;
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    onProgress(buf.byteLength, buf.byteLength);
    return buf;
  }

  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onProgress(loaded, totalBytes);
    }
  }
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export const QBankVaultView: React.FC<QBankVaultViewProps> = ({
  authUser,
  supabaseConfigured,
  localQBanks,
  activeQBankSlug,
  currentQuestions,
  selectedStep,
  onOpenAuth,
  onLogout,
  onSessionInvalid,
  onRefreshLocalVault,
  onActivateQBank,
  onStartStudying,
  onOpenSubscription,
  onNotify,
  isDark,
  initialInspectReport = null,
}) => {
  const [remoteQBanks, setRemoteQBanks] = useState<RemoteQBankInfo[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [downloadingSlug, setDownloadingSlug] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{
    loaded: number;
    total: number | null;
  } | null>(null);
  const [publishingSlug, setPublishingSlug] = useState<string | null>(null);
  const [syncingBuiltIn, setSyncingBuiltIn] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{
    configured: boolean;
    connected: boolean;
    authenticated?: boolean;
    userEmail?: string;
    urlHost?: string;
    schemaReady: boolean;
    bucketReady: boolean;
    message: string;
  } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [storageEstimate, setStorageEstimate] = useState<{
    usageBytes: number | null;
    quotaBytes: number | null;
  }>({ usageBytes: null, quotaBytes: null });
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);

  // Student upgrade / billing configuration view
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse | null>(null);
  const [loadingPaymentConfig, setLoadingPaymentConfig] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);

  // Owner Administration State (visible & active ONLY when isOwner === true)
  const [ownerSection, setOwnerSection] = useState<
    'qbanks' | 'subscriptions' | 'manual-licensing' | 'billing'
  >('qbanks');
  const [inspectFileBytes, setInspectFileBytes] = useState<Uint8Array | null>(null);
  const [inspectReport, setInspectReport] = useState<SqliteInspectReport | null>(
    initialInspectReport
  );
  const [inspectingFile, setInspectingFile] = useState(false);
  const [publishForm, setPublishForm] = useState({
    slug: '',
    name: '',
    step: 'Step 1',
    version: '1.0.0',
    description: '',
    requiredPlan: 'basic' as 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king',
    isPublished: true,
    releaseNotes: '',
    overwriteVersion: false,
  });
  const [publishingInspectFile, setPublishingInspectFile] = useState(false);

  const [versionsModalSlug, setVersionsModalSlug] = useState<string | null>(null);
  const [versionsList, setVersionsList] = useState<QBankVersionEntry[]>([]);
  const [activeCatalogVersion, setActiveCatalogVersion] = useState<string | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const [editingBank, setEditingBank] = useState<RemoteQBankInfo | null>(null);
  const [savingBankConfig, setSavingBankConfig] = useState(false);
  const [pushTargetLocal, setPushTargetLocal] = useState<LocalSQLiteQBank | null>(null);
  const [pushTargetPlan, setPushTargetPlan] = useState<'basic' | 'pro' | 'king'>('basic');

  // Owner Subscriptions Manager State
  const [subSearch, setSubSearch] = useState('');
  const [subUsers, setSubUsers] = useState<AdminSubscriptionUser[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [subsError, setSubsError] = useState<string | null>(null);
  const [editingSubUser, setEditingSubUser] = useState<AdminSubscriptionUser | null>(null);
  const [subEditForm, setSubEditForm] = useState({
    action: 'update' as 'update' | 'grant_plan' | 'revoke' | 'suspend' | 'reactivate',
    planName: 'Free',
    status: 'active',
    expiresAt: '',
    allowedQbanksText: '',
    reason: '',
  });
  const [savingSubEdit, setSavingSubEdit] = useState(false);
  const [auditUser, setAuditUser] = useState<AdminSubscriptionUser | null>(null);
  const [auditLogs, setAuditLogs] = useState<SubscriptionAuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const ownerInspectInputRef = useRef<HTMLInputElement>(null);

  const isOwner = authUser?.isOwner === true;

  useEffect(() => {
    void estimateVaultStorage().then(setStorageEstimate);
  }, [localQBanks.length]);

  const checkSupabaseHealth = async (alsoRefreshCatalog = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setHealthStatus({
        configured: supabaseConfigured,
        connected: false,
        authenticated: Boolean(authUser),
        userEmail: authUser?.email,
        schemaReady: false,
        bucketReady: false,
        message: 'Offline mode — local SQLite QBanks remain available below.',
      });
      return;
    }

    if (!authUser) {
      setHealthStatus({
        configured: supabaseConfigured,
        connected: false,
        authenticated: false,
        schemaReady: false,
        bucketReady: false,
        message: supabaseConfigured
          ? 'Sign in to verify cloud QBank sync & eligible downloads.'
          : 'Cloud QBank sync is unavailable. Local offline QBanks remain active.',
      });
      if (alsoRefreshCatalog && supabaseConfigured) {
        onOpenAuth();
      }
      return;
    }

    setCheckingHealth(true);
    try {
      const resp = await authFetch('/api/supabase/health');
      const data = await resp.json();
      if (resp.status === 401 || !data.authenticated) {
        onSessionInvalid?.();
        setHealthStatus({
          configured: supabaseConfigured,
          connected: false,
          authenticated: false,
          schemaReady: false,
          bucketReady: false,
          message: 'Your session expired. Please sign in again.',
        });
        setRemoteError('Your session expired or was not verified. Please sign in again.');
        return;
      }

      setHealthStatus(data);
      setRemoteError(null);
      if (alsoRefreshCatalog) {
        await fetchRemoteQBanks();
      }
    } catch {
      setHealthStatus({
        configured: supabaseConfigured,
        connected: false,
        authenticated: Boolean(authUser),
        userEmail: authUser?.email,
        schemaReady: false,
        bucketReady: false,
        message: 'Could not reach server health endpoint.',
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    if (authUser && (typeof navigator === 'undefined' || navigator.onLine)) {
      setRemoteError(null);
      void checkSupabaseHealth(false);
      void fetchRemoteQBanks();
    } else if (!authUser) {
      setHealthStatus(null);
      setRemoteQBanks([]);
    }
  }, [authUser, supabaseConfigured]);

  const fetchRemoteQBanks = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setRemoteError('You are currently offline. Local SQLite databases below remain fully functional.');
      return;
    }
    if (!authUser) {
      onOpenAuth();
      return;
    }
    setLoadingRemote(true);
    setRemoteError(null);
    try {
      const resp = await authFetch('/api/qbanks');
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401) {
          onSessionInvalid?.();
        }
        setRemoteError(data.error || 'Could not fetch hosted QBanks.');
        setRemoteQBanks([]);
      } else {
        setRemoteQBanks(data.qbanks || []);
      }
    } catch {
      setRemoteError('Network error contacting server.');
    } finally {
      setLoadingRemote(false);
    }
  };

  const openUpgradeInfo = async () => {
    setShowUpgradeModal(true);
    setCheckoutNotice(null);
    setLoadingPaymentConfig(true);
    try {
      const resp = await authFetch('/api/payments/config');
      if (resp.ok) {
        const data = (await resp.json()) as PaymentConfigResponse;
        setPaymentConfig(data);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingPaymentConfig(false);
    }
  };

  const handleRequestPlanCheckout = async (planTier: string) => {
    setCheckoutNotice(null);
    try {
      const resp = await authFetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planTier }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setCheckoutNotice(data.message || data.error || 'Online checkout is not active.');
      } else if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      } else if (data.message) {
        setCheckoutNotice(data.message);
      }
    } catch {
      setCheckoutNotice('Unable to reach payment configuration service.');
    }
  };

  const handleSyncActiveQuestionsToSupabase = async () => {
    if (!authUser) {
      onOpenAuth();
      return;
    }
    if (authUser.isOwner !== true) return;
    setSyncingBuiltIn(true);
    setRemoteError(null);
    const slug = `coursology-${selectedStep.toLowerCase().replace(/\s+/g, '-')}`;
    const name = `StepFlow USMLE ${selectedStep} QBank`;
    try {
      const resp = await authFetch('/api/qbanks/sync-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          name,
          step: selectedStep,
          description: `Comprehensive USMLE ${selectedStep} question bank organized by Organ System & Subject (${currentQuestions.length} clinical vignettes)`,
          version: '1.1.0',
          questions: currentQuestions,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401) {
          onSessionInvalid?.();
        }
        setRemoteError(data.error || 'Failed to push questions to Supabase.');
      } else {
        onNotify(`Synced ${data.questionCount} questions & ${slug}.sqlite to Supabase!`);
        await fetchRemoteQBanks();
      }
    } catch {
      setRemoteError('Network error while syncing questions to Supabase.');
    } finally {
      setSyncingBuiltIn(false);
    }
  };

  const handleSeedUWorldSample = async () => {
    if (!authUser) {
      onOpenAuth();
      return;
    }
    if (authUser.isOwner !== true) return;
    setSeedingSample(true);
    setRemoteError(null);
    try {
      const resp = await authFetch('/api/qbanks/seed-uworld-sample', {
        method: 'POST',
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401) {
          onSessionInvalid?.();
        }
        setRemoteError(data.error || 'Failed to upload uworld-sample.sqlite to Supabase.');
      } else {
        onNotify(`Uploaded uworld-sample.sqlite (${data.questionCount} Qs) to Supabase!`);
        await fetchRemoteQBanks();
        await handleDownloadFromSupabase({
          slug: data.slug || 'uworld-sample',
          name: data.name || 'UWorld Sample QBank (Step 1)',
          step: data.step || 'Step 1',
          description: 'UWorld-style USMLE Step 1 sample SQLite QBank',
          version: '1.0.0',
          questionCount: data.questionCount || 32,
          sizeBytes: data.sizeBytes,
          source: 'supabase-storage',
          updatedAt: new Date().toISOString(),
        });
      }
    } catch {
      setRemoteError('Network error while uploading uworld-sample.sqlite to Supabase.');
    } finally {
      setSeedingSample(false);
    }
  };

  const handleDownloadFromSupabase = async (remote: RemoteQBankInfo) => {
    if (!authUser) {
      onOpenAuth();
      return;
    }
    setDownloadingSlug(remote.slug);
    setDownloadProgress({ loaded: 0, total: remote.sizeBytes || null });
    setRemoteError(null);

    try {
      const resp = await authFetch(
        `/api/qbanks/${encodeURIComponent(remote.slug)}/download`
      );
      if (!resp.ok) {
        if (resp.status === 401) {
          onSessionInvalid?.();
        }
        const errData = await resp.json().catch(() => ({}));
        setRemoteError(errData.error || `Failed to download ${remote.name}.`);
        return;
      }

      const bytes = await readResponseBytesWithProgress(resp, (loaded, total) => {
        setDownloadProgress({ loaded, total: total || remote.sizeBytes || null });
      });

      const parsed = await parseQBankSqliteBytes(bytes, remote.slug, remote.name);

      const localMeta: LocalSQLiteQBank = {
        slug: parsed.meta.slug || remote.slug,
        name: parsed.meta.name || remote.name,
        step: parsed.meta.step || remote.step,
        description: parsed.meta.description || remote.description,
        version: parsed.meta.version || remote.version,
        questionCount: parsed.questions.length,
        sizeBytes: bytes.byteLength,
        downloadedAt: new Date().toISOString(),
        updatedAt: parsed.meta.updatedAt || remote.updatedAt,
        requiredPlan: remote.requiredPlan ?? null,
      };

      await saveLocalQBank(localMeta, bytes);
      await onRefreshLocalVault();

      if (parsed.questions.length > 0) {
        onActivateQBank(localMeta.slug, parsed.questions, localMeta.name, parsed.progress);
      }

      onNotify(
        `Downloaded "${localMeta.name}" and loaded ${parsed.questions.length} questions into app.`
      );
    } catch (err) {
      console.error('Download SQLite error:', err);
      setRemoteError('Failed to parse or store downloaded SQLite database.');
    } finally {
      setDownloadingSlug(null);
      setDownloadProgress(null);
    }
  };

  const handleActivateLocal = async (local: LocalSQLiteQBank) => {
    try {
      const bytes = await loadLocalQBankBytes(local.slug);
      if (!bytes) {
        onNotify('Local SQLite file not found on device.');
        return;
      }
      const parsed = await parseQBankSqliteBytes(bytes, local.slug, local.name);
      onActivateQBank(local.slug, parsed.questions, local.name, parsed.progress);
      onNotify(`Loaded "${local.name}" (${parsed.questions.length} Qs) from device SQLite.`);
    } catch {
      onNotify('Failed to open local SQLite database.');
    }
  };

  const handleExportLocalSqlite = async (local: LocalSQLiteQBank) => {
    if (!isOwner) {
      onNotify('Only app owners can export QBank databases.');
      return;
    }
    const rawBytes = await loadLocalQBankBytes(local.slug);
    if (!rawBytes) return;
    const { bytes } = await stripUserProgressFromSqliteBytes(rawBytes);
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.sqlite3',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${local.slug}.sqlite`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveBuiltInToLocalSqlite = async () => {
    if (!isOwner) {
      onNotify('Only app owners can export or save standalone SQLite databases.');
      return;
    }
    const slug = `coursology-${selectedStep.toLowerCase().replace(/\s+/g, '-')}`;
    const name = `StepFlow USMLE ${selectedStep} QBank`;
    const bytes = await buildQBankSqliteBytes(
      {
        slug,
        name,
        step: selectedStep,
        description: `Offline SQLite QBank (${currentQuestions.length} clinical vignettes)`,
        version: '1.0.0',
      },
      currentQuestions
    );
    await saveLocalQBank(
      {
        slug,
        name,
        step: selectedStep,
        description: `Offline SQLite QBank (${currentQuestions.length} clinical vignettes)`,
        version: '1.0.0',
        questionCount: currentQuestions.length,
        sizeBytes: bytes.byteLength,
        downloadedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      bytes
    );
    await onRefreshLocalVault();
    onNotify(`Saved ${currentQuestions.length} questions into local device SQLite (${slug}.sqlite).`);
  };

  const handleImportSqliteFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (!isOwner) {
      onNotify('Only app owners can import QBank databases.');
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const fallbackSlug = file.name
        .replace(/\.(sqlite|db)$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-');
      const parsed = await parseQBankSqliteBytes(
        bytes,
        fallbackSlug,
        file.name.replace(/\.(sqlite|db)$/i, '')
      );
      const localMeta: LocalSQLiteQBank = {
        slug: parsed.meta.slug,
        name: parsed.meta.name,
        step: parsed.meta.step,
        description: parsed.meta.description || 'Imported local SQLite QBank',
        version: parsed.meta.version,
        questionCount: parsed.questions.length,
        sizeBytes: bytes.byteLength,
        downloadedAt: new Date().toISOString(),
        updatedAt: parsed.meta.updatedAt,
      };
      await saveLocalQBank(localMeta, bytes);
      await onRefreshLocalVault();
      if (parsed.questions.length > 0) {
        onActivateQBank(localMeta.slug, parsed.questions, localMeta.name, parsed.progress);
      }
      onNotify(
        `Imported "${localMeta.name}" (${parsed.questions.length} questions) into device SQLite.`
      );
    } catch {
      onNotify('Invalid SQLite QBank file.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePublishToSupabase = async (
    local: LocalSQLiteQBank,
    selectedPlan: 'basic' | 'pro' | 'king' = 'basic'
  ) => {
    if (!authUser) {
      onOpenAuth();
      return;
    }
    if (authUser.isOwner !== true) return;
    setPublishingSlug(local.slug);
    try {
      const rawBytes = await loadLocalQBankBytes(local.slug);
      if (!rawBytes) return;
      const { bytes } = await stripUserProgressFromSqliteBytes(rawBytes);
      const parsed = await parseQBankSqliteBytes(bytes, local.slug, local.name);
      const resp = await authFetch('/api/qbanks/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: local.slug,
          name: local.name,
          step: local.step,
          description: local.description,
          version: local.version,
          requiredPlan: selectedPlan,
          questionCount: local.questionCount,
          sqliteBase64: uint8ToBase64(bytes),
          questions: parsed.questions,
          overwriteVersion: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401) {
          onSessionInvalid?.();
        }
        setRemoteError(data.error || 'Failed to publish to Supabase.');
      } else {
        if (Array.isArray(data.warnings) && data.warnings.length > 0) {
          onNotify(
            `Uploaded "${local.slug}.sqlite" to Supabase Storage (${data.warnings[0]}).`
          );
        } else {
          onNotify(`Published "${local.slug}.sqlite" to Supabase Storage!`);
        }
        await fetchRemoteQBanks();
      }
    } catch {
      setRemoteError('Network error while publishing to Supabase.');
    } finally {
      setPublishingSlug(null);
    }
  };

  const confirmAndDeleteLocal = async (slug: string) => {
    await deleteLocalQBank(slug);
    await onRefreshLocalVault();
    setConfirmDeleteSlug(null);
    onNotify(`Removed "${slug}" from device storage.`);
  };

  // Owner QBank Inspect & Non-Destructive Publish handlers
  const handleInspectSqliteUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwner) return;
    setInspectingFile(true);
    setRemoteError(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      setInspectFileBytes(bytes);

      const resp = await authFetch('/api/qbanks/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sqliteBase64: uint8ToBase64(bytes) }),
      });
      const reportData = (await resp.json()) as Partial<SqliteInspectReport> & {
        error?: string;
      };
      if (!resp.ok || typeof reportData.valid !== 'boolean') {
        setRemoteError(reportData.error || 'Failed to inspect SQLite database.');
        setInspectReport(null);
      } else {
        const report = reportData as SqliteInspectReport;
        setInspectReport(report);
        const fallbackSlug = file.name
          .replace(/\.(sqlite3?|db)$/i, '')
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '-');
        setPublishForm({
          slug: report.meta?.slug || fallbackSlug,
          name: report.meta?.name || file.name.replace(/\.(sqlite3?|db)$/i, ''),
          step: report.meta?.step || 'Step 1',
          version: report.meta?.version || '1.0.0',
          description: report.meta?.description || '',
          requiredPlan: 'basic',
          isPublished: true,
          releaseNotes: '',
          overwriteVersion: false,
        });
      }
    } catch {
      setRemoteError('Error reading or inspecting SQLite file.');
    } finally {
      setInspectingFile(false);
      e.target.value = '';
    }
  };

  const handlePublishInspectedSqlite = async () => {
    if (!isOwner || !inspectFileBytes || !inspectReport?.valid) return;
    setPublishingInspectFile(true);
    setRemoteError(null);
    try {
      const resp = await authFetch('/api/qbanks/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: publishForm.slug.trim().toLowerCase(),
          name: publishForm.name.trim(),
          step: publishForm.step,
          description: publishForm.description,
          version: publishForm.version.trim() || '1.0.0',
          requiredPlan: publishForm.requiredPlan,
          isPublished: publishForm.isPublished,
          releaseNotes: publishForm.releaseNotes.trim() || undefined,
          overwriteVersion: publishForm.overwriteVersion,
          sqliteBase64: uint8ToBase64(inspectFileBytes),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setRemoteError(data.error || 'Failed to publish QBank.');
      } else {
        onNotify(`Published ${publishForm.slug} v${publishForm.version} cleanly.`);
        setInspectFileBytes(null);
        setInspectReport(null);
        await fetchRemoteQBanks();
      }
    } catch {
      setRemoteError('Network error while publishing inspected SQLite.');
    } finally {
      setPublishingInspectFile(false);
    }
  };

  const handleOpenVersions = async (slug: string) => {
    if (!isOwner) return;
    setVersionsModalSlug(slug);
    setLoadingVersions(true);
    setVersionsList([]);
    setActiveCatalogVersion(null);
    try {
      const resp = await authFetch(`/api/qbanks/${encodeURIComponent(slug)}/versions`);
      const data = await resp.json();
      if (resp.ok) {
        setVersionsList(data.versions || []);
        setActiveCatalogVersion(
          data.catalog?.active_version || data.catalog?.version || null
        );
      }
    } catch {
      // ignore
    } finally {
      setLoadingVersions(false);
    }
  };

  const handleSaveBankConfig = async () => {
    if (!isOwner || !editingBank) return;
    setSavingBankConfig(true);
    try {
      const resp = await authFetch(
        `/api/qbanks/${encodeURIComponent(editingBank.slug)}/config`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: editingBank.name,
            step: editingBank.step,
            description: editingBank.description,
            requiredPlan: editingBank.requiredPlan || 'basic',
            isPublished: editingBank.isPublished !== false,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setRemoteError(data.error || 'Could not update QBank configuration.');
      } else {
        onNotify(`Updated ${editingBank.slug} catalog configuration.`);
        setEditingBank(null);
        await fetchRemoteQBanks();
      }
    } catch {
      setRemoteError('Network error updating QBank configuration.');
    } finally {
      setSavingBankConfig(false);
    }
  };

  const handleRollbackVersion = async (slug: string, version: string) => {
    if (!isOwner) return;
    try {
      const resp = await authFetch(`/api/qbanks/${encodeURIComponent(slug)}/config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activateVersion: version }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onNotify(data.error || 'Failed to activate selected version.');
      } else {
        onNotify(`Activated ${slug} v${version}.`);
        await handleOpenVersions(slug);
        await fetchRemoteQBanks();
      }
    } catch {
      onNotify('Network error during version activation.');
    }
  };

  // Owner Subscription Manager API helpers
  const fetchAdminSubscriptions = async (searchTerm = subSearch) => {
    if (!isOwner) return;
    setLoadingSubs(true);
    setSubsError(null);
    try {
      const q = searchTerm.trim()
        ? `?q=${encodeURIComponent(searchTerm.trim())}`
        : '';
      const resp = await authFetch(`/api/admin/subscriptions${q}`);
      const data = await resp.json();
      if (!resp.ok) {
        setSubsError(data.error || 'Failed to load user subscriptions.');
      } else {
        setSubUsers(data.users || []);
      }
    } catch {
      setSubsError('Network error loading subscriptions.');
    } finally {
      setLoadingSubs(false);
    }
  };

  useEffect(() => {
    if (isOwner && ownerSection === 'subscriptions') {
      void fetchAdminSubscriptions();
    }
  }, [isOwner, ownerSection]);

  const openSubEditor = (u: AdminSubscriptionUser) => {
    setEditingSubUser(u);
    setSubEditForm({
      action: 'update',
      planName: u.planName || 'Free',
      status: u.status || 'active',
      expiresAt: u.expiresAt ? u.expiresAt.slice(0, 10) : '',
      allowedQbanksText: (u.allowedQbanks || []).join(', '),
      reason: '',
    });
  };

  const handleSaveSubscriptionEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !editingSubUser) return;
    setSavingSubEdit(true);
    try {
      const allowedQbanks = subEditForm.allowedQbanksText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const expiresAtIso = subEditForm.expiresAt
        ? new Date(`${subEditForm.expiresAt}T23:59:59.000Z`).toISOString()
        : null;

      const resp = await authFetch(
        `/api/admin/subscriptions/${encodeURIComponent(editingSubUser.userId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: subEditForm.action,
            planName: subEditForm.planName,
            status: subEditForm.status,
            expiresAt: expiresAtIso,
            allowedQbanks,
            reason: subEditForm.reason.trim() || 'Admin dashboard update',
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setSubsError(data.error || 'Failed to update subscription.');
      } else {
        onNotify(`Updated subscription for ${editingSubUser.email}.`);
        setEditingSubUser(null);
        await fetchAdminSubscriptions();
      }
    } catch {
      setSubsError('Network error saving subscription change.');
    } finally {
      setSavingSubEdit(false);
    }
  };

  const openSubAuditHistory = async (u: AdminSubscriptionUser) => {
    if (!isOwner) return;
    setAuditUser(u);
    setLoadingAudit(true);
    setAuditLogs([]);
    try {
      const resp = await authFetch(
        `/api/admin/subscriptions/${encodeURIComponent(u.userId)}/history`
      );
      const data = await resp.json();
      if (resp.ok) {
        setAuditLogs(data.auditLogs || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingAudit(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto select-none">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-[#1963b3] to-[#124b89] text-white rounded-xl p-6 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-blue-200 text-xs font-bold uppercase tracking-wider mb-1">
            <Database className="w-4 h-4" />
            <span>Supabase & Local SQLite Storage</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">QBank Library Sync</h1>
          <p className="text-xs text-blue-100 mt-1 max-w-xl">
            Authenticate to browse hosted QBank databases on Supabase, download SQLite packages directly onto your device, and study offline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {authUser ? (
            <div className="flex items-center gap-2 bg-blue-950/50 border border-blue-400/30 rounded-lg px-3 py-2 text-xs">
              <div className="text-left">
                <div className="font-semibold text-white">{authUser.email}</div>
                <div className="text-[10px] text-blue-200">
                  {isOwner
                    ? 'Verified Owner'
                    : `${authUser.subscription?.planName || 'Free'} • ${
                        authUser.subscription?.status || 'active'
                      }`}
                </div>
              </div>
              <button
                onClick={onLogout}
                className="ml-2 px-2 py-1 bg-white/10 hover:bg-white/20 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="px-4 py-2.5 bg-white text-[#1963b3] font-bold text-xs rounded-lg shadow-sm hover:bg-blue-50 flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In to Sync</span>
            </button>
          )}
        </div>
      </div>

      {/* Owner Admin Mode Switcher (Visible strictly to verified owner) */}
      {isOwner && (
        <div
          className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
            isDark
              ? 'bg-emerald-950/20 border-emerald-800/60'
              : 'bg-emerald-50/70 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            <span>Owner Administration Console</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setOwnerSection('qbanks')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                ownerSection === 'qbanks'
                  ? 'bg-[#1963b3] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>QBank Validation & Catalog</span>
            </button>
            <button
              type="button"
              onClick={() => setOwnerSection('manual-licensing')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                ownerSection === 'manual-licensing'
                  ? 'bg-[#1963b3] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Bank Pricing, Serials &amp; Staff</span>
            </button>
            <button
              type="button"
              onClick={() => setOwnerSection('subscriptions')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                ownerSection === 'subscriptions'
                  ? 'bg-[#1963b3] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Subscription Management</span>
            </button>
            <button
              type="button"
              onClick={() => setOwnerSection('billing')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                ownerSection === 'billing'
                  ? 'bg-[#1963b3] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>System Ops &amp; Gateway</span>
            </button>
          </div>
        </div>
      )}

      {/* Owner Manual Bank Pricing, Staff Roles & Serial Audit Panel */}
      {isOwner && ownerSection === 'manual-licensing' && (
        <OwnerManualAdminPanel onNotify={onNotify} isDark={isDark} />
      )}

      {/* Owner Billing, Pricing, Email & Operations Console */}
      {isOwner && ownerSection === 'billing' && (
        <OwnerBillingPanel onNotify={onNotify} isDark={isDark} />
      )}

      {/* Owner Subscription Management Section */}
      {isOwner && ownerSection === 'subscriptions' && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <Users className="w-5 h-5 text-[#1963b3]" />
                <span>Subscriber Access & Entitlements</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect plans, grant or revoke access, adjust expirations, suspend accounts, and review full audit logs.
              </p>
            </div>
            <div className="flex flex-row items-stretch w-full sm:w-80">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={subSearch}
                  onChange={(e) => setSubSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void fetchAdminSubscriptions(subSearch);
                  }}
                  placeholder="Search email or plan..."
                  className={`w-full min-h-[34px] pl-8 pr-3 py-1.5 rounded-l-lg rounded-r-none border border-r-0 text-xs outline-none ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 text-white focus:border-blue-500'
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-[#324991] focus:bg-white'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={() => void fetchAdminSubscriptions(subSearch)}
                disabled={loadingSubs}
                className="shrink-0 min-h-[34px] px-3.5 py-1.5 bg-[#324991] hover:bg-[#273a75] text-white rounded-r-lg rounded-l-none text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {loadingSubs ? 'Loading...' : 'Search'}
              </button>
            </div>
          </div>

          {subsError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {subsError}
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-3">User Email</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Expires</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {subUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">
                      {loadingSubs
                        ? 'Loading subscriber records...'
                        : 'No matching subscription records found.'}
                    </td>
                  </tr>
                ) : (
                  subUsers.map((u) => (
                    <tr key={u.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-medium">
                        <div>{u.email}</div>
                        <div className="text-[10px] font-mono text-slate-400">{u.userId}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold">{u.planName}</span>
                        {u.allowedQbanks.length > 0 && (
                          <div className="text-[10px] text-slate-500">
                            Allowlist: {u.allowedQbanks.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            u.isActive
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : u.status === 'suspended' || u.status === 'canceled'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {u.expiresAt ? new Date(u.expiresAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 capitalize">
                        {u.subscriptionSource || 'system'}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openSubEditor(u)}
                          className="px-2.5 py-1 rounded bg-[#1963b3] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void openSubAuditHistory(u)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Audit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Owner SQLite Inspector & Publish Wizard (QBank section) */}
      {isOwner && ownerSection === 'qbanks' && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#1963b3]" />
                <span>Validate & Publish `.sqlite` Package (Non-Destructive Versioning)</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Inspect schema, PRAGMA integrity_check, question preview, and SHA-256 before publishing a versioned package.
              </p>
            </div>
            <div>
              <input
                ref={ownerInspectInputRef}
                type="file"
                accept=".sqlite,.sqlite3,.db"
                onChange={handleInspectSqliteUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => ownerInspectInputRef.current?.click()}
                disabled={inspectingFile}
                className="px-3.5 py-2 bg-[#1963b3] hover:bg-blue-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{inspectingFile ? 'Inspecting...' : 'Select .sqlite to Validate'}</span>
              </button>
            </div>
          </div>

          {inspectReport && (
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-bold">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] uppercase ${
                      inspectReport.valid
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600 text-white'
                    }`}
                  >
                    {inspectReport.valid ? 'Validation Passed' : 'Validation Failed'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-[#1963b3] dark:text-blue-300 text-[11px]">
                    Schema v{inspectReport.schemaVersion ?? inspectReport.meta?.schemaVersion ?? 1}
                  </span>
                  <span>{inspectReport.meta?.questionCount ?? 0} Questions</span>
                  <span className="text-slate-500">• {formatBytes(inspectReport.sizeBytes)}</span>
                  <span className="text-slate-500">
                    • Integrity: {inspectReport.integrityCheck}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-500 truncate max-w-xs">
                  SHA-256: {inspectReport.sha256}
                </span>
              </div>

              {inspectReport.stats && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <div className="text-[10px] uppercase text-slate-500 font-bold">
                      Options / Question
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                      {inspectReport.stats.minOptionsPerQuestion}–{inspectReport.stats.maxOptionsPerQuestion}{' '}
                      (avg {inspectReport.stats.avgOptionsPerQuestion.toFixed(1)})
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {inspectReport.stats.totalOptions} total options
                    </div>
                  </div>

                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <div className="text-[10px] uppercase text-slate-500 font-bold">
                      Media Inventory
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                      {inspectReport.stats.totalMediaFiles} files (
                      {formatBytes(inspectReport.stats.totalMediaBytes)})
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {inspectReport.stats.questionsWithMedia} Qs with media
                    </div>
                  </div>

                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <div className="text-[10px] uppercase text-slate-500 font-bold">
                      Media Types
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      Img {inspectReport.stats.imageCount} · Aud {inspectReport.stats.audioCount} · Vid{' '}
                      {inspectReport.stats.videoCount}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      PDF {inspectReport.stats.pdfCount} · Other {inspectReport.stats.otherMediaCount}
                    </div>
                  </div>

                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <div className="text-[10px] uppercase text-slate-500 font-bold">
                      Audit & Integrity
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      FK issues: {inspectReport.foreignKeyIssues ?? 0}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Missing refs: {inspectReport.stats.missingMediaRefs} · Orphan:{' '}
                      {inspectReport.stats.orphanedMediaCount} · Checksum err:{' '}
                      {inspectReport.stats.checksumMismatches}
                    </div>
                  </div>
                </div>
              )}

              {inspectReport.errors.length > 0 && (
                <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 space-y-1">
                  <div className="font-bold text-[11px] uppercase">
                    Validation Errors ({inspectReport.errors.length})
                  </div>
                  {inspectReport.errors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              {inspectReport.warnings.length > 0 && (
                <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 space-y-1">
                  <div className="font-bold text-[11px] uppercase">
                    Validation Warnings ({inspectReport.warnings.length})
                  </div>
                  {inspectReport.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {inspectReport.valid && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">Slug</label>
                      <input
                        type="text"
                        value={publishForm.slug}
                        onChange={(e) => setPublishForm({ ...publishForm, slug: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded border ${
                          isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Display Name</label>
                      <input
                        type="text"
                        value={publishForm.name}
                        onChange={(e) => setPublishForm({ ...publishForm, name: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded border ${
                          isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Version</label>
                      <input
                        type="text"
                        value={publishForm.version}
                        onChange={(e) => setPublishForm({ ...publishForm, version: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded border ${
                          isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">USMLE Step</label>
                      <select
                        value={publishForm.step}
                        onChange={(e) => setPublishForm({ ...publishForm, step: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded border ${
                          isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="Step 1">Step 1</option>
                        <option value="Step 2 CK">Step 2 CK</option>
                        <option value="Step 3">Step 3</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Accessible to Plan</label>
                      <select
                        value={publishForm.requiredPlan}
                        onChange={(e) =>
                          setPublishForm({
                            ...publishForm,
                            requiredPlan: e.target.value as 'basic' | 'pro' | 'king',
                          })
                        }
                        className={`w-full px-2.5 py-1.5 rounded border ${
                          isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="basic">Basic (Basic, Pro &amp; King users)</option>
                        <option value="pro">Pro (Pro &amp; King users)</option>
                        <option value="king">King (King users only)</option>
                      </select>
                      <p className="text-[10px] text-slate-500 mt-1">
                        {publishForm.requiredPlan === 'king'
                          ? 'Only active King subscribers can download this QBank.'
                          : publishForm.requiredPlan === 'pro'
                          ? 'Active Pro and King subscribers can download this QBank.'
                          : 'Available to Basic (Free), Pro, and King users.'}
                      </p>
                    </div>
                    <div className="flex flex-col justify-end gap-1.5">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={publishForm.isPublished}
                          onChange={(e) =>
                            setPublishForm({ ...publishForm, isPublished: e.target.checked })
                          }
                        />
                        <span>Published to entitled catalog</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={publishForm.overwriteVersion}
                          onChange={(e) =>
                            setPublishForm({ ...publishForm, overwriteVersion: e.target.checked })
                          }
                        />
                        <span>Allow replacing same version</span>
                      </label>
                    </div>
                  </div>

                  {inspectReport.previewQuestions.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-700 rounded overflow-hidden">
                      <div className="bg-slate-100 dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold">
                        Sample Questions Preview ({inspectReport.previewQuestions.length})
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-700">
                        {inspectReport.previewQuestions.map((item) => (
                          <div key={item.id} className="p-2 flex items-center justify-between gap-3 text-[11px]">
                            <div className="min-w-0 truncate">
                              <strong className="mr-1.5">{item.id}</strong>
                              <span className="text-slate-600 dark:text-slate-300">{item.stemPreview}</span>
                            </div>
                            <span className="shrink-0 text-slate-500">
                              {item.system} • {item.optionCount} options
                              {item.mediaCount ? ` • ${item.mediaCount} media` : ''}
                              {item.questionType ? ` • ${item.questionType}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectReport(null);
                        setInspectFileBytes(null);
                      }}
                      className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handlePublishInspectedSqlite}
                      disabled={publishingInspectFile}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold cursor-pointer"
                    >
                      {publishingInspectFile ? 'Publishing...' : 'Publish Validated Version'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Section 1: Hosted Supabase QBanks */}
      {(!isOwner || ownerSection === 'qbanks') && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CloudDownload className="w-5 h-5 text-[#1963b3]" />
                <span>Hosted QBanks on Supabase</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isOwner
                  ? 'Download question banks hosted in your Supabase catalog or Storage bucket (`qbanks`).'
                  : 'Browse and download eligible hosted question banks to your device.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isOwner && authUser && (
                <button
                  type="button"
                  onClick={() => void openUpgradeInfo()}
                  className="px-3.5 py-2 border border-blue-300 dark:border-blue-800 text-[#1963b3] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Plans & Upgrades</span>
                </button>
              )}

              {isOwner && (
                <>
                  <button
                    onClick={handleSeedUWorldSample}
                    disabled={seedingSample}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>
                      {seedingSample
                        ? 'Uploading uworld-sample...'
                        : 'Upload uworld-sample.sqlite'}
                    </span>
                  </button>

                  <button
                    onClick={handleSyncActiveQuestionsToSupabase}
                    disabled={syncingBuiltIn}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {syncingBuiltIn
                        ? 'Pushing to Supabase...'
                        : `Sync QBank to Supabase (${currentQuestions.length} Qs)`}
                    </span>
                  </button>
                </>
              )}

              <button
                onClick={fetchRemoteQBanks}
                disabled={loadingRemote}
                className="px-4 py-2 bg-[#1963b3] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRemote ? 'animate-spin' : ''}`} />
                <span>{loadingRemote ? 'Fetching...' : 'Refresh Catalog'}</span>
              </button>
            </div>
          </div>

          {/* Live Supabase Connection Check */}
          <div
            className={`p-3.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              healthStatus?.connected && (isOwner ? healthStatus?.schemaReady : healthStatus?.authenticated)
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : !supabaseConfigured || (healthStatus && !healthStatus.configured)
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
            }`}
          >
            <div className="space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                {healthStatus?.connected && (isOwner ? healthStatus?.schemaReady : healthStatus?.authenticated) ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Activity className="w-4 h-4" />
                )}
                <span>
                  {healthStatus
                    ? healthStatus.message
                    : !supabaseConfigured
                    ? isOwner
                      ? 'Supabase Environment Secrets Required'
                      : 'Cloud QBank Sync Unavailable'
                    : authUser
                    ? 'Checking Supabase connection...'
                    : 'Sign in to verify cloud QBank sync & eligible downloads.'}
                </span>
              </div>
              {healthStatus?.connected && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] opacity-90">
                  <span>
                    Auth Session:{' '}
                    <strong>
                      {healthStatus.authenticated
                        ? `Verified (${healthStatus.userEmail || authUser?.email || 'signed in'})`
                        : 'Not signed in'}
                    </strong>
                  </span>
                  {isOwner && typeof healthStatus.bucketReady === 'boolean' && (
                    <>
                      <span>•</span>
                      <span>
                        Private Bucket (qbanks):{' '}
                        <strong>
                          {healthStatus.bucketReady
                            ? 'Accessible'
                            : 'Unavailable / Service role required'}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              )}
              {(!supabaseConfigured || (healthStatus && !healthStatus.configured)) && (
                <p className="text-[11px]">
                  {isOwner ? (
                    <>
                      Add <code className="font-mono font-bold">SUPABASE_URL</code> and{' '}
                      <code className="font-mono font-bold">SUPABASE_ANON_KEY</code> in your server environment secrets, then run{' '}
                      <code className="font-mono font-bold">supabase/schema.sql</code> in Supabase SQL Editor.
                    </>
                  ) : (
                    'Cloud QBank sync is currently unavailable. Local offline QBanks remain active below.'
                  )}
                </p>
              )}
            </div>

            <button
              onClick={() => checkSupabaseHealth(true)}
              disabled={checkingHealth}
              className="px-3 py-1.5 bg-white/80 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 border border-current/20 rounded-md text-[11px] font-bold shrink-0 cursor-pointer"
            >
              {checkingHealth ? 'Checking...' : 'Verify Connection'}
            </button>
          </div>

          {remoteError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {remoteError}
            </div>
          )}

          {authUser && remoteQBanks.length === 0 && !loadingRemote && !remoteError && (
            <div className="text-center py-8 text-xs text-slate-500">
              {isOwner ? (
                <>
                  Click <strong>Refresh Catalog</strong> to load available QBanks from Supabase, or publish a local SQLite database below.
                </>
              ) : (
                <>
                  Click <strong>Refresh Catalog</strong> to load available QBanks from Supabase.
                </>
              )}
            </div>
          )}

          {!authUser && supabaseConfigured && (
            <div className="text-center py-8 space-y-3">
              <p className="text-xs text-slate-500">
                Sign in with your account to view and download hosted QBanks to your device.
              </p>
              <button
                onClick={onOpenAuth}
                className="px-4 py-2 bg-[#1963b3] text-white text-xs font-bold rounded-lg hover:bg-blue-700 cursor-pointer"
              >
                Sign In Now
              </button>
            </div>
          )}

          {remoteQBanks.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {remoteQBanks.map((remote) => {
                const localCopy = localQBanks.find((l) => l.slug === remote.slug);
                const isDownloading = downloadingSlug === remote.slug;
                const entitled = isOwner || remote.isEntitled !== false;
                const pct =
                  isDownloading && downloadProgress?.total
                    ? Math.min(
                        100,
                        Math.round((downloadProgress.loaded / downloadProgress.total) * 100)
                      )
                    : null;

                return (
                  <div
                    key={remote.slug}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      isDark
                        ? 'bg-slate-800/50 border-slate-700'
                        : 'bg-slate-50/70 border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold">
                        <span className="text-[#1963b3] dark:text-blue-400">
                          USMLE {remote.step} • v{remote.version}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {remote.requiredPlan && (
                            <PlanTierBadge plan={remote.requiredPlan} size="xs" />
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase ${
                              entitled
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {entitled ? 'Included' : 'Locked'}
                          </span>
                        </div>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                        {remote.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                        {remote.description || 'Hosted QBank SQLite package'}
                      </p>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-3">
                        {remote.questionCount > 0 && <span>{remote.questionCount} Questions</span>}
                        {remote.sizeBytes && <span>{formatBytes(remote.sizeBytes)}</span>}
                        {isOwner && remote.isPublished === false && (
                          <span className="text-amber-600 font-bold">Draft</span>
                        )}
                      </div>
                      {!entitled && remote.accessReason && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-2">
                          {remote.accessReason}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      {isDownloading && (
                        <div className="space-y-1">
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              className="h-full bg-[#1963b3] transition-all"
                              style={{ width: pct !== null ? `${pct}%` : '45%' }}
                            />
                          </div>
                          <div className="text-[10px] text-slate-500 text-right font-mono">
                            {pct !== null
                              ? `${pct}% (${formatBytes(downloadProgress?.loaded)})`
                              : formatBytes(downloadProgress?.loaded)}
                          </div>
                        </div>
                      )}

                      {entitled ? (
                        <button
                          onClick={() => handleDownloadFromSupabase(remote)}
                          disabled={isDownloading}
                          className="w-full py-2 bg-[#1963b3] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CloudDownload className="w-4 h-4" />
                          <span>
                            {isDownloading
                              ? 'Downloading SQLite...'
                              : localCopy
                              ? 'Re-download Update'
                              : 'Download to Device'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void openUpgradeInfo()}
                          className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Upgrade Plan to Unlock</span>
                        </button>
                      )}

                      {isOwner && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingBank(remote)}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Settings className="w-3 h-3" />
                            <span>Configure</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenVersions(remote.slug)}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <History className="w-3 h-3" />
                            <span>Versions</span>
                          </button>
                          <a
                            href={`/api/admin/qbanks/${encodeURIComponent(remote.slug)}/export`}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>Export</span>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Section 2: Local Device SQLite Databases */}
      {(!isOwner || ownerSection === 'qbanks') && (
        <div
          className={`p-5 rounded-xl border shadow-xs space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <HardDrive className="w-5 h-5 text-emerald-600" />
                <span>Stored on This Device (Local SQLite)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isOwner
                  ? 'Offline .sqlite databases isolated per signed-in account on your device.'
                  : 'Downloaded QBanks cached on your device for instant offline study.'}
                {storageEstimate.usageBytes !== null && (
                  <span className="ml-2 font-mono text-[11px]">
                    ({formatBytes(storageEstimate.usageBytes)} used
                    {storageEstimate.quotaBytes ? ` / ${formatBytes(storageEstimate.quotaBytes)}` : ''})
                  </span>
                )}
              </p>
            </div>

            {isOwner && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".sqlite,.db"
                  onChange={handleImportSqliteFile}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import .sqlite</span>
                </button>

                <button
                  onClick={handleSaveBuiltInToLocalSqlite}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Save Active Bank as SQLite</span>
                </button>
              </div>
            )}
          </div>

          {localQBanks.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500">
              {isOwner
                ? 'No offline SQLite QBanks saved on this device yet. Download an eligible bank from Supabase above, import a .sqlite file, or save the active question bank locally.'
                : 'No downloaded QBanks on this device yet. Download an eligible QBank from Supabase above to load its questions into the app.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {localQBanks.map((local) => {
                const isActive = activeQBankSlug === local.slug;
                return (
                  <div
                    key={local.slug}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-4 transition-all ${
                      isActive
                        ? 'border-[#1963b3] bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-[#1963b3]/30'
                        : isDark
                        ? 'bg-slate-800/40 border-slate-700'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#1963b3] dark:text-blue-400">
                          USMLE {local.step} • v{local.version}
                        </span>
                        {isActive && (
                          <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Active
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                        {local.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">{local.description}</p>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-2.5">
                        <span>{local.questionCount} Questions</span>
                        <span>•</span>
                        <span>{formatBytes(local.sizeBytes)}</span>
                        <span>•</span>
                        <span>Saved {new Date(local.downloadedAt).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                      <button
                        onClick={() => handleActivateLocal(local)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          isActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#1963b3] hover:bg-blue-700 text-white'
                        }`}
                      >
                        {isActive ? 'Reload Bank' : 'Load Into App'}
                      </button>

                      {isActive && onStartStudying && (
                        <button
                          type="button"
                          onClick={onStartStudying}
                          className="px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-bold cursor-pointer"
                        >
                          Open Questions
                        </button>
                      )}

                      {isOwner && (
                        <button
                          onClick={() => handleExportLocalSqlite(local)}
                          className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          title="Download .sqlite file"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export .sqlite</span>
                        </button>
                      )}

                      {isOwner && supabaseConfigured && (
                        <button
                          onClick={() => {
                            const existingPlan = String(local.requiredPlan || 'basic').toLowerCase();
                            setPushTargetPlan(
                              existingPlan === 'king' || existingPlan === 'premium'
                                ? 'king'
                                : existingPlan === 'pro' || existingPlan === 'plus'
                                ? 'pro'
                                : 'basic'
                            );
                            setPushTargetLocal(local);
                          }}
                          disabled={publishingSlug === local.slug}
                          className="px-3 py-1.5 border border-blue-300 dark:border-blue-800 text-[#1963b3] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {publishingSlug === local.slug ? 'Uploading...' : 'Push to Supabase'}
                          </span>
                        </button>
                      )}

                      <button
                        onClick={() => setConfirmDeleteSlug(local.slug)}
                        className="ml-auto p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                        title="Delete offline database"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Delete Local QBank Confirmation Modal */}
      {confirmDeleteSlug && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-sm rounded-xl border p-5 shadow-2xl space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2.5 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-sm font-bold">Remove Local QBank?</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              This removes <strong>{confirmDeleteSlug}.sqlite</strong> from local device storage. Signed-in cloud progress remains stored separately in your account.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmDeleteSlug(null)}
                className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmAndDeleteLocal(confirmDeleteSlug)}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Remove Local Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Plans & Billing Status Modal */}
      {showUpgradeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-2xl rounded-xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <div className="bg-[#1963b3] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>StepFlow Subscription Plans</span>
              </div>
              <button onClick={() => setShowUpgradeModal(false)} className="p-1 hover:bg-blue-700 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {loadingPaymentConfig ? (
                <div className="py-6 text-center text-slate-500">Loading subscription plans...</div>
              ) : (
                <>
                  {paymentConfig && !paymentConfig.configured && (
                    <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span>
                        Subscriptions use verified manual bank transfer and activation serial licensing.
                      </span>
                      {onOpenSubscription && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowUpgradeModal(false);
                            onOpenSubscription();
                          }}
                          className="px-3 py-1.5 rounded bg-[#1963b3] text-white font-bold shrink-0 cursor-pointer"
                        >
                          Open Bank Transfer &amp; Serial Activation
                        </button>
                      )}
                    </div>
                  )}
                  {checkoutNotice && (
                    <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200">
                      {checkoutNotice}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(paymentConfig?.plans || [])
                      .filter((plan) => plan.tier !== 'free')
                      .map((plan) => (
                        <div
                          key={plan.tier}
                          className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-bold text-sm">{plan.planName}</div>
                              <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-[#1963b3] dark:text-blue-300 text-[10px] font-bold uppercase">
                                {plan.tier}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1.5">{plan.tagline}</p>
                            <ul className="mt-2.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                              {plan.features.map((feat, idx) => (
                                <li key={idx}>• {feat}</li>
                              ))}
                            </ul>
                          </div>
                          <button
                            type="button"
                            disabled={!paymentConfig?.configured || !plan.billingAvailable}
                            onClick={() => void handleRequestPlanCheckout(plan.tier)}
                            className="w-full py-2 rounded bg-[#1963b3] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold cursor-pointer disabled:cursor-not-allowed"
                          >
                            {paymentConfig?.configured && plan.billingAvailable
                              ? 'Select Plan'
                              : 'Billing Not Configured'}
                          </button>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Owner QBank Config Modal */}
      {isOwner && editingBank && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-xl border p-5 shadow-2xl space-y-4 text-xs ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <h3 className="text-sm font-bold">Configure {editingBank.slug}</h3>
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Name</label>
                <input
                  type="text"
                  value={editingBank.name}
                  onChange={(e) => setEditingBank({ ...editingBank, name: e.target.value })}
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Accessible to Plan</label>
                <select
                  value={editingBank.requiredPlan || 'basic'}
                  onChange={(e) =>
                    setEditingBank({
                      ...editingBank,
                      requiredPlan: e.target.value as 'basic' | 'pro' | 'king',
                    })
                  }
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="basic">Basic (Basic, Pro &amp; King users)</option>
                  <option value="pro">Pro (Pro &amp; King users)</option>
                  <option value="king">King (King users only)</option>
                </select>
                <p className="text-[10px] text-slate-500 mt-1">
                  {editingBank.requiredPlan === 'king'
                    ? 'Only active King subscribers can download this QBank.'
                    : editingBank.requiredPlan === 'pro'
                    ? 'Active Pro and King subscribers can download this QBank.'
                    : 'Available to Basic (Free), Pro, and King users.'}
                </p>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingBank.isPublished !== false}
                  onChange={(e) =>
                    setEditingBank({ ...editingBank, isPublished: e.target.checked })
                  }
                />
                <span>Published in catalog</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBank(null)}
                className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingBankConfig}
                onClick={() => void handleSaveBankConfig()}
                className="px-4 py-1.5 rounded bg-[#1963b3] text-white font-bold"
              >
                {savingBankConfig ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner Push Local .sqlite to Supabase — Plan Selector Modal */}
      {isOwner && pushTargetLocal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-xl border p-5 shadow-2xl space-y-4 text-xs ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                Upload &amp; Set Plan — {pushTargetLocal.name}
              </h3>
              <button
                type="button"
                onClick={() => setPushTargetLocal(null)}
                className="p-1 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block font-semibold">
                Which plan users can access this `.sqlite` QBank?
              </label>
              <div className="grid grid-cols-1 gap-2">
                {[
                  {
                    id: 'basic' as const,
                    title: 'Basic (Free)',
                    desc: 'Accessible to Basic, Pro, and King users.',
                  },
                  {
                    id: 'pro' as const,
                    title: 'Pro',
                    desc: 'Accessible to Pro and King subscribers.',
                  },
                  {
                    id: 'king' as const,
                    title: 'King',
                    desc: 'Accessible to King subscribers only.',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPushTargetPlan(opt.id)}
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      pushTargetPlan === opt.id
                        ? 'border-[#324991] bg-[#324991]/8 dark:border-blue-400 dark:bg-blue-950/40'
                        : isDark
                        ? 'border-slate-700 hover:border-slate-500'
                        : 'border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between gap-2">
                      {opt.id === 'pro' || opt.id === 'king' ? (
                        <PlanTierBadge plan={opt.id} label={opt.title} size="sm" />
                      ) : (
                        <span>{opt.title}</span>
                      )}
                      {pushTargetPlan === opt.id && (
                        <span className="text-[10px] uppercase font-bold text-[#324991] dark:text-blue-300">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPushTargetLocal(null)}
                className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishingSlug === pushTargetLocal.slug}
                onClick={() => {
                  const target = pushTargetLocal;
                  const plan = pushTargetPlan;
                  setPushTargetLocal(null);
                  void handlePublishToSupabase(target, plan);
                }}
                className="px-4 py-1.5 rounded bg-[#324991] hover:bg-[#273a75] text-white font-bold cursor-pointer"
              >
                Upload as {getPlanLabel(pushTargetPlan)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner Version History & Rollback Modal */}
      {isOwner && versionsModalSlug && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-xl rounded-xl border p-5 shadow-2xl space-y-4 text-xs ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Version History — {versionsModalSlug}</h3>
              <button onClick={() => setVersionsModalSlug(null)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingVersions ? (
              <div className="py-6 text-center text-slate-500">Loading versions...</div>
            ) : versionsList.length === 0 ? (
              <div className="py-6 text-center text-slate-500">
                No recorded version entries yet. Publishing a new version will create the first snapshot.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded">
                {versionsList.map((v) => {
                  const isActiveVersion = activeCatalogVersion === v.version;
                  return (
                    <div key={v.id} className="p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold flex items-center gap-2">
                          <span>v{v.version}</span>
                          {isActiveVersion && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px]">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {v.question_count} Qs • {formatBytes(v.size_bytes)} •{' '}
                          {new Date(v.created_at).toLocaleString()}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          SHA-256: {v.sha256.slice(0, 16)}…
                        </div>
                      </div>
                      {!isActiveVersion && (
                        <button
                          type="button"
                          onClick={() => void handleRollbackVersion(versionsModalSlug, v.version)}
                          className="px-3 py-1.5 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
                        >
                          Activate Version
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Owner Edit User Subscription Modal */}
      {isOwner && editingSubUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveSubscriptionEdit}
            className={`w-full max-w-md rounded-xl border p-5 shadow-2xl space-y-4 text-xs ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <h3 className="text-sm font-bold">Manage Subscription — {editingSubUser.email}</h3>
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Action</label>
                <select
                  value={subEditForm.action}
                  onChange={(e) =>
                    setSubEditForm({
                      ...subEditForm,
                      action: e.target.value as typeof subEditForm.action,
                    })
                  }
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="update">Custom Update</option>
                  <option value="grant_plan">Grant Plan</option>
                  <option value="revoke">Revoke to Free</option>
                  <option value="suspend">Suspend Subscription</option>
                  <option value="reactivate">Reactivate Subscription</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Plan Name</label>
                  <select
                    value={subEditForm.planName}
                    onChange={(e) => setSubEditForm({ ...subEditForm, planName: e.target.value })}
                    className={`w-full px-2.5 py-1.5 rounded border ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="Basic">Basic (Free)</option>
                    <option value="Pro">Pro</option>
                    <option value="King">King</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Status</label>
                  <select
                    value={subEditForm.status}
                    onChange={(e) => setSubEditForm({ ...subEditForm, status: e.target.value })}
                    className={`w-full px-2.5 py-1.5 rounded border ${
                      isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="active">active</option>
                    <option value="trial">trial</option>
                    <option value="suspended">suspended</option>
                    <option value="canceled">canceled</option>
                    <option value="expired">expired</option>
                    <option value="pending">pending</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Expires On (optional UTC date)</label>
                <input
                  type="date"
                  value={subEditForm.expiresAt}
                  onChange={(e) => setSubEditForm({ ...subEditForm, expiresAt: e.target.value })}
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Allowed QBanks (comma-separated slugs)</label>
                <input
                  type="text"
                  value={subEditForm.allowedQbanksText}
                  onChange={(e) =>
                    setSubEditForm({ ...subEditForm, allowedQbanksText: e.target.value })
                  }
                  placeholder="step1-cardiology"
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Audit Reason</label>
                <input
                  type="text"
                  value={subEditForm.reason}
                  onChange={(e) => setSubEditForm({ ...subEditForm, reason: e.target.value })}
                  placeholder="Reason recorded in subscription audit log"
                  className={`w-full px-2.5 py-1.5 rounded border ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSubUser(null)}
                className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSubEdit}
                className="px-4 py-1.5 rounded bg-[#1963b3] text-white font-bold cursor-pointer"
              >
                {savingSubEdit ? 'Saving...' : 'Apply & Log Audit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner Subscription Audit Log Modal */}
      {isOwner && auditUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-xl rounded-xl border p-5 shadow-2xl space-y-4 text-xs ${
              isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Audit History — {auditUser.email}</h3>
              <button onClick={() => setAuditUser(null)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingAudit ? (
              <div className="py-6 text-center text-slate-500">Loading audit logs...</div>
            ) : auditLogs.length === 0 ? (
              <div className="py-6 text-center text-slate-500">No audit history recorded yet.</div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded">
                {auditLogs.map((log) => (
                  <div key={log.id} className="p-3 space-y-1">
                    <div className="flex items-center justify-between font-bold">
                      <span className="uppercase text-[#1963b3] dark:text-blue-400">
                        {log.action}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      Actor: {log.actor_email || 'system'}
                      {log.reason ? ` • Reason: ${log.reason}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
