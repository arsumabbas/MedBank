/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bold,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code,
  Database,
  Eye,
  EyeOff,
  FileArchive,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Heading,
  Highlighter,
  Image as ImageIcon,
  Info,
  Italic,
  Keyboard,
  Layers,
  List,
  ListOrdered,
  Minus,
  Moon,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  Quote,
  RemoveFormatting,
  RotateCcw,
  Search,
  Sparkles,
  Strikethrough,
  Sun,
  Table,
  Trash2,
  Underline,
  Undo2,
  Upload,
  Volume2,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AnkiDeckOptions,
  AuthUser,
  ExamQuestion,
  Flashcard,
  FlashcardAudioPreset,
  FlashcardDeck,
  FlashcardFlowStep,
  FlashcardOcclusionRegion,
  FlashcardRating,
  FlashcardSourceQuestion,
  FlashcardType,
  LocalSQLiteQBank,
} from '../types';
import {
  DEFAULT_DECK_OPTIONS,
  applyAnkiRating,
  formatDaysLabel,
  getDeckCounts,
  getSchedulingPreviews,
  normalizeFlashcard,
  pickNextStudyCard,
} from '../lib/ankiScheduler';
import { AUDIO_PRESET_LABELS } from '../lib/medicalAudioSynth';
import {
  MOCK_FLASHCARD_DECKS,
  buildMockFlashcards,
  loadStoredFlashcardDecks,
  saveStoredFlashcardDecks,
} from '../data/mockFlashcards';
import { authFetch } from '../lib/authClient';
import { AudioFlashcardPlayer } from './AudioFlashcardPlayer';
import { RichFlashcardContent } from './RichFlashcardContent';
import {
  QuestionFlashcardView,
  type QuestionCardFontSize,
} from './QuestionFlashcardView';
import { QBankToFlashcardsModal } from './QBankToFlashcardsModal';
import { OwnerApkgImporter } from './OwnerApkgImporter';
import {
  ChangeNoteTypeModal,
  DeckContextMenu,
  DeckOptionsModal,
  DeckRenameModal,
  DeckStatsModal,
  type DeckMenuTarget,
} from './DeckContextMenu';
import { StudySettingsDrawer } from './StudySettingsDrawer';
import {
  CONTENT_WIDTH_CLASS,
  LINE_SPACING_CSS,
  STUDY_FONTS,
  loadStoredStudyAppearance,
  loadStudyFont,
  resolveStudyPalette,
  saveStudyAppearance,
  speakFlashcardText,
  stopSpeakingFlashcard,
  type StudyAppearanceSettings,
} from '../lib/studyAppearance';
import {
  deleteLocalApkgDeck,
  getLocalApkgCardsForDeck,
  getLocalApkgProgressMap,
  listLocalApkgDecks,
  saveLocalApkgProgress,
  saveLocalApkgProgressBulk,
  updateLocalApkgDeck,
} from '../lib/localApkgStore';
import { useResolvedMediaUrl } from '../lib/useResolvedMediaUrl';
import type { GeneratedFlashcardDraft } from '../lib/qbankShredder';

const ResolvedFlashcardImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
  onClick?: (resolvedUrl: string, e: React.MouseEvent<HTMLImageElement>) => void;
}> = ({ src, alt, className, onClick }) => {
  const resolved = useResolvedMediaUrl(src);
  if (!resolved) {
    return <div className={className} aria-label={alt} />;
  }
  return (
    <img
      src={resolved}
      alt={alt}
      onClick={onClick ? (e) => onClick(resolved, e) : undefined}
      className={className}
    />
  );
};

const FLASHCARD_FONT_SIZE_KEY = 'coursology_flashcard_font_size_v1';
const FONT_SIZE_STEPS: QuestionCardFontSize[] = ['sm', 'md', 'lg', 'xl'];
const FONT_SIZE_META: Record<QuestionCardFontSize, { label: string; pct: string }> = {
  sm: { label: 'Small', pct: '90%' },
  md: { label: 'Default', pct: '100%' },
  lg: { label: 'Large', pct: '115%' },
  xl: { label: 'XL', pct: '130%' },
};

interface FlashcardsWorkspaceProps {
  initialView?: 'my-decks' | 'ready-decks';
  flashcards: Flashcard[];
  onAddFlashcard: (card: {
    questionId?: string;
    sourceQuestion?: FlashcardSourceQuestion;
    front: string;
    back: string;
    topic: string;
    deckId?: string;
    deckName?: string;
    tags?: string[];
    cardType?: FlashcardType;
    extra?: string;
    imageUrl?: string;
    occlusionRegions?: FlashcardOcclusionRegion[];
    audioUrl?: string;
    audioPreset?: FlashcardAudioPreset;
    audioLabel?: string;
    tableData?: { headers: string[]; rows: string[][] };
    flowchart?: FlashcardFlowStep[];
  }) => void;
  onAddFlashcardsBatch?: (
    cards: Array<{
      questionId?: string;
      sourceQuestion?: FlashcardSourceQuestion;
      front: string;
      back: string;
      topic: string;
      deckId?: string;
      deckName?: string;
      tags?: string[];
      cardType?: FlashcardType;
      extra?: string;
      imageUrl?: string;
      audioUrl?: string;
      audioPreset?: FlashcardAudioPreset;
      audioLabel?: string;
      tableData?: { headers: string[]; rows: string[][] };
      flowchart?: FlashcardFlowStep[];
      occlusionRegions?: FlashcardOcclusionRegion[];
      difficulty?: 'easy' | 'medium' | 'hard';
    }>
  ) => void;
  onUpdateFlashcard: (updated: Flashcard) => void;
  onDeleteFlashcard: (id: string) => void;
  onRestoreStarterCards: (cards: Flashcard[]) => void;
  allQuestions?: ExamQuestion[];
  activeQBankSlug?: string | null;
  activeQBankName?: string;
  localQBanks?: LocalSQLiteQBank[];
  storageScope?: string;
  authUser?: AuthUser | null;
  onOpenOwnerTools?: () => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
  onNotify?: (msg: string) => void;
  openSettingsSignal?: number;
}

interface UndoEntry {
  previousCard: Flashcard;
  updatedCard: Flashcard;
  rating: FlashcardRating;
}

const CARD_TYPE_META: Record<
  FlashcardType,
  { label: string; shortLabel: string; badgeClass: string; desc: string }
> = {
  basic: {
    label: 'Basic',
    shortLabel: 'Basic',
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    desc: 'Standard front and back recall.',
  },
  'basic-reversed': {
    label: 'Basic (and Reversed)',
    shortLabel: 'Basic ⇄',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-900',
    desc: 'Study both directions (Front ⇄ Back).',
  },
  cloze: {
    label: 'Cloze Deletion',
    shortLabel: 'Cloze',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-900',
    desc: 'Fill in blanks using {{c1::answer}} syntax.',
  },
  'type-answer': {
    label: 'Type in the Answer',
    shortLabel: 'Type',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900',
    desc: 'Type your answer to check accuracy.',
  },
  'image-occlusion': {
    label: 'Image Occlusion',
    shortLabel: 'Image',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900',
    desc: 'Hide key regions on diagrams, X-rays, or ECGs.',
  },
};

const CARD_TYPE_OPTIONS: FlashcardType[] = [
  'basic',
  'basic-reversed',
  'cloze',
  'type-answer',
  'image-occlusion',
];

const RATING_STYLES: Record<
  FlashcardRating,
  {
    keyNum: string;
    button: string;
    intervalText: string;
  }
> = {
  again: {
    keyNum: '1',
    button:
      'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white border-rose-700 dark:bg-rose-700 dark:hover:bg-rose-600 dark:border-rose-600',
    intervalText: 'text-rose-100',
  },
  hard: {
    keyNum: '2',
    button:
      'bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white border-amber-700 dark:bg-amber-700 dark:hover:bg-amber-600 dark:border-amber-600',
    intervalText: 'text-amber-100',
  },
  good: {
    keyNum: '3',
    button:
      'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white border-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600 dark:border-emerald-600',
    intervalText: 'text-emerald-100',
  },
  easy: {
    keyNum: '4',
    button:
      'bg-sky-600 hover:bg-sky-700 active:bg-sky-800 text-white border-sky-700 dark:bg-sky-700 dark:hover:bg-sky-600 dark:border-sky-600',
    intervalText: 'text-sky-100',
  },
};

function getEffectiveCardType(card: Flashcard): FlashcardType {
  if (card.cardType) return card.cardType;
  if (card.front.includes('{{c')) return 'cloze';
  if (card.imageUrl) return 'image-occlusion';
  return 'basic';
}

/**
 * Strips raw cloze syntax and markdown formatting tokens for clean scanning in Browse Cards list.
 */
function formatClozePlain(text: string): string {
  return text.replace(/\{\{c\d+::([^:}]+)(?:::[^}]+)?\}\}/g, '[$1]');
}

function stripRichMarkup(text: string): string {
  return formatClozePlain(text)
    .replace(/```flow[\s\S]*?```/g, ' [Flowchart] ')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^(-{3,}|\*{3,})$/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^\|[-:\s|]+\|$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type RichFormatAction =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'highlight'
  | 'code'
  | 'heading'
  | 'quote'
  | 'divider'
  | 'bullet'
  | 'number'
  | 'table'
  | 'flow'
  | 'cloze'
  | 'clear';

type EditableRichField =
  | 'front'
  | 'back'
  | 'extra'
  | 'qStem'
  | 'qExplanation'
  | 'qObjective';

function hasMarkdownTable(text?: string): boolean {
  if (!text) return false;
  return /\|.+\|\s*\n\|[-:\s|]+\|/m.test(text);
}

function hasFlowBlock(text?: string): boolean {
  if (!text) return false;
  return /```flow[\s\S]*?```/m.test(text);
}

const AUDIO_PRESET_KEYS = Object.keys(AUDIO_PRESET_LABELS) as FlashcardAudioPreset[];

/**
 * Normalized comparison for Type-in-the-Answer cards.
 */
function compareTypedAnswer(typed: string, expected: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const a = norm(typed);
  const b = norm(expected);
  if (!a || !b) return false;
  return a === b || b.includes(a) && a.length >= Math.max(3, b.length * 0.7);
}

export const FlashcardsWorkspace: React.FC<FlashcardsWorkspaceProps> = ({
  initialView = 'my-decks',
  flashcards,
  onAddFlashcard,
  onAddFlashcardsBatch,
  onUpdateFlashcard,
  onDeleteFlashcard,
  onRestoreStarterCards,
  allQuestions = [],
  activeQBankSlug,
  activeQBankName,
  localQBanks = [],
  storageScope,
  authUser = null,
  onOpenOwnerTools,
  isDark = false,
  onToggleTheme,
  onNotify,
  openSettingsSignal = 0,
}) => {
  const isOwner = authUser?.isOwner === true;
  const apkgProgressScope = storageScope || 'guest';
  const legacyApkgProgressStorageKey = `coursology_apkg_progress_v1:${apkgProgressScope}`;

  const [subTab, setSubTab] = useState<'decks' | 'from-qbanks' | 'browse'>('decks');
  const [decks, setDecks] = useState<FlashcardDeck[]>(() => loadStoredFlashcardDecks());
  const [deckOptionsMap, setDeckOptionsMap] = useState<Record<string, AnkiDeckOptions>>(() => {
    try {
      const raw = window.localStorage.getItem('coursology_deck_options_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  });
  const [importedDecks, setImportedDecks] = useState<FlashcardDeck[]>([]);
  const [importedCards, setImportedCards] = useState<Flashcard[]>([]);
  const [loadingApkgDecks, setLoadingApkgDecks] = useState(false);
  const [apkgProgressMap, setApkgProgressMap] = useState<
    Record<string, Partial<Flashcard>>
  >({});
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [browseDeckFilter, setBrowseDeckFilter] = useState<string>('all');
  const [browseTypeFilter, setBrowseTypeFilter] = useState<'all' | FlashcardType>('all');
  const [browseKindFilter, setBrowseKindFilter] = useState<'all' | 'questions' | 'standard'>('all');
  const [browseLimit, setBrowseLimit] = useState<number>(100);
  // Anki-style long-press deck menu & modals
  const [deckMenuTarget, setDeckMenuTarget] = useState<DeckMenuTarget | null>(null);
  const [optionsTarget, setOptionsTarget] = useState<DeckMenuTarget | null>(null);
  const [noteTypeTarget, setNoteTypeTarget] = useState<DeckMenuTarget | null>(null);
  const [statsTarget, setStatsTarget] = useState<DeckMenuTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<DeckMenuTarget | null>(null);
  const [pressingDeckKey, setPressingDeckKey] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const [collapsedDeckKeys, setCollapsedDeckKeys] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('coursology_collapsed_decks_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.map(String));
      }
    } catch {
      // ignore
    }
    return new Set();
  });

  const toggleDeckCollapse = useCallback((nodeKey: string) => {
    setCollapsedDeckKeys((prev) => {
      const next = new Set(prev);
      if (next.has(nodeKey)) next.delete(nodeKey);
      else next.add(nodeKey);
      try {
        window.localStorage.setItem(
          'coursology_collapsed_decks_v1',
          JSON.stringify(Array.from(next))
        );
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Study session state (full-viewport Anki screen)
  const [studyingDeckId, setStudyingDeckId] = useState<string | null>(null);
  const [studyAllMode, setStudyAllMode] = useState(false);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [questionPickedOption, setQuestionPickedOption] = useState<string | null>(null);
  const [showCardInfo, setShowCardInfo] = useState(false);
  const [showFontPopover, setShowFontPopover] = useState(false);
  const [showStudyMenu, setShowStudyMenu] = useState(false);

  useEffect(() => {
    if (openSettingsSignal > 0) {
      setShowStudyMenu(true);
    }
  }, [openSettingsSignal]);

  const [studyAppearance, setStudyAppearance] = useState<StudyAppearanceSettings>(() =>
    loadStoredStudyAppearance()
  );
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [sessionElapsedSec, setSessionElapsedSec] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const pushedStudyHistoryRef = useRef(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([]);
  const [sessionReviewed, setSessionReviewed] = useState<Record<FlashcardRating, number>>({
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  });
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [reviewFeedback, setReviewFeedback] = useState<{
    id: number;
    rating: FlashcardRating;
  } | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const pendingAdvanceTimerRef = useRef<number | null>(null);
  const pendingRateRef = useRef<{
    rating: FlashcardRating;
    cardId: string;
  } | null>(null);
  const feedbackSeqRef = useRef(0);
  const typedInputRef = useRef<HTMLInputElement | null>(null);

  const clearReviewFeedbackTimers = useCallback((clearBadge = false) => {
    if (pendingAdvanceTimerRef.current !== null) {
      window.clearTimeout(pendingAdvanceTimerRef.current);
      pendingAdvanceTimerRef.current = null;
    }
    pendingRateRef.current = null;
    if (clearBadge) {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      setReviewFeedback(null);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pendingAdvanceTimerRef.current !== null) {
        window.clearTimeout(pendingAdvanceTimerRef.current);
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Modals
  const [showDeckModal, setShowDeckModal] = useState(false);
  const [showQBankShredModal, setShowQBankShredModal] = useState(false);
  const [showApkgModal, setShowApkgModal] = useState(false);
  const [cardFontSize, setCardFontSize] = useState<QuestionCardFontSize>(() => {
    try {
      const saved = window.localStorage.getItem(FLASHCARD_FONT_SIZE_KEY);
      if (saved === 'sm' || saved === 'md' || saved === 'lg' || saved === 'xl') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'md';
  });
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckDescription, setNewDeckDescription] = useState('');
  const [newDeckCategory, setNewDeckCategory] = useState('Step 1 & 2 CK');

  useEffect(() => {
    try {
      window.localStorage.setItem(FLASHCARD_FONT_SIZE_KEY, cardFontSize);
    } catch {
      // ignore storage errors
    }
  }, [cardFontSize]);

  const cycleFontSize = (dir: -1 | 1) => {
    setCardFontSize((prev) => {
      const idx = FONT_SIZE_STEPS.indexOf(prev);
      const next = Math.max(0, Math.min(FONT_SIZE_STEPS.length - 1, idx + dir));
      return FONT_SIZE_STEPS[next];
    });
  };

  const handleImportQBankBatch = (
    drafts: GeneratedFlashcardDraft[],
    newDecks: FlashcardDeck[]
  ) => {
    if (newDecks.length > 0) {
      setDecks((prev) => {
        const existingIds = new Set(prev.map((d) => d.id));
        const additions = newDecks.filter((d) => !existingIds.has(d.id));
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
    }
    const payload = drafts.map((d) => ({
      questionId: d.questionId,
      sourceQuestion: d.sourceQuestion,
      front: d.front,
      back: d.back,
      topic: d.topic,
      deckId: d.deckId,
      deckName: d.deckName,
      tags: d.tags,
      cardType: d.cardType,
      extra: d.extra,
      imageUrl: d.imageUrl,
      tableData: d.tableData,
      difficulty: d.difficulty,
    }));
    if (onAddFlashcardsBatch) {
      onAddFlashcardsBatch(payload);
    } else {
      payload.forEach((c) => onAddFlashcard(c));
    }
  };

  const [showCardModal, setShowCardModal] = useState(false);
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [cardType, setCardType] = useState<FlashcardType>('basic');
  const [cardDeckId, setCardDeckId] = useState<string>('deck-radiology');
  const [cardTopic, setCardTopic] = useState('');
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');
  const [cardExtra, setCardExtra] = useState('');
  const [cardQStem, setCardQStem] = useState('');
  const [cardQExplanation, setCardQExplanation] = useState('');
  const [cardQObjective, setCardQObjective] = useState('');
  const [cardImageUrl, setCardImageUrl] = useState('');
  const [cardOcclusions, setCardOcclusions] = useState<FlashcardOcclusionRegion[]>([]);
  const [cardAudioUrl, setCardAudioUrl] = useState('');
  const [cardAudioPreset, setCardAudioPreset] = useState<FlashcardAudioPreset | ''>('');
  const [cardAudioLabel, setCardAudioLabel] = useState('');
  const [showOptionalImage, setShowOptionalImage] = useState(false);
  const [showAudioEditor, setShowAudioEditor] = useState(false);
  const [showCardPreview, setShowCardPreview] = useState(false);
  const [cardTags, setCardTags] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const frontTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const extraTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const qStemTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const qExplanationTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const qObjectiveTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [editBtnFlash, setEditBtnFlash] = useState(false);
  const editBtnFlashTimerRef = useRef<number | null>(null);

  const triggerEditBtnFlash = () => {
    setEditBtnFlash(true);
    if (editBtnFlashTimerRef.current !== null) {
      window.clearTimeout(editBtnFlashTimerRef.current);
    }
    editBtnFlashTimerRef.current = window.setTimeout(() => {
      setEditBtnFlash(false);
      editBtnFlashTimerRef.current = null;
    }, 1200);
  };

  useEffect(() => {
    return () => {
      if (editBtnFlashTimerRef.current !== null) {
        window.clearTimeout(editBtnFlashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSubTab('decks');
  }, [initialView]);

  useEffect(() => {
    saveStoredFlashcardDecks(decks);
  }, [decks]);

  useEffect(() => {
    try {
      window.localStorage.setItem('coursology_deck_options_v1', JSON.stringify(deckOptionsMap));
    } catch {
      // ignore storage quota errors
    }
  }, [deckOptionsMap]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  // Body scroll lock & periodic learning queue tick while studying
  useEffect(() => {
    if (!studyingDeckId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const id = window.setInterval(() => setClockTick(Date.now()), 15000);
    return () => {
      window.clearInterval(id);
      document.body.style.overflow = prevOverflow;
    };
  }, [studyingDeckId]);

  // Load per-user APKG review progress from local IndexedDB (and migrate any legacy localStorage progress)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const idbMap = await getLocalApkgProgressMap(apkgProgressScope);
        if (cancelled) return;

        // One-time seamless migration from legacy localStorage progress map
        let merged = idbMap;
        try {
          const rawLegacy = window.localStorage.getItem(legacyApkgProgressStorageKey);
          if (rawLegacy) {
            const parsed = JSON.parse(rawLegacy) as Record<string, Partial<Flashcard>>;
            if (parsed && typeof parsed === 'object') {
              const entries = Object.entries(parsed).map(([cardId, patch]) => ({
                deckId: String(patch?.deckId || ''),
                cardId,
                patch,
              }));
              if (entries.length > 0) {
                merged = { ...parsed, ...idbMap };
                await saveLocalApkgProgressBulk(apkgProgressScope, entries);
              }
            }
            window.localStorage.removeItem(legacyApkgProgressStorageKey);
          }
        } catch {
          // ignore legacy migration error
        }

        if (!cancelled) {
          setApkgProgressMap(merged);
        }
      } catch {
        if (!cancelled) setApkgProgressMap({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apkgProgressScope, legacyApkgProgressStorageKey]);

  const loadImportedApkgDecks = useCallback(async () => {
    setLoadingApkgDecks(true);
    try {
      // 1) Load device-local IndexedDB .apkg decks & all their cards (no size limit)
      const [localSummaries, serverResp] = await Promise.all([
        listLocalApkgDecks().catch(() => [] as FlashcardDeck[]),
        fetch('/api/apkg/decks', { credentials: 'include' }).catch(() => null),
      ]);

      const deckById = new Map<string, FlashcardDeck>();
      const loadedCards: Flashcard[] = [];

      for (const d of localSummaries) {
        deckById.set(d.id, { ...d, isImportedApkg: true, storageLocation: 'local' });
        try {
          const cards = await getLocalApkgCardsForDeck(d.id);
          loadedCards.push(...cards);
        } catch {
          // continue loading remaining local decks
        }
      }

      // 2) Also include any legacy server-stored .apkg decks if present
      if (serverResp && serverResp.ok) {
        const json = await serverResp.json().catch(() => ({}));
        const serverSummaries: FlashcardDeck[] = Array.isArray(json.decks) ? json.decks : [];
        for (const summary of serverSummaries) {
          if (deckById.has(summary.id)) continue;
          deckById.set(summary.id, {
            ...summary,
            isImportedApkg: true,
            storageLocation: 'server',
          });
          try {
            const deckResp = await fetch(
              `/api/apkg/decks/${encodeURIComponent(summary.id)}`,
              { credentials: 'include' }
            );
            if (!deckResp.ok) continue;
            const payload = await deckResp.json();
            if (Array.isArray(payload.cards)) {
              loadedCards.push(...(payload.cards as Flashcard[]));
            }
          } catch {
            // continue loading remaining decks
          }
        }
      }

      setImportedDecks(Array.from(deckById.values()));
      setImportedCards(loadedCards);
    } catch {
      // offline or unavailable
    } finally {
      setLoadingApkgDecks(false);
    }
  }, []);

  useEffect(() => {
    void loadImportedApkgDecks();
    const onUpdated = () => {
      void loadImportedApkgDecks();
    };
    window.addEventListener('coursology:apkg-updated', onUpdated);
    return () => window.removeEventListener('coursology:apkg-updated', onUpdated);
  }, [loadImportedApkgDecks]);

  // Reset browse pagination when filters change
  useEffect(() => {
    setBrowseLimit(100);
  }, [browseDeckFilter, browseKindFilter, browseTypeFilter, appliedSearch, subTab]);

  const commitCardUpdate = useCallback(
    (updated: Flashcard) => {
      if (updated.id.startsWith('APKG-')) {
        const override: Partial<Flashcard> = {
          cardState: updated.cardState,
          learningStep: updated.learningStep,
          easeFactor: updated.easeFactor,
          intervalDays: updated.intervalDays,
          repetitions: updated.repetitions,
          lapses: updated.lapses,
          dueAt: updated.dueAt,
          lastReviewed: updated.lastReviewed,
          cardType: updated.cardType,
          front: updated.front,
          back: updated.back,
          extra: updated.extra,
          topic: updated.topic,
          tags: updated.tags,
        };
        setApkgProgressMap((prev) => ({ ...prev, [updated.id]: override }));
        void saveLocalApkgProgress(
          apkgProgressScope,
          updated.deckId || '',
          updated.id,
          override
        ).catch(() => {
          // ignore transient IndexedDB write failure
        });
        return;
      }
      onUpdateFlashcard(updated);
    },
    [apkgProgressScope, onUpdateFlashcard]
  );

  const normalizedCards = useMemo(() => {
    const localNormalized = flashcards.map(normalizeFlashcard);
    if (importedCards.length === 0) return localNormalized;
    const apkgNormalized = importedCards.map((c) => {
      const ov = apkgProgressMap[c.id];
      return normalizeFlashcard(ov ? { ...c, ...ov } : c);
    });
    return [...apkgNormalized, ...localNormalized];
  }, [flashcards, importedCards, apkgProgressMap]);

  // Merge stored decks, owner-imported .apkg decks, and any deckId present on cards
  const allDecks = useMemo(() => {
    const map = new Map<string, FlashcardDeck>();
    for (const d of importedDecks) {
      map.set(d.id, deckOptionsMap[d.id] ? { ...d, deckOptions: deckOptionsMap[d.id] } : d);
    }
    for (const d of decks) {
      if (!map.has(d.id)) {
        map.set(d.id, deckOptionsMap[d.id] ? { ...d, deckOptions: deckOptionsMap[d.id] } : d);
      }
    }
    for (const c of normalizedCards) {
      const id = c.deckId || 'deck-custom';
      if (!map.has(id)) {
        map.set(id, {
          id,
          name: c.deckName || (id === 'deck-custom' ? 'My Custom Deck' : id),
          description: 'Cards added from question reviews or created manually.',
          category: 'Custom',
          isPrebuilt: false,
          deckOptions: deckOptionsMap[id],
          createdAt: c.createdAt || new Date().toISOString(),
        });
      }
    }
    return Array.from(map.values());
  }, [importedDecks, decks, normalizedCards, deckOptionsMap]);

  const cardsByDeck = useMemo(() => {
    const grouped = new Map<string, Flashcard[]>();
    for (const d of allDecks) grouped.set(d.id, []);
    for (const c of normalizedCards) {
      const id = c.deckId || 'deck-custom';
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id)!.push(c);
    }
    return grouped;
  }, [allDecks, normalizedCards]);

  const globalCounts = useMemo(
    () => getDeckCounts(normalizedCards, clockTick),
    [normalizedCards, clockTick]
  );

  const visibleDecks = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return allDecks.filter((d) => {
      if (d.isPrebuilt && (cardsByDeck.get(d.id)?.length || 0) === 0) {
        return false;
      }
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
      );
    });
  }, [allDecks, appliedSearch, searchInput, cardsByDeck]);

  // Build Anki-style deck & subdeck hierarchy:
  // 1) Decks containing `::` form exact nested parent/subdeck branches (AnKing::Step 1::Pathology)
  // 2) Non-`::` decks sharing a category with 2+ decks group under that category parent tile
  type DeckTreeNode = {
    key: string;
    label: string;
    fullPath: string;
    depth: number;
    deck?: FlashcardDeck;
    children: DeckTreeNode[];
    leafDeckIds: string[];
    cards: Flashcard[];
  };

  const { deckTreeRoots, deckGroupByKey } = useMemo(() => {
    const categoryCounts = new Map<string, number>();
    for (const d of visibleDecks) {
      if (!d.name.includes('::')) {
        const cat = (d.category || '').trim();
        if (cat && cat !== 'Custom' && cat !== 'Imported (.apkg)') {
          categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
        }
      }
    }

    const rootMap = new Map<string, DeckTreeNode>();
    const groupLookup = new Map<string, DeckTreeNode>();

    const getOrCreateChild = (
      container: Map<string, DeckTreeNode> | DeckTreeNode[],
      key: string,
      label: string,
      fullPath: string,
      depth: number
    ): DeckTreeNode => {
      let existing: DeckTreeNode | undefined;
      if (container instanceof Map) {
        existing = container.get(key);
      } else {
        existing = container.find((c) => c.key === key);
      }
      if (existing) return existing;
      const node: DeckTreeNode = {
        key,
        label,
        fullPath,
        depth,
        children: [],
        leafDeckIds: [],
        cards: [],
      };
      if (container instanceof Map) container.set(key, node);
      else container.push(node);
      groupLookup.set(key, node);
      return node;
    };

    for (const deck of visibleDecks) {
      const hasAnkiPath = deck.name.includes('::');
      const cat = (deck.category || '').trim();
      const shouldGroupByCat =
        !hasAnkiPath && cat && cat !== 'Custom' && cat !== 'Imported (.apkg)' && (categoryCounts.get(cat) || 0) >= 2;

      let segments: string[];
      if (hasAnkiPath) {
        segments = deck.name
          .split('::')
          .map((s) => s.trim())
          .filter(Boolean);
        if (segments.length === 0) segments = [deck.name];
      } else if (shouldGroupByCat) {
        segments = [cat, deck.name.trim()];
      } else {
        segments = [deck.name.trim()];
      }

      let currentPath = '';
      let currentNode: DeckTreeNode | null = null;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        currentPath = currentPath ? `${currentPath}::${seg}` : seg;
        const nodeKey =
          i === segments.length - 1 && !hasAnkiPath && !shouldGroupByCat
            ? `deck:${deck.id}`
            : `node:${currentPath.toLowerCase()}`;
        if (i === 0) {
          currentNode = getOrCreateChild(rootMap, nodeKey, seg, currentPath, 0);
        } else {
          currentNode = getOrCreateChild(currentNode!.children, nodeKey, seg, currentPath, i);
        }
      }
      if (currentNode) {
        currentNode.deck = deck;
      }
    }

    const finalize = (node: DeckTreeNode): void => {
      const ids = new Set<string>();
      const collected: Flashcard[] = [];
      if (node.deck) {
        ids.add(node.deck.id);
        collected.push(...(cardsByDeck.get(node.deck.id) || []));
      }
      for (const child of node.children) {
        finalize(child);
        for (const id of child.leafDeckIds) ids.add(id);
        collected.push(...child.cards);
      }
      node.leafDeckIds = Array.from(ids);
      node.cards = collected;
    };

    const roots = Array.from(rootMap.values());
    for (const r of roots) finalize(r);
    return { deckTreeRoots: roots, deckGroupByKey: groupLookup };
  }, [visibleDecks, cardsByDeck]);

  useEffect(() => {
    setQuestionPickedOption(null);
  }, [activeCardId]);

  const browsableCards = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return normalizedCards.filter((c) => {
      if (browseDeckFilter !== 'all' && (c.deckId || 'deck-custom') !== browseDeckFilter) {
        return false;
      }
      if (browseTypeFilter !== 'all' && getEffectiveCardType(c) !== browseTypeFilter) {
        return false;
      }
      const isQuestionCard = Boolean(c.sourceQuestion || c.questionId);
      if (browseKindFilter === 'questions' && !isQuestionCard) return false;
      if (browseKindFilter === 'standard' && isQuestionCard) return false;
      if (!q) return true;
      return (
        c.front.toLowerCase().includes(q) ||
        c.back.toLowerCase().includes(q) ||
        c.topic.toLowerCase().includes(q) ||
        (c.deckName || '').toLowerCase().includes(q) ||
        (c.sourceQuestion?.stem || '').toLowerCase().includes(q) ||
        (c.sourceQuestion?.educationalObjective || '').toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [normalizedCards, browseDeckFilter, browseTypeFilter, browseKindFilter, appliedSearch, searchInput]);

  // Studying session derived values (supports single deck OR Anki parent group deck)
  const studyingGroupNode =
    studyingDeckId && studyingDeckId.startsWith('__group__:')
      ? deckGroupByKey.get(studyingDeckId.slice('__group__:'.length)) || null
      : null;
  const studyingDeck =
    studyingDeckId && !studyingDeckId.startsWith('__group__:') && studyingDeckId !== '__all__'
      ? allDecks.find((d) => d.id === studyingDeckId) || null
      : null;
  const studyingCards = useMemo(() => {
    if (!studyingDeckId) return [];
    if (studyingDeckId === '__all__') return normalizedCards;
    if (studyingDeckId.startsWith('__group__:')) {
      const node = deckGroupByKey.get(studyingDeckId.slice('__group__:'.length));
      return node ? node.cards : [];
    }
    return cardsByDeck.get(studyingDeckId) || [];
  }, [studyingDeckId, normalizedCards, cardsByDeck, deckGroupByKey]);

  const studyCounts = useMemo(
    () => getDeckCounts(studyingCards, clockTick),
    [studyingCards, clockTick]
  );

  const activeCard = useMemo(() => {
    if (!studyingDeckId) return null;
    if (activeCardId) {
      const found = studyingCards.find((c) => c.id === activeCardId);
      if (found) return found;
    }
    return pickNextStudyCard(studyingCards, clockTick, {
      practiceAll: studyAllMode,
    });
  }, [studyingDeckId, studyingCards, activeCardId, clockTick, studyAllMode]);

  const activeCardType = activeCard ? getEffectiveCardType(activeCard) : 'basic';

  // Persist study appearance & dynamically load selected reading font
  useEffect(() => {
    saveStudyAppearance(studyAppearance);
    loadStudyFont(studyAppearance.fontId);
  }, [studyAppearance]);

  // Live session stopwatch when enabled
  useEffect(() => {
    if (!studyingDeckId) {
      setSessionElapsedSec(0);
      stopSpeakingFlashcard();
      setIsSpeaking(false);
      return;
    }
    if (!studyAppearance.showTimer) return;
    const id = window.setInterval(() => {
      setSessionElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [studyingDeckId, studyAppearance.showTimer]);

  const speechPollRef = useRef<number | null>(null);

  const clearSpeechPoll = useCallback(() => {
    if (speechPollRef.current !== null) {
      window.clearInterval(speechPollRef.current);
      speechPollRef.current = null;
    }
  }, []);

  const handleStopSpeaking = useCallback(() => {
    clearSpeechPoll();
    stopSpeakingFlashcard();
    setIsSpeaking(false);
  }, [clearSpeechPoll]);

  const handleReadActiveCard = useCallback(() => {
    if (!activeCard) return;
    clearSpeechPoll();
    // Strictly read only the side currently visible to the user.
    // On the front (!showAnswer), never read back/explanation and mask cloze answers as "blank".
    const text = showAnswer
      ? activeCard.sourceQuestion?.explanation ||
        activeCard.sourceQuestion?.educationalObjective ||
        (activeCard.cardType === 'cloze'
          ? activeCard.back || activeCard.extra || activeCard.front
          : activeCard.back)
      : activeCard.sourceQuestion?.stem || activeCard.front;
    const ok = speakFlashcardText(text, studyAppearance.speechRate, {
      revealCloze: showAnswer,
    });
    setIsSpeaking(ok);
    if (ok && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      speechPollRef.current = window.setInterval(() => {
        if (!window.speechSynthesis.speaking) {
          setIsSpeaking(false);
          clearSpeechPoll();
        }
      }, 400);
    }
  }, [activeCard, showAnswer, studyAppearance.speechRate, clearSpeechPoll]);

  // Stop any previous speech whenever card or flip state changes; only auto-read if enabled.
  useEffect(() => {
    if (!studyingDeckId || !activeCard) {
      handleStopSpeaking();
      return;
    }
    if (!studyAppearance.autoReadAloud) {
      handleStopSpeaking();
      return;
    }
    handleReadActiveCard();
    return () => {
      handleStopSpeaking();
    };
  }, [studyingDeckId, activeCard?.id, showAnswer, studyAppearance.autoReadAloud, handleReadActiveCard, handleStopSpeaking]);

  const studyPalette = useMemo(
    () => resolveStudyPalette(studyAppearance),
    [studyAppearance]
  );
  const studyFontDef = useMemo(
    () => STUDY_FONTS.find((f) => f.id === studyAppearance.fontId) || STUDY_FONTS[0],
    [studyAppearance.fontId]
  );
  const studyRootStyle = useMemo(() => {
    const vars: Record<string, string> = {
      '--study-font': studyFontDef.cssFamily,
      '--study-leading': LINE_SPACING_CSS[studyAppearance.lineSpacing],
    };
    if (studyPalette) {
      vars['--study-bg'] = studyPalette.bg;
      vars['--study-card'] = studyPalette.card;
      vars['--study-text'] = studyPalette.text;
      vars['--study-muted'] = studyPalette.muted;
      vars['--study-header'] = studyPalette.header;
      vars['--study-header-text'] = studyPalette.headerText;
      vars['--study-border'] = studyPalette.border;
      vars['--study-accent'] = studyPalette.accent;
      vars['--study-accent-text'] = studyPalette.accentText;
    }
    return vars as React.CSSProperties;
  }, [studyPalette, studyFontDef, studyAppearance.lineSpacing]);
  const studyWidthClass = CONTENT_WIDTH_CLASS[studyAppearance.contentWidth];
  const formattedSessionTimer = `${String(Math.floor(sessionElapsedSec / 60)).padStart(2, '0')}:${String(
    sessionElapsedSec % 60
  ).padStart(2, '0')}`;

  // Auto-focus type-in-answer input on new card
  useEffect(() => {
    if (studyingDeckId && activeCard && activeCardType === 'type-answer' && !showAnswer && !showCardModal) {
      const t = window.setTimeout(() => typedInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [studyingDeckId, activeCard, activeCardType, showAnswer, showCardModal]);

  const getEffectiveDeckOptions = useCallback(
    (deckId?: string | null): AnkiDeckOptions => {
      if (deckId && deckOptionsMap[deckId]) return deckOptionsMap[deckId];
      if (deckId) {
        const found = allDecks.find((d) => d.id === deckId);
        if (found?.deckOptions) return found.deckOptions;
      }
      return DEFAULT_DECK_OPTIONS;
    },
    [deckOptionsMap, allDecks]
  );

  const activeCardDeckOptions = useMemo(
    () => getEffectiveDeckOptions(activeCard?.deckId || studyingDeck?.id || null),
    [getEffectiveDeckOptions, activeCard?.deckId, studyingDeck?.id]
  );

  const schedulingPreviews = useMemo(
    () => (activeCard ? getSchedulingPreviews(activeCard, clockTick, activeCardDeckOptions) : []),
    [activeCard, clockTick, activeCardDeckOptions]
  );

  const totalSessionReviews =
    sessionReviewed.again + sessionReviewed.hard + sessionReviewed.good + sessionReviewed.easy;
  const sessionAccuracy =
    totalSessionReviews > 0
      ? Math.round(
          ((sessionReviewed.hard + sessionReviewed.good + sessionReviewed.easy) /
            totalSessionReviews) *
            100
        )
      : 0;

  const startStudyingDeck = (deckId: string, studyAll = false) => {
    const now = Date.now();
    let pool: Flashcard[] = [];
    let opts: AnkiDeckOptions = DEFAULT_DECK_OPTIONS;
    if (deckId === '__all__') {
      pool = normalizedCards;
    } else if (deckId.startsWith('__group__:')) {
      const node = deckGroupByKey.get(deckId.slice('__group__:'.length));
      pool = node ? node.cards : [];
      if (node?.leafDeckIds[0]) opts = getEffectiveDeckOptions(node.leafDeckIds[0]);
    } else {
      pool = cardsByDeck.get(deckId) || [];
      opts = getEffectiveDeckOptions(deckId);
    }
    const first = pickNextStudyCard(pool, now, {
      practiceAll: studyAll,
      newCardOrder: opts.newCardOrder,
    });
    setClockTick(now);
    setStudyingDeckId(deckId);
    setStudyAllMode(studyAll);
    setActiveCardId(first?.id || null);
    setShowAnswer(false);
    setTypedAnswer('');
    setQuestionPickedOption(null);
    setShowCardInfo(false);
    setShowFontPopover(false);
    setShowStudyMenu(false);
    setLightboxImage(null);
    setUndoStack([]);
    setRedoStack([]);
    setSessionReviewed({ again: 0, hard: 0, good: 0, easy: 0 });
    clearReviewFeedbackTimers(true);
    try {
      if (typeof window !== 'undefined' && !pushedStudyHistoryRef.current) {
        window.history.pushState(
          { ...(window.history.state || {}), flashcardStudy: true },
          '',
          window.location.href
        );
        pushedStudyHistoryRef.current = true;
      }
    } catch {
      // ignore history errors
    }
  };

  const exitStudyMode = useCallback((fromPopState = false) => {
    setStudyingDeckId(null);
    setActiveCardId(null);
    setShowAnswer(false);
    setTypedAnswer('');
    setQuestionPickedOption(null);
    setShowCardInfo(false);
    setShowFontPopover(false);
    setShowStudyMenu(false);
    setLightboxImage(null);
    setStudyAllMode(false);
    setUndoStack([]);
    setRedoStack([]);
    clearReviewFeedbackTimers(true);
    if (pushedStudyHistoryRef.current) {
      pushedStudyHistoryRef.current = false;
      if (!fromPopState && typeof window !== 'undefined') {
        try {
          if (window.history.state?.flashcardStudy) {
            window.history.back();
          }
        } catch {
          // ignore history errors
        }
      }
    }
  }, []);

  // Ensure device/browser Back button cleanly closes the study screen
  useEffect(() => {
    if (!studyingDeckId || typeof window === 'undefined') return;
    const onPopState = () => {
      exitStudyMode(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [studyingDeckId, exitStudyMode]);

  const commitCardRate = useCallback(
    (card: Flashcard, rating: FlashcardRating) => {
      const now = Date.now();
      const opts = getEffectiveDeckOptions(card.deckId || studyingDeck?.id || null);
      const updated = applyAnkiRating(card, rating, now, opts);

      setUndoStack((prev) => [...prev.slice(-20), { previousCard: card, updatedCard: updated, rating }]);
      setRedoStack([]);
      setSessionReviewed((prev) => ({ ...prev, [rating]: prev[rating] + 1 }));
      commitCardUpdate(updated);

      const nextPool = studyingCards.map((c) => (c.id === updated.id ? updated : c));
      const nextCard = pickNextStudyCard(nextPool, now, {
        practiceAll: studyAllMode,
        excludeId: studyAllMode ? updated.id : null,
        newCardOrder: opts.newCardOrder,
      });

      setClockTick(now);
      setShowAnswer(false);
      setTypedAnswer('');
      setShowCardInfo(false);
      setActiveCardId(nextCard?.id || null);
    },
    [commitCardUpdate, studyingCards, studyAllMode, getEffectiveDeckOptions, studyingDeck?.id]
  );

  const handleRate = useCallback(
    (rating: FlashcardRating) => {
      if (!activeCard) return;

      // Ignore duplicate clicks on the same card while the brief submit beat plays
      if (
        pendingAdvanceTimerRef.current !== null &&
        pendingRateRef.current?.cardId === activeCard.id
      ) {
        return;
      }

      if (!studyAppearance.showReviewFeedback) {
        clearReviewFeedbackTimers(true);
        commitCardRate(activeCard, rating);
        return;
      }

      const cardSnapshot = activeCard;
      const nextId = ++feedbackSeqRef.current;

      if (pendingAdvanceTimerRef.current !== null) {
        window.clearTimeout(pendingAdvanceTimerRef.current);
        pendingAdvanceTimerRef.current = null;
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }

      setReviewFeedback({ id: nextId, rating });
      pendingRateRef.current = { rating, cardId: cardSnapshot.id };

      // Brief tactile beat so the animated checkmark appears on the current card before advancing
      pendingAdvanceTimerRef.current = window.setTimeout(() => {
        pendingAdvanceTimerRef.current = null;
        pendingRateRef.current = null;
        commitCardRate(cardSnapshot, rating);
      }, 280);

      // Keep the feedback badge gently visible on the top right for ~1.95s total
      feedbackTimerRef.current = window.setTimeout(() => {
        feedbackTimerRef.current = null;
        setReviewFeedback((prev) => (prev && prev.id === nextId ? null : prev));
      }, 1950);
    },
    [activeCard, studyAppearance.showReviewFeedback, clearReviewFeedbackTimers, commitCardRate]
  );

  const handleUndo = useCallback(() => {
    clearReviewFeedbackTimers(true);
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((rs) => [...rs.slice(-20), last]);
    commitCardUpdate(last.previousCard);
    setSessionReviewed((sr) => ({
      ...sr,
      [last.rating]: Math.max(0, sr[last.rating] - 1),
    }));
    setActiveCardId(last.previousCard.id);
    setShowAnswer(false);
    setTypedAnswer('');
    setShowCardInfo(false);
  }, [undoStack, commitCardUpdate, clearReviewFeedbackTimers]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((us) => [...us.slice(-20), next]);
    commitCardUpdate(next.updatedCard);
    setSessionReviewed((sr) => ({
      ...sr,
      [next.rating]: sr[next.rating] + 1,
    }));
    const now = Date.now();
    const nextPool = studyingCards.map((c) =>
      c.id === next.updatedCard.id ? next.updatedCard : c
    );
    const upcoming = pickNextStudyCard(nextPool, now, {
      practiceAll: studyAllMode,
      excludeId: studyAllMode ? next.updatedCard.id : null,
    });
    setClockTick(now);
    setShowAnswer(false);
    setTypedAnswer('');
    setShowCardInfo(false);
    setActiveCardId(upcoming?.id || null);
  }, [redoStack, onUpdateFlashcard, studyingCards, studyAllMode]);

  // Keyboard shortcuts during full-viewport study session
  useEffect(() => {
    if (!studyingDeckId || showCardModal || showDeckModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxImage) {
          setLightboxImage(null);
          return;
        }
        if (showStudyMenu) {
          setShowStudyMenu(false);
          return;
        }
        if (showFontPopover) {
          setShowFontPopover(false);
          return;
        }
        if (showCardInfo) {
          setShowCardInfo(false);
          return;
        }
        exitStudyMode();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        cycleFontSize(-1);
        return;
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        cycleFontSize(1);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (!activeCard) return;

      if (!showAnswer && (e.code === 'Space' || e.key === 'Enter')) {
        e.preventDefault();
        setShowAnswer(true);
      } else if (showAnswer) {
        if (e.key === '1') {
          e.preventDefault();
          handleRate('again');
        } else if (e.key === '2') {
          e.preventDefault();
          handleRate('hard');
        } else if (e.key === '3' || e.code === 'Space' || e.key === 'Enter') {
          e.preventDefault();
          handleRate('good');
        } else if (e.key === '4') {
          e.preventDefault();
          handleRate('easy');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studyingDeckId, showAnswer, activeCard, handleRate, handleUndo, handleRedo, showCardInfo, showStudyMenu, showFontPopover, showCardModal, showDeckModal, lightboxImage, exitStudyMode]);

  const openNewCardModal = (defaultDeckId?: string) => {
    setEditingCard(null);
    const preferred =
      defaultDeckId && defaultDeckId !== '__all__'
        ? defaultDeckId
        : studyingDeckId && studyingDeckId.startsWith('__group__:')
        ? deckGroupByKey.get(studyingDeckId.slice('__group__:'.length))?.leafDeckIds[0] ||
          allDecks[0]?.id ||
          'deck-custom'
        : studyingDeckId && studyingDeckId !== '__all__'
        ? studyingDeckId
        : allDecks[0]?.id || 'deck-radiology';
    setCardDeckId(preferred);
    setCardType('basic');
    setCardTopic('');
    setCardFront('');
    setCardBack('');
    setCardExtra('');
    setCardQStem('');
    setCardQExplanation('');
    setCardQObjective('');
    setCardImageUrl('');
    setCardOcclusions([]);
    setCardAudioUrl('');
    setCardAudioPreset('');
    setCardAudioLabel('');
    setShowOptionalImage(false);
    setShowAudioEditor(false);
    setShowCardPreview(false);
    setCardTags('');
    setShowCardModal(true);
  };

  const openEditCardModal = (card: Flashcard) => {
    setEditingCard(card);
    setCardDeckId(card.deckId || 'deck-custom');
    setCardType(getEffectiveCardType(card));
    setCardTopic(card.topic || '');
    setCardFront(card.front || '');
    setCardBack(card.back || '');
    setCardExtra(card.extra || '');
    if (card.sourceQuestion) {
      const sq = card.sourceQuestion;
      const liveQ = allQuestions?.find(
        (q) => q.id === (sq.questionId || card.questionId)
      );
      setCardQStem(sq.stem || '');
      setCardQExplanation(sq.explanation || liveQ?.explanation || '');
      setCardQObjective(sq.educationalObjective || liveQ?.educationalObjective || '');
    } else {
      setCardQStem('');
      setCardQExplanation('');
      setCardQObjective('');
    }
    setCardImageUrl(card.imageUrl || '');
    setCardOcclusions(card.occlusionRegions || []);
    setCardAudioUrl(card.audioUrl || '');
    setCardAudioPreset(card.audioPreset || '');
    setCardAudioLabel(card.audioLabel || '');
    setShowOptionalImage(Boolean(card.imageUrl));
    setShowAudioEditor(Boolean(card.audioUrl || card.audioPreset));
    setShowCardPreview(false);
    setCardTags((card.tags || []).join(', '));
    setShowCardModal(true);
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify?.('Image must be under 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCardImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAudioFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      onNotify?.('Audio file must be under 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCardAudioUrl(reader.result);
        setCardAudioPreset('');
        if (!cardAudioLabel.trim()) {
          setCardAudioLabel(file.name.replace(/\.[^.]+$/, ''));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddOcclusionClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (cardType !== 'image-occlusion') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * 100;
    const clickY = ((e.clientY - rect.top) / rect.height) * 100;
    const w = 22;
    const h = 16;
    const x = Math.max(0, Math.min(100 - w, clickX - w / 2));
    const y = Math.max(0, Math.min(100 - h, clickY - h / 2));
    setCardOcclusions((prev) => [
      ...prev,
      { id: `occ-${Date.now()}`, x, y, w, h, label: `Region ${prev.length + 1}` },
    ]);
  };

  const applyRichFormat = (
    field: EditableRichField,
    action: RichFormatAction
  ) => {
    const refMap: Record<EditableRichField, React.RefObject<HTMLTextAreaElement | null>> = {
      front: frontTextareaRef,
      back: backTextareaRef,
      extra: extraTextareaRef,
      qStem: qStemTextareaRef,
      qExplanation: qExplanationTextareaRef,
      qObjective: qObjectiveTextareaRef,
    };
    const valueMap: Record<EditableRichField, string> = {
      front: cardFront,
      back: cardBack,
      extra: cardExtra,
      qStem: cardQStem,
      qExplanation: cardQExplanation,
      qObjective: cardQObjective,
    };
    const setterMap: Record<EditableRichField, React.Dispatch<React.SetStateAction<string>>> = {
      front: setCardFront,
      back: setCardBack,
      extra: setCardExtra,
      qStem: setCardQStem,
      qExplanation: setCardQExplanation,
      qObjective: setCardQObjective,
    };

    const textarea = refMap[field].current;
    const current = valueMap[field];
    const start = textarea ? textarea.selectionStart : current.length;
    const end = textarea ? textarea.selectionEnd : current.length;
    const selected = current.slice(start, end);

    let insert = '';
    let cursorOffset = 0;

    switch (action) {
      case 'bold': {
        const inner = selected || 'bold text';
        insert = `**${inner}**`;
        cursorOffset = insert.length;
        break;
      }
      case 'italic': {
        const inner = selected || 'italic text';
        insert = `*${inner}*`;
        cursorOffset = insert.length;
        break;
      }
      case 'underline': {
        const inner = selected || 'underlined';
        insert = `__${inner}__`;
        cursorOffset = insert.length;
        break;
      }
      case 'strike': {
        const inner = selected || 'strikethrough';
        insert = `~~${inner}~~`;
        cursorOffset = insert.length;
        break;
      }
      case 'highlight': {
        const inner = selected || 'key term';
        insert = `==${inner}==`;
        cursorOffset = insert.length;
        break;
      }
      case 'code': {
        const inner = selected || 'value';
        insert = `\`${inner}\``;
        cursorOffset = insert.length;
        break;
      }
      case 'heading': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n\n' : '';
        const inner = selected ? selected.replace(/^#{1,3}\s+/, '') : 'Subheading';
        insert = `${prefix}### ${inner}`;
        cursorOffset = insert.length;
        break;
      }
      case 'quote': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n' : '';
        if (selected) {
          insert =
            prefix +
            selected
              .split('\n')
              .map((line) => (line.trim() ? `> ${line.replace(/^>\s*/, '')}` : line))
              .join('\n');
        } else {
          insert = `${prefix}> High-yield pearl`;
        }
        cursorOffset = insert.length;
        break;
      }
      case 'divider': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n\n' : '\n';
        insert = `${prefix}---\n`;
        cursorOffset = insert.length;
        break;
      }
      case 'bullet': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n' : '';
        if (selected) {
          insert =
            prefix +
            selected
              .split('\n')
              .map((line) => (line.trim() ? `- ${line.replace(/^[-•]\s*/, '')}` : line))
              .join('\n');
        } else {
          insert = `${prefix}- Item 1\n- Item 2`;
        }
        cursorOffset = insert.length;
        break;
      }
      case 'number': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n' : '';
        if (selected) {
          insert =
            prefix +
            selected
              .split('\n')
              .map((line, i) => (line.trim() ? `${i + 1}. ${line.replace(/^\d+[.)]\s*/, '')}` : line))
              .join('\n');
        } else {
          insert = `${prefix}1. First step\n2. Second step`;
        }
        cursorOffset = insert.length;
        break;
      }
      case 'table': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n\n' : '';
        insert = `${prefix}| Feature | Finding |\n| --- | --- |\n| Item A | Detail A |\n| Item B | Detail B |`;
        cursorOffset = insert.length;
        break;
      }
      case 'flow': {
        const prefix = start > 0 && current[start - 1] !== '\n' ? '\n\n' : '';
        insert = `${prefix}\`\`\`flow\nInitial Presentation | Key cue\nDiagnostic Step | First-line test\nTreatment | Target therapy\n\`\`\``;
        cursorOffset = insert.length;
        break;
      }
      case 'cloze': {
        const count = (current.match(/\{\{c\d+::/g) || []).length + 1;
        const inner = selected || 'term';
        insert = `{{c${count}::${inner}}}`;
        cursorOffset = insert.length;
        break;
      }
      case 'clear': {
        const cleanMarkup = (s: string) =>
          s
            .replace(/^#{1,3}\s+/gm, '')
            .replace(/^>\s+/gm, '')
            .replace(/^[-•]\s+/gm, '')
            .replace(/^\d+[.)]\s+/gm, '')
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/__([^_]+)__/g, '$1')
            .replace(/~~([^~]+)~~/g, '$1')
            .replace(/==([^=]+)==/g, '$1')
            .replace(/`([^`\n]+)`/g, '$1')
            .replace(/\*([^*\n]+)\*/g, '$1');
        if (selected) {
          insert = cleanMarkup(selected);
          cursorOffset = insert.length;
        } else {
          const lineStart = current.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
          const lineEndIdx = current.indexOf('\n', start);
          const lineEnd = lineEndIdx === -1 ? current.length : lineEndIdx;
          const cleaned = cleanMarkup(current.slice(lineStart, lineEnd));
          const updated = current.slice(0, lineStart) + cleaned + current.slice(lineEnd);
          setterMap[field](updated);
          window.requestAnimationFrame(() => {
            const el = refMap[field].current;
            if (!el) return;
            el.focus();
            const pos = lineStart + cleaned.length;
            el.setSelectionRange(pos, pos);
          });
          return;
        }
        break;
      }
    }

    const next = current.slice(0, start) + insert + current.slice(end);
    setterMap[field](next);

    window.requestAnimationFrame(() => {
      const el = refMap[field].current;
      if (!el) return;
      el.focus();
      const pos = start + cursorOffset;
      el.setSelectionRange(pos, pos);
    });
  };

  const renderFormatToolbar = (field: EditableRichField) => {
    type ToolDef = {
      action: RichFormatAction;
      title: string;
      icon: React.ReactNode;
      label?: string;
    };
    const styleTools: ToolDef[] = [
      { action: 'bold', title: 'Bold (**text**)', icon: <Bold className="w-3.5 h-3.5" /> },
      { action: 'italic', title: 'Italic (*text*)', icon: <Italic className="w-3.5 h-3.5" /> },
      { action: 'underline', title: 'Underline (__text__)', icon: <Underline className="w-3.5 h-3.5" /> },
      { action: 'strike', title: 'Strikethrough (~~text~~)', icon: <Strikethrough className="w-3.5 h-3.5" /> },
      { action: 'highlight', title: 'Highlight (==text==)', icon: <Highlighter className="w-3.5 h-3.5" /> },
      { action: 'code', title: 'Inline code / formula (`text`)', icon: <Code className="w-3.5 h-3.5" /> },
    ];
    const structureTools: ToolDef[] = [
      { action: 'heading', title: 'Subheading (### Title)', icon: <Heading className="w-3.5 h-3.5" /> },
      { action: 'quote', title: 'Clinical pearl callout (> Quote)', icon: <Quote className="w-3.5 h-3.5" /> },
      { action: 'divider', title: 'Horizontal divider (---)', icon: <Minus className="w-3.5 h-3.5" /> },
      { action: 'bullet', title: 'Bullet list (- Item)', icon: <List className="w-3.5 h-3.5" /> },
      { action: 'number', title: 'Numbered list (1. Step)', icon: <ListOrdered className="w-3.5 h-3.5" /> },
    ];
    const insertTools: ToolDef[] = [
      { action: 'table', title: 'Insert comparison table', icon: <Table className="w-3.5 h-3.5" />, label: 'Table' },
      { action: 'flow', title: 'Insert diagnostic flowchart', icon: <GitBranch className="w-3.5 h-3.5" />, label: 'Flow' },
    ];
    if (field === 'front') {
      insertTools.unshift({
        action: 'cloze',
        title: 'Insert Cloze deletion ({{c1::term}})',
        icon: <Plus className="w-3.5 h-3.5" />,
        label: 'Cloze',
      });
    }

    const renderBtn = (t: ToolDef) => (
      <button
        key={t.action}
        type="button"
        title={t.title}
        aria-label={t.title}
        onClick={() => applyRichFormat(field, t.action)}
        className="inline-flex items-center gap-1 h-7 px-2 rounded-sm text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 border border-transparent hover:border-slate-300 dark:hover:border-slate-600 transition-colors cursor-pointer shrink-0"
      >
        {t.icon}
        {t.label && <span>{t.label}</span>}
      </button>
    );

    return (
      <div className="flex flex-wrap items-center gap-0.5 p-1.5 rounded-t-sm border border-b-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/85">
        {styleTools.map(renderBtn)}
        <span aria-hidden="true" className="w-px h-4 bg-slate-300 dark:bg-slate-600 mx-1 shrink-0" />
        {structureTools.map(renderBtn)}
        <span aria-hidden="true" className="w-px h-4 bg-slate-300 dark:bg-slate-600 mx-1 shrink-0" />
        {insertTools.map(renderBtn)}
        <span aria-hidden="true" className="w-px h-4 bg-slate-300 dark:bg-slate-600 mx-1 shrink-0" />
        {renderBtn({
          action: 'clear',
          title: 'Clear formatting on selection or current line',
          icon: <RemoveFormatting className="w-3.5 h-3.5" />,
        })}
      </div>
    );
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    const isEditingQuestion = Boolean(editingCard?.sourceQuestion);
    if (!isEditingQuestion) {
      if (!cardFront.trim()) return;
      if (cardType !== 'cloze' && !cardBack.trim()) return;
    } else if (!cardQStem.trim()) {
      return;
    }
    const resolvedBack = cardBack.trim() || formatClozePlain(cardFront.trim());

    const targetDeck = allDecks.find((d) => d.id === cardDeckId);
    const parsedTags = cardTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const resolvedAudioUrl = cardAudioUrl.trim() || undefined;
    const resolvedAudioPreset = !resolvedAudioUrl && cardAudioPreset ? cardAudioPreset : undefined;
    const resolvedAudioLabel =
      resolvedAudioUrl || resolvedAudioPreset ? cardAudioLabel.trim() || undefined : undefined;

    if (editingCard) {
      const updatedSourceQuestion = editingCard.sourceQuestion
        ? {
            ...editingCard.sourceQuestion,
            stem: cardQStem.trim() || editingCard.sourceQuestion.stem,
            explanation: cardQExplanation.trim() || undefined,
            educationalObjective: cardQObjective.trim() || undefined,
          }
        : undefined;
      commitCardUpdate({
        ...editingCard,
        deckId: cardDeckId,
        deckName: targetDeck?.name || editingCard.deckName || 'My Custom Deck',
        cardType,
        topic: cardTopic.trim() || editingCard.topic || 'Concept',
        front: isEditingQuestion ? cardQStem.trim() || editingCard.front : cardFront.trim(),
        back: isEditingQuestion
          ? cardQExplanation.trim() || editingCard.back
          : resolvedBack,
        extra: cardExtra.trim() || undefined,
        imageUrl: cardImageUrl.trim() || undefined,
        occlusionRegions: cardType === 'image-occlusion' ? cardOcclusions : undefined,
        audioUrl: resolvedAudioUrl,
        audioPreset: resolvedAudioPreset,
        audioLabel: resolvedAudioLabel,
        sourceQuestion: updatedSourceQuestion,
        tags: parsedTags,
      });
      onNotify?.('Card updated.');
    } else {
      onAddFlashcard({
        deckId: cardDeckId,
        deckName: targetDeck?.name || 'My Custom Deck',
        cardType,
        topic: cardTopic.trim() || targetDeck?.name || 'Concept',
        front: cardFront.trim(),
        back: resolvedBack,
        extra: cardExtra.trim() || undefined,
        imageUrl: cardImageUrl.trim() || undefined,
        occlusionRegions: cardType === 'image-occlusion' ? cardOcclusions : undefined,
        audioUrl: resolvedAudioUrl,
        audioPreset: resolvedAudioPreset,
        audioLabel: resolvedAudioLabel,
        tags: parsedTags,
      });
      onNotify?.('New card added.');
    }
    setShowCardModal(false);
  };

  const handleCreateDeck = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDeckName.trim();
    if (!trimmed) return;
    const newDeck: FlashcardDeck = {
      id: `deck-${Date.now()}`,
      name: trimmed,
      description: newDeckDescription.trim() || 'Custom flashcard deck.',
      category: newDeckCategory.trim() || 'Custom',
      isPrebuilt: false,
      createdAt: new Date().toISOString(),
    };
    setDecks((prev) => [newDeck, ...prev]);
    setNewDeckName('');
    setNewDeckDescription('');
    setShowDeckModal(false);
    onNotify?.(`Deck "${trimmed}" created.`);
  };

  const handleDeleteDeck = async (deck: FlashcardDeck) => {
    if (deck.isImportedApkg) {
      if (deck.storageLocation === 'server' && !isOwner) {
        onNotify?.('Only the app owner can remove shared server decks.');
        return;
      }
      try {
        if (deck.storageLocation === 'server') {
          const resp = await authFetch(`/api/admin/apkg/decks/${encodeURIComponent(deck.id)}`, {
            method: 'DELETE',
          });
          const json = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            onNotify?.(json.error || 'Could not remove imported deck.');
            return;
          }
        } else {
          await deleteLocalApkgDeck(deck.id);
        }
        setImportedDecks((prev) => prev.filter((d) => d.id !== deck.id));
        setImportedCards((prev) => prev.filter((c) => c.deckId !== deck.id));
        window.dispatchEvent(new CustomEvent('coursology:apkg-updated'));
        onNotify?.(`Removed imported deck "${deck.name}".`);
      } catch {
        onNotify?.('Could not delete imported deck.');
      }
      return;
    }
    const deckCards = cardsByDeck.get(deck.id) || [];
    deckCards.forEach((c) => onDeleteFlashcard(c.id));
    setDecks((prev) => prev.filter((d) => d.id !== deck.id));
    onNotify?.(`Deleted deck "${deck.name}".`);
  };

  // --- Long-press / Context Menu Handlers (Anki-style) ---
  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    setPressingDeckKey(null);
  };

  const startDeckLongPress = (
    target: DeckMenuTarget,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    // Ignore right-clicks (handled by onContextMenu) and secondary buttons
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressFiredRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    setPressingDeckKey(target.key);
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressFiredRef.current = true;
      setPressingDeckKey(null);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
      } catch {
        // ignore vibration error
      }
      setDeckMenuTarget(target);
    }, 420);
  };

  const moveDeckLongPress = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!longPressOriginRef.current) return;
    const dx = Math.abs(e.clientX - longPressOriginRef.current.x);
    const dy = Math.abs(e.clientY - longPressOriginRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimer();
    }
  };

  const handleSaveDeckOptions = (
    target: DeckMenuTarget,
    options: AnkiDeckOptions,
    applyToSubdecks: boolean
  ) => {
    const ids = applyToSubdecks
      ? target.leafDeckIds
      : target.deck
      ? [target.deck.id]
      : target.leafDeckIds;
    setDeckOptionsMap((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = options;
      return next;
    });
    setDecks((prev) =>
      prev.map((d) => (ids.includes(d.id) ? { ...d, deckOptions: options } : d))
    );
    for (const id of ids) {
      const apkgDeck = importedDecks.find((d) => d.id === id);
      if (apkgDeck && apkgDeck.storageLocation !== 'server') {
        void updateLocalApkgDeck(id, { deckOptions: options }).catch(() => {});
      }
    }
    onNotify?.(
      ids.length > 1
        ? `Deck options saved to ${ids.length} decks.`
        : `Deck options saved for "${target.label}".`
    );
  };

  const handleBatchChangeNoteType = (
    target: DeckMenuTarget,
    newType: FlashcardType,
    onlyFromType: 'all' | FlashcardType
  ) => {
    const affected = target.cards.filter(
      (c) => onlyFromType === 'all' || getEffectiveCardType(c) === onlyFromType
    );
    if (affected.length === 0) return;
    affected.forEach((c) => {
      commitCardUpdate({ ...c, cardType: newType });
    });
    onNotify?.(
      `Changed ${affected.length} ${affected.length === 1 ? 'card' : 'cards'} to ${CARD_TYPE_META[newType].label}.`
    );
  };

  const handleRenameDeck = async (deck: FlashcardDeck, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === deck.name) return;
    if (deck.isImportedApkg && deck.storageLocation !== 'server') {
      try {
        await updateLocalApkgDeck(deck.id, { name: trimmed });
      } catch {
        // ignore IndexedDB update error
      }
      setImportedDecks((prev) =>
        prev.map((d) => (d.id === deck.id ? { ...d, name: trimmed } : d))
      );
      setImportedCards((prev) =>
        prev.map((c) => (c.deckId === deck.id ? { ...c, deckName: trimmed } : c))
      );
      onNotify?.(`Renamed deck to "${trimmed}".`);
      return;
    }
    setDecks((prev) =>
      prev.map((d) => (d.id === deck.id ? { ...d, name: trimmed } : d))
    );
    const deckCards = cardsByDeck.get(deck.id) || [];
    deckCards.forEach((c) => {
      if (c.deckName !== trimmed) {
        commitCardUpdate({ ...c, deckName: trimmed });
      }
    });
    onNotify?.(`Renamed deck to "${trimmed}".`);
  };

  const handleExportDeck = (target: DeckMenuTarget, format: 'anki-tsv' | 'json') => {
    const safeFile = target.label.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 50) || 'deck';
    let blob: Blob;
    let fileName: string;
    if (format === 'json') {
      const payload = {
        deck: target.fullPath,
        exportedAt: new Date().toISOString(),
        cards: target.cards.map((c) => ({
          front: c.front,
          back: c.back,
          extra: c.extra || '',
          topic: c.topic,
          cardType: getEffectiveCardType(c),
          tags: c.tags || [],
        })),
      };
      blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      fileName = `${safeFile}.json`;
    } else {
      const esc = (s: string) =>
        String(s || '')
          .replace(/\r?\n/g, '<br>')
          .replace(/\t/g, ' ');
      const header = '#separator:tab\n#html:true\n#tags column:4\n';
      const lines = target.cards.map((c) =>
        [
          esc(c.front),
          esc(c.back),
          esc(c.extra || ''),
          (c.tags || []).map((t) => t.replace(/\s+/g, '_')).join(' '),
        ].join('\t')
      );
      blob = new Blob([header + lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      fileName = `${safeFile}-anki.txt`;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onNotify?.(`Exported "${target.label}" (${target.cards.length} cards).`);
  };

  const handleResetDeckProgress = (target: DeckMenuTarget) => {
    target.cards.forEach((c) => {
      commitCardUpdate({
        ...c,
        cardState: 'new',
        learningStep: 0,
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: undefined,
        lastReviewed: undefined,
      });
    });
    onNotify?.(`Reset progress for "${target.label}".`);
  };

  const handleDeleteDeckTarget = async (target: DeckMenuTarget) => {
    if (!target.deck) return;
    await handleDeleteDeck(target.deck);
  };

  const handleResetCardProgress = (card: Flashcard) => {
    commitCardUpdate({
      ...card,
      cardState: 'new',
      learningStep: 0,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: undefined,
      lastReviewed: undefined,
    });
    onNotify?.('Card reset to New.');
  };

  const handleRestoreStarters = () => {
    setDecks((prev) => {
      const existingIds = new Set(prev.map((d) => d.id));
      const missing = MOCK_FLASHCARD_DECKS.filter((d) => !existingIds.has(d.id));
      const refreshed = prev.map((d) => {
        const starter = MOCK_FLASHCARD_DECKS.find((s) => s.id === d.id);
        return starter ? { ...d, coverImage: starter.coverImage || d.coverImage } : d;
      });
      return [...missing, ...refreshed];
    });
    onRestoreStarterCards(buildMockFlashcards());
    onNotify?.('All starter decks restored.');
  };

  const totalDueNow = globalCounts.newCount + globalCounts.learningCount + globalCounts.dueCount;
  const deckHeaderName =
    studyingDeckId === '__all__'
      ? 'All Decks'
      : studyingGroupNode
      ? studyingGroupNode.fullPath.replace(/::/g, ' › ')
      : studyingDeck?.name
      ? studyingDeck.name.replace(/::/g, ' › ')
      : 'Flashcards';

  return (
    <>
      {/* =================================================================
          MODE A: FULL-VIEWPORT ANKI STUDY SCREEN
         ================================================================= */}
      {studyingDeckId && typeof document !== 'undefined' && createPortal(
        <div
          data-flashcards-study="true"
          onTouchStart={(e) => {
            const t = e.target as HTMLElement | null;
            if (t?.closest('button, a, input, select, textarea, [role="button"], header')) {
              delete (e.currentTarget as HTMLElement).dataset.edgeStartX;
              delete (e.currentTarget as HTMLElement).dataset.edgeStartY;
              return;
            }
            if (e.touches.length === 1 && e.touches[0].clientX <= 28) {
              (e.currentTarget as HTMLElement).dataset.edgeStartX = String(e.touches[0].clientX);
              (e.currentTarget as HTMLElement).dataset.edgeStartY = String(e.touches[0].clientY);
            } else {
              delete (e.currentTarget as HTMLElement).dataset.edgeStartX;
              delete (e.currentTarget as HTMLElement).dataset.edgeStartY;
            }
          }}
          onTouchEnd={(e) => {
            const el = e.currentTarget as HTMLElement;
            const sx = Number(el.dataset.edgeStartX);
            const sy = Number(el.dataset.edgeStartY);
            delete el.dataset.edgeStartX;
            delete el.dataset.edgeStartY;
            if (!Number.isFinite(sx) || !Number.isFinite(sy) || !e.changedTouches[0]) return;
            const dx = e.changedTouches[0].clientX - sx;
            const dy = e.changedTouches[0].clientY - sy;
            if (dx >= 76 && Math.abs(dy) < dx * 0.55) {
              exitStudyMode();
            }
          }}
          data-study-custom-theme={studyPalette ? 'true' : 'false'}
          style={studyRootStyle}
          className="study-screen-root fixed inset-0 z-[100] w-screen h-[100dvh] flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-arial-greek antialiased select-text"
        >
          {/* Optional Blue-Light Warm Eye Comfort Overlay */}
          {studyAppearance.warmth > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-[105] transition-opacity duration-200"
              style={{
                backgroundColor: `rgba(255, 165, 50, ${(studyAppearance.warmth * 0.0055).toFixed(3)})`,
              }}
            />
          )}

          {/* Clean, Zero-Collision Anki-Style Responsive Study Header */}
          <header className="study-header relative z-30 bg-[#324991] dark:bg-[#223266] text-white border-b border-[#273a75] dark:border-[#2e4282] px-1.5 sm:px-4 pt-[calc(env(safe-area-inset-top)+6px)] pb-1.5 min-h-[58px] flex items-center justify-between gap-1.5 sm:gap-3 shrink-0 select-none shadow-none">
            {/* Left Slot: Back Button + Deck Name with Queue Counters Directly Below (Anki-style) */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  exitStudyMode();
                }}
                aria-label="Back to decks"
                title="Back to decks (Esc)"
                className="relative z-20 inline-flex items-center gap-1.5 h-9 min-w-[34px] sm:min-w-[40px] px-1.5 sm:px-2.5 rounded-sm hover:bg-white/15 active:bg-white/25 text-white text-sm font-semibold transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-[19px] h-[19px] sm:w-5 sm:h-5 shrink-0" />
                <span className="hidden sm:inline">Decks</span>
              </button>
              <span aria-hidden="true" className="h-6 w-px bg-white/22 shrink-0" />
              <div className="min-w-0 flex-1 flex flex-col justify-center">
                <span
                  title={deckHeaderName}
                  className="text-[13.5px] sm:text-[15px] font-semibold tracking-tight leading-[1.2] truncate text-white"
                >
                  {deckHeaderName}
                </span>
                {(!studyAppearance.focusMode || studyAppearance.showTimer) && (
                  <div className="flex items-center gap-2 sm:gap-3 mt-[3px] min-w-0 font-mono-tabular text-[11.5px] sm:text-[12.5px] font-bold leading-none pointer-events-none">
                    {!studyAppearance.focusMode && (
                      <div className="inline-flex items-center gap-2.5 sm:gap-3 shrink-0">
                        <span
                          title="New"
                          className={`inline-flex items-center gap-1 pb-[1px] text-sky-200 ${
                            activeCard?.cardState === 'new'
                              ? 'border-b-[1.5px] border-sky-300 text-sky-100'
                              : 'opacity-80'
                          }`}
                        >
                          <span className="hidden lg:inline text-[10px] font-semibold uppercase tracking-wide opacity-80">New</span>
                          {studyCounts.newCount}
                        </span>
                        <span
                          title="Learning"
                          className={`inline-flex items-center gap-1 pb-[1px] text-orange-200 ${
                            activeCard?.cardState === 'learning' || activeCard?.cardState === 'relearning'
                              ? 'border-b-[1.5px] border-orange-300 text-orange-100'
                              : 'opacity-80'
                          }`}
                        >
                          <span className="hidden lg:inline text-[10px] font-semibold uppercase tracking-wide opacity-80">Learn</span>
                          {studyCounts.learningCount}
                        </span>
                        <span
                          title="Due"
                          className={`inline-flex items-center gap-1 pb-[1px] text-emerald-200 ${
                            activeCard?.cardState === 'review'
                              ? 'border-b-[1.5px] border-emerald-300 text-emerald-100'
                              : 'opacity-80'
                          }`}
                        >
                          <span className="hidden lg:inline text-[10px] font-semibold uppercase tracking-wide opacity-80">Due</span>
                          {studyCounts.dueCount}
                        </span>
                      </div>
                    )}
                    {studyAppearance.showTimer && (
                      <span
                        title="Session timer"
                        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-sm bg-black/20 text-[10.5px] sm:text-[11px] font-semibold opacity-95 shrink-0"
                      >
                        <Clock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                        <span>{formattedSessionTimer}</span>
                      </span>
                    )}
                    {activeCard?.topic && !studyAppearance.focusMode && (
                      <span
                        title={activeCard.topic}
                        className="hidden xl:inline text-[11px] font-normal opacity-70 truncate min-w-0"
                      >
                        · {activeCard.topic}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Slot: Anki-style Action Bar (Undo, Edit, Aa, More on Mobile; Full Controls on Desktop) */}
            <div className="flex items-center justify-end gap-0.5 sm:gap-1 shrink-0">
              {/* Desktop inline A− / % / A+ stepper */}
              <div
                className="hidden md:inline-flex items-center rounded-sm bg-white/12 border border-white/15 mr-1 shrink-0"
                role="group"
                aria-label="Text size"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    cycleFontSize(-1);
                  }}
                  disabled={cardFontSize === 'sm'}
                  title="Decrease text size (-)"
                  aria-label="Decrease text size"
                  className="min-w-[34px] h-[34px] px-2 text-[12.5px] font-bold hover:bg-white/18 active:bg-white/25 disabled:opacity-35 disabled:cursor-not-allowed rounded-l-sm transition-colors cursor-pointer"
                >
                  A−
                </button>
                <span className="px-1.5 text-[11.5px] font-semibold font-mono-tabular text-white/90 min-w-[40px] text-center select-none">
                  {FONT_SIZE_META[cardFontSize].pct}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    cycleFontSize(1);
                  }}
                  disabled={cardFontSize === 'xl'}
                  title="Increase text size (+)"
                  aria-label="Increase text size"
                  className="min-w-[34px] h-[34px] px-2 text-[14px] font-bold hover:bg-white/18 active:bg-white/25 disabled:opacity-35 disabled:cursor-not-allowed rounded-r-sm transition-colors cursor-pointer"
                >
                  A+
                </button>
              </div>

              {/* Desktop actions */}
              <div className="hidden md:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className="w-9 h-9 flex items-center justify-center rounded-sm hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Undo2 className="w-[18px] h-[18px]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!activeCard) return;
                    triggerEditBtnFlash();
                    openEditCardModal(activeCard);
                  }}
                  disabled={!activeCard}
                  title="Edit card & formatting"
                  aria-label="Edit card"
                  className={`h-9 px-2.5 inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold disabled:opacity-35 disabled:cursor-not-allowed transition-colors duration-300 ease-out cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60 ${
                    editBtnFlash ? 'bg-white/24' : 'bg-transparent hover:bg-white/15 active:bg-white/25'
                  }`}
                >
                  <Pencil className="w-[15px] h-[15px]" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFontPopover(false);
                    setShowStudyMenu(false);
                    setShowCardInfo((v) => !v);
                  }}
                  disabled={!activeCard}
                  title="Card info"
                  aria-label="Card info"
                  className={`w-9 h-9 flex items-center justify-center rounded-sm hover:bg-white/15 disabled:opacity-35 transition-colors cursor-pointer ${
                    showCardInfo ? 'bg-white/22' : ''
                  }`}
                >
                  <Info className="w-[18px] h-[18px]" />
                </button>
                <button
                  type="button"
                  onClick={() => openNewCardModal(studyingDeckId)}
                  title="Add card"
                  aria-label="Add card"
                  className="w-9 h-9 flex items-center justify-center rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <Plus className="w-[18px] h-[18px]" />
                </button>
                {onToggleTheme && (
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    title={isDark ? 'Light Mode' : 'Dark Mode'}
                    aria-label="Toggle theme"
                    className="w-9 h-9 flex items-center justify-center rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {isDark ? <Sun className="w-[18px] h-[18px] text-amber-300" /> : <Moon className="w-[18px] h-[18px]" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowFontPopover(false);
                    setShowCardInfo(false);
                    setShowStudyMenu((v) => !v);
                  }}
                  aria-label="Study menu — themes, fonts & tools"
                  title="Themes, fonts & study options"
                  className={`w-9 h-9 flex items-center justify-center rounded-sm transition-colors cursor-pointer ${
                    showStudyMenu ? 'bg-white/24' : 'hover:bg-white/15 active:bg-white/25'
                  }`}
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile / compact controls: Anki-style Undo + Edit + Aa + Vertical-Dots Menu */}
              <div className="flex md:hidden items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleUndo();
                  }}
                  disabled={undoStack.length === 0}
                  aria-label="Undo"
                  title="Undo"
                  className="w-[36px] h-[36px] flex items-center justify-center rounded-sm hover:bg-white/15 active:bg-white/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Undo2 className="w-[17px] h-[17px]" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowStudyMenu(false);
                    setShowFontPopover(false);
                    setShowCardInfo(false);
                    if (!activeCard) return;
                    triggerEditBtnFlash();
                    openEditCardModal(activeCard);
                  }}
                  disabled={!activeCard}
                  aria-label="Edit card"
                  title="Edit card"
                  className={`w-[34px] h-[36px] flex items-center justify-center rounded-sm disabled:opacity-35 transition-colors duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60 ${
                    editBtnFlash ? 'bg-white/24' : 'bg-transparent hover:bg-white/15 active:bg-white/25'
                  }`}
                >
                  <Pencil className="w-[16px] h-[16px]" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowStudyMenu(false);
                    setShowCardInfo(false);
                    setShowFontPopover((v) => !v);
                  }}
                  aria-label="Adjust text size"
                  title="Text size"
                  className={`w-[34px] h-[36px] flex items-center justify-center rounded-sm text-[13.5px] font-bold tracking-tight transition-colors cursor-pointer ${
                    showFontPopover ? 'bg-white/24' : 'hover:bg-white/15 active:bg-white/25'
                  }`}
                >
                  Aa
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowFontPopover(false);
                    setShowCardInfo(false);
                    setShowStudyMenu((v) => !v);
                  }}
                  aria-label="Study menu — themes, fonts & tools"
                  title="Themes, fonts & study options"
                  className={`w-[34px] h-[36px] flex items-center justify-center rounded-sm transition-colors cursor-pointer ${
                    showStudyMenu ? 'bg-white/24' : 'hover:bg-white/15 active:bg-white/25'
                  }`}
                >
                  <MoreVertical className="w-[19px] h-[19px]" />
                </button>
              </div>
            </div>

            {/* Hairline Progress Bar */}
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] bg-white/15 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{
                  width: `${
                    totalSessionReviews + studyCounts.newCount + studyCounts.learningCount + studyCounts.dueCount > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (totalSessionReviews /
                              (totalSessionReviews +
                                studyCounts.newCount +
                                studyCounts.learningCount +
                                studyCounts.dueCount)) *
                              100
                          )
                        )
                      : 100
                  }%`,
                }}
              />
            </div>
          </header>

          {/* Compact Text Size Toolbar (mobile Aa popover) */}
          {showFontPopover && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="md:hidden bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-2.5 shrink-0 shadow-xs z-20"
            >
              <div className="flex items-center justify-between gap-2 max-w-md mx-auto">
                <button
                  type="button"
                  onClick={() => cycleFontSize(-1)}
                  disabled={cardFontSize === 'sm'}
                  aria-label="Decrease text size"
                  className="min-w-[44px] h-[38px] rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                >
                  A−
                </button>
                <div className="flex-1 grid grid-cols-4 gap-1 p-0.5 rounded-sm bg-slate-200/70 dark:bg-slate-800">
                  {FONT_SIZE_STEPS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setCardFontSize(sz)}
                      className={`h-[34px] rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
                        cardFontSize === sz
                          ? 'bg-[#324991] text-white shadow-xs'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                      }`}
                    >
                      {FONT_SIZE_META[sz].pct}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => cycleFontSize(1)}
                  disabled={cardFontSize === 'xl'}
                  aria-label="Increase text size"
                  className="min-w-[44px] h-[38px] rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-bold disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                >
                  A+
                </button>
              </div>
            </div>
          )}

          {/* Slide-over Study Hamburger Menu Drawer (Themes, Fonts, Reading & Accessibility Tools) */}
          <StudySettingsDrawer
            isOpen={showStudyMenu}
            onClose={() => setShowStudyMenu(false)}
            settings={studyAppearance}
            onChangeSettings={setStudyAppearance}
            cardFontSize={cardFontSize}
            onChangeFontSize={setCardFontSize}
            deckName={deckHeaderName}
            canUndo={undoStack.length > 0}
            hasActiveCard={Boolean(activeCard)}
            isSpeaking={isSpeaking}
            onUndo={handleUndo}
            onEditCard={() => {
              if (activeCard) openEditCardModal(activeCard);
            }}
            onToggleCardInfo={() => setShowCardInfo((v) => !v)}
            onAddCard={() => openNewCardModal(studyingDeckId)}
            onReadAloud={handleReadActiveCard}
            onStopSpeaking={handleStopSpeaking}
            isDark={isDark}
            onToggleTheme={onToggleTheme}
          />

          {/* Optional Card Scheduling Info Drawer (no distracting card type shown) */}
          {showCardInfo && activeCard && (
            <div className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 py-3 text-[13px] shrink-0">
              <div className="w-full max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono-tabular">
                  <span>
                    <span className="text-slate-500 dark:text-slate-400">Interval:</span>{' '}
                    <strong>{activeCard.intervalDays ? formatDaysLabel(activeCard.intervalDays) : '—'}</strong>
                  </span>
                  <span>
                    <span className="text-slate-500 dark:text-slate-400">Ease:</span>{' '}
                    <strong>{Math.round((activeCard.easeFactor || 2.5) * 100)}%</strong>
                  </span>
                  <span>
                    <span className="text-slate-500 dark:text-slate-400">Reps:</span>{' '}
                    <strong>{activeCard.repetitions || 0}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleResetCardProgress(activeCard)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFlashcard(activeCard.id);
                      setShowCardInfo(false);
                      setActiveCardId(null);
                      onNotify?.('Card deleted.');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Full-Viewport Reading Canvas — maximized to cover full screen for readability */}
          <main
            onClick={() => {
              if (showFontPopover) setShowFontPopover(false);
              if (showStudyMenu) setShowStudyMenu(false);
            }}
            className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 lg:px-10 py-3 sm:py-5 flex flex-col"
          >
            {!activeCard ? (
              <div className="my-auto max-w-md w-full mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm p-7 text-center space-y-5 shadow-xs">
                <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="text-[22px] font-bold text-slate-900 dark:text-slate-100">
                    All caught up
                  </h2>
                  <p className="text-[15px] text-slate-600 dark:text-slate-400 mt-1">
                    {deckHeaderName} is complete for now.
                  </p>
                </div>

                {totalSessionReviews > 0 && (
                  <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 flex items-center justify-center gap-10">
                    <div>
                      <div className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                        {totalSessionReviews}
                      </div>
                      <div className="text-[13px] text-slate-500 dark:text-slate-400">Completed</div>
                    </div>
                    <div>
                      <div className="text-2xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                        {sessionAccuracy}%
                      </div>
                      <div className="text-[13px] text-slate-500 dark:text-slate-400">Accuracy</div>
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  {studyingCards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startStudyingDeck(studyingDeckId, true)}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer"
                    >
                      Study All ({studyingCards.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => exitStudyMode()}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold cursor-pointer"
                  >
                    Back to Decks
                  </button>
                </div>
              </div>
            ) : (
              <div className={`w-full ${studyWidthClass} mx-auto flex-1 flex flex-col relative`}>
                {reviewFeedback && studyAppearance.showReviewFeedback && (() => {
                  const tone =
                    reviewFeedback.rating === 'again'
                      ? 'bg-rose-500/80 border-rose-600/35 text-white'
                      : reviewFeedback.rating === 'hard'
                      ? 'bg-amber-500/80 border-amber-600/35 text-white'
                      : reviewFeedback.rating === 'easy'
                      ? 'bg-sky-500/80 border-sky-600/35 text-white'
                      : 'bg-emerald-500/80 border-emerald-600/35 text-white';
                  return (
                    <div
                      key={reviewFeedback.id}
                      role="status"
                      aria-live="polite"
                      aria-label="Review saved"
                      className={`review-feedback-badge pointer-events-none absolute top-3 right-3 sm:top-4 sm:right-4 z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-xl border backdrop-blur-[2px] flex items-center justify-center shadow-none select-none ${tone}`}
                    >
                      <span
                        aria-hidden="true"
                        className="review-feedback-ring absolute inset-0 rounded-xl border-2 border-white/50"
                      />
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        className="w-6 h-6 sm:w-7 sm:h-7"
                        aria-hidden="true"
                      >
                        <path
                          d="M5 12.5l4.5 4.5L19 7.5"
                          stroke="currentColor"
                          strokeWidth="2.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="review-feedback-check-path"
                        />
                      </svg>
                    </div>
                  );
                })()}
                <div
                  onClick={(e) => {
                    if (!studyAppearance.tapToFlip || showAnswer) return;
                    const target = e.target as HTMLElement | null;
                    if (!target) return;
                    if (target.closest('button, a, input, textarea, select, img, audio, video, [role="button"]')) return;
                    if (window.getSelection()?.toString()) return;
                    setShowAnswer(true);
                  }}
                  className={`study-card-surface relative flex-1 w-full rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] px-4 sm:px-8 lg:px-12 py-4 sm:py-6 flex flex-col shadow-none ${
                    studyAppearance.textAlign === 'center' ? 'text-center' : ''
                  } ${studyAppearance.tapToFlip && !showAnswer ? 'cursor-pointer' : ''}`}
                >
                  {/* Converted Question Card View (borderless inside maximized reading container) */}
                  {activeCard.sourceQuestion ? (
                    <div className="flex-1 py-2 sm:py-4 font-question-card">
                      {(() => {
                        const sq = activeCard.sourceQuestion;
                        const liveQ = allQuestions?.find(
                          (q) => q.id === (sq.questionId || activeCard.questionId)
                        );
                        let hydrated = sq;
                        if (liveQ) {
                          const needsIncorrect =
                            (!sq.incorrectExplanations || sq.incorrectExplanations.length === 0) &&
                            liveQ.incorrectExplanations &&
                            Object.keys(liveQ.incorrectExplanations).length > 0;
                          if (
                            !sq.explanation ||
                            !sq.educationalObjective ||
                            !sq.comparisonTable ||
                            needsIncorrect
                          ) {
                            const derivedIncorrect = needsIncorrect
                              ? liveQ.options
                                  .filter(
                                    (opt) =>
                                      opt.id !== liveQ.correctOptionId &&
                                      Boolean(liveQ.incorrectExplanations?.[opt.id]?.trim())
                                  )
                                  .map((opt, idx) => {
                                    const matchedStored = sq.options.find(
                                      (so) => !so.isCorrect && so.text === opt.text
                                    );
                                    const letter =
                                      matchedStored?.label || String.fromCharCode(65 + idx);
                                    return {
                                      label: letter,
                                      text: opt.text,
                                      explanation: liveQ.incorrectExplanations[opt.id].trim(),
                                    };
                                  })
                              : sq.incorrectExplanations;
                            hydrated = {
                              ...sq,
                              explanation: sq.explanation || liveQ.explanation || undefined,
                              educationalObjective:
                                sq.educationalObjective || liveQ.educationalObjective || undefined,
                              comparisonTable: sq.comparisonTable || liveQ.comparisonTable,
                              incorrectExplanations:
                                derivedIncorrect && derivedIncorrect.length > 0
                                  ? derivedIncorrect
                                  : undefined,
                            };
                          }
                        }
                        return (
                          <QuestionFlashcardView
                            sourceQuestion={hydrated}
                            showAnswer={showAnswer}
                            extraNote={activeCard.extra}
                            selectedOptionLabel={questionPickedOption}
                            onSelectOption={setQuestionPickedOption}
                            onZoomImage={(url) => setLightboxImage(url)}
                            fontSize={cardFontSize}
                          />
                        );
                      })()}
                    </div>
                  ) : (
                  <>
                  {/* Card Front Content — ALWAYS top-anchored identically so flipping never squeezes or jumps it */}
                  <div className="flex flex-col justify-start pt-4 pb-6 sm:pt-7 sm:pb-8 shrink-0">
                    {/* Visual Image / Image Occlusion Stage */}
                    {activeCard.imageUrl && (
                      <div className="mb-6 flex justify-center">
                        <div className="relative inline-block max-w-full rounded-sm overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950 shadow-sm">
                          <ResolvedFlashcardImage
                            src={activeCard.imageUrl}
                            alt={activeCard.topic}
                            onClick={(resolvedUrl) => setLightboxImage(resolvedUrl)}
                            className="block max-h-[38vh] sm:max-h-[44vh] w-auto object-contain cursor-zoom-in"
                          />
                          {/* Occlusion Masks */}
                          {activeCardType === 'image-occlusion' &&
                            (activeCard.occlusionRegions || []).map((reg) => (
                              <div
                                key={reg.id}
                                style={{
                                  left: `${reg.x}%`,
                                  top: `${reg.y}%`,
                                  width: `${reg.w}%`,
                                  height: `${reg.h}%`,
                                }}
                                className={`absolute rounded-sm transition-all duration-300 flex items-center justify-center pointer-events-none ${
                                  showAnswer
                                    ? 'border-2 border-emerald-400 bg-emerald-400/15 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]'
                                    : 'bg-[#324991]/95 dark:bg-amber-500/95 border-2 border-white/90 shadow-md'
                                }`}
                              >
                                {!showAnswer ? (
                                  <span className="text-white dark:text-slate-950 font-bold text-lg select-none">
                                    ?
                                  </span>
                                ) : reg.label ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-slate-950/85 text-emerald-300 text-[11px] font-bold leading-tight text-center shadow-sm max-w-full truncate">
                                    {reg.label}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          <button
                            type="button"
                            onClick={() => setLightboxImage(activeCard.imageUrl!)}
                            aria-label="Zoom image"
                            className="absolute bottom-2 right-2 p-1.5 rounded-sm bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                          >
                            <ZoomIn className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Audio Player (Auscultation / Uploaded Audio) */}
                    {(activeCard.audioUrl || activeCard.audioPreset) && (
                      <div className="mb-6 max-w-lg w-full mx-auto">
                        <AudioFlashcardPlayer
                          key={activeCard.id}
                          audioUrl={activeCard.audioUrl}
                          audioPreset={activeCard.audioPreset}
                          label={activeCard.audioLabel}
                        />
                      </div>
                    )}

                    {/* Prompt Text */}
                    <div className="w-full">
                      <RichFlashcardContent
                        text={activeCard.front}
                        revealCloze={showAnswer}
                        align="center"
                        size="front"
                        fontScale={cardFontSize}
                      />
                    </div>

                    {/* Type-in-the-Answer Input */}
                    {activeCardType === 'type-answer' && !showAnswer && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setShowAnswer(true);
                        }}
                        className="mt-7 max-w-md w-full mx-auto"
                      >
                        <input
                          ref={typedInputRef}
                          type="text"
                          value={typedAnswer}
                          onChange={(e) => setTypedAnswer(e.target.value)}
                          placeholder="Type your answer..."
                          className="w-full h-12 px-4 rounded-sm border-2 border-slate-300 dark:border-slate-700 focus:border-[#324991] dark:focus:border-blue-400 bg-white dark:bg-slate-900 text-[16px] text-center text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden transition-colors"
                        />
                      </form>
                    )}

                    {activeCardType === 'basic-reversed' && !showAnswer && (
                      <div className="mt-4 text-center text-[13px] text-slate-500 dark:text-slate-400">
                        Recall both directions
                      </div>
                    )}
                  </div>

                  {/* Card Back Content */}
                  {showAnswer && (
                    <div className="border-t-2 border-[#324991]/20 dark:border-blue-400/20 pt-6 pb-4 flex flex-col gap-5 w-full">
                      {/* Type-in-the-Answer Feedback Diff */}
                      {activeCardType === 'type-answer' && (
                        <div
                          className={`rounded-sm border p-3.5 text-[15px] space-y-1.5 ${
                            compareTypedAnswer(typedAnswer, activeCard.back)
                              ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/35 dark:border-emerald-800'
                              : 'bg-rose-50 border-rose-200 dark:bg-rose-950/35 dark:border-rose-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider">
                            <span
                              className={
                                compareTypedAnswer(typedAnswer, activeCard.back)
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-rose-700 dark:text-rose-300'
                              }
                            >
                              {typedAnswer.trim()
                                ? compareTypedAnswer(typedAnswer, activeCard.back)
                                  ? 'Match'
                                  : 'Check Answer'
                                : 'No answer entered'}
                            </span>
                          </div>
                          {typedAnswer.trim() && (
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="text-slate-500 dark:text-slate-400 mr-1.5">You typed:</span>
                              <strong
                                className={
                                  compareTypedAnswer(typedAnswer, activeCard.back)
                                    ? 'text-emerald-800 dark:text-emerald-200'
                                    : 'text-rose-700 dark:text-rose-300 line-through'
                                }
                              >
                                {typedAnswer}
                              </strong>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Back Answer Text + Structured Table/Flowchart */}
                      {activeCardType !== 'cloze' && (
                        <RichFlashcardContent
                          text={activeCard.back}
                          revealCloze={true}
                          size="back"
                          fontScale={cardFontSize}
                          tableData={activeCard.tableData}
                          flowchart={activeCard.flowchart}
                        />
                      )}

                      {/* For cloze cards that still carry structured table/flowchart */}
                      {activeCardType === 'cloze' &&
                        (activeCard.tableData || (activeCard.flowchart && activeCard.flowchart.length > 0)) && (
                          <RichFlashcardContent
                            text=""
                            revealCloze={true}
                            size="back"
                            fontScale={cardFontSize}
                            tableData={activeCard.tableData}
                            flowchart={activeCard.flowchart}
                          />
                        )}

                      {/* Extra / Clinical Pearl */}
                      {activeCard.extra && (
                        <div className="rounded-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3.5">
                          <RichFlashcardContent
                            text={activeCard.extra}
                            revealCloze={true}
                            size="compact"
                            fontScale={cardFontSize}
                          />
                        </div>
                      )}

                      {/* Fallback for cloze cards without extra/table/flowchart */}
                      {activeCardType === 'cloze' &&
                        !activeCard.extra &&
                        !activeCard.tableData &&
                        !(activeCard.flowchart && activeCard.flowchart.length > 0) &&
                        activeCard.back && (
                          <div className="text-center">
                            <RichFlashcardContent
                              text={activeCard.back}
                              revealCloze={true}
                              align="center"
                              size="compact"
                              fontScale={cardFontSize}
                            />
                          </div>
                        )}
                    </div>
                  )}
                  </>
                  )}
                </div>

                {/* Desktop Keyboard Hint */}
                {studyAppearance.showKeyboardHints && !studyAppearance.focusMode && (
                  <div className="study-hint-bar hidden sm:flex items-center justify-center gap-4 pt-3 text-xs text-slate-500 dark:text-slate-400 select-none">
                    {!showAnswer ? (
                      <span>
                        Press{' '}
                        <kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold">
                          {activeCardType === 'type-answer' ? 'Enter' : 'Space'}
                        </kbd>{' '}
                        to show answer
                      </span>
                    ) : (
                      <>
                        <span><kbd className="px-1 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold">1</kbd> Again</span>
                        <span><kbd className="px-1 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold">2</kbd> Hard</span>
                        <span><kbd className="px-1 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold">3</kbd> Good</span>
                        <span><kbd className="px-1 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold">4</kbd> Easy</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </main>

          {/* Fixed Bottom Action Footer */}
          {activeCard && (
            <footer className="study-footer bg-white dark:bg-[#131822] border-t border-[#E2E5EB] dark:border-[#232B38] px-3 sm:px-6 lg:px-10 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 shadow-none">
              <div className={`w-full ${studyWidthClass} mx-auto`}>
                {!showAnswer ? (
                  <button
                    type="button"
                    onClick={() => setShowAnswer(true)}
                    className="study-show-answer-btn w-full min-h-[54px] rounded-lg bg-[#324991] hover:bg-[#273a75] dark:bg-[#223266] dark:hover:bg-[#2b3f7d] active:scale-[0.995] text-white text-base font-bold tracking-[0.01em] transition-colors shadow-none cursor-pointer"
                  >
                    Show Answer
                  </button>
                ) : (
                  <div className="grid grid-cols-4 gap-2 sm:gap-3">
                    {schedulingPreviews.map((preview) => {
                      const style = RATING_STYLES[preview.rating];
                      return (
                        <button
                          key={preview.rating}
                          type="button"
                          onClick={() => handleRate(preview.rating)}
                          aria-label={`${preview.label} (${preview.intervalLabel})`}
                          className={`min-h-[58px] px-2 py-2 rounded-sm border flex flex-col items-center justify-center leading-tight transition-all active:scale-[0.98] shadow-xs cursor-pointer ${style.button}`}
                        >
                          <span className={`text-xs font-semibold font-mono-tabular ${style.intervalText}`}>
                            {preview.intervalLabel}
                          </span>
                          <span className="text-sm font-bold mt-0.5">
                            {preview.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </footer>
          )}

          {/* Fullscreen Image Lightbox */}
          {lightboxImage && (
            <div
              onClick={() => setLightboxImage(null)}
              className="fixed inset-0 z-[130] bg-black/92 flex items-center justify-center p-4 cursor-zoom-out"
            >
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close zoom"
                className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <ResolvedFlashcardImage
                src={lightboxImage}
                alt="Enlarged flashcard"
                onClick={(_url, e) => e.stopPropagation()}
                className="max-w-full max-h-[90vh] object-contain rounded-sm shadow-2xl cursor-default"
              />
            </div>
          )}
        </div>,
        document.body
      )}

      {/* =================================================================
          MODE B: CLEAN, CLUTTER-FREE DECK BROWSER
         ================================================================= */}
      <div className="w-full max-w-none space-y-4 font-arial-greek antialiased pb-24">
        {/* Compact Summary Strip: dots + numbers on mobile (zero truncation), dots + full labels on sm+ */}
        <div className="grid grid-cols-4 divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm">
          <div
            title={`New: ${globalCounts.newCount.toLocaleString()}`}
            aria-label={`New: ${globalCounts.newCount.toLocaleString()}`}
            className="px-2.5 sm:px-5 py-2.5 flex items-center justify-center sm:justify-between gap-2 min-w-0"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-sky-500 dark:bg-sky-400 shrink-0"
              />
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                New
              </span>
            </span>
            <span className="text-base sm:text-xl font-bold font-mono-tabular text-sky-600 dark:text-sky-400 leading-none">
              {globalCounts.newCount.toLocaleString()}
            </span>
          </div>
          <div
            title={`Learning: ${globalCounts.learningCount.toLocaleString()}`}
            aria-label={`Learning: ${globalCounts.learningCount.toLocaleString()}`}
            className="px-2.5 sm:px-5 py-2.5 flex items-center justify-center sm:justify-between gap-2 min-w-0"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-orange-500 dark:bg-orange-400 shrink-0"
              />
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Learn
              </span>
            </span>
            <span className="text-base sm:text-xl font-bold font-mono-tabular text-orange-600 dark:text-orange-400 leading-none">
              {globalCounts.learningCount.toLocaleString()}
            </span>
          </div>
          <div
            title={`Due: ${globalCounts.dueCount.toLocaleString()}`}
            aria-label={`Due: ${globalCounts.dueCount.toLocaleString()}`}
            className="px-2.5 sm:px-5 py-2.5 flex items-center justify-center sm:justify-between gap-2 min-w-0"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0"
              />
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Due
              </span>
            </span>
            <span className="text-base sm:text-xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400 leading-none">
              {globalCounts.dueCount.toLocaleString()}
            </span>
          </div>
          <div
            title={`Mastered: ${globalCounts.masteredCount.toLocaleString()} of ${globalCounts.totalCount.toLocaleString()}`}
            aria-label={`Mastered: ${globalCounts.masteredCount.toLocaleString()} of ${globalCounts.totalCount.toLocaleString()}`}
            className="px-2.5 sm:px-5 py-2.5 flex items-center justify-center sm:justify-between gap-2 min-w-0"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-slate-600 dark:bg-slate-300 shrink-0"
              />
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Mastered
              </span>
            </span>
            <span className="text-base sm:text-xl font-bold font-mono-tabular text-slate-800 dark:text-slate-100 leading-none">
              {globalCounts.masteredCount.toLocaleString()}
              <span className="hidden sm:inline text-xs font-normal text-slate-400 ml-1">
                /{globalCounts.totalCount.toLocaleString()}
              </span>
            </span>
          </div>
        </div>

        {/* Single-Row Fixed 2-Column Toggle + Compact Icon Actions (Import & New Deck) */}
        <div className="flex items-center justify-between gap-2">
          {/* Fixed 2-column segmented toggle — never scrolls horizontally */}
          <div
            role="tablist"
            aria-label="Flashcards views"
            className="grid grid-cols-2 flex-1 sm:flex-none sm:w-[280px] h-10 p-1 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0"
          >
            {(
              [
                { id: 'decks', label: 'Decks', count: allDecks.length },
                { id: 'from-qbanks', label: 'From Qbanks', count: null },
              ] as const
            ).map((tab) => {
              const active =
                tab.id === 'decks'
                  ? subTab === 'decks' || subTab === 'browse'
                  : subTab === 'from-qbanks';
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (tab.id === 'decks') {
                      setSubTab('decks');
                      setBrowseDeckFilter('all');
                    } else {
                      setSubTab('from-qbanks');
                    }
                  }}
                  className={`h-full px-2.5 rounded-sm text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 min-w-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#324991] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.count !== null && (
                    <span
                      className={`text-[11px] font-mono-tabular shrink-0 ${
                        active ? 'text-white/80' : 'text-slate-400'
                      }`}
                    >
                      {tab.count.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right controls: Study (desktop) + compact icon-only Import / New Deck */}
          <div className="flex items-center gap-2 shrink-0">
            {totalDueNow > 0 && subTab === 'decks' && (
              <button
                type="button"
                onClick={() => startStudyingDeck('__all__')}
                className="hidden sm:inline-flex h-10 px-4 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-[13px] font-semibold items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Study ({totalDueNow.toLocaleString()})</span>
              </button>
            )}
            <div className="inline-flex items-center h-10 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden divide-x divide-slate-200 dark:divide-slate-700 shadow-2xs">
              <button
                type="button"
                onClick={() => setShowApkgModal(true)}
                title="Import .apkg deck"
                aria-label="Import .apkg deck"
                className="w-10 h-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#324991] dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <FileArchive className="w-[17px] h-[17px]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewDeckName('');
                  setShowDeckModal(true);
                }}
                title="New deck"
                aria-label="New deck"
                className="w-10 h-full hover:bg-slate-100 dark:hover:bg-slate-800 text-[#324991] dark:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <FolderPlus className="w-[17px] h-[17px]" />
              </button>
            </div>
          </div>
        </div>

        {/* INLINE FROM QBANKS TAB */}
        {subTab === 'from-qbanks' && (
          <div className="w-full">
            {allQuestions.length > 0 || localQBanks.length > 0 ? (
              <QBankToFlashcardsModal
                variant="inline"
                isOpen={true}
                activeQuestions={allQuestions}
                activeQBankName={activeQBankName}
                activeQBankSlug={activeQBankSlug}
                localQBanks={localQBanks}
                storageScope={storageScope}
                existingDecks={allDecks}
                existingFlashcards={normalizedCards}
                onImportBatch={handleImportQBankBatch}
                onClose={() => setSubTab('decks')}
                onNotify={onNotify}
              />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm p-10 text-center space-y-2.5">
                <Database className="w-7 h-7 mx-auto text-slate-400" />
                <div className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
                  No QBanks loaded yet
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Open or import a QBank to convert questions, tables, and high-yield points directly into flashcard decks.
                </p>
              </div>
            )}
          </div>
        )}

        {/* BROWSE DECK BACK HEADER */}
        {subTab === 'browse' && (
          <div className="flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={() => {
                setSubTab('decks');
                setBrowseDeckFilter('all');
              }}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#324991] dark:text-blue-400 hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Decks</span>
            </button>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {browsableCards.length.toLocaleString()} cards
            </span>
          </div>
        )}

        {/* Clean Minimal Search & Browse Filters (+ compact mobile Study CTA) */}
        {(subTab === 'decks' || subTab === 'browse') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput);
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setAppliedSearch(e.target.value);
                  }}
                  placeholder={subTab === 'browse' ? 'Filter cards...' : 'Filter decks...'}
                  className="w-full h-10 pl-9 pr-9 text-sm rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:border-[#324991]"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {totalDueNow > 0 && subTab === 'decks' && (
                <button
                  type="button"
                  onClick={() => startStudyingDeck('__all__')}
                  aria-label={`Study ${totalDueNow.toLocaleString()} due cards`}
                  className="sm:hidden h-10 px-3.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span className="font-mono-tabular">{totalDueNow.toLocaleString()}</span>
                </button>
              )}
            </div>

            {subTab === 'browse' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={browseDeckFilter}
                  onChange={(e) => setBrowseDeckFilter(e.target.value)}
                  className="h-10 px-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[13px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Decks</option>
                  {allDecks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name.replace(/::/g, ' › ')}
                    </option>
                  ))}
                </select>
                <select
                  value={browseKindFilter}
                  onChange={(e) => setBrowseKindFilter(e.target.value as 'all' | 'questions' | 'standard')}
                  className="h-10 px-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[13px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Cards</option>
                  <option value="questions">Saved Questions</option>
                  <option value="standard">Standard Cards</option>
                </select>
                <select
                  value={browseTypeFilter}
                  onChange={(e) => setBrowseTypeFilter(e.target.value as 'all' | FlashcardType)}
                  className="h-10 px-3 rounded-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[13px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Types</option>
                  {CARD_TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {CARD_TYPE_META[t].shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form>
        )}

        {/* HIERARCHICAL ANKI-STYLE DECK & SUBDECK TILES */}
        {subTab === 'decks' && (
          <div className="space-y-2.5">
            {/* Compact Desktop Column Header */}
            <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_64px_64px_64px_96px] items-center gap-3 px-5 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Deck</span>
              <span className="inline-flex items-center justify-center gap-1.5 text-sky-700 dark:text-sky-400">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-sky-500 dark:bg-sky-400" />
                <span>New</span>
              </span>
              <span className="inline-flex items-center justify-center gap-1.5 text-orange-700 dark:text-orange-400">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-orange-500 dark:bg-orange-400" />
                <span>Learn</span>
              </span>
              <span className="inline-flex items-center justify-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                <span>Due</span>
              </span>
              <span className="text-right">Action</span>
            </div>

            {deckTreeRoots.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm p-10 text-center text-[14px] text-slate-500 dark:text-slate-400 space-y-3">
                <Layers className="w-6 h-6 mx-auto text-slate-400" />
                <div>No decks match your filter.</div>
                <button
                  type="button"
                  onClick={handleRestoreStarters}
                  className="h-9 px-4 rounded-sm bg-[#324991] text-white text-[13px] font-semibold cursor-pointer"
                >
                  Load Starter Decks
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {(() => {
                  const hasSearchQuery = Boolean((appliedSearch || searchInput).trim());

                  const renderDeckNode = (node: DeckTreeNode): React.ReactNode => {
                    const hasChildren = node.children.length > 0;
                    const isExpanded = hasSearchQuery || !collapsedDeckKeys.has(node.key);
                    const counts = getDeckCounts(node.cards, clockTick);
                    const pendingCount = counts.newCount + counts.learningCount + counts.dueCount;

                    const targetDeckId = hasChildren
                      ? `__group__:${node.key}`
                      : node.deck?.id || `__group__:${node.key}`;

                    const isSubdeck = node.depth > 0;
                    const canDelete = Boolean(
                      node.deck &&
                        !node.deck.isPrebuilt &&
                        (!node.deck.isImportedApkg ||
                          node.deck.storageLocation !== 'server' ||
                          isOwner)
                    );
                    const canRename = Boolean(
                      node.deck &&
                        (!node.deck.isImportedApkg ||
                          node.deck.storageLocation !== 'server')
                    );
                    const menuTarget: DeckMenuTarget = {
                      key: node.key,
                      label: node.label,
                      fullPath: node.fullPath,
                      deck: node.deck,
                      leafDeckIds: node.leafDeckIds,
                      cards: node.cards,
                      hasChildren,
                      canDelete,
                      canRename,
                    };
                    const isPressing = pressingDeckKey === node.key;

                    const tileSurface = isSubdeck
                      ? 'bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] border-[#DCE0E8] dark:border-[#232B38] shadow-none'
                      : 'bg-white dark:bg-[#131822] border-[#DDE2EB] hover:border-[#BFC9D9] dark:border-[#232B38] dark:hover:border-[#334155] shadow-none';

                    return (
                      <div key={node.key} className="space-y-1.5">
                        <div
                          onPointerDown={(e) => startDeckLongPress(menuTarget, e)}
                          onPointerMove={moveDeckLongPress}
                          onPointerUp={clearLongPressTimer}
                          onPointerCancel={clearLongPressTimer}
                          onPointerLeave={clearLongPressTimer}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            clearLongPressTimer();
                            setDeckMenuTarget(menuTarget);
                          }}
                          onClickCapture={(e) => {
                            if (longPressFiredRef.current) {
                              e.preventDefault();
                              e.stopPropagation();
                              longPressFiredRef.current = false;
                            }
                          }}
                          className={`select-none grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_64px_64px_64px_96px] items-center gap-2.5 sm:gap-3 px-4 sm:px-5 ${
                            isSubdeck ? 'py-3' : 'py-3.5'
                          } rounded-xl border transition-[transform,background-color] duration-100 ${tileSurface} ${
                            isPressing ? 'scale-[0.985] bg-[#EEF2F7] dark:bg-[#1C2433]' : ''
                          }`}
                        >
                          {/* Tree Caret + Icon + Deck Title */}
                          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            {hasChildren ? (
                              <button
                                type="button"
                                onClick={() => toggleDeckCollapse(node.key)}
                                aria-label={isExpanded ? `Collapse ${node.label}` : `Expand ${node.label}`}
                                className="w-6 h-6 flex items-center justify-center rounded-sm text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>
                            ) : isSubdeck ? (
                              <span
                                aria-hidden="true"
                                className="w-4 h-px bg-slate-300 dark:bg-slate-700 shrink-0"
                              />
                            ) : null}

                            {node.deck?.coverImage ? (
                              <button
                                type="button"
                                onClick={() => startStudyingDeck(targetDeckId, pendingCount === 0)}
                                className={`${
                                  isSubdeck ? 'w-10 h-8' : 'w-12 h-9'
                                } rounded-sm overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950 shrink-0 cursor-pointer`}
                              >
                                <img
                                  src={node.deck.coverImage}
                                  alt={node.label}
                                  className="w-full h-full object-cover pointer-events-none"
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  hasChildren
                                    ? toggleDeckCollapse(node.key)
                                    : startStudyingDeck(targetDeckId, pendingCount === 0)
                                }
                                className={`${
                                  isSubdeck ? 'w-8 h-8' : 'w-9 h-9'
                                } rounded-sm border border-slate-200 dark:border-slate-700 ${
                                  hasChildren
                                    ? 'bg-[#324991]/8 dark:bg-blue-400/12 text-[#324991] dark:text-blue-300'
                                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                } flex items-center justify-center shrink-0 cursor-pointer`}
                              >
                                {hasChildren ? (
                                  isExpanded ? (
                                    <FolderOpen className="w-4 h-4" />
                                  ) : (
                                    <Folder className="w-4 h-4" />
                                  )
                                ) : (
                                  <Layers className="w-4 h-4" />
                                )}
                              </button>
                            )}

                            <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2 sm:justify-start">
                              <button
                                type="button"
                                onClick={() => startStudyingDeck(targetDeckId, pendingCount === 0)}
                                className={`${
                                  isSubdeck ? 'text-[14.5px]' : 'text-[15.5px]'
                                } font-semibold tracking-[-0.01em] text-slate-900 dark:text-slate-50 hover:text-[#324991] dark:hover:text-blue-400 text-left cursor-pointer break-words min-w-0`}
                              >
                                {node.label}
                              </button>
                              <span className="text-[11.5px] font-mono-tabular text-slate-400 shrink-0">
                                {counts.totalCount.toLocaleString()} cards
                              </span>
                            </div>
                          </div>

                          {/* Mobile Single-Line Footer: Counts (left) + Study (right) — long press deck for options */}
                          <div className="flex sm:hidden items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                            <div className="flex items-center gap-3.5 text-xs font-mono-tabular font-bold">
                              <span
                                title={`New: ${counts.newCount}`}
                                aria-label={`New: ${counts.newCount}`}
                                className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400"
                              >
                                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-sky-500 dark:bg-sky-400" />
                                {counts.newCount}
                              </span>
                              <span
                                title={`Learning: ${counts.learningCount}`}
                                aria-label={`Learning: ${counts.learningCount}`}
                                className="inline-flex items-center gap-1.5 text-orange-600 dark:text-orange-400"
                              >
                                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-orange-500 dark:bg-orange-400" />
                                {counts.learningCount}
                              </span>
                              <span
                                title={`Due: ${counts.dueCount}`}
                                aria-label={`Due: ${counts.dueCount}`}
                                className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
                              >
                                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                                {counts.dueCount}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => startStudyingDeck(targetDeckId, pendingCount === 0)}
                              disabled={counts.totalCount === 0}
                              className={`h-8 px-4 rounded-sm text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                pendingCount > 0
                                  ? 'bg-[#324991] hover:bg-[#273a75] text-white'
                                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              Study
                            </button>
                          </div>

                          {/* Desktop Inline Numeric Counts */}
                          <div className="hidden sm:block text-center text-[14.5px] font-bold font-mono-tabular text-sky-600 dark:text-sky-400">
                            {counts.newCount}
                          </div>
                          <div className="hidden sm:block text-center text-[14.5px] font-bold font-mono-tabular text-orange-600 dark:text-orange-400">
                            {counts.learningCount}
                          </div>
                          <div className="hidden sm:block text-center text-[14.5px] font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                            {counts.dueCount}
                          </div>

                          {/* Desktop Study Button (delete & settings live in long-press / right-click menu) */}
                          <div className="hidden sm:flex items-center justify-end">
                            <button
                              type="button"
                              onClick={() => startStudyingDeck(targetDeckId, pendingCount === 0)}
                              disabled={counts.totalCount === 0}
                              className={`shrink-0 h-8 w-[84px] rounded-sm text-[13px] font-semibold text-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                pendingCount > 0
                                  ? 'bg-[#324991] hover:bg-[#273a75] text-white'
                                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              Study
                            </button>
                          </div>
                        </div>

                        {/* Nested Subdeck Tiles with Anki-style left connector rail */}
                        {hasChildren && isExpanded && (
                          <div className="ml-3.5 sm:ml-7 pl-3 sm:pl-4 border-l-2 border-[#324991]/18 dark:border-blue-500/22 space-y-1.5">
                            {node.children.map((child) => renderDeckNode(child))}
                          </div>
                        )}
                      </div>
                    );
                  };

                  return deckTreeRoots.map((root) => renderDeckNode(root));
                })()}
              </div>
            )}
          </div>
        )}

        {/* BROWSE CARDS TAB */}
        {subTab === 'browse' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-sm overflow-hidden">
            {browsableCards.length === 0 ? (
              <div className="p-10 text-center text-[14.5px] text-slate-500 dark:text-slate-400">
                No cards match your search.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {browsableCards.slice(0, browseLimit).map((card) => {
                  const type = getEffectiveCardType(card);
                  const meta = CARD_TYPE_META[type];
                  return (
                    <div
                      key={card.id}
                      className="px-5 sm:px-6 py-4 flex items-start gap-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {card.imageUrl && (
                        <ResolvedFlashcardImage
                          src={card.imageUrl}
                          alt={card.topic}
                          className="w-16 h-12 rounded-sm object-cover border border-slate-200 dark:border-slate-700 bg-slate-950 shrink-0 mt-0.5"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-sm border font-semibold ${
                              card.sourceQuestion
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900'
                                : meta.badgeClass
                            }`}
                          >
                            {card.sourceQuestion ? 'Question' : meta.shortLabel}
                          </span>
                          {(card.audioUrl || card.audioPreset) && (
                            <span
                              title="Audio card"
                              className="inline-flex items-center p-1 rounded-sm bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-900"
                            >
                              <Volume2 className="w-3 h-3" />
                            </span>
                          )}
                          {(card.tableData || hasMarkdownTable(card.back) || hasMarkdownTable(card.extra)) && (
                            <span
                              title="Contains table"
                              className="inline-flex items-center p-1 rounded-sm bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900"
                            >
                              <Table className="w-3 h-3" />
                            </span>
                          )}
                          {((card.flowchart && card.flowchart.length > 0) || hasFlowBlock(card.back) || hasFlowBlock(card.extra)) && (
                            <span
                              title="Contains flowchart"
                              className="inline-flex items-center p-1 rounded-sm bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-900"
                            >
                              <GitBranch className="w-3 h-3" />
                            </span>
                          )}
                          <span className="font-semibold text-[#324991] dark:text-blue-300 ml-0.5">
                            {card.deckName || 'My Custom Deck'}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-400 font-medium">
                            {card.topic}
                          </span>
                        </div>
                        <div className="text-[15.5px] font-semibold leading-snug text-slate-900 dark:text-slate-50">
                          {stripRichMarkup(card.front)}
                        </div>
                        <div className="text-[14px] leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
                          {stripRichMarkup(card.back)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCardModal(card)}
                          title="Edit card"
                          className="p-2 rounded-sm border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFlashcard(card.id)}
                          title="Delete card"
                          className="p-2 rounded-sm border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {browsableCards.length > browseLimit && (
                  <div className="p-4 flex flex-col sm:flex-row items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/40 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Showing {Math.min(browseLimit, browsableCards.length).toLocaleString()} of{' '}
                      {browsableCards.length.toLocaleString()} cards
                    </span>
                    <button
                      type="button"
                      onClick={() => setBrowseLimit((prev) => prev + 100)}
                      className="px-4 py-1.5 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
                    >
                      Show 100 More
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* CREATE DECK MODAL */}
      {showDeckModal && (
        <div
          onClick={() => setShowDeckModal(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between">
              <span className="text-[15px] font-bold tracking-tight">New Deck</span>
              <button
                type="button"
                onClick={() => setShowDeckModal(false)}
                className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDeck} className="p-4 space-y-3.5 text-[14.5px]">
              <div>
                <label className="block font-semibold mb-1">Deck Name</label>
                <input
                  type="text"
                  required
                  value={newDeckName}
                  onChange={(e) => setNewDeckName(e.target.value)}
                  placeholder="e.g. Endocrine High-Yield"
                  className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <input
                  type="text"
                  value={newDeckCategory}
                  onChange={(e) => setNewDeckCategory(e.target.value)}
                  placeholder="e.g. Endocrinology"
                  className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDeckDescription}
                  onChange={(e) => setNewDeckDescription(e.target.value)}
                  placeholder="What does this deck cover?"
                  className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeckModal(false)}
                  className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
                >
                  Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE / EDIT CARD MODAL (Supports All Anki Card Types + Rich Formatting + Media) */}
      {showCardModal && (
        <div
          onClick={() => setShowCardModal(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between shrink-0 gap-3">
              <span className="text-[15px] font-bold tracking-tight">
                {editingCard ? 'Edit Card' : 'New Card'}
              </span>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-sm overflow-hidden border border-white/25 bg-black/15">
                  <button
                    type="button"
                    onClick={() => setShowCardPreview(false)}
                    className={`px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      !showCardPreview ? 'bg-white text-[#213163]' : 'text-white/90 hover:bg-white/10'
                    }`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCardPreview(true)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      showCardPreview ? 'bg-white text-[#213163]' : 'text-white/90 hover:bg-white/10'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>Preview</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCardModal(false)}
                  className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showCardPreview ? (
              <div className="p-5 overflow-y-auto space-y-5">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <span className="text-sm font-semibold text-[#324991] dark:text-blue-300">
                    {cardTopic.trim() || 'Preview Topic'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-sm border text-xs font-semibold ${CARD_TYPE_META[cardType].badgeClass}`}
                  >
                    {CARD_TYPE_META[cardType].shortLabel}
                  </span>
                </div>

                {cardImageUrl && (
                  <div className="flex justify-center">
                    <img
                      src={cardImageUrl}
                      alt="Preview"
                      className="max-h-52 w-auto object-contain rounded-sm border border-slate-300 dark:border-slate-700 bg-slate-950"
                    />
                  </div>
                )}

                {(cardAudioUrl || cardAudioPreset) && (
                  <div className="max-w-lg mx-auto">
                    <AudioFlashcardPlayer
                      audioUrl={cardAudioUrl || undefined}
                      audioPreset={!cardAudioUrl && cardAudioPreset ? cardAudioPreset : undefined}
                      label={cardAudioLabel || undefined}
                      compact
                    />
                  </div>
                )}

                {editingCard?.sourceQuestion ? (
                  <>
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Question Stem
                      </div>
                      <RichFlashcardContent
                        text={cardQStem || editingCard.sourceQuestion.stem}
                        revealCloze={true}
                        size="back"
                      />
                    </div>
                    <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Explanation
                      </div>
                      <RichFlashcardContent
                        text={cardQExplanation || 'No explanation provided.'}
                        revealCloze={true}
                        size="back"
                      />
                      {cardQObjective.trim() && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#324991] dark:text-blue-300">
                            Educational Objective
                          </div>
                          <RichFlashcardContent
                            text={cardQObjective}
                            revealCloze={true}
                            size="back"
                          />
                        </div>
                      )}
                      {cardExtra.trim() && (
                        <div className="rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5">
                          <RichFlashcardContent text={cardExtra} revealCloze={true} size="compact" />
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Front
                      </div>
                      <RichFlashcardContent
                        text={cardFront || 'Your front prompt appears here.'}
                        revealCloze={false}
                        align="center"
                        size="front"
                      />
                    </div>

                    <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Back
                      </div>
                      <RichFlashcardContent
                        text={cardBack || (cardType === 'cloze' ? '' : 'Your back answer appears here.')}
                        revealCloze={true}
                        size="back"
                        tableData={editingCard?.tableData}
                        flowchart={editingCard?.flowchart}
                      />
                      {cardExtra.trim() && (
                        <div className="rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5">
                          <RichFlashcardContent text={cardExtra} revealCloze={true} size="compact" />
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowCardPreview(false)}
                    className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer"
                  >
                    Back to Editor
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveCard} className="p-4 space-y-3.5 text-[14.5px] overflow-y-auto">
                {/* Card Type Selector */}
                <div>
                  <label className="block font-semibold mb-1.5">Card Type</label>
                  <div className="flex flex-wrap gap-1.5">
                    {CARD_TYPE_OPTIONS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setCardType(t)}
                        className={`px-3 py-1.5 rounded-sm text-xs font-semibold border transition-colors cursor-pointer ${
                          cardType === t
                            ? 'bg-[#324991] border-[#324991] text-white'
                            : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {CARD_TYPE_META[t].label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {CARD_TYPE_META[cardType].desc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Deck</label>
                    <select
                      value={cardDeckId}
                      onChange={(e) => setCardDeckId(e.target.value)}
                      className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {allDecks.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Topic</label>
                    <input
                      type="text"
                      value={cardTopic}
                      onChange={(e) => setCardTopic(e.target.value)}
                      placeholder="e.g. Tension Pneumothorax"
                      className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                {/* Compact Media Attachment Toggles */}
                <div className="flex flex-wrap items-center gap-2">
                  {cardType !== 'image-occlusion' && (
                    <button
                      type="button"
                      onClick={() => setShowOptionalImage((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm text-xs font-semibold border cursor-pointer ${
                        showOptionalImage || cardImageUrl
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                          : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>{cardImageUrl ? 'Image Attached' : 'Add Image'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAudioEditor((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm text-xs font-semibold border cursor-pointer ${
                      showAudioEditor || cardAudioUrl || cardAudioPreset
                        ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-300'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{cardAudioUrl || cardAudioPreset ? 'Audio Attached' : 'Add Audio'}</span>
                  </button>
                </div>

                {/* Image Upload / URL for Image Occlusion (or optional on any card) */}
                {(cardType === 'image-occlusion' || showOptionalImage || cardImageUrl) && (
                  <div className="space-y-2 p-3 rounded-sm border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold text-sm">Image</label>
                      <div className="flex items-center gap-2">
                        <input
                          ref={imageInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleImageFileSelect}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload</span>
                        </button>
                        {cardOcclusions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setCardOcclusions([])}
                            className="text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                          >
                            Clear masks
                          </button>
                        )}
                        {cardImageUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setCardImageUrl('');
                              setCardOcclusions([]);
                            }}
                            className="text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={cardImageUrl}
                      onChange={(e) => setCardImageUrl(e.target.value)}
                      placeholder="Paste image URL or click Upload"
                      className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                    />
                    {cardImageUrl && (
                      <div className="space-y-1">
                        <div
                          onClick={handleAddOcclusionClick}
                          className={`relative inline-block max-w-full rounded-sm overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950 ${
                            cardType === 'image-occlusion' ? 'cursor-crosshair' : ''
                          }`}
                        >
                          <img
                            src={cardImageUrl}
                            alt="Preview"
                            className="block max-h-48 w-auto object-contain"
                          />
                          {cardType === 'image-occlusion' &&
                            cardOcclusions.map((reg) => (
                              <div
                                key={reg.id}
                                style={{
                                  left: `${reg.x}%`,
                                  top: `${reg.y}%`,
                                  width: `${reg.w}%`,
                                  height: `${reg.h}%`,
                                }}
                                className="absolute bg-[#324991]/90 border-2 border-white rounded-sm flex items-center justify-center text-white text-xs font-bold"
                              >
                                ?
                              </div>
                            ))}
                        </div>
                        {cardType === 'image-occlusion' && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Tap anywhere on the image to place a hidden mask box.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Audio Attachment Panel */}
                {(showAudioEditor || cardAudioUrl || cardAudioPreset) && (
                  <div className="space-y-2.5 p-3 rounded-sm border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/25">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold text-sm flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                        <span>Audio Clip</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          ref={audioInputRef}
                          type="file"
                          accept="audio/*"
                          onChange={handleAudioFileSelect}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => audioInputRef.current?.click()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Audio</span>
                        </button>
                        {(cardAudioUrl || cardAudioPreset) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCardAudioUrl('');
                              setCardAudioPreset('');
                              setCardAudioLabel('');
                            }}
                            className="text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={cardAudioPreset}
                        onChange={(e) => {
                          const val = e.target.value as FlashcardAudioPreset | '';
                          setCardAudioPreset(val);
                          if (val) {
                            setCardAudioUrl('');
                            setCardAudioLabel(AUDIO_PRESET_LABELS[val].label);
                          }
                        }}
                        className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                      >
                        <option value="">Built-in auscultation sample…</option>
                        {AUDIO_PRESET_KEYS.map((key) => (
                          <option key={key} value={key}>
                            {AUDIO_PRESET_LABELS[key].label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={cardAudioLabel}
                        onChange={(e) => setCardAudioLabel(e.target.value)}
                        placeholder="Clip label (optional)"
                        className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                      />
                    </div>

                    <input
                      type="text"
                      value={cardAudioUrl}
                      onChange={(e) => {
                        setCardAudioUrl(e.target.value);
                        if (e.target.value.trim()) setCardAudioPreset('');
                      }}
                      placeholder="Or paste an audio URL (.mp3, .wav, .m4a)"
                      className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                    />

                    {(cardAudioUrl || cardAudioPreset) && (
                      <AudioFlashcardPlayer
                        audioUrl={cardAudioUrl || undefined}
                        audioPreset={!cardAudioUrl && cardAudioPreset ? cardAudioPreset : undefined}
                        label={cardAudioLabel || undefined}
                        compact
                      />
                    )}
                  </div>
                )}

                {editingCard?.sourceQuestion ? (
                  <>
                    <div className="px-3 py-2 rounded-sm bg-[#324991]/6 dark:bg-blue-400/10 border border-[#324991]/20 dark:border-blue-400/25 text-xs text-slate-700 dark:text-slate-300">
                      Editing a converted question card. Options, correct answer, and incorrect choice rationales are preserved automatically.
                    </div>

                    {/* Question Stem + Full Formatting Toolbar */}
                    <div>
                      <label className="block font-semibold mb-1">Question Stem</label>
                      {renderFormatToolbar('qStem')}
                      <textarea
                        ref={qStemTextareaRef}
                        required
                        rows={4}
                        value={cardQStem}
                        onChange={(e) => setCardQStem(e.target.value)}
                        placeholder="Edit or format the question vignette..."
                        className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                      />
                    </div>

                    {/* Complete Explanation + Full Formatting Toolbar */}
                    <div>
                      <label className="block font-semibold mb-1">Explanation</label>
                      {renderFormatToolbar('qExplanation')}
                      <textarea
                        ref={qExplanationTextareaRef}
                        rows={5}
                        value={cardQExplanation}
                        onChange={(e) => setCardQExplanation(e.target.value)}
                        placeholder="Format explanation with bold, italic, underline, highlight, lists, tables, or flowcharts..."
                        className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                      />
                    </div>

                    {/* Educational Objective + Full Formatting Toolbar */}
                    <div>
                      <label className="block font-semibold mb-1">Educational Objective</label>
                      {renderFormatToolbar('qObjective')}
                      <textarea
                        ref={qObjectiveTextareaRef}
                        rows={2}
                        value={cardQObjective}
                        onChange={(e) => setCardQObjective(e.target.value)}
                        placeholder="Key takeaway summarized at the bottom of the answer..."
                        className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    {/* Front Field + Formatting Toolbar */}
                    <div>
                      <label className="block font-semibold mb-1">
                        {cardType === 'cloze' ? 'Text (with Cloze deletions)' : 'Front'}
                      </label>
                      {renderFormatToolbar('front')}
                      <textarea
                        ref={frontTextareaRef}
                        required
                        rows={3}
                        value={cardFront}
                        onChange={(e) => setCardFront(e.target.value)}
                        placeholder={
                          cardType === 'cloze'
                            ? 'Example: {{c1::Aspirin}} irreversibly inhibits {{c2::COX-1 and COX-2}}.'
                            : 'Enter the question or prompt...'
                        }
                        className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                      />
                    </div>

                    {/* Back Field + Formatting Toolbar */}
                    <div>
                      <label className="block font-semibold mb-1">
                        {cardType === 'type-answer'
                          ? 'Exact Expected Answer'
                          : cardType === 'cloze'
                          ? 'Summary Back (optional)'
                          : 'Back'}
                      </label>
                      {renderFormatToolbar('back')}
                      <textarea
                        ref={backTextareaRef}
                        required={cardType !== 'cloze'}
                        rows={cardType === 'type-answer' ? 2 : 5}
                        value={cardBack}
                        onChange={(e) => setCardBack(e.target.value)}
                        placeholder={
                          cardType === 'type-answer'
                            ? 'e.g. BCR-ABL'
                            : 'Use the toolbar above for bold, italic, underline, strikethrough, highlight, code, heading, quote, lists, tables, or flowcharts...'
                        }
                        className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                      />
                    </div>
                  </>
                )}

                {/* Extra Explanation Field + Formatting Toolbar */}
                <div>
                  <label className="block font-semibold mb-1">Extra Note (optional)</label>
                  {renderFormatToolbar('extra')}
                  <textarea
                    ref={extraTextareaRef}
                    rows={2}
                    value={cardExtra}
                    onChange={(e) => setCardExtra(e.target.value)}
                    placeholder="Mechanism, pearl, table, or flowchart shown after revealing answer..."
                    className="w-full p-2.5 rounded-b-sm rounded-t-none border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-y font-normal"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Tags (optional)</label>
                  <input
                    type="text"
                    value={cardTags}
                    onChange={(e) => setCardTags(e.target.value)}
                    placeholder="Cardiology, ECG"
                    className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCardModal(false)}
                    className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
                  >
                    {editingCard ? 'Save' : 'Add Card'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* QBANK / TOPIC TO FLASHCARDS CONVERTER & HIGH-YIELD SHREDDER */}
      <QBankToFlashcardsModal
        isOpen={showQBankShredModal}
        activeQuestions={allQuestions}
        activeQBankName={activeQBankName}
        activeQBankSlug={activeQBankSlug}
        localQBanks={localQBanks}
        storageScope={storageScope}
        existingDecks={allDecks}
        existingFlashcards={normalizedCards}
        onImportBatch={handleImportQBankBatch}
        onClose={() => setShowQBankShredModal(false)}
        onNotify={onNotify}
      />

      {/* ANKI .APKG IMPORTER MODAL (Available to all users for local device imports) */}
      {showApkgModal && (
        <div
          onClick={() => setShowApkgModal(false)}
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-sm border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 font-bold text-[15px]">
                <FileArchive className="w-4 h-4" />
                <span>Import Anki Package (.apkg)</span>
              </div>
              <div className="flex items-center gap-2">
                {isOwner && onOpenOwnerTools && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowApkgModal(false);
                      onOpenOwnerTools();
                    }}
                    className="px-2.5 py-1 rounded-sm bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer"
                  >
                    Owner Tools
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowApkgModal(false)}
                  aria-label="Close importer"
                  className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto">
              <OwnerApkgImporter
                authUser={authUser}
                onOpenFlashcards={() => {
                  setShowApkgModal(false);
                  void loadImportedApkgDecks();
                }}
                onNotify={onNotify}
                isDark={isDark}
              />
            </div>
          </div>
        </div>
      )}

      {/* ANKI-STYLE DECK LONG-PRESS CONTEXT MENU & SUB-MODALS */}
      <DeckContextMenu
        target={deckMenuTarget}
        onClose={() => setDeckMenuTarget(null)}
        onAddNewCard={(t) => {
          const targetId = t.deck?.id || t.leafDeckIds[0];
          openNewCardModal(targetId);
        }}
        onOpenOptions={(t) => setOptionsTarget(t)}
        onChangeNoteType={(t) => setNoteTypeTarget(t)}
        onCustomStudy={(t) => {
          const id = t.hasChildren ? `__group__:${t.key}` : t.deck?.id || `__group__:${t.key}`;
          startStudyingDeck(id, true);
        }}
        onBrowseCards={(t) => {
          setBrowseDeckFilter(t.deck?.id || t.leafDeckIds[0] || 'all');
          setSubTab('browse');
        }}
        onCreateSubdeck={(t) => {
          setNewDeckName(`${t.fullPath}::`);
          setNewDeckDescription('');
          setNewDeckCategory(t.deck?.category || 'Custom');
          setShowDeckModal(true);
        }}
        onRenameDeck={(t) => setRenameTarget(t)}
        onExportDeck={(t, fmt) => handleExportDeck(t, fmt)}
        onShowStats={(t) => setStatsTarget(t)}
        onResetProgress={(t) => handleResetDeckProgress(t)}
        onDeleteDeck={(t) => void handleDeleteDeckTarget(t)}
      />

      <DeckOptionsModal
        target={optionsTarget}
        initialOptions={
          optionsTarget
            ? getEffectiveDeckOptions(optionsTarget.deck?.id || optionsTarget.leafDeckIds[0] || null)
            : DEFAULT_DECK_OPTIONS
        }
        onSave={handleSaveDeckOptions}
        onClose={() => setOptionsTarget(null)}
      />

      <ChangeNoteTypeModal
        target={noteTypeTarget}
        onApply={handleBatchChangeNoteType}
        onClose={() => setNoteTypeTarget(null)}
      />

      <DeckStatsModal
        target={statsTarget}
        onClose={() => setStatsTarget(null)}
      />

      <DeckRenameModal
        target={renameTarget}
        onRename={(deck, newName) => void handleRenameDeck(deck, newName)}
        onClose={() => setRenameTarget(null)}
      />

      <StudySettingsDrawer
        isOpen={showStudyMenu}
        onClose={() => setShowStudyMenu(false)}
        settings={studyAppearance}
        onChangeSettings={setStudyAppearance}
        cardFontSize={cardFontSize}
        onChangeFontSize={setCardFontSize}
        deckName="Flashcards"
        canUndo={false}
        hasActiveCard={false}
        isSpeaking={false}
        onUndo={() => {}}
        onEditCard={() => {}}
        onToggleCardInfo={() => {}}
        onAddCard={() => openNewCardModal()}
        onReadAloud={() => {}}
        onStopSpeaking={() => {}}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />
    </>
  );
};
