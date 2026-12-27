/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type QuestionMediaType =
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'diagram'
  | 'other';

export type QuestionMediaPlacement =
  | 'stem'
  | 'option'
  | 'explanation'
  | 'reference';

export interface QuestionMediaAttachment {
  mediaId: string;
  filename: string;
  mimeType: string;
  mediaType: QuestionMediaType;
  placement: QuestionMediaPlacement;
  optionId?: string | null;
  caption?: string;
  altText?: string;
  transcript?: string;
  durationSeconds?: number | null;
  sortOrder?: number;
  fileSize?: number;
  checksum?: string;
  sha256?: string;
  metadata?: Record<string, unknown>;
  /** Resolved remote or pre-configured asset URL */
  url?: string;
  /** Runtime object URL created from offline SQLite BLOB (must be revoked on unload) */
  objectUrl?: string;
}

export type ExamQuestionType =
  | 'single_best_answer'
  | 'clinical_vignette'
  | 'multimedia'
  | 'sequential'
  | 'extended_matching'
  | string;

export interface QuestionOption {
  /** Stable internal option identifier (e.g. 'opt_01'..'opt_28', or legacy 'A'..'F') */
  id: string;
  text: string;
  /** Peer selection percentage (0-100), or null when unavailable */
  peerPercentage: number | null;
  /** Optional explicit display label override; defaults to dynamic getOptionLabel(index) */
  label?: string;
  /** Optional option-level multimedia attachments */
  media?: QuestionMediaAttachment[];
  metadata?: Record<string, unknown>;
}

export interface ExamQuestion {
  id: string;
  stem: string;
  questionType?: ExamQuestionType;
  tags?: string[];
  clinicalVitals?: {
    bp?: string;
    hr?: string;
    rr?: string;
    temp?: string;
    spo2?: string;
  };
  labTable?: {
    test: string;
    value: string;
    reference: string;
  }[];
  /** Legacy single stem image URL (kept for v1 backward compatibility) */
  imageUrl?: string;
  /** Legacy single stem image caption (kept for v1 backward compatibility) */
  imageCaption?: string;
  /** Structured v2 multimedia attachments across stem, options, explanation, and references */
  media?: QuestionMediaAttachment[];
  mediaInStem?: boolean;
  /** Option randomization disabled by default unless explicitly set true */
  randomizeOptions?: boolean;
  options: QuestionOption[];
  correctOptionId: string;
  educationalObjective: string;
  explanation: string;
  incorrectExplanations: Record<string, string>;
  comparisonTable?: {
    title?: string;
    headers: string[];
    rows: string[][];
  };
  references?: string[];
  system: string;
  subject: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  highYieldTopic: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HighlightItem {
  id: string;
  text: string;
  color: 'yellow' | 'green' | 'cyan' | 'red' | 'pink' | 'blue';
}

export interface TestSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  mode: 'tutor' | 'timed' | 'untimed';
  step: 'Step 1' | 'Step 2 CK' | 'Step 3';
  qbankSlug?: string;
  qbankName?: string;
  questions: ExamQuestion[];
  currentQuestionIndex: number;
  answers: Record<string, string>; // questionId -> optionId
  submittedAnswers: Record<string, boolean>; // questionId -> isSubmitted (in tutor mode)
  marked: Record<string, boolean>; // questionId -> boolean (marked for review)
  flagged?: Record<string, boolean>; // questionId -> boolean (high-priority flagged bookmark)
  completed?: Record<string, boolean>; // questionId -> boolean (explicit completion state)
  struckOptions: Record<string, string[]>; // questionId -> optionId[]
  notes: Record<string, string>; // questionId -> note
  highlights: Record<string, HighlightItem[]>; // questionId -> highlights
  timeRemaining: number; // in seconds
  totalTimeSpent: number; // in seconds
  questionTimes?: Record<string, number>; // questionId -> seconds spent
  isFinished: boolean;
  score?: {
    correct: number;
    total: number;
    percentage: number;
  };
}

export interface LabCategory {
  name: string;
  items: {
    test: string;
    conventional: string;
    si: string;
  }[];
}

export interface NotebookEntry {
  id: string;
  questionId?: string;
  title: string;
  content: string;
  subject: string;
  system: string;
  createdAt: string;
}

export type FlashcardState = 'new' | 'learning' | 'review' | 'relearning';
export type FlashcardRating = 'again' | 'hard' | 'good' | 'easy';
export type FlashcardType =
  | 'basic'
  | 'basic-reversed'
  | 'cloze'
  | 'type-answer'
  | 'image-occlusion';

export type FlashcardAudioPreset =
  | 'as-murmur'
  | 'mr-holosystolic'
  | 's3-gallop'
  | 'afib-rhythm'
  | 'wheeze'
  | 'stridor';

export interface FlashcardFlowStep {
  id: string;
  title: string;
  detail?: string;
  kind?: 'start' | 'step' | 'decision' | 'warning' | 'end';
  branchLabel?: string;
}

export interface FlashcardOcclusionRegion {
  id: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  w: number; // percentage 0-100
  h: number; // percentage 0-100
  label?: string;
}

export interface AnkiDeckOptions {
  presetName?: string;
  newCardsPerDay: number;
  maxReviewsPerDay: number;
  learningSteps: number[]; // minutes, e.g. [1, 10]
  relearningSteps: number[]; // minutes, e.g. [10]
  graduatingIntervalDays: number;
  easyIntervalDays: number;
  startingEase: number; // e.g. 2.5
  intervalModifier: number; // e.g. 1.0 (100%)
  hardMultiplier: number; // e.g. 1.2
  easyBonus: number; // e.g. 1.3
  leechThreshold: number; // lapses before leech flag
  newCardOrder: 'sequential' | 'random';
  maxAnswerSeconds: number;
  autoPlayAudio: boolean;
  showRemainingCount: boolean;
}

export interface FlashcardDeck {
  id: string;
  name: string;
  description: string;
  category: string;
  coverImage?: string;
  isPrebuilt?: boolean;
  isImportedApkg?: boolean;
  storageLocation?: 'local' | 'server';
  sourceFileName?: string;
  importId?: string;
  importedBy?: string;
  cardCount?: number;
  mediaCount?: number;
  sizeBytes?: number;
  deckOptions?: AnkiDeckOptions;
  createdAt: string;
}

export interface FlashcardSourceQuestionOption {
  label: string;
  text: string;
  isCorrect: boolean;
  peerPercentage?: number | null;
  incorrectExplanation?: string;
}

export interface FlashcardSourceQuestion {
  questionId: string;
  stem: string;
  options: FlashcardSourceQuestionOption[];
  correctOptionLabel: string;
  correctOptionText: string;
  selectedOptionLabel?: string;
  vitals?: {
    bp?: string;
    hr?: string;
    rr?: string;
    temp?: string;
    spo2?: string;
  };
  labTable?: {
    test: string;
    value: string;
    reference: string;
  }[];
  imageUrl?: string;
  imageCaption?: string;
  educationalObjective?: string;
  explanation?: string;
  incorrectExplanations?: {
    label: string;
    text: string;
    explanation: string;
  }[];
  comparisonTable?: {
    title?: string;
    headers: string[];
    rows: string[][];
  };
  system?: string;
  subject?: string;
  difficulty?: string;
  highYieldTopic?: string;
}

export interface Flashcard {
  id: string;
  questionId?: string;
  sourceQuestion?: FlashcardSourceQuestion;
  deckId?: string;
  deckName?: string;
  cardType?: FlashcardType;
  front: string;
  back: string;
  extra?: string;
  imageUrl?: string;
  audioUrl?: string;
  audioPreset?: FlashcardAudioPreset;
  audioLabel?: string;
  tableData?: {
    headers: string[];
    rows: string[][];
  };
  flowchart?: FlashcardFlowStep[];
  occlusionRegions?: FlashcardOcclusionRegion[];
  topic: string;
  tags?: string[];
  difficulty: 'easy' | 'medium' | 'hard';
  lastReviewed?: string;
  // Anki SM-2 scheduling fields
  cardState?: FlashcardState;
  learningStep?: number;
  easeFactor?: number;
  intervalDays?: number;
  repetitions?: number;
  lapses?: number;
  dueAt?: string;
  createdAt?: string;
}

export type SubscriptionStatusValue =
  | 'active'
  | 'trial'
  | 'expired'
  | 'canceled'
  | 'suspended'
  | 'pending'
  | 'free'
  | 'unavailable'
  | 'invalid'
  | string;

export type AppUserRole = 'owner' | 'payment_staff' | 'student';

export interface StaffPermissions {
  reviewPayments: boolean;
  issueSerials: boolean;
  assignSerials: boolean;
  revokeSerials: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  role?: AppUserRole;
  isOwner?: boolean;
  isStaff?: boolean;
  staffPermissions?: StaffPermissions;
  expiresAt?: string | null;
  subscription?: {
    planName: string;
    planTier?: string;
    status: SubscriptionStatusValue;
    isActive?: boolean;
    allowedQbanks?: string[];
    startsAt?: string | null;
    expiresAt: string | null;
    subscriptionSource?: string;
    updatedAt?: string | null;
  };
}

export interface RemoteQBankInfo {
  slug: string;
  name: string;
  step: 'Step 1' | 'Step 2 CK' | 'Step 3' | string;
  description: string;
  version: string;
  questionCount: number;
  sizeBytes?: number;
  source: 'supabase-storage' | 'supabase-table' | 'local-sample';
  updatedAt: string;
  requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
  isPublished?: boolean;
  isEntitled?: boolean;
  isFree?: boolean;
  isPaid?: boolean;
  isLocked?: boolean;
  accessReason?: string;
}

export interface LocalSQLiteQBank {
  slug: string;
  name: string;
  step: 'Step 1' | 'Step 2 CK' | 'Step 3' | string;
  description: string;
  version: string;
  questionCount: number;
  sizeBytes: number;
  downloadedAt: string;
  updatedAt: string;
  requiredPlan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
}

export interface UnifiedQBankItem {
  slug: string;
  name: string;
  step: string;
  description: string;
  version: string;
  questionCount: number;
  sizeBytes?: number;
  updatedAt: string;
  requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
  isFree: boolean;
  isPaid: boolean;
  isLocked: boolean;
  isEntitled: boolean;
  isLocalSaved: boolean;
  isActive: boolean;
  isComingSoon?: boolean;
  source: 'supabase-storage' | 'supabase-table' | 'local-sample' | 'local-sqlite';
  accessReason?: string;
}

export interface AdminSubscriptionUser {
  userId: string;
  email: string;
  fullName?: string;
  planName: string;
  planTier: string;
  status: SubscriptionStatusValue;
  rawStatus?: string;
  isActive: boolean;
  allowedQbanks: string[];
  startsAt: string | null;
  expiresAt: string | null;
  subscriptionSource: string;
  adminNotes?: string;
  updatedAt: string | null;
  denyReason?: string | null;
}

export interface SubscriptionAuditLogEntry {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  target_user_id: string;
  target_email: string | null;
  action: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface QBankVersionEntry {
  id: string;
  qbank_slug: string;
  version: string;
  storage_path: string;
  sha256: string;
  size_bytes: number;
  question_count: number;
  required_plan?: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
  is_published?: boolean;
  created_by?: string | null;
  created_at: string;
}

export interface PaymentPlanInfo {
  tier: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | string;
  planName: string;
  tagline: string;
  priceCents: number | null;
  promotionalPriceCents: number | null;
  currency: string;
  billingInterval: 'free' | 'monthly' | 'quarterly' | 'annual' | 'one_time' | string;
  durationDays: number;
  trialDays: number;
  includedQbanks: string[];
  features: string[];
  isActive: boolean;
  billingAvailable: boolean;
  updatedAt?: string | null;
}

export interface PaymentConfigResponse {
  configured: boolean;
  mode?: 'disabled' | 'sandbox' | 'live';
  provider: string | null;
  plans: PaymentPlanInfo[];
}

export interface PaymentTransactionItem {
  id: string;
  user_id?: string;
  provider: string;
  provider_session_id?: string | null;
  provider_payment_id?: string | null;
  plan_name: string;
  plan_tier?: string | null;
  billing_interval?: string | null;
  status: string;
  amount_cents: number;
  expected_amount_cents?: number;
  paid_amount_cents?: number | null;
  refunded_amount_cents?: number;
  currency: string;
  payment_mode?: string;
  failure_reason?: string | null;
  dispute_status?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PublicLaunchConfig {
  supportEmail: string;
  legalEntityName: string | null;
  legalBusinessAddress: string | null;
  legalJurisdiction: string | null;
  billing: {
    mode: 'disabled' | 'sandbox' | 'live';
    configured: boolean;
    provider: string | null;
    checkoutEnabled: boolean;
  };
  email: {
    configured: boolean;
  };
}

export interface SqliteInspectionStats {
  totalQuestions: number;
  totalOptions: number;
  minOptionsPerQuestion: number;
  maxOptionsPerQuestion: number;
  avgOptionsPerQuestion: number;
  questionsWithMedia: number;
  totalMediaFiles: number;
  totalMediaBytes: number;
  imageCount: number;
  audioCount: number;
  videoCount: number;
  pdfCount: number;
  otherMediaCount: number;
  missingMediaRefs: number;
  orphanedMediaCount: number;
  checksumMismatches: number;
}

export interface SqliteInspectReport {
  valid: boolean;
  integrityCheck: string;
  sha256: string;
  sizeBytes: number;
  fieldsPresent: string[];
  errors: string[];
  warnings: string[];
  schemaVersion?: number;
  journalMode?: string;
  foreignKeyIssues?: number;
  stats?: SqliteInspectionStats;
  meta: {
    slug: string;
    name: string;
    step: string;
    description: string;
    version: string;
    questionCount: number;
    schemaVersion?: number;
    mediaCount?: number;
  } | null;
  previewQuestions: Array<{
    id: string;
    system: string;
    subject: string;
    difficulty: string;
    highYieldTopic: string;
    stemPreview: string;
    optionCount: number;
    hasReferences: boolean;
    questionType?: ExamQuestionType;
    mediaCount?: number;
    tags?: string[];
  }>;
}

// ============================================================================
// SQLite Schema v2 TypeScript Definitions & Migration Contracts (Phase 3 ready)
// ============================================================================

export type QBankSchemaVersion = 1 | 2;
export const LATEST_QBANK_SCHEMA_VERSION: QBankSchemaVersion = 2;

export interface SqliteQBankMetaRowV2 {
  slug: string;
  name: string;
  step: string;
  description: string | null;
  version: string;
  schema_version: QBankSchemaVersion;
  question_count: number;
  media_count: number;
  created_at: string;
  updated_at: string;
}

export interface SqliteQuestionRowV2 {
  id: string;
  qbank_slug: string;
  question_type: ExamQuestionType;
  stem: string;
  clinical_vitals_json: string | null;
  lab_table_json: string | null;
  options_json: string;
  correct_option_id: string;
  educational_objective: string;
  explanation: string;
  incorrect_explanations_json: string;
  comparison_table_json: string | null;
  references_json: string | null;
  tags_json: string | null;
  system: string;
  subject: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | string;
  high_yield_topic: string;
  media_in_stem: number;
  created_at: string;
  updated_at: string;
}

export interface SqliteMediaRowV2 {
  media_id: string;
  filename: string;
  media_type: QuestionMediaType;
  mime_type: string;
  data: Uint8Array;
  file_size: number;
  sha256: string;
  created_at: string;
}

export interface SqliteQuestionMediaRowV2 {
  id: string;
  question_id: string;
  media_id: string;
  placement: QuestionMediaPlacement;
  option_id: string | null;
  caption: string | null;
  alt_text: string | null;
  transcript: string | null;
  sort_order: number;
  duration_seconds: number | null;
  metadata_json: string | null;
}

export interface SqliteUserProgressRowV2 {
  question_id: string;
  selected_option_id: string | null;
  is_submitted: number;
  is_marked: number;
  struck_options_json: string;
  notes: string;
  highlights_json: string;
  updated_at: string;
}

export interface SchemaMigrationContext {
  sourceVersion: QBankSchemaVersion;
  targetVersion: QBankSchemaVersion;
  qbankSlug: string;
  preserveLegacyOptionIds: true;
  preserveUserProgress: true;
}

export interface SchemaMigrationResult {
  migrated: boolean;
  fromVersion: QBankSchemaVersion;
  toVersion: QBankSchemaVersion;
  questionsMigrated: number;
  legacyMediaConverted: number;
  warnings: string[];
}

export interface SqliteSchemaMigrator {
  readonly fromVersion: QBankSchemaVersion;
  readonly toVersion: QBankSchemaVersion;
  detectVersion(db: unknown): QBankSchemaVersion;
  migrate(db: unknown, context: SchemaMigrationContext): SchemaMigrationResult;
}

export interface StudyPreferences {
  showTimer: boolean;
  autoAdvanceOnSubmit: boolean;
  soundCues: boolean;
}

export type SyncStatusState = 'idle' | 'syncing' | 'synced' | 'offline_queued' | 'error';

export type SubscriptionDurationCode = '6m' | '1y' | '2y';
export type ManualRequestType = 'new' | 'renewal' | 'addon';
export type ManualPaymentStatus =
  | 'awaiting_submission'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'more_info_required'
  | 'cancelled';

export interface ManualPricingConfig {
  currency: string;
  minorUnitScale: 1 | 100;
  price6mMinor: number | null;
  price1yMinor: number | null;
  price2yMinor: number | null;
  duration6mEnabled: boolean;
  duration1yEnabled: boolean;
  duration2yEnabled: boolean;
  includedQbankSlugs: string[];
  renewalPolicy: 'extend_from_expiry' | 'start_immediately';
  version: number;
  updatedAt: string | null;
}

export interface QBankAddonPricingItem {
  qbankSlug: string;
  name?: string;
  step?: string;
  description?: string;
  questionCount?: number;
  addonPriceMinor: number | null;
  isAvailable: boolean;
  isAddonEnabled: boolean;
  requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
  isActive: boolean;
  isIncludedDefault?: boolean;
  updatedAt?: string | null;
}

export interface GeneratedSerialItem {
  id: string;
  serialCode: string;
  serialPrefix: string;
  planTier: 'pro' | 'king';
  basePackage: string;
  durationCode: SubscriptionDurationCode;
  durationMonths: number;
  durationLabel: string;
  verifiedPaymentRef: string;
  includedQbanks: string[];
  intendedUserEmail: string | null;
  isAccountBound: boolean;
  serialExpiresAt: string | null;
  issuedAt: string;
}

export interface BankTransferPublicConfig {
  bankName: string;
  accountTitle: string;
  accountNumberOrIban: string;
  branchOrRouting: string;
  transferInstructions: string;
  supportedMethods: string[];
  referenceInstructions: string;
  supportContact: string;
  paymentQrImageUrl: string | null;
  configured: boolean;
  updatedAt: string | null;
}

export interface ManualQuoteResponse {
  ok: boolean;
  error?: string;
  requestType: ManualRequestType;
  durationCode: SubscriptionDurationCode | null;
  durationMonths: number;
  currency: string;
  minorUnitScale: 1 | 100;
  includedQbanks: string[];
  addonQbanks: Array<{ slug: string; name?: string; priceMinor: number }>;
  baseAmountMinor: number;
  addonsAmountMinor: number;
  totalAmountMinor: number;
}

export interface ManualPaymentRequestItem {
  id: string;
  request_code: string;
  user_id: string;
  user_email: string | null;
  user_name: string | null;
  request_type: ManualRequestType;
  duration_code: SubscriptionDurationCode | null;
  duration_months: number;
  included_qbanks_snapshot: string[];
  addon_qbanks_snapshot: Array<{ slug: string; name?: string; priceMinor: number }>;
  base_amount_minor: number;
  addons_amount_minor: number;
  calculated_total_minor: number;
  submitted_amount_minor: number;
  currency: string;
  transaction_reference: string;
  payment_date: string;
  sender_name: string | null;
  student_notes: string | null;
  receipt_storage_path: string | null;
  receipt_mime_type: string | null;
  receipt_size_bytes: number | null;
  status: ManualPaymentStatus;
  staff_notes: string | null;
  rejection_reason: string | null;
  more_info_message: string | null;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  verified_payment_at: string | null;
  duplicate_ref_flagged: boolean;
  created_at: string;
  updated_at: string;
}

export interface SerialMetadataItem {
  id: string;
  serial_prefix: string;
  payment_request_id: string | null;
  verified_payment_ref: string | null;
  request_type: ManualRequestType;
  duration_code: SubscriptionDurationCode | null;
  duration_months: number;
  base_package: string;
  included_qbanks: string[];
  addon_qbanks: string[];
  approved_amount_minor: number;
  currency: string;
  intended_user_id: string | null;
  intended_user_email: string | null;
  is_account_bound: boolean;
  status: 'generated' | 'issued' | 'redeemed' | 'expired' | 'revoked';
  issued_by_email: string | null;
  issued_at: string;
  serial_expires_at: string | null;
  redeemed_by?: string | null;
  redeemed_by_email: string | null;
  redeemed_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  created_at: string;
}

export interface StudentQBankEntitlementItem {
  qbank_slug: string;
  source: string;
  status: string;
  starts_at: string;
  expires_at: string | null;
}

export interface StudentRenewalHistoryItem {
  id: string;
  event_type: string;
  duration_code: string | null;
  duration_months: number;
  previous_expires_at: string | null;
  new_starts_at: string | null;
  new_expires_at: string | null;
  renewal_policy: string | null;
  included_qbanks: string[];
  addon_qbanks: string[];
  notes: string | null;
  created_at: string;
}

export interface StudentSubscriptionDashboardData {
  subscription: AuthUser['subscription'] | null;
  daysRemaining: number | null;
  pricingConfig: ManualPricingConfig;
  bankConfig: BankTransferPublicConfig;
  catalogQbanks: QBankAddonPricingItem[];
  entitlements: StudentQBankEntitlementItem[];
  paymentRequests: ManualPaymentRequestItem[];
  serials: SerialMetadataItem[];
  renewalHistory: StudentRenewalHistoryItem[];
}

export interface StaffRoleEntry {
  id: string;
  user_id: string;
  email: string;
  role: 'payment_staff';
  is_active: boolean;
  permissions: StaffPermissions;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentVerificationLogEntry {
  id: string;
  payment_request_id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_role: 'owner' | 'payment_staff' | 'student' | 'system';
  action: string;
  previous_status: string | null;
  new_status: string | null;
  notes: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

