/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { SAMPLE_QUESTIONS } from './data/sampleQuestions';
import {
  AuthUser,
  ExamQuestion,
  LocalSQLiteQBank,
  TestSession,
  NotebookEntry,
  Flashcard,
  StudyPreferences,
  SyncStatusState,
} from './types';
import { CoursologySidebar } from './components/CoursologySidebar';
import { TopBar } from './components/TopBar';
import { HelpModal } from './components/HelpModal';
import { QuestionPoolFilter, TestCreator } from './components/TestCreator';
import { ExamSimulator } from './components/ExamSimulator';
import { ScoreReportModal } from './components/ScoreReportModal';
import { SearchModal } from './components/SearchModal';
import { ResetQBankModal } from './components/ResetQBankModal';
import { SettingsModal } from './components/SettingsModal';
import { LabValuesModal } from './components/LabValuesModal';
import { AuthModal } from './components/AuthModal';
import { DashboardLandingView } from './components/DashboardLandingView';
import { BottomNavBar } from './components/BottomNavBar';
import { ContextualBackBar, ROUTE_META_MAP } from './components/ContextualBackBar';
import { PendingTestsView } from './components/PendingTestsView';
import { SwipePreviewPane } from './components/SwipePreviewPane';
import { StudyMenuView } from './components/StudyMenuView';
import { useSwipeNavigation, type SwipeTarget } from './hooks/useSwipeNavigation';
import { initClientErrorMonitoring } from './lib/errorMonitoring';
import type { LegalDocTab } from './components/LegalSupportView';
import type { RemoteQBankInfo, UnifiedQBankItem } from './types';
import {
  mergeCatalogAndLocalQBanks,
  normalizeStepTrack,
} from './lib/qbankCatalog';

const PerformanceDashboard = lazy(() =>
  import('./components/PerformanceDashboard').then((m) => ({
    default: m.PerformanceDashboard,
  }))
);
const NotebookFlashcards = lazy(() =>
  import('./components/NotebookFlashcards').then((m) => ({
    default: m.NotebookFlashcards,
  }))
);
const AIQuestionGenerator = lazy(() =>
  import('./components/AIQuestionGenerator').then((m) => ({
    default: m.AIQuestionGenerator,
  }))
);
const StudyPlannerView = lazy(() =>
  import('./components/StudyPlannerView').then((m) => ({
    default: m.StudyPlannerView,
  }))
);
const MedicalLibraryView = lazy(() =>
  import('./components/MedicalLibraryView').then((m) => ({
    default: m.MedicalLibraryView,
  }))
);
const QBankVaultView = lazy(() =>
  import('./components/QBankVaultView').then((m) => ({
    default: m.QBankVaultView,
  }))
);
const ManualSubscriptionView = lazy(() =>
  import('./components/ManualSubscriptionView').then((m) => ({
    default: m.ManualSubscriptionView,
  }))
);
const StaffVerificationConsole = lazy(() =>
  import('./components/StaffVerificationConsole').then((m) => ({
    default: m.StaffVerificationConsole,
  }))
);
const DirectSerialGeneratorPanel = lazy(() =>
  import('./components/DirectSerialGeneratorPanel').then((m) => ({
    default: m.DirectSerialGeneratorPanel,
  }))
);
const OwnerSerialRevocationManager = lazy(() =>
  import('./components/OwnerSerialRevocationManager').then((m) => ({
    default: m.OwnerSerialRevocationManager,
  }))
);
const OwnerToolsDashboard = lazy(() =>
  import('./components/OwnerToolsDashboard').then((m) => ({
    default: m.OwnerToolsDashboard,
  }))
);
const AuthPages = lazy(() =>
  import('./components/AuthPages').then((m) => ({
    default: m.AuthPages,
  }))
);
const LegalSupportView = lazy(() =>
  import('./components/LegalSupportView').then((m) => ({
    default: m.LegalSupportView,
  }))
);
const QBanksCatalogView = lazy(() =>
  import('./components/QBanksCatalogView').then((m) => ({
    default: m.QBanksCatalogView,
  }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);
const VideoLecturesView = lazy(() =>
  import('./components/VideoLecturesView').then((m) => ({
    default: m.VideoLecturesView,
  }))
);
const BooksNotesView = lazy(() =>
  import('./components/BooksNotesView').then((m) => ({
    default: m.BooksNotesView,
  }))
);
const NuggetsView = lazy(() =>
  import('./components/NuggetsView').then((m) => ({
    default: m.NuggetsView,
  }))
);
const DrillsView = lazy(() =>
  import('./components/DrillsView').then((m) => ({
    default: m.DrillsView,
  }))
);
import {
  applyAppTheme,
  getStoredAppTheme,
  type AppColorThemeId,
} from './lib/appTheme';
import {
  MOCK_FLASHCARDS_SEEDED_KEY,
  buildMockFlashcards,
} from './data/mockFlashcards';
import {
  listLocalQBanks,
  loadLocalQBankBytes,
  saveLocalQBank,
  getActiveQBankSlug,
  setActiveQBankSlug,
  setVaultScope,
} from './lib/localVault';
import {
  ParsedSQLiteQBank,
  clearLocalSqliteProgress,
  parseQBankSqliteBytes,
  revokeQBankObjectUrls,
  updateLocalSqliteProgress,
} from './lib/sqliteEngine';
import {
  DEFAULT_STUDY_PREFERENCES,
  clearScopedQBankProgress,
  getUserStorageScope,
  loadScopedStudyState,
  mergeProgressRecords,
  mergeSessionSummaries,
  saveScopedActiveSession,
  saveScopedFlashcards,
  saveScopedNotebook,
  saveScopedPreferences,
  saveScopedSessionDuration,
  saveScopedSessions,
  saveScopedSqliteProgress,
  setScopedPendingSync,
} from './lib/progressStore';
import {
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from './lib/authClient';
import { initServiceWorkerUpdates } from './lib/pwaRegister';
import { useOnlineStatus } from './lib/useOnlineStatus';
import { sanitizePostLoginRedirect } from './lib/manualBilling';
import type { AuthPageMode } from './components/AuthPages';
import type { SubscriptionSubTab } from './components/ManualSubscriptionView';

type AppTab =
  | 'create'
  | 'history'
  | 'pending-tests'
  | 'performance'
  | 'performance-overall'
  | 'performance-reports'
  | 'performance-graphs'
  | 'notebook'
  | 'flashcards'
  | 'flashcards-my-decks'
  | 'flashcards-ready-decks'
  | 'planner'
  | 'library'
  | 'dashboard'
  | 'notes'
  | 'generator'
  | 'qbanks'
  | 'qbank-vault'
  | 'owner-tools'
  | 'generate-serials'
  | 'billing'
  | 'activate'
  | 'staff'
  | 'legal'
  | 'preferences'
  | 'menu'
  | 'lectures'
  | 'books-notes'
  | 'nuggets'
  | 'drills';

function parseRouteLocation(): {
  authMode: AuthPageMode | null;
  tab: AppTab;
  subTab: SubscriptionSubTab;
  nextPath: string | null;
} {
  if (typeof window === 'undefined') {
    return { authMode: null, tab: 'dashboard', subTab: 'overview', nextPath: null };
  }
  const path = window.location.pathname.toLowerCase();
  const qs = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase();
  const nextRaw = qs.get('next');
  const nextPath = nextRaw ? sanitizePostLoginRedirect(nextRaw) : null;

  if (path === '/reset-password' || qs.get('reset') === '1' || hash.includes('type=recovery')) {
    return { authMode: 'reset', tab: 'dashboard', subTab: 'overview', nextPath };
  }
  if (path === '/login') {
    return { authMode: 'login', tab: 'dashboard', subTab: 'overview', nextPath };
  }
  if (path === '/signup') {
    return { authMode: 'signup', tab: 'dashboard', subTab: 'overview', nextPath };
  }
  if (path === '/forgot-password') {
    return { authMode: 'forgot', tab: 'dashboard', subTab: 'overview', nextPath };
  }
  if (path === '/activate') {
    return { authMode: null, tab: 'activate', subTab: 'activate-serial', nextPath: null };
  }
  if (path === '/checkout') {
    return { authMode: null, tab: 'billing', subTab: 'bank-transfer', nextPath: null };
  }
  if (path === '/subscription' || qs.get('checkout')) {
    return { authMode: null, tab: 'billing', subTab: 'overview', nextPath: null };
  }
  if (path === '/staff') {
    return { authMode: null, tab: 'staff', subTab: 'overview', nextPath: null };
  }
  if (path === '/qbanks' || qs.get('view') === 'qbanks') {
    return { authMode: null, tab: 'qbanks', subTab: 'overview', nextPath: null };
  }
  if (path === '/admin' || path === '/vault' || qs.get('view') === 'vault') {
    return { authMode: null, tab: 'qbank-vault', subTab: 'overview', nextPath: null };
  }
  if (path === '/owner-tools' || path === '/owner' || qs.get('view') === 'owner-tools') {
    return { authMode: null, tab: 'owner-tools', subTab: 'overview', nextPath: null };
  }
  if (
    path === '/generate-serials' ||
    path === '/serials' ||
    qs.get('view') === 'generate-serials' ||
    qs.get('view') === 'serials'
  ) {
    return { authMode: null, tab: 'generate-serials', subTab: 'overview', nextPath: null };
  }
  if (path === '/create' || qs.get('view') === 'create') {
    return { authMode: null, tab: 'create', subTab: 'overview', nextPath: null };
  }
  if (path === '/history' || path === '/previous-tests') {
    return { authMode: null, tab: 'history', subTab: 'overview', nextPath: null };
  }
  if (path === '/pending-tests' || qs.get('view') === 'pending-tests' || qs.get('view') === 'pending') {
    return { authMode: null, tab: 'pending-tests', subTab: 'overview', nextPath: null };
  }
  if (path === '/performance' || path === '/performance/overall') {
    return { authMode: null, tab: 'performance-overall', subTab: 'overview', nextPath: null };
  }
  if (path === '/performance/reports') {
    return { authMode: null, tab: 'performance-reports', subTab: 'overview', nextPath: null };
  }
  if (path === '/performance/graphs') {
    return { authMode: null, tab: 'performance-graphs', subTab: 'overview', nextPath: null };
  }
  if (path === '/flashcards') {
    return { authMode: null, tab: 'flashcards', subTab: 'overview', nextPath: null };
  }
  if (path === '/notebook' || path === '/notes') {
    return { authMode: null, tab: 'notebook', subTab: 'overview', nextPath: null };
  }
  if (path === '/planner') {
    return { authMode: null, tab: 'planner', subTab: 'overview', nextPath: null };
  }
  if (path === '/library') {
    return { authMode: null, tab: 'library', subTab: 'overview', nextPath: null };
  }
  if (path === '/generator') {
    return { authMode: null, tab: 'generator', subTab: 'overview', nextPath: null };
  }
  if (path === '/legal') {
    return { authMode: null, tab: 'legal', subTab: 'overview', nextPath: null };
  }
  if (
    path === '/settings' ||
    path === '/preferences' ||
    qs.get('view') === 'settings' ||
    qs.get('view') === 'preferences'
  ) {
    return { authMode: null, tab: 'preferences', subTab: 'overview', nextPath: null };
  }
  if (path === '/menu' || qs.get('view') === 'menu') {
    return { authMode: null, tab: 'menu', subTab: 'overview', nextPath: null };
  }
  if (path === '/lectures' || path === '/video-lectures' || qs.get('view') === 'lectures') {
    return { authMode: null, tab: 'lectures', subTab: 'overview', nextPath: null };
  }
  if (path === '/books-notes' || path === '/books' || qs.get('view') === 'books-notes') {
    return { authMode: null, tab: 'books-notes', subTab: 'overview', nextPath: null };
  }
  if (path === '/nuggets' || qs.get('view') === 'nuggets') {
    return { authMode: null, tab: 'nuggets', subTab: 'overview', nextPath: null };
  }
  if (path === '/drills' || qs.get('view') === 'drills') {
    return { authMode: null, tab: 'drills', subTab: 'overview', nextPath: null };
  }
  return { authMode: null, tab: 'dashboard', subTab: 'overview', nextPath: null };
}

function rehydrateQuestionListFromBank(
  sessionQuestions: ExamQuestion[],
  bankMap: Map<string, ExamQuestion>
): { questions: ExamQuestion[]; changed: boolean } {
  let changed = false;
  const nextQuestions = sessionQuestions.map((sq) => {
    const fresh = bankMap.get(sq.id);
    if (!fresh) return sq;

    const freshOptMediaMap = new Map(
      (fresh.options || []).map((o) => [o.id, o.media] as const)
    );
    let optsChanged = false;
    const nextOptions = (sq.options || []).map((opt) => {
      const freshOptMedia = freshOptMediaMap.get(opt.id);
      if (JSON.stringify(opt.media ?? null) !== JSON.stringify(freshOptMedia ?? null)) {
        optsChanged = true;
        return freshOptMedia ? { ...opt, media: freshOptMedia } : { ...opt, media: undefined };
      }
      return opt;
    });

    const mediaChanged =
      sq.imageUrl !== fresh.imageUrl ||
      sq.imageCaption !== fresh.imageCaption ||
      Boolean(sq.mediaInStem) !== Boolean(fresh.mediaInStem) ||
      JSON.stringify(sq.media ?? null) !== JSON.stringify(fresh.media ?? null);

    if (!optsChanged && !mediaChanged) {
      return sq;
    }

    changed = true;
    return {
      ...sq,
      imageUrl: fresh.imageUrl,
      imageCaption: fresh.imageCaption,
      media: fresh.media,
      mediaInStem: fresh.mediaInStem,
      options: optsChanged ? nextOptions : sq.options,
    };
  });

  return { questions: changed ? nextQuestions : sessionQuestions, changed };
}

function rehydrateSessionFromBank(
  session: TestSession,
  bankMap: Map<string, ExamQuestion>
): { session: TestSession; changed: boolean } {
  const { questions, changed } = rehydrateQuestionListFromBank(session.questions, bankMap);
  if (!changed) return { session, changed: false };
  return {
    session: {
      ...session,
      questions,
    },
    changed: true,
  };
}

export default function App() {
  const initialRoute = parseRouteLocation();
  const [authRouteMode, setAuthRouteMode] = useState<AuthPageMode | null>(initialRoute.authMode);
  const [authNextPath, setAuthNextPath] = useState<string | null>(initialRoute.nextPath);
  const [subscriptionInitialTab, setSubscriptionInitialTab] = useState<SubscriptionSubTab>(
    initialRoute.subTab
  );
  const [currentTab, setCurrentTab] = useState<AppTab>(initialRoute.tab);
  const [tabHistory, setTabHistory] = useState<AppTab[]>([]);
  const workspaceScrollRef = useRef<HTMLDivElement | null>(null);
  const swipeContentRef = useRef<HTMLElement | null>(null);
  const swipePreviewRef = useRef<HTMLDivElement | null>(null);
  const [serialsSubTab, setSerialsSubTab] = useState<'generate' | 'serials' | 'subscriptions'>(
    'generate'
  );
  const [serialsRefreshSignal, setSerialsRefreshSignal] = useState(0);
  const [sessionResolved, setSessionResolved] = useState(false);
  const [legalInitialTab, setLegalInitialTab] = useState<LegalDocTab>('disclaimer');
  const [selectedStep, setSelectedStep] = useState<'Step 1' | 'Step 2 CK' | 'Step 3'>('Step 1');
  const [colorTheme, setColorTheme] = useState<AppColorThemeId>(() => getStoredAppTheme());
  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = getStoredAppTheme();
    if (stored === 'apple-dark') return true;
    if (stored === 'apple-light') return false;
    return localStorage.getItem('coursology_theme') === 'dark';
  });
  const handleChangeColorTheme = (next: AppColorThemeId) => {
    setColorTheme(next);
    applyAppTheme(next);
    if (next === 'apple-dark') setIsDark(true);
    if (next === 'apple-light') setIsDark(false);
  };
  const [fontSize, setFontSize] = useState<'normal' | 'large' | 'xl'>(() => {
    const saved = localStorage.getItem('coursology_font_size');
    return saved === 'large' || saved === 'xl' ? saved : 'normal';
  });
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showResetQBankModal, setShowResetQBankModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showLabValuesModal, setShowLabValuesModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [localQBanks, setLocalQBanks] = useState<LocalSQLiteQBank[]>([]);
  const [remoteCatalogQbanks, setRemoteCatalogQbanks] = useState<RemoteQBankInfo[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [downloadingCatalogSlug, setDownloadingCatalogSlug] = useState<string | null>(null);
  const [activeQBankSlug, setActiveQBankSlugState] = useState<string | null>(null);
  const [allQuestions, setAllQuestions] = useState<ExamQuestion[]>(SAMPLE_QUESTIONS);

  const initialScope = getUserStorageScope(null);
  const loadedScopeRef = useRef<string>(initialScope);
  const initialScoped = loadScopedStudyState(initialScope);

  const [sqliteProgress, setSqliteProgress] = useState<ParsedSQLiteQBank['progress']>(
    initialScoped.sqliteProgress
  );
  const [testSessions, setTestSessions] = useState<TestSession[]>(initialScoped.sessions);
  const [activeSession, setActiveSession] = useState<TestSession | null>(
    initialScoped.activeSession
  );
  const [notebookEntries, setNotebookEntries] = useState<NotebookEntry[]>(
    initialScoped.notebook
  );
  const [flashcards, setFlashcards] = useState<Flashcard[]>(() => {
    const existing = initialScoped.flashcards;
    try {
      if (typeof window !== 'undefined' && !window.localStorage.getItem(MOCK_FLASHCARDS_SEEDED_KEY)) {
        window.localStorage.setItem(MOCK_FLASHCARDS_SEEDED_KEY, '1');
        const starters = buildMockFlashcards();
        const starterById = new Map(starters.map((s) => [s.id, s]));
        const upgradedExisting = existing.map((c) => {
          const starter = starterById.get(c.id);
          if (!starter) return c;
          return {
            ...c,
            cardType: c.cardType || starter.cardType,
            front: starter.cardType === 'cloze' && !c.front.includes('{{c') ? starter.front : c.front,
            extra: c.extra ?? starter.extra,
            imageUrl: c.imageUrl || starter.imageUrl,
            audioUrl: c.audioUrl || starter.audioUrl,
            audioPreset: c.audioPreset || starter.audioPreset,
            audioLabel: c.audioLabel || starter.audioLabel,
            tableData: c.tableData || starter.tableData,
            flowchart: c.flowchart || starter.flowchart,
            occlusionRegions: c.occlusionRegions || starter.occlusionRegions,
          };
        });
        const existingIds = new Set(upgradedExisting.map((c) => c.id));
        const merged = [...upgradedExisting, ...starters.filter((c) => !existingIds.has(c.id))];
        return merged;
      }
    } catch {
      // ignore storage errors
    }
    return existing;
  });
  const [studyPreferences, setStudyPreferences] = useState<StudyPreferences>(
    initialScoped.preferences || DEFAULT_STUDY_PREFERENCES
  );
  const [reviewingSession, setReviewingSession] = useState<TestSession | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatusState>('idle');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [swUpdateApply, setSwUpdateApply] = useState<(() => Promise<void>) | null>(null);
  const isOnline = useOnlineStatus();
  const wasOfflineRef = useRef(!isOnline);

  const activeScope = getUserStorageScope(authUser?.id);
  const activeScopeRef = useRef(activeScope);
  activeScopeRef.current = activeScope;

  const sqliteProgressRef = useRef(sqliteProgress);
  sqliteProgressRef.current = sqliteProgress;
  const testSessionsRef = useRef(testSessions);
  testSessionsRef.current = testSessions;
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  const activeQBankSlugRef = useRef(activeQBankSlug);
  activeQBankSlugRef.current = activeQBankSlug;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const upsertSessionIntoList = (session: TestSession) => {
    const stamped: TestSession = {
      ...session,
      updatedAt: new Date().toISOString(),
    };
    const nextSessions = [
      stamped,
      ...testSessionsRef.current.filter((s) => s.id !== stamped.id),
    ];
    testSessionsRef.current = nextSessions;
    setTestSessions(nextSessions);
    saveScopedSessions(activeScopeRef.current, nextSessions);
  };

  // Revoke any remaining blob URLs when app unmounts
  useEffect(() => {
    return () => {
      revokeQBankObjectUrls();
    };
  }, []);

  // Switch & hydrate user-isolated vault + progress state cleanly when account changes
  const hydrateScopeState = async (userId: string | null) => {
    revokeQBankObjectUrls();
    const scope = setVaultScope(userId);
    const scopedData = loadScopedStudyState(scope);

    let hydratedSessions = scopedData.sessions;
    if (scopedData.activeSession && !scopedData.activeSession.isFinished) {
      const activeSess = scopedData.activeSession;
      const exists = hydratedSessions.some((s) => s.id === activeSess.id);
      hydratedSessions = exists
        ? hydratedSessions.map((s) => (s.id === activeSess.id ? activeSess : s))
        : [activeSess, ...hydratedSessions];
      saveScopedSessions(scope, hydratedSessions);
    }

    loadedScopeRef.current = scope;
    testSessionsRef.current = hydratedSessions;
    activeSessionRef.current = scopedData.activeSession;
    setTestSessions(hydratedSessions);
    setActiveSession(scopedData.activeSession);
    setSqliteProgress(scopedData.sqliteProgress);
    setNotebookEntries(scopedData.notebook);
    setFlashcards(scopedData.flashcards);
    setStudyPreferences(scopedData.preferences);
    setReviewingSession(null);

    let hydratedQuestions: ExamQuestion[] = SAMPLE_QUESTIONS;
    let hydratedSlug: string | null = null;

    try {
      const list = await listLocalQBanks(scope);
      setLocalQBanks(list);

      const savedSlug = getActiveQBankSlug(scope);
      if (savedSlug && list.some((b) => b.slug === savedSlug)) {
        const bytes = await loadLocalQBankBytes(savedSlug, scope);
        if (bytes) {
          const parsed = await parseQBankSqliteBytes(bytes, savedSlug);
          if (parsed.questions.length > 0) {
            hydratedQuestions = parsed.questions;
            hydratedSlug = savedSlug;
            setSqliteProgress((prev) => mergeProgressRecords(prev, parsed.progress || {}));
          }
        }
      }

      if (!hydratedSlug && list.length > 0) {
        const firstBank = list[0];
        const bytes = await loadLocalQBankBytes(firstBank.slug, scope);
        if (bytes) {
          const parsed = await parseQBankSqliteBytes(bytes, firstBank.slug, firstBank.name);
          if (parsed.questions.length > 0) {
            setActiveQBankSlug(firstBank.slug, scope);
            hydratedSlug = firstBank.slug;
            hydratedQuestions = parsed.questions;
            setSqliteProgress((prev) => mergeProgressRecords(prev, parsed.progress || {}));
          }
        }
      }

      // Fresh scope with no saved banks: try locally-authored synthetic demo endpoint or built-in SAMPLE_QUESTIONS
      if (!hydratedSlug) {
        try {
          const resp = await fetch('/api/mock-qbank/download');
          if (resp.ok) {
            const bytes = new Uint8Array(await resp.arrayBuffer());
            const parsed = await parseQBankSqliteBytes(
              bytes,
              'mock-usmle-step1',
              'StepFlow Sample USMLE Step 1'
            );
            if (parsed.questions.length > 0) {
              const nowIso = new Date().toISOString();
              const meta: LocalSQLiteQBank = {
                slug: parsed.meta.slug || 'mock-usmle-step1',
                name: parsed.meta.name || 'StepFlow Sample USMLE Step 1',
                step: parsed.meta.step || 'Step 1',
                description:
                  parsed.meta.description ||
                  'Locally-authored USMLE Step 1 sample QBank',
                version: parsed.meta.version || '1.0.0',
                questionCount: parsed.questions.length,
                sizeBytes: bytes.byteLength,
                downloadedAt: nowIso,
                updatedAt: parsed.meta.updatedAt || nowIso,
              };
              await saveLocalQBank(meta, bytes, scope);
              const updatedList = await listLocalQBanks(scope);
              setLocalQBanks(updatedList);
              setActiveQBankSlug(meta.slug, scope);
              hydratedSlug = meta.slug;
              hydratedQuestions = parsed.questions;
            }
          }
        } catch {
          // Offline or unreachable — fall back to built-in SAMPLE_QUESTIONS cleanly
        }
      }
    } catch {
      hydratedQuestions = SAMPLE_QUESTIONS;
      hydratedSlug = null;
    }

    const bankMap = new Map(hydratedQuestions.map((q) => [q.id, q]));
    const rehydratedSessions = hydratedSessions.map(
      (s) => rehydrateSessionFromBank(s, bankMap).session
    );
    const rehydratedActive = scopedData.activeSession
      ? rehydrateSessionFromBank(scopedData.activeSession, bankMap).session
      : null;

    testSessionsRef.current = rehydratedSessions;
    activeSessionRef.current = rehydratedActive;
    setTestSessions(rehydratedSessions);
    setActiveSession(rehydratedActive);
    setActiveQBankSlugState(hydratedSlug);
    setAllQuestions(hydratedQuestions);
  };

  // Keep active, saved, and reviewing sessions synchronized with fresh hydrated media URLs
  useEffect(() => {
    if (allQuestions.length === 0) return;
    const bankMap = new Map(allQuestions.map((q) => [q.id, q]));

    const currentActive = activeSessionRef.current;
    if (currentActive) {
      const { session: nextActive, changed } = rehydrateSessionFromBank(currentActive, bankMap);
      if (changed) {
        activeSessionRef.current = nextActive;
        setActiveSession(nextActive);
      }
    }

    let sessionsChanged = false;
    const nextSessions = testSessionsRef.current.map((s) => {
      const res = rehydrateSessionFromBank(s, bankMap);
      if (res.changed) sessionsChanged = true;
      return res.session;
    });
    if (sessionsChanged) {
      testSessionsRef.current = nextSessions;
      setTestSessions(nextSessions);
    }

    setReviewingSession((prev) => {
      if (!prev) return prev;
      const res = rehydrateSessionFromBank(prev, bankMap);
      return res.changed ? res.session : prev;
    });
  }, [allQuestions]);

  // Persist scoped study data ONLY when loadedScopeRef matches current scope
  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedSessions(activeScope, testSessions);
  }, [testSessions, activeScope]);

  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedActiveSession(activeScope, activeSession);
  }, [activeSession, activeScope]);

  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedSqliteProgress(activeScope, sqliteProgress);
  }, [sqliteProgress, activeScope]);

  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedNotebook(activeScope, notebookEntries);
  }, [notebookEntries, activeScope]);

  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedFlashcards(activeScope, flashcards);
  }, [flashcards, activeScope]);

  useEffect(() => {
    if (loadedScopeRef.current !== activeScope) return;
    saveScopedPreferences(activeScope, studyPreferences);
  }, [studyPreferences, activeScope]);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('coursology_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('coursology_theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    localStorage.setItem('coursology_font_size', fontSize);
  }, [fontSize]);

  useEffect(() => {
    return initClientErrorMonitoring();
  }, []);

  // Compute live QBank pool counts & Dashboard analytics from scoped testSessions + sqliteProgress
  const qbankStats = useMemo(() => {
    const bankMap = new Map(allQuestions.map((q) => [q.id, q]));
    const usedBankIds = new Set<string>();
    const correctBankIds = new Set<string>();
    const incorrectBankIds = new Set<string>();
    const markedBankIds = new Set<string>();
    const flaggedBankIds = new Set<string>();

    testSessions.forEach((s) => {
      s.questions.forEach((q) => {
        if (!bankMap.has(q.id)) return;
        if (s.marked?.[q.id]) markedBankIds.add(q.id);
        if (s.flagged?.[q.id]) flaggedBankIds.add(q.id);
        const ans = s.answers?.[q.id];
        const isSub = s.submittedAnswers?.[q.id] ?? s.isFinished;
        if (ans && isSub) {
          usedBankIds.add(q.id);
          if (ans === q.correctOptionId) {
            correctBankIds.add(q.id);
            incorrectBankIds.delete(q.id);
          } else {
            incorrectBankIds.add(q.id);
            correctBankIds.delete(q.id);
          }
        }
      });
    });

    Object.entries(sqliteProgress).forEach(([qId, prog]) => {
      const bankQ = bankMap.get(qId);
      if (!bankQ) return;
      if (prog.isMarked) markedBankIds.add(qId);
      if (prog.isFlagged) flaggedBankIds.add(qId);
      if (prog.isSubmitted && prog.selectedOptionId) {
        usedBankIds.add(qId);
        if (prog.selectedOptionId === bankQ.correctOptionId) {
          correctBankIds.add(qId);
          incorrectBankIds.delete(qId);
        } else {
          incorrectBankIds.add(qId);
          correctBankIds.delete(qId);
        }
      }
    });

    const totalCount = allQuestions.length;
    const usedCount = usedBankIds.size;
    const unusedCount = Math.max(0, totalCount - usedCount);
    const incorrectCount = incorrectBankIds.size;
    const markedCount = markedBankIds.size;
    const flaggedCount = flaggedBankIds.size;
    const correctCount = correctBankIds.size;
    const accuracyPct = usedCount > 0 ? Math.round((correctCount / usedCount) * 100) : 0;
    const completionPct =
      totalCount > 0 ? ((usedCount / totalCount) * 100).toFixed(1) : '0.0';
    const passProb =
      usedCount === 0
        ? 0
        : Math.min(99, Math.max(45, Math.round(accuracyPct * 0.6 + 48)));

    return {
      usedBankIds,
      incorrectBankIds,
      markedBankIds,
      flaggedBankIds,
      usedCount,
      unusedCount,
      incorrectCount,
      markedCount,
      flaggedCount,
      correctCount,
      accuracyPct,
      completionPct,
      passProb,
    };
  }, [allQuestions, testSessions, sqliteProgress]);

  const handleRefreshLocalVault = async () => {
    try {
      const list = await listLocalQBanks(activeScopeRef.current);
      setLocalQBanks(list);
    } catch {
      // IndexedDB unavailable
    }
  };

  const fetchQBankCatalog = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCatalogError(null);
      return;
    }
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const resp = await authFetch('/api/qbanks/catalog');
      if (resp.ok) {
        const data = await resp.json();
        setRemoteCatalogQbanks(Array.isArray(data.qbanks) ? data.qbanks : []);
      } else {
        setCatalogError('Unable to load remote QBank catalog.');
      }
    } catch {
      setCatalogError(null);
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    if (!sessionResolved) return;
    void fetchQBankCatalog();
  }, [sessionResolved, authUser?.id, isOnline]);

  const unifiedCatalogQbanks = useMemo(
    () =>
      mergeCatalogAndLocalQBanks({
        remoteQbanks: remoteCatalogQbanks,
        localQbanks: localQBanks,
        activeQBankSlug,
        isOwner: Boolean(authUser?.isOwner),
      }),
    [remoteCatalogQbanks, localQBanks, activeQBankSlug, authUser?.isOwner]
  );

  const downloadedAvailableQBanks = useMemo(
    () =>
      unifiedCatalogQbanks.filter(
        (b) => b.isLocalSaved && !b.isComingSoon && !b.isLocked
      ),
    [unifiedCatalogQbanks]
  );

  const pendingSessions = useMemo(
    () => testSessions.filter((s) => !s.isFinished),
    [testSessions]
  );

  const finishedSessions = useMemo(
    () => testSessions.filter((s) => s.isFinished),
    [testSessions]
  );

  const latestPendingSession = useMemo(() => {
    if (pendingSessions.length === 0) return null;
    const activeSlugLower = activeQBankSlug?.toLowerCase() || '';
    if (activeSlugLower) {
      const matching = pendingSessions.find(
        (s) => (s.qbankSlug || '').toLowerCase() === activeSlugLower
      );
      if (matching) return matching;
    }
    return pendingSessions[0] || null;
  }, [pendingSessions, activeQBankSlug]);

  const lastSessionForActiveQBank = useMemo(() => {
    if (testSessions.length === 0) return null;
    const activeSlugLower = activeQBankSlug?.toLowerCase() || '';
    const activeItem = unifiedCatalogQbanks.find(
      (b) => b.slug.toLowerCase() === activeSlugLower
    );
    const activeStep = activeItem ? normalizeStepTrack(activeItem.step) : selectedStep;

    const matchingBySlug = activeSlugLower
      ? testSessions.filter(
          (s) => (s.qbankSlug || '').toLowerCase() === activeSlugLower
        )
      : [];
    const pool =
      matchingBySlug.length > 0
        ? matchingBySlug
        : testSessions.filter((s) => normalizeStepTrack(s.step) === activeStep);
    const candidates = pool.length > 0 ? pool : testSessions;
    return candidates.find((s) => !s.isFinished) || candidates[0] || null;
  }, [testSessions, activeQBankSlug, unifiedCatalogQbanks, selectedStep]);

  const syncProgressToSupabase = async (
    notifyOnSuccess = false,
    userOverride?: AuthUser | null
  ) => {
    const effectiveUser = userOverride ?? authUser;
    if (!navigator.onLine) {
      setSyncStatus('offline_queued');
      return false;
    }
    if (!supabaseConfigured || !effectiveUser?.id) return false;

    const scope = getUserStorageScope(effectiveUser.id);
    setSyncStatus('syncing');
    try {
      const summaries = testSessionsRef.current.slice(0, 50).map((s) => ({
        id: s.id,
        title: s.title,
        mode: s.mode,
        step: s.step,
        qbankSlug: s.qbankSlug,
        qbankName: s.qbankName,
        isFinished: s.isFinished,
        score: s.score,
        totalTimeSpent: s.totalTimeSpent,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt || s.createdAt,
      }));
      const resp = await authFetch('/api/progress/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeQBankSlug: activeQBankSlugRef.current,
          sqliteProgress: sqliteProgressRef.current,
          sessionSummaries: summaries,
          updatedAt: new Date().toISOString(),
        }),
      });
      if (resp.ok) {
        setScopedPendingSync(scope, false);
        setSyncStatus('synced');
        if (notifyOnSuccess) {
          showToast('Back online — study progress synced to cloud.');
        }
        return true;
      }
      setSyncStatus('error');
    } catch {
      setSyncStatus(navigator.onLine ? 'error' : 'offline_queued');
    }
    return false;
  };

  useEffect(() => {
    initServiceWorkerUpdates({
      onNeedRefresh: (applyFn) => {
        setSwUpdateApply(() => applyFn);
      },
      onOfflineReady: () => {
        showToast('Offline study mode ready.');
      },
    });
  }, []);

  // Boot: resolve server session and hydrate user-isolated local vault/progress
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let resolvedUser: AuthUser | null = null;
      if (navigator.onLine) {
        try {
          const res = await authFetch('/api/auth/session');
          const data = await res.json();
          if (!cancelled) {
            setSupabaseConfigured(Boolean(data.supabaseConfigured));
            resolvedUser = data.authenticated && data.user ? (data.user as AuthUser) : null;
            setAuthUser(resolvedUser);
          }
        } catch {
          // offline mode
        }
      }
      if (!cancelled) {
        await hydrateScopeState(resolvedUser?.id ?? null);
        setSessionResolved(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Browser back/forward popstate listener for clean URL synchronization
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRouteLocation();
      setAuthRouteMode(parsed.authMode);
      setAuthNextPath(parsed.nextPath);
      setSubscriptionInitialTab(parsed.subTab);
      setCurrentTab(parsed.tab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Protected route guard once initial session check has resolved
  useEffect(() => {
    if (!sessionResolved || authRouteMode || activeSession) return;
    if (typeof window === 'undefined') return;
    const p = window.location.pathname.toLowerCase();
    const isProtectedPath =
      p === '/staff' ||
      p === '/admin' ||
      p === '/owner-tools' ||
      p === '/generate-serials' ||
      p === '/checkout' ||
      p === '/activate';
    if (isProtectedPath && !authUser) {
      const safeNext = sanitizePostLoginRedirect(p);
      setAuthNextPath(safeNext);
      setAuthRouteMode('login');
      try {
        window.history.replaceState(
          null,
          '',
          `/login?next=${encodeURIComponent(safeNext)}`
        );
      } catch {
        // ignore
      }
    }
  }, [sessionResolved, authRouteMode, authUser?.id, activeSession]);

  // Sync & conflict-resolve with cloud whenever signed in & online
  useEffect(() => {
    if (!supabaseConfigured || !authUser?.id) return;
    if (!isOnline) {
      setSyncStatus('offline_queued');
      return;
    }

    const scope = getUserStorageScope(authUser.id);
    const localState = loadScopedStudyState(scope);
    if (localState.pendingSync) {
      void syncProgressToSupabase(false, authUser);
    } else {
      setSyncStatus('syncing');
      authFetch('/api/progress/sync')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          const remoteProg = data?.progress?.sqliteProgress;
          if (remoteProg && typeof remoteProg === 'object') {
            setSqliteProgress((prev) => mergeProgressRecords(prev, remoteProg));
          }
          const remoteSummaries = data?.progress?.sessionSummaries;
          if (Array.isArray(remoteSummaries) && remoteSummaries.length > 0) {
            setTestSessions((prev) => mergeSessionSummaries(prev, remoteSummaries));
          }
          setSyncStatus('synced');
        })
        .catch(() => {
          setSyncStatus('error');
        });
    }
  }, [supabaseConfigured, authUser?.id, isOnline]);

  // Offline -> Online transition handler
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setSyncStatus('offline_queued');
      return;
    }

    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      (async () => {
        try {
          const resp = await authFetch('/api/auth/session');
          if (resp.ok) {
            const data = await resp.json();
            setSupabaseConfigured(Boolean(data.supabaseConfigured));
            const nextUser = data.authenticated && data.user ? (data.user as AuthUser) : null;
            setAuthUser(nextUser);
            if (nextUser?.id) {
              const scope = getUserStorageScope(nextUser.id);
              if (loadScopedStudyState(scope).pendingSync) {
                await syncProgressToSupabase(true, nextUser);
              }
            }
          }
        } catch {
          // ignore transient error
        }
      })();
    }
  }, [isOnline]);

  const workspacePathMap: Partial<Record<AppTab, string>> = {
    dashboard: '/dashboard',
    qbanks: '/qbanks',
    create: '/create',
    history: '/history',
    'pending-tests': '/pending-tests',
    performance: '/performance',
    'performance-overall': '/performance/overall',
    'performance-reports': '/performance/reports',
    'performance-graphs': '/performance/graphs',
    flashcards: '/flashcards',
    'flashcards-my-decks': '/flashcards',
    'flashcards-ready-decks': '/flashcards',
    notebook: '/notebook',
    notes: '/notes',
    planner: '/planner',
    library: '/library',
    generator: '/generator',
    'qbank-vault': '/admin',
    'owner-tools': '/owner-tools',
    'generate-serials': '/generate-serials',
    billing: '/subscription',
    activate: '/activate',
    staff: '/staff',
    legal: '/legal',
    preferences: '/settings',
    menu: '/menu',
    lectures: '/lectures',
    'books-notes': '/books-notes',
    nuggets: '/nuggets',
    drills: '/drills',
  };

  const [activeDrillTitle, setActiveDrillTitle] = useState<string | null>(null);
  const [drillsThemeSignal, setDrillsThemeSignal] = useState(0);
  const [flashcardsMenuSignal, setFlashcardsMenuSignal] = useState(0);
  const exitActiveDrillRef = useRef<(() => void) | null>(null);
  const handleRegisterExitDrill = useCallback((fn: (() => void) | null) => {
    exitActiveDrillRef.current = fn;
  }, []);

  const handleLoadQBankQuestionsForDrills = useCallback(
    async (slug: string): Promise<ExamQuestion[]> => {
      if (
        activeQBankSlugRef.current &&
        activeQBankSlugRef.current.toLowerCase() === slug.toLowerCase() &&
        allQuestions.length > 0
      ) {
        return allQuestions;
      }
      const bytes = await loadLocalQBankBytes(slug, activeScopeRef.current);
      if (!bytes) return [];
      const bankMeta = localQBanks.find(
        (b) => b.slug.toLowerCase() === slug.toLowerCase()
      );
      const parsed = await parseQBankSqliteBytes(bytes, slug, bankMeta?.name);
      return parsed.questions;
    },
    [allQuestions, localQBanks]
  );

  useEffect(() => {
    if (currentTab !== 'drills' && activeDrillTitle !== null) {
      setActiveDrillTitle(null);
    }
  }, [currentTab, activeDrillTitle]);

  const scrollWorkspaceToTop = useCallback(() => {
    if (workspaceScrollRef.current) {
      workspaceScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigateWorkspaceTab = (
    tab: AppTab,
    subTabOverride?: SubscriptionSubTab,
    options?: { skipHistoryPush?: boolean }
  ) => {
    setAuthRouteMode(null);
    setAuthNextPath(null);
    if (tab === 'activate') {
      setSubscriptionInitialTab('activate-serial');
    } else if (subTabOverride) {
      setSubscriptionInitialTab(subTabOverride);
    } else if (tab === 'billing') {
      setSubscriptionInitialTab('overview');
    }
    if (!options?.skipHistoryPush && tab !== currentTab) {
      setTabHistory((prev) => [...prev.slice(-24), currentTab]);
    }
    setCurrentTab(tab);
    if (typeof window !== 'undefined') {
      const targetPath = workspacePathMap[tab] || '/dashboard';
      if (window.location.pathname !== targetPath) {
        try {
          window.history.pushState(null, '', targetPath);
        } catch {
          // ignore
        }
      }
    }
  };

  const handleGoBack = () => {
    const prevTab = tabHistory.length > 0 ? tabHistory[tabHistory.length - 1] : null;
    if (prevTab && prevTab !== currentTab) {
      setTabHistory((prev) => prev.slice(0, -1));
      navigateWorkspaceTab(prevTab, undefined, { skipHistoryPush: true });
      return;
    }
    const fallbackParent = (ROUTE_META_MAP[currentTab]?.parentTab || 'dashboard') as AppTab;
    navigateWorkspaceTab(fallbackParent, undefined, { skipHistoryPush: true });
  };

  const ALL_SWIPE_ORDER: Array<{ tab: AppTab; label: string }> = [
    { tab: 'dashboard', label: 'Home' },
    { tab: 'qbanks', label: 'QBanks' },
    { tab: 'create', label: 'New Test' },
    { tab: 'history', label: 'Tests' },
    { tab: 'performance-overall', label: 'Performance' },
    { tab: 'menu', label: 'Menu' },
  ];

  const getUnifiedPagerIndex = (tab: AppTab): number => {
    if (tab === 'pending-tests') return 3;
    if (tab === 'performance' || tab === 'performance-reports' || tab === 'performance-graphs') {
      return 4;
    }
    return ALL_SWIPE_ORDER.findIndex((item) => item.tab === tab);
  };

  const getBackSwipeTarget = (): SwipeTarget | null => {
    if (currentTab === 'dashboard') return null;
    const prevTab =
      tabHistory.length > 0 && tabHistory[tabHistory.length - 1] !== currentTab
        ? tabHistory[tabHistory.length - 1]
        : ((ROUTE_META_MAP[currentTab]?.parentTab || 'dashboard') as AppTab);
    const label = ROUTE_META_MAP[prevTab]?.label || 'Home';
    return {
      tab: prevTab,
      label: label === 'Overview' ? 'Home' : label,
      isBack: true,
      onTrigger: () => {
        handleGoBack();
      },
    };
  };

  const isAnyOverlayOpen =
    mobileMenuOpen ||
    Boolean(reviewingSession) ||
    showSearchModal ||
    showResetQBankModal ||
    showSettingsModal ||
    showLabValuesModal ||
    showHelpModal ||
    showAuthModal ||
    Boolean(authRouteMode) ||
    Boolean(activeSession);

  const swipePreview = useSwipeNavigation({
    enabled: !isAnyOverlayOpen,
    containerRef: workspaceScrollRef,
    contentRef: swipeContentRef,
    previewRef: swipePreviewRef,
    getPrevTarget: ({ fromLeftEdge }) => {
      // Active drill game swipes back to the Drills listing (immediate parent)
      if (currentTab === 'drills' && activeDrillTitle) {
        return {
          tab: 'drills',
          label: 'Drills',
          isBack: true,
          onTrigger: () => {
            exitActiveDrillRef.current?.();
          },
        };
      }
      // Sub-views (pending-tests, reports, graphs) swipe right to go Back
      if (
        currentTab === 'pending-tests' ||
        currentTab === 'performance-reports' ||
        currentTab === 'performance-graphs'
      ) {
        return getBackSwipeTarget();
      }
      // Explicit left-edge swipe always behaves as Back on secondary/detail views
      const pagerIdx = getUnifiedPagerIndex(currentTab);
      if (fromLeftEdge && currentTab !== 'dashboard' && pagerIdx < 0) {
        return getBackSwipeTarget();
      }
      // Continuous swipe across Home → QBanks → New Test → Tests → Performance → Menu
      if (pagerIdx > 0) {
        const target = ALL_SWIPE_ORDER[pagerIdx - 1];
        return {
          tab: target.tab,
          label: target.label,
          onTrigger: () => {
            navigateWorkspaceTab(target.tab);
          },
        };
      }
      if (currentTab !== 'dashboard') {
        return getBackSwipeTarget();
      }
      return null;
    },
    getNextTarget: () => {
      if (currentTab === 'drills' && activeDrillTitle) {
        return null;
      }
      const pagerIdx = getUnifiedPagerIndex(currentTab);
      if (pagerIdx >= 0 && pagerIdx < ALL_SWIPE_ORDER.length - 1) {
        const target = ALL_SWIPE_ORDER[pagerIdx + 1];
        return {
          tab: target.tab,
          label: target.label,
          onTrigger: () => {
            navigateWorkspaceTab(target.tab);
          },
        };
      }
      return null;
    },
  });

  const refreshAuthSessionAndCatalog = async (message?: string) => {
    if (message) showToast(message);
    try {
      const resp = await authFetch('/api/auth/session');
      if (resp.ok) {
        const data = await resp.json();
        if (data.authenticated && data.user) {
          setAuthUser(data.user as AuthUser);
        }
      }
    } catch {
      // ignore
    }
    try {
      await fetchQBankCatalog();
    } catch {
      // ignore
    }
  };

  const openAuthPage = (mode: AuthPageMode = 'login', nextPath?: string) => {
    const safeNext = nextPath ? sanitizePostLoginRedirect(nextPath) : null;
    setAuthNextPath(safeNext);
    setAuthRouteMode(mode);
    if (typeof window !== 'undefined') {
      const routeMap: Record<AuthPageMode, string> = {
        login: '/login',
        signup: '/signup',
        forgot: '/forgot-password',
        reset: '/reset-password',
      };
      const url = safeNext
        ? `${routeMap[mode]}?next=${encodeURIComponent(safeNext)}`
        : routeMap[mode];
      try {
        window.history.pushState(null, '', url);
      } catch {
        // ignore
      }
    }
  };

  const handleAuthenticatedUser = async (user: AuthUser, nextPath?: string | null) => {
    setAuthUser(user);
    await hydrateScopeState(user.id);
    showToast(`Signed in as ${user.email}`);
    const dest = sanitizePostLoginRedirect(nextPath || authNextPath);
    setAuthRouteMode(null);
    setAuthNextPath(null);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', dest);
      } catch {
        // ignore
      }
    }
    if (dest.startsWith('/activate')) {
      setSubscriptionInitialTab('activate-serial');
      setCurrentTab('activate');
    } else if (dest.startsWith('/checkout')) {
      setSubscriptionInitialTab('bank-transfer');
      setCurrentTab('billing');
    } else if (dest.startsWith('/subscription')) {
      setSubscriptionInitialTab('overview');
      setCurrentTab('billing');
    } else if (dest.startsWith('/staff')) {
      setCurrentTab('staff');
    } else if (dest.startsWith('/admin')) {
      setCurrentTab('qbank-vault');
    } else if (dest.startsWith('/qbanks')) {
      setCurrentTab('qbanks');
    } else if (dest.startsWith('/legal')) {
      setCurrentTab('legal');
    } else if (authRouteMode) {
      setCurrentTab('dashboard');
    }
  };

  const handleActivateLocalQBank = (
    slug: string,
    questions: ExamQuestion[],
    name: string,
    progress: ParsedSQLiteQBank['progress'] = {}
  ) => {
    const prevSlug = activeQBankSlugRef.current;
    if (prevSlug && prevSlug !== slug) {
      revokeQBankObjectUrls(prevSlug);
    }
    const scope = activeScopeRef.current;
    setActiveQBankSlug(slug, scope);
    setActiveQBankSlugState(slug);
    setAllQuestions(questions);
    setSqliteProgress((prev) => mergeProgressRecords(prev, progress));
    showToast(`Active QBank switched to "${name}" (${questions.length} Qs).`);
  };

  const handleActivateCatalogBank = async (item: UnifiedQBankItem) => {
    const scope = activeScopeRef.current;
    try {
      if (
        activeQBankSlugRef.current &&
        activeQBankSlugRef.current.toLowerCase() === item.slug.toLowerCase() &&
        allQuestions.length > 0
      ) {
        setSelectedStep(normalizeStepTrack(item.step));
        navigateWorkspaceTab('create');
        return;
      }
      const bytes = await loadLocalQBankBytes(item.slug, scope);
      if (!bytes) {
        await handleDownloadCatalogBank(item);
        return;
      }
      const parsed = await parseQBankSqliteBytes(bytes, item.slug, item.name);
      setSelectedStep(normalizeStepTrack(parsed.meta.step || item.step));
      handleActivateLocalQBank(item.slug, parsed.questions, item.name, parsed.progress);
      navigateWorkspaceTab('create');
    } catch {
      showToast('Unable to load local SQLite QBank.');
    }
  };

  const handleDownloadCatalogBank = async (item: UnifiedQBankItem) => {
    if (item.isComingSoon) {
      if (authUser?.isOwner) {
        navigateWorkspaceTab('qbank-vault');
        return;
      }
      showToast(`"${item.name}" will be available once published by the administrator.`);
      return;
    }
    if (item.isLocked) {
      handleUnlockCatalogBank(item);
      return;
    }
    if (!authUser && item.slug !== 'mock-usmle-step1') {
      openAuthPage('login', '/qbanks');
      return;
    }

    setDownloadingCatalogSlug(item.slug);
    try {
      const endpoint =
        item.slug === 'mock-usmle-step1' && item.source === 'local-sample'
          ? '/api/mock-qbank/download'
          : `/api/qbanks/${encodeURIComponent(item.slug)}/download`;
      const resp = await authFetch(endpoint);
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        showToast(err.error || `Unable to download ${item.name}.`);
        return;
      }
      const bytes = new Uint8Array(await resp.arrayBuffer());
      const parsed = await parseQBankSqliteBytes(bytes, item.slug, item.name);
      const normalizedStep = normalizeStepTrack(parsed.meta.step || item.step);
      const localMeta: LocalSQLiteQBank = {
        slug: parsed.meta.slug || item.slug,
        name: parsed.meta.name || item.name,
        step: normalizedStep,
        description: parsed.meta.description || item.description,
        version: parsed.meta.version || item.version,
        questionCount: parsed.questions.length,
        sizeBytes: bytes.byteLength,
        downloadedAt: new Date().toISOString(),
        updatedAt: parsed.meta.updatedAt || item.updatedAt,
        requiredPlan: item.requiredPlan,
      };
      const scope = activeScopeRef.current;
      await saveLocalQBank(localMeta, bytes, scope);
      await handleRefreshLocalVault();
      if (parsed.questions.length > 0) {
        setSelectedStep(normalizedStep);
        handleActivateLocalQBank(localMeta.slug, parsed.questions, localMeta.name, parsed.progress);
        navigateWorkspaceTab('create');
      }
    } catch {
      showToast('Failed to download QBank SQLite package.');
    } finally {
      setDownloadingCatalogSlug(null);
    }
  };

  const handleUnlockCatalogBank = (item: UnifiedQBankItem) => {
    if (item.isComingSoon) {
      if (authUser?.isOwner) {
        navigateWorkspaceTab('qbank-vault');
      } else {
        showToast(`"${item.name}" is scheduled and awaiting publication.`);
      }
      return;
    }
    if (!authUser) {
      openAuthPage('login', '/subscription');
      return;
    }
    navigateWorkspaceTab('billing', 'bank-transfer');
  };

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    revokeQBankObjectUrls();
    setAuthUser(null);
    setSyncStatus('idle');
    await hydrateScopeState(null);
    if (currentTab === 'staff' || currentTab === 'generate-serials' || currentTab === 'owner-tools') {
      navigateWorkspaceTab('dashboard');
    }
    showToast('Signed out — switched to isolated guest storage.');
  };

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (colorTheme === 'apple-light' || colorTheme === 'apple-dark') {
      const nextTheme: AppColorThemeId = nextDark ? 'apple-dark' : 'apple-light';
      setColorTheme(nextTheme);
      applyAppTheme(nextTheme);
    }
  };

  // Start new test with Pool + Difficulty + System/Subject filtering
  const handleStartTest = (config: {
    mode: 'tutor' | 'timed' | 'untimed';
    questionPool?: QuestionPoolFilter;
    questionCount: number;
    selectedSystems: string[];
    selectedSubjects: string[];
    selectedDifficulties?: Array<'Easy' | 'Medium' | 'Hard'>;
    customTitle?: string;
  }) => {
    let baseQuestions = allQuestions;
    if (config.questionPool && config.questionPool !== 'all') {
      const filteredByPool = allQuestions.filter((q) => {
        if (config.questionPool === 'unused') return !qbankStats.usedBankIds.has(q.id);
        if (config.questionPool === 'incorrect') return qbankStats.incorrectBankIds.has(q.id);
        if (config.questionPool === 'marked') return qbankStats.markedBankIds.has(q.id);
        if (config.questionPool === 'flagged') return qbankStats.flaggedBankIds.has(q.id);
        return true;
      });
      if (filteredByPool.length > 0) {
        baseQuestions = filteredByPool;
      } else {
        showToast(
          `No ${config.questionPool} questions found — including all matching questions instead.`
        );
      }
    }

    if (config.selectedDifficulties && config.selectedDifficulties.length > 0) {
      const diffFiltered = baseQuestions.filter((q) =>
        config.selectedDifficulties!.includes((q.difficulty || 'Medium') as 'Easy' | 'Medium' | 'Hard')
      );
      if (diffFiltered.length > 0) {
        baseQuestions = diffFiltered;
      }
    }

    const matchSys = (qSys: string) =>
      config.selectedSystems.length === 0 ||
      config.selectedSystems.some(
        (s) =>
          qSys.toLowerCase() === s.toLowerCase() ||
          qSys.toLowerCase().includes(s.toLowerCase().split(' ')[0])
      );
    const matchSub = (qSub: string) =>
      config.selectedSubjects.length === 0 ||
      config.selectedSubjects.some(
        (s) =>
          qSub.toLowerCase() === s.toLowerCase() ||
          qSub.toLowerCase().includes(s.toLowerCase().split(' ')[0])
      );

    const exactPool = baseQuestions.filter((q) => matchSys(q.system) && matchSub(q.subject));
    const broadPool = baseQuestions.filter((q) => matchSys(q.system) || matchSub(q.subject));

    const questionsToUse =
      exactPool.length > 0 ? exactPool : broadPool.length > 0 ? broadPool : baseQuestions;
    const shuffled = [...questionsToUse].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, Math.min(config.questionCount, shuffled.length));

    const nowIso = new Date().toISOString();
    const activeSlugNow = activeQBankSlugRef.current;
    const activeBankMatch = unifiedCatalogQbanks.find(
      (b) => b.slug.toLowerCase() === (activeSlugNow || '').toLowerCase()
    );
    const newSession: TestSession = {
      id: `SES-${Date.now().toString().slice(-6)}`,
      title:
        config.customTitle ||
        `${selectedStep} Practice Block #${testSessions.length + 1}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      mode: config.mode,
      step: selectedStep,
      qbankSlug: activeSlugNow || undefined,
      qbankName: activeBankMatch?.name || undefined,
      questions: selected,
      currentQuestionIndex: 0,
      answers: {},
      submittedAnswers: {},
      marked: {},
      flagged: {},
      completed: {},
      struckOptions: {},
      notes: {},
      highlights: {},
      timeRemaining: selected.length * 90,
      totalTimeSpent: 0,
      questionTimes: {},
      isFinished: false,
    };

    upsertSessionIntoList(newSession);
    activeSessionRef.current = newSession;
    setActiveSession(newSession);
  };

  const handleQuickStart = () => {
    handleStartTest({
      mode: 'tutor',
      questionCount: Math.min(10, allQuestions.length),
      selectedSystems: [
        'Cardiovascular System',
        'Respiratory System',
        'Gastrointestinal & Nutrition',
        'Renal & Urinary System',
        'Nervous System & Special Senses',
        'Endocrine & Metabolic',
      ],
      selectedSubjects: ['Pathology', 'Pharmacology', 'Physiology'],
    });
  };

  const handleFinishTest = () => {
    const current = activeSessionRef.current || activeSession;
    if (!current) return;

    let correctCount = 0;
    current.questions.forEach((q) => {
      if (current.answers[q.id] === q.correctOptionId) {
        correctCount++;
      }
    });

    const finished: TestSession = {
      ...current,
      updatedAt: new Date().toISOString(),
      isFinished: true,
      score: {
        correct: correctCount,
        total: current.questions.length,
        percentage: Math.round(
          (correctCount / (current.questions.length || 1)) * 100
        ),
      },
    };

    const nextSessions = [finished, ...testSessionsRef.current.filter((s) => s.id !== finished.id)];
    testSessionsRef.current = nextSessions;
    setTestSessions(nextSessions);
    saveScopedSessions(activeScopeRef.current, nextSessions);
    activeSessionRef.current = null;
    setActiveSession(null);
    setReviewingSession(finished);
    setScopedPendingSync(activeScopeRef.current, true);
    if (navigator.onLine && supabaseConfigured && authUser?.id) {
      void syncProgressToSupabase(false);
    }
  };

  const suspendActiveSessionToWorkspace = (nextTab?: AppTab) => {
    const currentActive = activeSessionRef.current || activeSession;
    if (currentActive) {
      if (!currentActive.isFinished) {
        upsertSessionIntoList(currentActive);
        setScopedPendingSync(activeScopeRef.current, true);
      }
      activeSessionRef.current = null;
      setActiveSession(null);
    }
    if (nextTab) {
      navigateWorkspaceTab(nextTab);
    }
  };

  const handleSuspendTest = () => {
    suspendActiveSessionToWorkspace('history');
  };

  const resolveFreshSession = async (session: TestSession): Promise<TestSession> => {
    const bankMap = new Map(allQuestions.map((q) => [q.id, q]));
    let { session: rehydrated } = rehydrateSessionFromBank(session, bankMap);

    // If session belongs to a different local QBank whose questions aren't in allQuestions,
    // hydrate media from that QBank's stored SQLite bytes as well.
    if (
      rehydrated.qbankSlug &&
      rehydrated.qbankSlug !== activeQBankSlugRef.current &&
      rehydrated.questions.some((q) => !bankMap.has(q.id))
    ) {
      try {
        const bytes = await loadLocalQBankBytes(rehydrated.qbankSlug, activeScopeRef.current);
        if (bytes) {
          const parsed = await parseQBankSqliteBytes(bytes, rehydrated.qbankSlug, rehydrated.qbankName);
          const sessionBankMap = new Map(parsed.questions.map((q) => [q.id, q]));
          rehydrated = rehydrateSessionFromBank(rehydrated, sessionBankMap).session;
        }
      } catch {
        // non-fatal fallback
      }
    }
    return rehydrated;
  };

  const handleResumeSession = (session: TestSession) => {
    const bankMap = new Map(allQuestions.map((q) => [q.id, q]));
    const immediate = rehydrateSessionFromBank(session, bankMap).session;
    activeSessionRef.current = immediate;
    setActiveSession(immediate);
    if (
      immediate.qbankSlug &&
      immediate.qbankSlug !== activeQBankSlugRef.current &&
      immediate.questions.some((q) => !bankMap.has(q.id))
    ) {
      void resolveFreshSession(immediate).then((hydrated) => {
        if (activeSessionRef.current?.id === hydrated.id) {
          activeSessionRef.current = hydrated;
          setActiveSession(hydrated);
        }
      });
    }
  };

  const handleClearPendingSession = (sessionId: string) => {
    const nextSessions = testSessionsRef.current.filter((s) => s.id !== sessionId);
    testSessionsRef.current = nextSessions;
    setTestSessions(nextSessions);
    saveScopedSessions(activeScopeRef.current, nextSessions);
    if ((activeSessionRef.current || activeSession)?.id === sessionId) {
      activeSessionRef.current = null;
      setActiveSession(null);
    }
    setScopedPendingSync(activeScopeRef.current, true);
    if (navigator.onLine && supabaseConfigured && authUser?.id) {
      void syncProgressToSupabase(false);
    }
    showToast('Cleared test.');
  };

  const handleClearAllPendingSessions = () => {
    const nextSessions = testSessionsRef.current.filter((s) => s.isFinished);
    testSessionsRef.current = nextSessions;
    setTestSessions(nextSessions);
    saveScopedSessions(activeScopeRef.current, nextSessions);
    const currentActive = activeSessionRef.current || activeSession;
    if (currentActive && !currentActive.isFinished) {
      activeSessionRef.current = null;
      setActiveSession(null);
    }
    setScopedPendingSync(activeScopeRef.current, true);
    if (navigator.onLine && supabaseConfigured && authUser?.id) {
      void syncProgressToSupabase(false);
    }
    showToast('Cleared all pending tests.');
  };

  const handleReviewSession = (session: TestSession) => {
    const bankMap = new Map(allQuestions.map((q) => [q.id, q]));
    const immediate = rehydrateSessionFromBank(session, bankMap).session;
    const allSubmitted: Record<string, boolean> = {};
    immediate.questions.forEach((q) => {
      allSubmitted[q.id] = true;
    });

    const reviewSess: TestSession = {
      ...immediate,
      submittedAnswers: allSubmitted,
    };
    activeSessionRef.current = reviewSess;
    setActiveSession(reviewSess);
    setReviewingSession(null);
    if (
      reviewSess.qbankSlug &&
      reviewSess.qbankSlug !== activeQBankSlugRef.current &&
      reviewSess.questions.some((q) => !bankMap.has(q.id))
    ) {
      void resolveFreshSession(reviewSess).then((hydrated) => {
        if (activeSessionRef.current?.id === hydrated.id) {
          activeSessionRef.current = hydrated;
          setActiveSession(hydrated);
        }
      });
    }
  };

  const handleAddNotebookEntry = (entry: {
    title: string;
    content: string;
    subject: string;
    system: string;
  }) => {
    const newEntry: NotebookEntry = {
      id: `NOTE-${Date.now()}`,
      ...entry,
      createdAt: new Date().toISOString(),
    };
    setNotebookEntries((prev) => [newEntry, ...prev]);
  };

  const handleDeleteNotebookEntry = (id: string) => {
    setNotebookEntries((prev) => prev.filter((n) => n.id !== id));
  };

  const handleAddFlashcard = (card: {
    questionId?: string;
    sourceQuestion?: Flashcard['sourceQuestion'];
    front: string;
    back: string;
    topic: string;
    deckId?: string;
    deckName?: string;
    tags?: string[];
    cardType?: Flashcard['cardType'];
    extra?: string;
    imageUrl?: string;
    audioUrl?: string;
    audioPreset?: Flashcard['audioPreset'];
    audioLabel?: string;
    tableData?: Flashcard['tableData'];
    flowchart?: Flashcard['flowchart'];
    occlusionRegions?: Flashcard['occlusionRegions'];
  }) => {
    const newCard: Flashcard = {
      id: `FC-${Date.now()}`,
      ...card,
      deckId: card.deckId || 'deck-custom',
      deckName: card.deckName || 'My Custom Deck',
      cardType: card.cardType || 'basic',
      tags: card.tags || [],
      difficulty: 'medium',
      cardState: 'new',
      learningStep: 0,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      createdAt: new Date().toISOString(),
    };
    setFlashcards((prev) => [newCard, ...prev]);
  };

  const handleAddFlashcardsBatch = (
    cards: Array<{
      questionId?: string;
      sourceQuestion?: Flashcard['sourceQuestion'];
      front: string;
      back: string;
      topic: string;
      deckId?: string;
      deckName?: string;
      tags?: string[];
      cardType?: Flashcard['cardType'];
      extra?: string;
      imageUrl?: string;
      audioUrl?: string;
      audioPreset?: Flashcard['audioPreset'];
      audioLabel?: string;
      tableData?: Flashcard['tableData'];
      flowchart?: Flashcard['flowchart'];
      occlusionRegions?: Flashcard['occlusionRegions'];
      difficulty?: 'easy' | 'medium' | 'hard';
    }>
  ) => {
    if (!cards.length) return;
    const baseTs = Date.now();
    const createdAt = new Date(baseTs).toISOString();
    const batch: Flashcard[] = cards.map((card, idx) => ({
      id: `FC-${baseTs}-${idx}`,
      ...card,
      deckId: card.deckId || 'deck-custom',
      deckName: card.deckName || 'My Custom Deck',
      cardType: card.cardType || 'basic',
      tags: card.tags || [],
      difficulty: card.difficulty || 'medium',
      cardState: 'new',
      learningStep: 0,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      createdAt,
    }));
    setFlashcards((prev) => [...batch, ...prev]);
  };

  const handleUpdateFlashcard = (updated: Flashcard) => {
    setFlashcards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleteFlashcard = (id: string) => {
    setFlashcards((prev) => prev.filter((c) => c.id !== id));
  };

  const handleRestoreStarterCards = (starterCards: Flashcard[]) => {
    setFlashcards((prev) => {
      const existingIds = new Set(prev.map((c) => c.id));
      const missing = starterCards.filter((c) => !existingIds.has(c.id));
      return [...prev, ...missing];
    });
  };

  const handleAddQuestionToBank = (question: ExamQuestion) => {
    setAllQuestions((prev) => [question, ...prev]);
  };

  const handleConfirmResetQBank = async () => {
    const scope = activeScopeRef.current;
    clearScopedQBankProgress(scope);
    setTestSessions([]);
    setSqliteProgress({});
    setActiveSession(null);

    if (activeQBankSlug) {
      try {
        const bytes = await loadLocalQBankBytes(activeQBankSlug, scope);
        if (bytes) {
          const clearedBytes = await clearLocalSqliteProgress(bytes);
          const existingMeta = localQBanks.find((b) => b.slug === activeQBankSlug);
          if (existingMeta) {
            const nextMeta: LocalSQLiteQBank = {
              ...existingMeta,
              sizeBytes: clearedBytes.byteLength,
              updatedAt: new Date().toISOString(),
            };
            await saveLocalQBank(nextMeta, clearedBytes, scope);
            setLocalQBanks((prev) =>
              prev.map((b) => (b.slug === activeQBankSlug ? nextMeta : b))
            );
          }
        }
      } catch {
        // non-fatal reset error
      }
    }

    if (navigator.onLine && supabaseConfigured && authUser?.id) {
      sqliteProgressRef.current = {};
      testSessionsRef.current = [];
      void syncProgressToSupabase(false);
    }

    showToast(
      `QBank reset successfully! All ${allQuestions.length.toLocaleString()} questions marked Unused.`
    );
  };

  const handleSelectSearchQuestion = (question: ExamQuestion) => {
    const nowIso = new Date().toISOString();
    const singleSession: TestSession = {
      id: `SRC-${Date.now().toString().slice(-6)}`,
      title: `Search Review - ${question.id}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      mode: 'tutor',
      step: selectedStep,
      questions: [question],
      currentQuestionIndex: 0,
      answers: {},
      submittedAnswers: {},
      marked: {},
      flagged: {},
      completed: {},
      struckOptions: {},
      notes: {},
      highlights: {},
      timeRemaining: 90,
      totalTimeSpent: 0,
      questionTimes: {},
      isFinished: false,
    };
    setActiveSession(singleSession);
  };

  const syncQuestionToLocalSqlite = async (
    updatedSession: TestSession,
    questionIdOverride?: string
  ) => {
    const scope = activeScopeRef.current;
    const nowIso = new Date().toISOString();

    saveScopedSessionDuration(scope, updatedSession.id, {
      totalTimeSpent: updatedSession.totalTimeSpent,
      timeRemaining: updatedSession.timeRemaining,
      questionTimes: updatedSession.questionTimes || {},
      updatedAt: nowIso,
    });

    const mergedUpdated: TestSession = {
      ...updatedSession,
      updatedAt: nowIso,
    };
    const nextSessions = testSessionsRef.current.some((s) => s.id === mergedUpdated.id)
      ? testSessionsRef.current.map((s) => (s.id === mergedUpdated.id ? mergedUpdated : s))
      : [mergedUpdated, ...testSessionsRef.current];
    testSessionsRef.current = nextSessions;
    setTestSessions(nextSessions);
    saveScopedSessions(scope, nextSessions);

    const q = questionIdOverride
      ? updatedSession.questions.find((item) => item.id === questionIdOverride)
      : updatedSession.questions[updatedSession.currentQuestionIndex];
    if (!q) return;

    const entry = {
      selectedOptionId: updatedSession.answers[q.id],
      isSubmitted: Boolean(updatedSession.submittedAnswers[q.id]),
      isMarked: Boolean(updatedSession.marked[q.id]),
      isFlagged: Boolean(updatedSession.flagged?.[q.id]),
      isCompleted:
        Boolean(updatedSession.completed?.[q.id]) ||
        Boolean(updatedSession.submittedAnswers[q.id]),
      struckOptions: updatedSession.struckOptions[q.id] || [],
      note: updatedSession.notes[q.id] || '',
      timeSpentSeconds: updatedSession.questionTimes?.[q.id] ?? 0,
      sessionTotalTimeSpent: updatedSession.totalTimeSpent,
      updatedAt: nowIso,
    };

    const nextProgress = {
      ...sqliteProgressRef.current,
      [q.id]: entry,
    };
    sqliteProgressRef.current = nextProgress;
    setSqliteProgress(nextProgress);

    setScopedPendingSync(scope, true);

    if (activeQBankSlug) {
      try {
        const bytes = await loadLocalQBankBytes(activeQBankSlug, scope);
        if (bytes) {
          const updatedBytes = await updateLocalSqliteProgress(bytes, q.id, entry);
          const existingMeta = localQBanks.find((b) => b.slug === activeQBankSlug);
          if (existingMeta) {
            const nextMeta: LocalSQLiteQBank = {
              ...existingMeta,
              sizeBytes: updatedBytes.byteLength,
              updatedAt: nowIso,
            };
            await saveLocalQBank(nextMeta, updatedBytes, scope);
            setLocalQBanks((prev) =>
              prev.map((b) => (b.slug === activeQBankSlug ? nextMeta : b))
            );
          }
        }
      } catch {
        // non-fatal sync error
      }
    }

    if (navigator.onLine && supabaseConfigured && authUser?.id) {
      void syncProgressToSupabase(false);
    } else {
      setSyncStatus('offline_queued');
    }
  };

  if (activeSession) {
    return (
      <>
        <ExamSimulator
          session={activeSession}
          onUpdateSession={(updated) => {
            const prev = activeSessionRef.current;
            if (!prev) return;
            const next = typeof updated === 'function' ? updated(prev) : updated;
            activeSessionRef.current = next;
            setActiveSession(next);

            const progressChanged =
              next.currentQuestionIndex !== prev.currentQuestionIndex ||
              next.answers !== prev.answers ||
              next.submittedAnswers !== prev.submittedAnswers ||
              next.marked !== prev.marked ||
              next.flagged !== prev.flagged ||
              next.completed !== prev.completed ||
              next.notes !== prev.notes ||
              next.highlights !== prev.highlights ||
              next.struckOptions !== prev.struckOptions;

            if (progressChanged && !next.isFinished) {
              upsertSessionIntoList(next);
            }

            const qId = next.questions[next.currentQuestionIndex]?.id;
            if (
              qId &&
              (next.submittedAnswers[qId] !== prev.submittedAnswers[qId] ||
                next.marked[qId] !== prev.marked[qId] ||
                next.flagged?.[qId] !== prev.flagged?.[qId] ||
                next.completed?.[qId] !== prev.completed?.[qId] ||
                next.notes[qId] !== prev.notes[qId])
            ) {
              void syncQuestionToLocalSqlite(next, qId);
            }
          }}
          syncQuestionToLocalSqlite={syncQuestionToLocalSqlite}
          onFinishTest={handleFinishTest}
          onSuspendTest={handleSuspendTest}
          onAddNotebookEntry={handleAddNotebookEntry}
          onAddFlashcard={handleAddFlashcard}
          flashcards={flashcards}
          onExitToDashboard={() => suspendActiveSessionToWorkspace('dashboard')}
          onOpenLibrary={() => suspendActiveSessionToWorkspace('library')}
          onNavigateToView={(view) => {
            if (view === 'search') {
              setShowSearchModal(true);
            } else if (view === 'help') {
              setShowHelpModal(true);
            } else if (view === 'preferences') {
              setShowSettingsModal(true);
            } else {
              suspendActiveSessionToWorkspace(view as AppTab);
            }
          }}
          onOpenSearch={() => setShowSearchModal(true)}
          onResetQBank={() => setShowResetQBankModal(true)}
          authUser={authUser}
          onOpenAuth={() => setShowAuthModal(true)}
          onLogout={handleLogout}
          fontSize={fontSize}
          onChangeFontSize={setFontSize}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          colorTheme={colorTheme}
          onChangeColorTheme={handleChangeColorTheme}
          studyPreferences={studyPreferences}
          onChangeStudyPreferences={setStudyPreferences}
        />
        {!isOnline && (
          <div className="fixed bottom-16 left-3 z-50 flex items-center gap-1.5 rounded-full bg-amber-600/95 text-white px-3 py-1.5 text-[11px] font-bold shadow-lg pointer-events-none">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Offline Mode — Progress Saved Locally</span>
          </div>
        )}
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onAuthenticated={(u) => void handleAuthenticatedUser(u)}
          isDark={isDark}
        />
      </>
    );
  }

  if (authRouteMode) {
    return (
      <Suspense
        fallback={
          <div className="min-h-dvh flex items-center justify-center bg-[#F3F4F6] dark:bg-[#0D1117] text-xs font-semibold text-slate-500">
            Loading authentication...
          </div>
        }
      >
        <AuthPages
          mode={authRouteMode}
          authUser={authUser}
          nextPath={authNextPath}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          onNavigateMode={(nextMode) => openAuthPage(nextMode, authNextPath || undefined)}
          onAuthenticated={handleAuthenticatedUser}
          onBackToWorkspace={() => navigateWorkspaceTab('dashboard')}
          onOpenLegal={(docTab) => {
            setLegalInitialTab(docTab);
            navigateWorkspaceTab('legal');
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-[#F3F4F6] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 font-arial-greek">
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#324991] dark:bg-[#223266] text-white px-4 sm:px-5 py-2.5 rounded-lg shadow-sm text-xs font-bold border border-[#273a75] dark:border-[#2e4282] animate-fade-in max-w-[92vw] text-center">
          {toastMessage}
        </div>
      )}

      {swUpdateApply && (
        <div className="fixed bottom-24 right-4 z-50 flex items-center gap-3 rounded-xl bg-[#131822] text-white px-4 py-2.5 text-xs font-semibold shadow-sm border border-[#232B38] max-w-[92vw]">
          <span>App update available</span>
          <button
            type="button"
            onClick={() => void swUpdateApply()}
            className="flex items-center gap-1 rounded-md bg-emerald-500 hover:bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reload</span>
          </button>
        </div>
      )}

      {!isOnline && (
        <div className="fixed bottom-24 left-4 z-50 flex items-center gap-2 rounded-full bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode — Local SQLite Active</span>
        </div>
      )}

      {/* Left Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-40 transform md:relative md:translate-x-0 transition-transform duration-200 ease-in-out ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <CoursologySidebar
          currentView={currentTab}
          onSelectView={(view) => {
            if (view === 'search') {
              setShowSearchModal(true);
            } else if (view === 'help') {
              setShowHelpModal(true);
            } else if (view === 'preferences') {
              navigateWorkspaceTab('preferences');
            } else {
              navigateWorkspaceTab(view as AppTab);
            }
            setMobileMenuOpen(false);
          }}
          selectedStep={selectedStep}
          onChangeStep={setSelectedStep}
          onClose={() => setMobileMenuOpen(false)}
          onResetQBank={() => setShowResetQBankModal(true)}
          authUser={authUser}
          onOpenAuth={() => openAuthPage('login')}
          isDark={isDark}
        />
      </div>

      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/60 z-30 md:hidden backdrop-blur-2xs"
        />
      )}

      <div className="relative flex-1 flex flex-col min-w-0 overflow-hidden">
        <div
          ref={workspaceScrollRef}
          className="flex-1 flex flex-col min-w-0 overflow-y-auto overflow-x-hidden overscroll-x-none touch-pan-y"
        >
        <TopBar
          currentTab={currentTab}
          totalQuestions={allQuestions.length}
          unusedCount={qbankStats.unusedCount}
          incorrectCount={qbankStats.incorrectCount}
          markedCount={qbankStats.markedCount}
          onQuickStart={handleQuickStart}
          onToggleTheme={handleToggleTheme}
          isDark={isDark}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenAuth={!authUser ? () => openAuthPage('login') : undefined}
          onBack={currentTab === 'create' ? handleGoBack : undefined}
          titleOverride={
            currentTab === 'drills' && activeDrillTitle
              ? activeDrillTitle
              : undefined
          }
          onOpenDrillsTheme={
            currentTab === 'drills'
              ? () => setDrillsThemeSignal((n) => n + 1)
              : undefined
          }
          onOpenFlashcardsMenu={
            currentTab === 'flashcards' ||
            currentTab === 'flashcards-my-decks' ||
            currentTab === 'flashcards-ready-decks'
              ? () => setFlashcardsMenuSignal((n) => n + 1)
              : undefined
          }
          backLabel={
            currentTab === 'create'
              ? ROUTE_META_MAP[
                  tabHistory.length > 0 && tabHistory[tabHistory.length - 1] !== 'create'
                    ? tabHistory[tabHistory.length - 1]
                    : ROUTE_META_MAP.create?.parentTab || 'dashboard'
                ]?.label || 'Overview'
              : undefined
          }
        />

        <main
          ref={swipeContentRef}
          className={`flex-1 p-3 sm:p-5 space-y-5 ${
            currentTab === 'drills' && activeDrillTitle
              ? 'pb-6'
              : currentTab !== 'create'
              ? 'pb-[calc(4.75rem+env(safe-area-inset-bottom))]'
              : 'pb-8'
          }`}
        >
          {currentTab !== 'create' &&
            currentTab !== 'flashcards' &&
            currentTab !== 'flashcards-my-decks' &&
            currentTab !== 'flashcards-ready-decks' &&
            currentTab !== 'drills' && (
              <ContextualBackBar
                currentTab={currentTab}
                previousTab={tabHistory.length > 0 ? tabHistory[tabHistory.length - 1] : null}
                onBack={handleGoBack}
                onNavigate={(tab) => navigateWorkspaceTab(tab as AppTab)}
              />
            )}

          {/* Student / Owner Dashboard & Main Landing View */}
          {currentTab === 'dashboard' && (
            <DashboardLandingView
              authUser={authUser}
              selectedStep={selectedStep}
              activeQBankSlug={activeQBankSlug}
              totalQuestions={allQuestions.length}
              catalogItems={unifiedCatalogQbanks}
              lastTestSession={lastSessionForActiveQBank}
              latestPendingSession={latestPendingSession}
              pendingSessionsCount={pendingSessions.length}
              loadingCatalog={loadingCatalog}
              downloadingSlug={downloadingCatalogSlug}
              isDark={isDark}
              onChangeStep={setSelectedStep}
              onOpenQBanksTab={() => navigateWorkspaceTab('qbanks')}
              onCreateTest={() => navigateWorkspaceTab('create')}
              onOpenPendingTests={() => navigateWorkspaceTab('pending-tests')}
              onResumeSession={handleResumeSession}
              onReviewSession={handleReviewSession}
              onActivateBank={handleActivateCatalogBank}
              onDownloadBank={handleDownloadCatalogBank}
              onUnlockBank={handleUnlockCatalogBank}
              onOwnerPublishEdition={() => navigateWorkspaceTab('qbank-vault')}
              onOpenPlans={() => navigateWorkspaceTab('billing')}
              onOpenAuth={() => openAuthPage('login', '/dashboard')}
              onSerialActivated={refreshAuthSessionAndCatalog}
            />
          )}

          {(currentTab === 'pending-tests' || currentTab === 'history') && (
            <PendingTestsView
              mode={currentTab === 'history' ? 'history' : 'pending'}
              pendingSessions={pendingSessions}
              finishedSessions={finishedSessions}
              isDark={isDark}
              onResumeSession={handleResumeSession}
              onReviewSession={handleReviewSession}
              onClearSession={handleClearPendingSession}
              onClearAllPending={handleClearAllPendingSessions}
              onCreateTest={() => navigateWorkspaceTab('create')}
              onBackToDashboard={() => navigateWorkspaceTab('dashboard')}
            />
          )}

          {currentTab === 'create' && (
            <TestCreator
              allQuestions={allQuestions}
              unusedCount={qbankStats.unusedCount}
              incorrectCount={qbankStats.incorrectCount}
              markedCount={qbankStats.markedCount}
              flaggedCount={qbankStats.flaggedCount}
              poolSets={{
                usedIds: qbankStats.usedBankIds,
                incorrectIds: qbankStats.incorrectBankIds,
                markedIds: qbankStats.markedBankIds,
                flaggedIds: qbankStats.flaggedBankIds,
              }}
              downloadedQBanks={downloadedAvailableQBanks}
              activeQBankSlug={activeQBankSlug}
              onSelectQBank={handleActivateCatalogBank}
              onOpenQBanks={() => navigateWorkspaceTab('qbanks')}
              onStartTest={handleStartTest}
              isDark={isDark}
            />
          )}

          <Suspense
            fallback={
              <div className="py-12 text-center text-xs font-semibold text-slate-500">
                Loading workspace view...
              </div>
            }
          >
            {currentTab === 'planner' && (
              <StudyPlannerView onStartBlock={handleQuickStart} isDark={isDark} />
            )}

            {currentTab === 'library' && (
              <MedicalLibraryView
                onStartSystemTest={(sys) =>
                  handleStartTest({
                    mode: 'tutor',
                    questionCount: 10,
                    selectedSystems: [sys],
                    selectedSubjects: [],
                  })
                }
                onOpenLabValues={() => setShowLabValuesModal(true)}
                isDark={isDark}
              />
            )}

            {(currentTab === 'performance' ||
              currentTab === 'performance-overall' ||
              currentTab === 'performance-reports' ||
              currentTab === 'performance-graphs') && (
              <PerformanceDashboard
                testSessions={testSessions}
                allQuestions={allQuestions}
                sqliteProgress={sqliteProgress}
                onReviewSession={handleReviewSession}
                onResumeSession={handleResumeSession}
                onNewTest={() => navigateWorkspaceTab('create')}
                isDark={isDark}
              />
            )}

            {(currentTab === 'notebook' || currentTab === 'notes') && (
              <NotebookFlashcards
                initialTab="notebook"
                notebookEntries={notebookEntries}
                flashcards={flashcards}
                onAddNotebookEntry={handleAddNotebookEntry}
                onDeleteNotebookEntry={handleDeleteNotebookEntry}
                onAddFlashcard={handleAddFlashcard}
                onUpdateFlashcard={handleUpdateFlashcard}
                onDeleteFlashcard={handleDeleteFlashcard}
                onRestoreStarterCards={handleRestoreStarterCards}
                isDark={isDark}
                onToggleTheme={handleToggleTheme}
                onNotify={showToast}
              />
            )}

            {(currentTab === 'flashcards' ||
              currentTab === 'flashcards-my-decks' ||
              currentTab === 'flashcards-ready-decks') && (
              <NotebookFlashcards
                initialTab="flashcards"
                initialFlashcardsView={
                  currentTab === 'flashcards-ready-decks' ? 'ready-decks' : 'my-decks'
                }
                notebookEntries={notebookEntries}
                flashcards={flashcards}
                onAddNotebookEntry={handleAddNotebookEntry}
                onDeleteNotebookEntry={handleDeleteNotebookEntry}
                onAddFlashcard={handleAddFlashcard}
                onAddFlashcardsBatch={handleAddFlashcardsBatch}
                onUpdateFlashcard={handleUpdateFlashcard}
                onDeleteFlashcard={handleDeleteFlashcard}
                onRestoreStarterCards={handleRestoreStarterCards}
                allQuestions={allQuestions}
                activeQBankSlug={activeQBankSlug}
                activeQBankName={
                  localQBanks.find(
                    (b) => activeQBankSlug && b.slug.toLowerCase() === activeQBankSlug.toLowerCase()
                  )?.name || 'Active QBank'
                }
                localQBanks={localQBanks}
                storageScope={activeScopeRef.current}
                authUser={authUser}
                onOpenOwnerTools={() => navigateWorkspaceTab('owner-tools')}
                isDark={isDark}
                onToggleTheme={handleToggleTheme}
                onNotify={showToast}
                openSettingsSignal={flashcardsMenuSignal}
              />
            )}

            {currentTab === 'generator' && (
              <AIQuestionGenerator
                onAddQuestionToBank={handleAddQuestionToBank}
                isDark={isDark}
              />
            )}

            {currentTab === 'qbanks' && (
              <QBanksCatalogView
                items={unifiedCatalogQbanks}
                loading={loadingCatalog}
                error={catalogError}
                downloadingSlug={downloadingCatalogSlug}
                authUser={authUser}
                isDark={isDark}
                onChangeStep={setSelectedStep}
                onRefresh={fetchQBankCatalog}
                onActivateBank={handleActivateCatalogBank}
                onDownloadBank={handleDownloadCatalogBank}
                onStartStudying={() => navigateWorkspaceTab('create')}
                onUnlockBank={handleUnlockCatalogBank}
                onOwnerPublishEdition={() => navigateWorkspaceTab('qbank-vault')}
              />
            )}

            {currentTab === 'qbank-vault' && (
              <QBankVaultView
                authUser={authUser}
                supabaseConfigured={supabaseConfigured}
                localQBanks={localQBanks}
                activeQBankSlug={activeQBankSlug}
                currentQuestions={allQuestions}
                selectedStep={selectedStep}
                onOpenAuth={() => openAuthPage('login', '/admin')}
                onLogout={handleLogout}
                onSessionInvalid={() => {
                  setAuthUser(null);
                  void hydrateScopeState(null);
                }}
                onRefreshLocalVault={handleRefreshLocalVault}
                onActivateQBank={handleActivateLocalQBank}
                onStartStudying={() => navigateWorkspaceTab('create')}
                onOpenSubscription={() => navigateWorkspaceTab('billing', 'bank-transfer')}
                onNotify={showToast}
                isDark={isDark}
              />
            )}

            {(currentTab === 'billing' || currentTab === 'activate') && (
              <ManualSubscriptionView
                authUser={authUser}
                initialTab={
                  currentTab === 'activate' ? 'activate-serial' : subscriptionInitialTab
                }
                onOpenAuth={(mode = 'login', nextPath) => openAuthPage(mode, nextPath)}
                onRefreshSession={async () => {
                  try {
                    const resp = await authFetch('/api/auth/session');
                    if (resp.ok) {
                      const data = await resp.json();
                      if (data.authenticated && data.user) {
                        setAuthUser(data.user as AuthUser);
                      }
                    }
                  } catch {
                    // ignore
                  }
                }}
                onOpenVault={() => navigateWorkspaceTab('qbank-vault')}
                onOpenLegal={(tab) => {
                  setLegalInitialTab((tab as LegalDocTab) || 'refund');
                  navigateWorkspaceTab('legal');
                }}
                onNotify={showToast}
                isDark={isDark}
              />
            )}

            {currentTab === 'owner-tools' && (
              <OwnerToolsDashboard
                authUser={authUser}
                onOpenAuth={() => openAuthPage('login', '/owner-tools')}
                onNavigate={(tab) => navigateWorkspaceTab(tab)}
                onNotify={showToast}
                isDark={isDark}
              />
            )}

            {currentTab === 'generate-serials' && (
              <div className="max-w-5xl mx-auto space-y-5 font-arial-greek">
                {authUser?.isOwner ? (
                  <>
                    <div className="rounded-sm bg-[#324991] text-white p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                          Owner Licensing &amp; Access Control
                        </div>
                        <h1 className="text-xl sm:text-2xl font-bold mt-1">
                          Serial Numbers &amp; Subscriptions
                        </h1>
                        <p className="text-xs text-blue-100 mt-1">
                          Generate <strong>Pro</strong> and <strong>King</strong> serials, inspect
                          redeemed codes, or immediately revoke any serial or user subscription.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateWorkspaceTab('staff')}
                        className="px-3.5 py-2 rounded-sm bg-white text-[#324991] hover:bg-blue-50 text-xs font-bold cursor-pointer self-start sm:self-center whitespace-nowrap"
                      >
                        Payment Console
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
                      {[
                        { id: 'generate' as const, label: 'Generate Serials' },
                        { id: 'serials' as const, label: 'Manage & Revoke Serials' },
                        { id: 'subscriptions' as const, label: 'Subscriptions & Revoke Access' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSerialsSubTab(tab.id)}
                          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                            serialsSubTab === tab.id
                              ? 'border-[#324991] text-[#324991] dark:border-blue-400 dark:text-blue-400'
                              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {serialsSubTab === 'generate' && (
                      <DirectSerialGeneratorPanel
                        onNotify={showToast}
                        onBatchGenerated={() => setSerialsRefreshSignal((n) => n + 1)}
                        isDark={isDark}
                      />
                    )}
                    {serialsSubTab === 'serials' && (
                      <OwnerSerialRevocationManager
                        mode="serials"
                        onNotify={showToast}
                        isDark={isDark}
                        refreshSignal={serialsRefreshSignal}
                      />
                    )}
                    {serialsSubTab === 'subscriptions' && (
                      <OwnerSerialRevocationManager
                        mode="subscriptions"
                        onNotify={showToast}
                        isDark={isDark}
                        refreshSignal={serialsRefreshSignal}
                      />
                    )}
                  </>
                ) : (
                  <div
                    className={`rounded-xl border p-8 text-center space-y-3 ${
                      isDark
                        ? 'bg-slate-900 border-slate-800 text-slate-100'
                        : 'bg-white border-slate-200 text-slate-900'
                    }`}
                  >
                    <h1 className="text-base font-bold">Owner Access Required</h1>
                    <p className="text-xs text-slate-500">
                      Sign in with the Owner account to generate activation serial numbers.
                    </p>
                    <button
                      type="button"
                      onClick={() => openAuthPage('login', '/generate-serials')}
                      className="px-4 py-2 rounded-lg bg-[#324991] text-white text-xs font-bold cursor-pointer"
                    >
                      Sign In as Owner
                    </button>
                  </div>
                )}
              </div>
            )}

            {currentTab === 'staff' && (
              <StaffVerificationConsole
                authUser={authUser}
                onNotify={showToast}
                isDark={isDark}
              />
            )}

            {currentTab === 'legal' && (
              <LegalSupportView initialTab={legalInitialTab} isDark={isDark} />
            )}

            {currentTab === 'preferences' && (
              <SettingsView
                isDark={isDark}
                onToggleTheme={handleToggleTheme}
                colorTheme={colorTheme}
                onChangeColorTheme={handleChangeColorTheme}
                fontSize={fontSize}
                onChangeFontSize={setFontSize}
                authUser={authUser}
                onOpenAuth={() => openAuthPage('login')}
                onLogout={handleLogout}
                studyPreferences={studyPreferences}
                onChangeStudyPreferences={setStudyPreferences}
                onNotify={showToast}
              />
            )}

            {currentTab === 'menu' && (
              <StudyMenuView
                onOpenRoute={(route) => navigateWorkspaceTab(route)}
                flashcardCount={flashcards.length}
              />
            )}

            {currentTab === 'lectures' && <VideoLecturesView onNotify={showToast} />}

            {currentTab === 'books-notes' && <BooksNotesView onNotify={showToast} />}

            {currentTab === 'nuggets' && <NuggetsView onNotify={showToast} />}

            {currentTab === 'drills' && (
              <DrillsView
                onNotify={showToast}
                onActiveDrillChange={setActiveDrillTitle}
                onScrollToTop={scrollWorkspaceToTop}
                onRegisterExitDrill={handleRegisterExitDrill}
                availableQbanks={localQBanks.map((b) => ({
                  slug: b.slug,
                  name: b.name,
                  questionCount: b.questionCount,
                }))}
                activeQBankSlug={activeQBankSlug}
                activeQBankQuestions={allQuestions}
                onLoadQBankQuestions={handleLoadQBankQuestionsForDrills}
                openAppearanceSignal={drillsThemeSignal}
              />
            )}
          </Suspense>
        </main>

        {currentTab !== 'create' && !(currentTab === 'drills' && activeDrillTitle) && (
          <BottomNavBar
            currentTab={currentTab}
            pendingCount={pendingSessions.length}
            onSelectTab={(tab) => navigateWorkspaceTab(tab)}
            onSelectMoreRoute={(route) => navigateWorkspaceTab(route)}
          />
        )}
        </div>

        <SwipePreviewPane preview={swipePreview} paneRef={swipePreviewRef} />
      </div>

      {reviewingSession && (
        <ScoreReportModal
          session={reviewingSession}
          onReviewTest={() => handleReviewSession(reviewingSession)}
          onReturnToDashboard={() => setReviewingSession(null)}
          isDark={isDark}
        />
      )}

      <SearchModal
        isOpen={showSearchModal}
        onClose={() => setShowSearchModal(false)}
        questions={allQuestions}
        onSelectQuestion={handleSelectSearchQuestion}
        isDark={isDark}
      />

      <ResetQBankModal
        isOpen={showResetQBankModal}
        onClose={() => setShowResetQBankModal(false)}
        onConfirmReset={handleConfirmResetQBank}
        isDark={isDark}
      />

      <SettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        colorTheme={colorTheme}
        onChangeColorTheme={handleChangeColorTheme}
        fontSize={fontSize}
        onChangeFontSize={setFontSize}
        authUser={authUser}
        onOpenAuth={() => {
          setShowSettingsModal(false);
          openAuthPage('login');
        }}
        onLogout={handleLogout}
        studyPreferences={studyPreferences}
        onChangeStudyPreferences={setStudyPreferences}
        onNotify={showToast}
      />

      <LabValuesModal
        isOpen={showLabValuesModal}
        onClose={() => setShowLabValuesModal(false)}
        isDark={isDark}
      />

      <HelpModal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
        isDark={isDark}
      />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={(user) => void handleAuthenticatedUser(user)}
        isDark={isDark}
      />
    </div>
  );
}
