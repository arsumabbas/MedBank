/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Home,
  ListOrdered,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  BarChart2,
  TrendingUp,
  Clock,
  Calendar,
  PauseCircle,
  StopCircle,
  Check,
  CheckCircle2,
  X,
  Flag,
  Bookmark,
  Keyboard,
  Maximize,
  Edit3,
  FlaskConical,
  Clipboard,
  Calculator as CalcIcon,
  Settings as SettingsIcon,
  BookOpen,
  BookMarked,
  Zap,
  MessageSquare,
  Sparkles,
  AlertTriangle,
  Copy,
  ZoomIn,
  Image as ImageIcon,
  ExternalLink,
  Type,
} from 'lucide-react';
import {
  AuthUser,
  Flashcard,
  FlashcardSourceQuestion,
  FlashcardType,
  StudyPreferences,
  TestSession,
} from '../types';
import {
  formatPeerPercentage,
  getCorrectPeerPercentage,
  hasValidPeerStatistics,
} from '../lib/peerStats';
import {
  findOptionById,
  formatOptionLabel,
  getDisplayOptions,
  getQuestionMediaByPlacement,
} from '../lib/questionHelpers';
import {
  APP_FONT_OPTIONS,
  type AppFontId,
  applyAppFont,
  getStoredAppFont,
  preloadAppFontPreviews,
} from '../lib/appFont';
import { type AppColorThemeId } from '../lib/appTheme';
import { LabValuesModal } from './LabValuesModal';
import { CalculatorModal } from './CalculatorModal';
import { QuestionNotesModal } from './QuestionNotesModal';
import { FeedbackModal } from './FeedbackModal';
import { ShortcutsModal } from './ShortcutsModal';
import { SettingsModal } from './SettingsModal';
import { QuestionMediaGallery } from './QuestionMediaGallery';
import { ConvertQuestionModal, type ConvertCardStyle } from './ConvertQuestionModal';

import { CoursologySidebar } from './CoursologySidebar';

interface ExamSimulatorProps {
  session: TestSession;
  onUpdateSession: (updated: TestSession | ((prev: TestSession) => TestSession)) => void;
  syncQuestionToLocalSqlite?: (updatedSession: TestSession, questionId?: string) => Promise<void> | void;
  onFinishTest: () => void;
  onSuspendTest: () => void;
  onAddNotebookEntry?: (entry: { title: string; content: string; subject: string; system: string }) => void;
  onAddFlashcard?: (card: {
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
    tableData?: { headers: string[]; rows: string[][] };
  }) => void;
  flashcards?: Flashcard[];
  onExitToDashboard?: () => void;
  onOpenLibrary?: () => void;
  onNavigateToView?: (view: string) => void;
  onOpenSearch?: () => void;
  onResetQBank?: () => void;
  authUser?: AuthUser | null;
  onOpenAuth?: () => void;
  onLogout?: () => void;
  fontSize?: 'normal' | 'large' | 'xl';
  onChangeFontSize?: (size: 'normal' | 'large' | 'xl') => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
  colorTheme?: AppColorThemeId;
  onChangeColorTheme?: (theme: AppColorThemeId) => void;
  studyPreferences?: StudyPreferences;
  onChangeStudyPreferences?: (next: StudyPreferences) => void;
}

/** Clean geometric stacked-flashcards icon (crisp outline when unsaved, solid card face when saved) */
const FlashcardIcon: React.FC<{ filled?: boolean; className?: string }> = ({
  filled = false,
  className = 'w-5 h-5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M8 4.5h10a2 2 0 0 1 2 2V15" />
    <rect
      x="4"
      y="8"
      width="12.5"
      height="11.5"
      rx="2"
      fill={filled ? 'currentColor' : 'none'}
    />
    {!filled && <line x1="7.5" y1="12" x2="13" y2="12" />}
    {!filled && <line x1="7.5" y1="15.5" x2="11" y2="15.5" />}
  </svg>
);

interface UseQuestionTimeTrackerOptions {
  session: TestSession;
  currentQuestionId?: string;
  currentQuestionIndex: number;
  isSubmitted: boolean;
  isFinished: boolean;
  onUpdateSession: (updated: TestSession | ((prev: TestSession) => TestSession)) => void;
  syncQuestionToLocalSqlite?: (updatedSession: TestSession, questionId?: string) => Promise<void> | void;
}

/**
 * Tracks 'time spent' per question and automatically triggers syncQuestionToLocalSqlite
 * when the user navigates to another question (including moving to the next question),
 * ensuring per-question time and total session duration are persisted locally.
 */
export function useQuestionTimeTracker({
  session,
  currentQuestionId,
  currentQuestionIndex,
  isSubmitted,
  isFinished,
  onUpdateSession,
  syncQuestionToLocalSqlite,
}: UseQuestionTimeTrackerOptions) {
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>(() => ({
    ...(session.questionTimes || {}),
  }));

  const questionTimesRef = useRef(questionTimes);
  questionTimesRef.current = questionTimes;

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const onUpdateSessionRef = useRef(onUpdateSession);
  onUpdateSessionRef.current = onUpdateSession;

  const syncFnRef = useRef(syncQuestionToLocalSqlite);
  syncFnRef.current = syncQuestionToLocalSqlite;

  const lastSessionIdRef = useRef(session.id);
  const lastTickAtRef = useRef<number>(Date.now());
  const remainderMsRef = useRef<number>(0);

  useEffect(() => {
    if (session.id !== lastSessionIdRef.current) {
      lastSessionIdRef.current = session.id;
      const initial = {
        ...(session.questionTimes || {}),
      };
      questionTimesRef.current = initial;
      setQuestionTimes(initial);
      lastTickAtRef.current = Date.now();
      remainderMsRef.current = 0;
    } else if (session.questionTimes) {
      // Merge incoming question times without ever regressing an active counter
      let changed = false;
      const merged = { ...questionTimesRef.current };
      for (const [qId, val] of Object.entries(session.questionTimes)) {
        if (typeof val === 'number' && val > (merged[qId] ?? 0)) {
          merged[qId] = val;
          changed = true;
        }
      }
      if (changed) {
        questionTimesRef.current = merged;
        setQuestionTimes(merged);
      }
    }
  }, [session.id, session.questionTimes]);

  // Accurate wall-clock ticker (pauses when tab is hidden, preserves fractional seconds on navigation)
  useEffect(() => {
    if (isFinished || !currentQuestionId) return;

    const isTimedBlock = sessionRef.current.mode === 'timed';
    const shouldCountQuestion = !isSubmitted;
    const shouldCountBlock = isTimedBlock;

    if (!shouldCountQuestion && !shouldCountBlock) return;

    lastTickAtRef.current = Date.now();

    const handleVisibilityChange = () => {
      // Reset anchor when returning from background so idle/sleep time isn't dumped onto one question
      lastTickAtRef.current = Date.now();
      remainderMsRef.current = 0;
    };

    const flushElapsed = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        lastTickAtRef.current = Date.now();
        return;
      }
      const now = Date.now();
      const rawDelta = Math.max(0, now - lastTickAtRef.current);
      // Guard against sudden huge clock jumps / device sleep
      const clampedDelta = Math.min(rawDelta, 5000);
      lastTickAtRef.current = now;
      remainderMsRef.current += clampedDelta;

      const wholeSeconds = Math.floor(remainderMsRef.current / 1000);
      if (wholeSeconds <= 0) return;
      remainderMsRef.current -= wholeSeconds * 1000;

      if (shouldCountQuestion) {
        const nextQTime = (questionTimesRef.current[currentQuestionId] ?? 0) + wholeSeconds;
        const nextTimes = {
          ...questionTimesRef.current,
          [currentQuestionId]: nextQTime,
        };
        questionTimesRef.current = nextTimes;
        setQuestionTimes(nextTimes);

        onUpdateSessionRef.current((prev) => ({
          ...prev,
          timeRemaining: Math.max(0, (prev.timeRemaining ?? 0) - wholeSeconds),
          totalTimeSpent: (prev.totalTimeSpent ?? 0) + wholeSeconds,
          questionTimes: {
            ...(prev.questionTimes || {}),
            [currentQuestionId]: nextQTime,
          },
        }));
      } else if (shouldCountBlock) {
        onUpdateSessionRef.current((prev) => ({
          ...prev,
          timeRemaining: Math.max(0, (prev.timeRemaining ?? 0) - wholeSeconds),
          totalTimeSpent: (prev.totalTimeSpent ?? 0) + wholeSeconds,
        }));
      }
    };

    const timer = window.setInterval(flushElapsed, 500);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      flushElapsed();
      window.clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [currentQuestionId, isSubmitted, isFinished]);

  // Automatically sync departing question's progress & session duration when moving to next/another question
  const prevQuestionRef = useRef<{ index: number; id?: string }>({
    index: currentQuestionIndex,
    id: currentQuestionId,
  });

  useEffect(() => {
    const prev = prevQuestionRef.current;
    if (
      prev.id &&
      (prev.index !== currentQuestionIndex || prev.id !== currentQuestionId)
    ) {
      const latestSession: TestSession = {
        ...sessionRef.current,
        questionTimes: questionTimesRef.current,
      };
      void syncFnRef.current?.(latestSession, prev.id);
    }
    prevQuestionRef.current = {
      index: currentQuestionIndex,
      id: currentQuestionId,
    };
  }, [currentQuestionIndex, currentQuestionId]);

  // Persist current question & total session duration if simulator closes/unmounts
  useEffect(() => {
    return () => {
      const activeId = prevQuestionRef.current.id;
      if (activeId) {
        const latestSession: TestSession = {
          ...sessionRef.current,
          questionTimes: questionTimesRef.current,
        };
        void syncFnRef.current?.(latestSession, activeId);
      }
    };
  }, []);

  return {
    questionTimes,
    currentQTime: currentQuestionId ? (questionTimes[currentQuestionId] ?? 0) : 0,
  };
}

export const ExamSimulator: React.FC<ExamSimulatorProps> = ({
  session,
  onUpdateSession,
  syncQuestionToLocalSqlite,
  onFinishTest,
  onSuspendTest,
  onAddNotebookEntry,
  onAddFlashcard,
  flashcards = [],
  onExitToDashboard,
  onOpenLibrary,
  onNavigateToView,
  onOpenSearch,
  onResetQBank,
  authUser,
  onOpenAuth,
  onLogout,
  fontSize: controlledFontSize,
  onChangeFontSize: onControlledFontSizeChange,
  isDark: controlledIsDark,
  onToggleTheme: onControlledToggleTheme,
  colorTheme,
  onChangeColorTheme,
  studyPreferences,
  onChangeStudyPreferences,
}) => {
  // Navigation & Dropdown states from Screenshots!
  const [showTopRightMenu, setShowTopRightMenu] = useState(false); // Right vertical menu (consolidated tools)
  const [showLeftDrawer, setShowLeftDrawer] = useState(false); // Screenshot 4: Left question list drawer
  const [leftDrawerMode, setLeftDrawerMode] = useState<'questions' | 'coursology'>('questions');
  const [suggestedHighlights, setSuggestedHighlights] = useState(false); // Screenshot 1 & 2: Suggested highlights checkbox

  // Modals
  const [showLabValues, setShowLabValues] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showEndBlockConfirm, setShowEndBlockConfirm] = useState(false);
  const [showConvertFlashcard, setShowConvertFlashcard] = useState(false);
  const [convertInitialStyle, setConvertInitialStyle] = useState<ConvertCardStyle>('question');
  const [convertInitialHighlight, setConvertInitialHighlight] = useState('');
  const [flashcardSavedPulseId, setFlashcardSavedPulseId] = useState<string | null>(null);
  const flashcardPulseTimerRef = useRef<number | null>(null);
  const [zoomedImage, setZoomedImage] = useState<{ url: string; caption?: string } | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (flashcardPulseTimerRef.current !== null) {
        window.clearTimeout(flashcardPulseTimerRef.current);
      }
    };
  }, []);

  // Highlighting mode & Text selection floating palette (Screenshot 2)
  const [markerActive, setMarkerActive] = useState(false);
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [selectionPosition, setSelectionPosition] = useState<{ top: number; left: number } | null>(null);
  const selectionPaletteRef = useRef<HTMLDivElement | null>(null);

  // Settings
  const [localFontSize, setLocalFontSize] = useState<'normal' | 'large' | 'xl'>(
    controlledFontSize || 'normal'
  );
  const fontSize = controlledFontSize ?? localFontSize;
  const setFontSize = (sz: 'normal' | 'large' | 'xl') => {
    setLocalFontSize(sz);
    onControlledFontSizeChange?.(sz);
  };
  const handleDecreaseFontSize = () => {
    if (fontSize === 'xl') setFontSize('large');
    else if (fontSize === 'large') setFontSize('normal');
  };
  const handleIncreaseFontSize = () => {
    if (fontSize === 'normal') setFontSize('large');
    else if (fontSize === 'large') setFontSize('xl');
  };
  const [localIsDark, setLocalIsDark] = useState<boolean>(() => {
    return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  });
  const isDark = controlledIsDark ?? localIsDark;
  const [appFont, setAppFont] = useState<AppFontId>(() => getStoredAppFont());
  useEffect(() => {
    if (showTopRightMenu) {
      preloadAppFontPreviews();
    }
  }, [showTopRightMenu]);
  const handleSelectAppFont = (fontId: AppFontId) => {
    setAppFont(fontId);
    applyAppFont(fontId);
    const label = APP_FONT_OPTIONS.find((f) => f.id === fontId)?.label || fontId;
    showToast(`App font set to ${label}`);
  };

  const currentQIndex = session.currentQuestionIndex;
  const currentQuestion = session.questions[currentQIndex];
  const totalQuestions = session.questions.length;

  const currentAnswer = session.answers[currentQuestion?.id];
  const isSubmitted = !!session.submittedAnswers[currentQuestion?.id];
  const isMarked = !!session.marked[currentQuestion?.id];
  const isFlagged = !!session.flagged?.[currentQuestion?.id];
  const isCompleted = !!session.completed?.[currentQuestion?.id] || isSubmitted;
  const struckList = session.struckOptions[currentQuestion?.id] || [];

  const answeredCount = session.questions.filter(
    (q) => Boolean(session.submittedAnswers?.[q.id] || session.answers?.[q.id])
  ).length;
  const markedTotal = session.questions.filter((q) => Boolean(session.marked?.[q.id])).length;
  const flaggedTotal = session.questions.filter((q) => Boolean(session.flagged?.[q.id])).length;

  const { questionTimes, currentQTime } = useQuestionTimeTracker({
    session,
    currentQuestionId: currentQuestion?.id,
    currentQuestionIndex: currentQIndex,
    isSubmitted,
    isFinished: session.isFinished,
    onUpdateSession,
    syncQuestionToLocalSqlite,
  });

  // Keyboard navigation Alt+N / Alt+P / Alt+M / Alt+L / Alt+C
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        handleNext();
      } else if (e.altKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        handlePrev();
      } else if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        toggleMark();
      } else if (e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        setShowLabValues(true);
      } else if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        setShowCalculator((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowTopRightMenu(false);
        setShowLeftDrawer(false);
        setSelectedText(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQIndex, totalQuestions, session, isMarked]);

  // Floating text selection palette detection (Screenshot 2)
  useEffect(() => {
    const handleMouseUp = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        setSelectedText(null);
        return;
      }
      const text = selection.toString().trim();
      if (text.length > 0) {
        try {
          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          setSelectedText(text);
          setSelectionPosition({
            top: Math.max(60, Math.min(window.innerHeight - 200, rect.top - 20)),
            left: Math.max(8, Math.min(window.innerWidth - 56, rect.right + 12)),
          });
        } catch (e) {
          // ignore
        }
      }
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('touchend', handleMouseUp);
    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchend', handleMouseUp);
    };
  }, []);

  // Dismiss floating selection palette when clicking or tapping outside it
  useEffect(() => {
    if (!selectedText) return;
    const handlePointerOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (selectionPaletteRef.current && target && !selectionPaletteRef.current.contains(target)) {
        setSelectedText(null);
      }
    };
    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('touchstart', handlePointerOutside);
    return () => {
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('touchstart', handlePointerOutside);
    };
  }, [selectedText]);

  const formatElapsed = (seconds: number) => {
    const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const showToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 2500);
  };

  const handlePrev = () => {
    if (currentQIndex > 0) {
      onUpdateSession((prev) => ({
        ...prev,
        currentQuestionIndex: currentQIndex - 1,
      }));
      setSelectedText(null);
    }
  };

  const handleNext = () => {
    if (currentQIndex < totalQuestions - 1) {
      onUpdateSession((prev) => ({
        ...prev,
        currentQuestionIndex: currentQIndex + 1,
      }));
      setSelectedText(null);
    }
  };

  const jumpToQuestion = (idx: number) => {
    onUpdateSession((prev) => ({
      ...prev,
      currentQuestionIndex: idx,
    }));
    setShowLeftDrawer(false);
    setSelectedText(null);
  };

  const toggleMark = () => {
    onUpdateSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      marked: {
        ...prev.marked,
        [currentQuestion.id]: !prev.marked[currentQuestion.id],
      },
    }));
    showToast(isMarked ? 'Question un-marked' : 'Question marked for review');
  };

  const toggleFlag = () => {
    onUpdateSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      flagged: {
        ...(prev.flagged || {}),
        [currentQuestion.id]: !prev.flagged?.[currentQuestion.id],
      },
    }));
    showToast(isFlagged ? 'Priority flag removed' : 'Question flagged as priority');
  };

  const toggleCompleted = () => {
    onUpdateSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      completed: {
        ...(prev.completed || {}),
        [currentQuestion.id]: !prev.completed?.[currentQuestion.id],
      },
    }));
    showToast(isCompleted ? 'Completed status cleared' : 'Question marked completed');
  };

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      showToast('Entered Fullscreen Mode');
    } else {
      document.exitFullscreen().catch(() => {});
      showToast('Exited Fullscreen Mode');
    }
  };

  const toggleStrikeOption = (optionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateSession((prev) => {
      const curStruck = prev.struckOptions[currentQuestion.id] || [];
      const isCurrentlyStruck = curStruck.includes(optionId);
      const updatedStruck = isCurrentlyStruck
        ? curStruck.filter((id) => id !== optionId)
        : [...curStruck, optionId];
      return {
        ...prev,
        struckOptions: {
          ...prev.struckOptions,
          [currentQuestion.id]: updatedStruck,
        },
      };
    });
  };

  const selectOption = (optionId: string) => {
    if (isSubmitted) return;
    onUpdateSession((prev) => ({
      ...prev,
      answers: {
        ...prev.answers,
        [currentQuestion.id]: optionId,
      },
    }));
  };

  const handleSubmitAnswer = () => {
    if (!currentAnswer) {
      showToast('Please select an option before submitting.');
      return;
    }
    const shouldAutoAdvance =
      studyPreferences?.autoAdvanceOnSubmit &&
      session.mode !== 'tutor' &&
      currentQIndex < totalQuestions - 1;
    onUpdateSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      questionTimes,
      submittedAnswers: {
        ...prev.submittedAnswers,
        [currentQuestion.id]: true,
      },
      completed: {
        ...(prev.completed || {}),
        [currentQuestion.id]: true,
      },
      currentQuestionIndex: shouldAutoAdvance ? currentQIndex + 1 : prev.currentQuestionIndex,
    }));
  };

  const handleSaveNotes = (note: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      notes: {
        ...prev.notes,
        [currentQuestion.id]: note,
      },
    }));
    if (onAddNotebookEntry && note.trim().length > 0) {
      onAddNotebookEntry({
        title: `Notes on ${currentQuestion.id}`,
        content: note,
        subject: currentQuestion.subject,
        system: currentQuestion.system,
      });
    }
  };

  const handleToggleTheme = () => {
    if (onControlledToggleTheme) {
      onControlledToggleTheme();
      return;
    }
    if (isDark) {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('coursology_theme', 'light');
      setLocalIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      localStorage.setItem('coursology_theme', 'dark');
      setLocalIsDark(true);
    }
  };

  const matchedCurrentOption = currentQuestion
    ? findOptionById(currentQuestion, currentAnswer)
    : null;
  const isCorrect = Boolean(
    matchedCurrentOption && matchedCurrentOption.id === currentQuestion?.correctOptionId
  );
  const displayOptions = currentQuestion
    ? getDisplayOptions(currentQuestion, session.id)
    : [];
  const showPeerStats = hasValidPeerStatistics(currentQuestion?.options);
  const correctPeerPct = getCorrectPeerPercentage(
    currentQuestion?.options,
    currentQuestion?.correctOptionId
  );

  // Question ID formatting
  const displayId = currentQuestion?.id.startsWith('ID:')
    ? currentQuestion.id
    : `ID: ${currentQuestion?.id.replace('Q-', '')}`;

  // Build full ChatGPT explanation prompt (copied in full & pre-filled in ChatGPT composer)
  const buildChatGptPayload = () => {
    const correctEntry = displayOptions.find(
      ({ option }) => option.id === currentQuestion?.correctOptionId
    );
    const userEntry = matchedCurrentOption
      ? displayOptions.find(({ option }) => option.id === matchedCurrentOption.id)
      : null;

    const formattedOptions = displayOptions
      .map(({ option, label }) => `${label}. ${option.text}`)
      .join('\n');

    const promptHeader = [
      'You are an expert USMLE & medical board tutor. Analyze the following practice question and its answer thoroughly using clear headings, concise bullet points, and high-yield exam formatting.',
      '',
      'Please provide ALL of the following sections:',
      '1. **Detailed Explanation**: Step-by-step clinical reasoning, underlying pathophysiology/mechanism, and how the vignette clues connect directly to the diagnosis or concept.',
      '2. **Mnemonics & Memory Hooks**: Memorable, high-yield mnemonics or visual anchors to lock this concept into long-term memory.',
      '3. **Rationale Behind Every Option**: Explain clearly why the correct answer is right AND why each incorrect answer choice is wrong.',
      '4. **What Keywords Change the Diagnosis**: List exact wording swaps or new findings in the question stem that would flip the answer to each competing option.',
      '5. **Similar Cases**: Give 2–3 brief parallel exam-style mini-vignettes showing alternative ways this exact concept can be tested.',
      '6. **High-Yield Buzzwords**: Classic board buzzwords, hallmark physical exam signs, triads/tetrads, and signature lab/imaging findings.',
      '7. **Differential Diagnosis & Differentiating Keywords**: A compact markdown comparison table listing the top differentials and the exact distinguishing keywords/clues that separate each from the correct diagnosis.',
    ].join('\n');

    const questionMeta = [
      currentQuestion?.subject ? `Subject: ${currentQuestion.subject}` : '',
      currentQuestion?.system ? `System: ${currentQuestion.system}` : '',
      currentQuestion?.highYieldTopic ? `Topic: ${currentQuestion.highYieldTopic}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const qaBody = [
      '---',
      questionMeta ? `[${questionMeta}]` : '',
      `Question:\n${currentQuestion?.stem || ''}`,
      '',
      `Answer Choices:\n${formattedOptions}`,
      '',
      userEntry ? `My Selected Answer: ${userEntry.label}. ${userEntry.option.text}` : '',
      correctEntry
        ? `Correct Answer: ${correctEntry.label}. ${correctEntry.option.text}`
        : '',
      currentQuestion?.educationalObjective
        ? `\nEducational Objective: ${currentQuestion.educationalObjective}`
        : '',
      currentQuestion?.explanation
        ? `\nReference Explanation:\n${currentQuestion.explanation}`
        : '',
    ]
      .filter((line) => line !== undefined && line !== null)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const fullPrompt = `${promptHeader}\n\n${qaBody}`;

    // Keep query URL within safe browser/app limits while copying the 100% full script to clipboard
    const MAX_ENCODED_LEN = 6000;
    let urlPrompt = fullPrompt;
    if (encodeURIComponent(urlPrompt).length > MAX_ENCODED_LEN) {
      const compactQa = [
        '---',
        questionMeta ? `[${questionMeta}]` : '',
        `Question:\n${(currentQuestion?.stem || '').slice(0, 1400)}`,
        '',
        `Answer Choices:\n${formattedOptions}`,
        '',
        userEntry ? `My Selected Answer: ${userEntry.label}. ${userEntry.option.text}` : '',
        correctEntry
          ? `Correct Answer: ${correctEntry.label}. ${correctEntry.option.text}`
          : '',
        currentQuestion?.educationalObjective
          ? `\nEducational Objective: ${currentQuestion.educationalObjective}`
          : '',
        '\n(Note: Full question & reference explanation have also been copied to clipboard.)',
      ]
        .filter(Boolean)
        .join('\n');
      urlPrompt = `${promptHeader}\n\n${compactQa}`;
      if (encodeURIComponent(urlPrompt).length > MAX_ENCODED_LEN) {
        urlPrompt = urlPrompt.slice(0, 2200);
      }
    }

    return {
      fullPrompt,
      url: `https://chatgpt.com/?q=${encodeURIComponent(urlPrompt)}`,
    };
  };

  const chatGptPayload = buildChatGptPayload();

  const handleOpenChatGptClick = () => {
    const text = chatGptPayload.fullPrompt;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).catch(() => {
          // fallback below
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          try {
            document.execCommand('copy');
          } catch {
            // ignore
          }
          document.body.removeChild(ta);
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          // ignore
        }
        document.body.removeChild(ta);
      }
    } catch {
      // ignore clipboard errors so link navigation always succeeds
    }
    showToast('Question, answer & prompt copied — opening ChatGPT!');
  };

  // Font size classes
  const fontClass =
    fontSize === 'large'
      ? 'text-[18px] leading-[1.7]'
      : fontSize === 'xl'
      ? 'text-[20px] leading-[1.8]'
      : 'text-[16px] sm:text-[17px] leading-[1.6]';

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col justify-between text-slate-900 dark:text-slate-100 font-arial-greek select-text relative isolate">
      {/* Fixed Viewport Gradient Background — stays intact as content floats over it while scrolling */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none bg-gradient-to-b from-[#fbfbfb] to-[#d7ddeb] dark:bg-none dark:bg-slate-950"
      />
      {/* Toast Notification */}
      {notification && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-[#324991] text-white px-4 py-2 rounded-md shadow-2xl text-xs font-bold flex items-center gap-2 animate-fade-in border border-blue-300 max-w-[92vw] text-center">
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span>{notification}</span>
        </div>
      )}

      {/* 1. TOP HEADER BAR (#324991 UWORLD EXAM CHROME WITH NAVIGATION WIDGETS) */}
      <header className="bg-[#324991] dark:bg-[#213163] text-white min-h-15 pt-[env(safe-area-inset-top)] px-2 sm:px-4 flex items-center justify-between gap-1 sm:gap-3 select-none sticky top-0 z-40 border-b border-[#253770] dark:border-[#2e4282] shadow-xs transition-colors">
        {/* Left: Dedicated Home + Question Progress Strip icons, then Quick Mark, Marker & Lab Values */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowLeftDrawer(false);
              setShowTopRightMenu(false);
              if (onExitToDashboard) {
                onExitToDashboard();
              } else {
                onSuspendTest();
              }
            }}
            className="p-2 text-white hover:bg-white/15 rounded-sm transition-colors active:scale-95 min-w-[38px] sm:min-w-[42px] min-h-[44px] flex items-center justify-center cursor-pointer"
            title="Save & Go to Home (Dashboard)"
            aria-label="Save and go to Home"
          >
            <Home className="w-5 h-5 stroke-[2.1]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowTopRightMenu(false);
              if (showLeftDrawer && leftDrawerMode === 'questions') {
                setShowLeftDrawer(false);
              } else {
                setLeftDrawerMode('questions');
                setShowLeftDrawer(true);
              }
            }}
            className={`p-2 rounded-sm transition-colors active:scale-95 min-w-[38px] sm:min-w-[42px] min-h-[44px] flex items-center justify-center cursor-pointer ${
              showLeftDrawer && leftDrawerMode === 'questions'
                ? 'bg-white/20 text-white'
                : 'text-white hover:bg-white/15'
            }`}
            title="Question Progress Strip"
            aria-label="Open Question Progress Strip"
            aria-expanded={showLeftDrawer && leftDrawerMode === 'questions'}
          >
            <ListOrdered className="w-5 h-5 stroke-[2.2]" />
          </button>

          <span aria-hidden="true" className="h-5 w-px bg-white/20 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={toggleMark}
            className={`p-2 rounded-sm transition-colors min-w-[36px] sm:min-w-[42px] min-h-[44px] flex items-center justify-center cursor-pointer hover:bg-white/15 ${
              isMarked ? 'text-amber-300' : 'text-white/90'
            }`}
            title="Mark Question (Alt + M)"
            aria-label="Mark Question"
          >
            <Flag className={`w-5 h-5 ${isMarked ? 'fill-amber-300' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setMarkerActive(!markerActive);
              showToast(
                markerActive
                  ? 'Marker mode disabled'
                  : 'Marker mode active: Select text to highlight'
              );
            }}
            className={`p-2 rounded-sm transition-colors min-w-[36px] sm:min-w-[42px] min-h-[44px] flex items-center justify-center cursor-pointer hover:bg-white/15 ${
              markerActive ? 'text-amber-300' : 'text-white/90'
            }`}
            title="Text Highlighter"
            aria-label="Toggle Text Highlighter"
          >
            <Edit3 className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowLabValues(true)}
            className="hidden sm:flex p-2 rounded-sm text-white/90 hover:bg-white/15 transition-colors min-w-[44px] min-h-[44px] items-center justify-center cursor-pointer"
            title="Lab Values (Alt + L)"
            aria-label="Lab Values"
          >
            <FlaskConical className="w-5 h-5" />
          </button>
        </div>

        {/* Center: Question Number & ID indicator (Prev/Next live in bottom bar) */}
        <div className="flex items-center justify-center min-w-0">
          <button
            type="button"
            onClick={() => {
              setLeftDrawerMode('questions');
              setShowLeftDrawer(!showLeftDrawer);
            }}
            className="text-center min-w-[64px] min-h-[44px] px-2.5 py-1 rounded-sm hover:bg-white/10 transition-colors cursor-pointer flex flex-col justify-center"
            title="Jump to Question"
          >
            <div className="text-[15px] sm:text-[16px] font-bold tracking-tight text-white leading-none font-mono-tabular">
              {currentQIndex + 1}/{totalQuestions}
            </div>
            <div className="text-[10.5px] sm:text-[11px] text-white/80 font-medium tracking-wide mt-0.5 truncate max-w-[120px]">
              {displayId}
            </div>
          </button>
        </div>

        {/* Right: Font Size Controls (A- / A+), Calculator, Notes, Settings & Consolidated Menu */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleDecreaseFontSize}
            disabled={fontSize === 'normal'}
            className={`px-2 sm:px-2.5 min-w-[38px] min-h-[42px] rounded-sm text-white text-[14px] sm:text-[15px] font-bold transition-colors flex items-center justify-center cursor-pointer ${
              fontSize === 'normal'
                ? 'opacity-40 cursor-not-allowed'
                : 'hover:bg-white/15 active:scale-95'
            }`}
            title="Decrease Font Size"
            aria-label="Decrease Font Size"
          >
            A-
          </button>

          <button
            type="button"
            onClick={handleIncreaseFontSize}
            disabled={fontSize === 'xl'}
            className={`px-2 sm:px-2.5 min-w-[38px] min-h-[42px] rounded-sm text-white text-[14px] sm:text-[15px] font-bold transition-colors flex items-center justify-center cursor-pointer ${
              fontSize === 'xl'
                ? 'opacity-40 cursor-not-allowed'
                : 'hover:bg-white/15 active:scale-95'
            }`}
            title="Increase Font Size"
            aria-label="Increase Font Size"
          >
            A+
          </button>

          <button
            type="button"
            onClick={() => setShowCalculator(true)}
            className="hidden md:flex p-2 rounded-sm text-white/90 hover:bg-white/15 transition-colors min-w-[44px] min-h-[44px] items-center justify-center cursor-pointer"
            title="Calculator (Alt + C)"
            aria-label="Calculator"
          >
            <CalcIcon className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowNotes(true)}
            className="hidden md:flex p-2 rounded-sm text-white/90 hover:bg-white/15 transition-colors min-w-[44px] min-h-[44px] items-center justify-center cursor-pointer"
            title="Question Notes"
            aria-label="Question Notes"
          >
            <Clipboard className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="hidden lg:flex p-2 rounded-sm text-white/90 hover:bg-white/15 transition-colors min-w-[44px] min-h-[44px] items-center justify-center cursor-pointer"
            title="Exam Settings"
            aria-label="Exam Settings"
          >
            <SettingsIcon className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowTopRightMenu(!showTopRightMenu);
              setShowLeftDrawer(false);
            }}
            className="min-w-[40px] min-h-[44px] rounded-sm text-white hover:bg-white/15 flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
            title="Tools & Menu"
            aria-label="Tools & Menu"
          >
            <ChevronDown className="w-5 h-5 stroke-[2.6]" />
          </button>
        </div>
      </header>

      {/* 2. TOP-RIGHT CONSOLIDATED TOOLS & ACTIONS MENU */}
      {showTopRightMenu && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setShowTopRightMenu(false)}
            className="fixed inset-0 z-[45]"
          />
          <div className="fixed top-0 right-0 z-50 flex flex-col items-center bg-[#324991] dark:bg-[#213163] text-white w-44 py-3 px-2 max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-bl-md shadow-2xl border-l border-b border-[#253770] dark:border-[#2e4282] animate-fade-in font-arial-greek select-none">
            <button
              type="button"
              onClick={() => setShowTopRightMenu(false)}
              className="min-w-[40px] min-h-[40px] rounded-sm text-white hover:bg-white/15 flex items-center justify-center mb-2 self-end mr-0.5 transition-colors active:scale-95 cursor-pointer"
              title="Close Menu"
              aria-label="Close Menu"
            >
              <ChevronUp className="w-5 h-5 stroke-[2.6]" />
            </button>

            {/* Menu Items */}
            <div className="grid grid-cols-2 gap-1.5 w-full text-center">
              {/* Mark */}
              <button
                type="button"
                onClick={() => {
                  toggleMark();
                  setShowTopRightMenu(false);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <Flag className={`w-5 h-5 ${isMarked ? 'fill-amber-400 text-amber-400' : 'text-white'}`} />
                <span className="text-[11px] font-medium mt-1">Mark</span>
              </button>

              {/* Flag */}
              <button
                type="button"
                onClick={() => {
                  toggleFlag();
                  setShowTopRightMenu(false);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <Bookmark className={`w-5 h-5 ${isFlagged ? 'fill-rose-400 text-rose-400' : 'text-white'}`} />
                <span className="text-[11px] font-medium mt-1">Flag</span>
              </button>

              {/* Complete */}
              <button
                type="button"
                onClick={() => {
                  toggleCompleted();
                  setShowTopRightMenu(false);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <CheckCircle2 className={`w-5 h-5 ${isCompleted ? 'text-emerald-400' : 'text-white'}`} />
                <span className="text-[11px] font-medium mt-1">Complete</span>
              </button>

              {/* Shortcuts */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowShortcuts(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <Keyboard className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Shortcuts</span>
              </button>

              {/* Full Screen */}
              <button
                type="button"
                onClick={() => {
                  toggleFullScreen();
                  setShowTopRightMenu(false);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <Maximize className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Full Screen</span>
              </button>

              {/* Marker */}
              <button
                type="button"
                onClick={() => {
                  setMarkerActive(!markerActive);
                  showToast(markerActive ? 'Marker mode disabled' : 'Marker mode active: Select text to highlight');
                  setShowTopRightMenu(false);
                }}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-sm transition-colors cursor-pointer ${
                  markerActive ? 'bg-blue-800 text-amber-300' : 'hover:bg-white/15'
                }`}
              >
                <Edit3 className="w-5 h-5" />
                <span className="text-[11px] font-medium mt-1">Marker</span>
              </button>

              {/* Lab Values */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowLabValues(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <FlaskConical className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Lab Values</span>
              </button>

              {/* Notes */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowNotes(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <Clipboard className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Notes</span>
              </button>

              {/* Calculator */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowCalculator(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <CalcIcon className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Calculator</span>
              </button>

              {/* Settings */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowSettings(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <SettingsIcon className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Settings</span>
              </button>

              {/* Divider for actions moved from bottom navigation menu */}
              <div className="col-span-2 border-t border-white/20 my-1" />

              {/* Library */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  if (onOpenLibrary) onOpenLibrary();
                  else if (onExitToDashboard) onExitToDashboard();
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <BookOpen className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Library</span>
              </button>

              {/* Notebook */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowNotes(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <BookMarked className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Notebook</span>
              </button>

              {/* Flashcards */}
              {onAddFlashcard && currentQuestion && (() => {
                const isJustSaved = flashcardSavedPulseId === currentQuestion.id;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setShowTopRightMenu(false);
                      setConvertInitialStyle('question');
                      setConvertInitialHighlight('');
                      setShowConvertFlashcard(true);
                    }}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-sm transition-colors cursor-pointer ${
                      isJustSaved ? 'bg-white/15 text-white hover:bg-white/25' : 'hover:bg-white/15'
                    }`}
                  >
                    <FlashcardIcon filled={isJustSaved} className="w-5 h-5 text-white" />
                    <span className="text-[11px] font-medium mt-1">{isJustSaved ? 'Saved' : 'Flashcard'}</span>
                  </button>
                );
              })()}

              {/* Feedback */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowFeedback(true);
                }}
                className="flex flex-col items-center justify-center py-2 px-1 rounded-sm hover:bg-white/15 transition-colors cursor-pointer"
              >
                <MessageSquare className="w-5 h-5 text-white" />
                <span className="text-[11px] font-medium mt-1">Feedback</span>
              </button>

              {/* End Review */}
              <button
                type="button"
                onClick={() => {
                  setShowTopRightMenu(false);
                  setShowEndBlockConfirm(true);
                }}
                className="col-span-2 flex items-center justify-center gap-2 py-2 px-2 mt-0.5 rounded-sm bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
              >
                <StopCircle className="w-4 h-4 text-[#e3a3a1] shrink-0" />
                <span className="text-[11px] font-semibold text-white">End Review</span>
              </button>

              {/* Global App Font Selector */}
              <div className="col-span-2 border-t border-white/20 my-1 pt-2 text-left">
                <div className="flex items-center gap-1.5 px-1 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/75">
                  <Type className="w-3.5 h-3.5 shrink-0" />
                  <span>App Font</span>
                </div>
                <div className="grid grid-cols-1 gap-0.5">
                  {APP_FONT_OPTIONS.map((fontOpt) => {
                    const isActive = appFont === fontOpt.id;
                    return (
                      <button
                        key={fontOpt.id}
                        type="button"
                        onClick={() => handleSelectAppFont(fontOpt.id)}
                        className={`w-full flex items-center justify-between px-2 py-1.5 rounded-sm text-[11.5px] transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-white/20 text-white font-semibold'
                            : 'text-white/85 hover:bg-white/12 font-normal'
                        }`}
                      >
                        <span className={fontOpt.previewClass}>{fontOpt.label}</span>
                        {isActive && <Check className="w-3.5 h-3.5 shrink-0 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 4. LEFT SLIDE-OUT DRAWER (QUESTION LIST OR COURSOLOGY MENU) */}
      {showLeftDrawer && (
        <div className="fixed inset-0 z-50 flex font-arial-greek select-none">
          {leftDrawerMode === 'coursology' ? (
            <div className="h-full flex shrink-0 shadow-2xl">
              <CoursologySidebar
                currentView="qbank"
                selectedStep={session.step || 'Step 1'}
                onChangeStep={() => {}}
                onClose={() => setShowLeftDrawer(false)}
                onSelectView={(view) => {
                  setShowLeftDrawer(false);
                  if (view === 'search' && onOpenSearch) {
                    onOpenSearch();
                  } else if (view === 'help') {
                    setShowShortcuts(true);
                  } else if (view === 'preferences') {
                    setShowSettings(true);
                  } else if (view === 'notes') {
                    setShowNotes(true);
                  } else if (onNavigateToView) {
                    onNavigateToView(view);
                  }
                }}
                onResetQBank={() => {
                  setShowLeftDrawer(false);
                  if (onResetQBank) onResetQBank();
                }}
                authUser={authUser}
                onOpenAuth={() => {
                  setShowLeftDrawer(false);
                  if (onOpenAuth) onOpenAuth();
                }}
                isDark={isDark}
              />
            </div>
          ) : (
            <div className="w-28 sm:w-32 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-300 dark:border-slate-800 flex flex-col shadow-2xl">
              {/* Top header with back arrow & Menu switcher */}
              <div className="h-14 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-2">
                <button
                  onClick={() => setShowLeftDrawer(false)}
                  className="p-1.5 text-[#324991] dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
                  title="Close Drawer"
                >
                  <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
                </button>

                <button
                  onClick={() => setLeftDrawerMode('coursology')}
                  className="text-xs font-bold text-white bg-[#324991] hover:bg-[#273a75] px-2.5 py-1.5 rounded shadow-2xs transition-colors cursor-pointer"
                  title="Open StepFlow Menu"
                >
                  Menu ☰
                </button>
              </div>

              {/* Vertical list of questions 1..38 */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-sm font-semibold">
                {session.questions.map((q, idx) => {
                  const isCur = idx === currentQIndex;
                  const isSub = !!session.submittedAnswers[q.id];
                  const isAns = !!session.answers[q.id];
                  const matchedListOpt = findOptionById(q, session.answers[q.id]);
                  const isCor = Boolean(matchedListOpt && matchedListOpt.id === q.correctOptionId);
                  const isItemMarked = !!session.marked[q.id];

                  const showCheck = isSub && isCor;
                  const showCross = isSub && !isCor;
                  const showAnsweredDot = !isSub && isAns;

                  return (
                    <button
                      key={`${q.id}-${idx}`}
                      onClick={() => jumpToQuestion(idx)}
                      className={`w-full py-2.5 px-2 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isCur
                          ? 'bg-[#324991] text-white font-bold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {showCheck && <Check className="w-3.5 h-3.5 text-[#4caf50] stroke-[3]" />}
                      {showCross && <X className="w-3.5 h-3.5 text-rose-500 stroke-[3]" />}
                      {showAnsweredDot && (
                        <div className="w-3 h-3 rounded-full bg-[#324991] border-2 border-blue-200 dark:border-blue-300 shrink-0" />
                      )}
                      {!showCheck && !showCross && !showAnsweredDot && (
                        <div
                          className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                            isCur ? 'border-white' : 'border-[#324991] dark:border-blue-400'
                          }`}
                        />
                      )}
                      <span>{idx + 1}</span>
                      {isItemMarked && (
                        <Flag className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Bottom StepFlow Quick Link */}
              <div className="p-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-center">
                <button
                  onClick={() => setLeftDrawerMode('coursology')}
                  className="w-full text-xs font-bold text-[#324991] dark:text-blue-400 py-1.5 cursor-pointer"
                >
                  StepFlow »
                </button>
              </div>
            </div>
          )}

          {/* Clickable Backdrop */}
          <div
            aria-hidden="true"
            onClick={() => setShowLeftDrawer(false)}
            className="flex-1 bg-black/40 backdrop-blur-2xs"
          />
        </div>
      )}

      {/* 5. FLOATING TEXT SELECTION ACTION PALETTE (SCREENSHOT 2) */}
      {selectedText && selectionPosition && (
        <div
          ref={selectionPaletteRef}
          style={{ top: `${selectionPosition.top}px`, left: `${selectionPosition.left}px` }}
          className="fixed z-50 flex flex-col items-center bg-[#324991] text-white py-2 px-1.5 rounded-md shadow-2xl border border-blue-300/40 animate-fade-in select-none gap-2"
        >
          {/* Color Highlight Circles */}
          <div className="flex flex-col gap-1.5 pb-1.5 border-b border-blue-400/40">
            {(
              [
                { color: 'yellow', bg: 'bg-[#fdd835]', label: 'Yellow Highlight' },
                { color: 'green', bg: 'bg-[#4caf50]', label: 'Green Highlight' },
                { color: 'cyan', bg: 'bg-[#00e5ff]', label: 'Cyan Highlight' },
                { color: 'red', bg: 'bg-[#f44336]', label: 'Red Highlight' },
              ] as const
            ).map((swatch) => (
              <button
                key={swatch.color}
                onClick={() => {
                  const snippet = selectedText.trim();
                  if (snippet && currentQuestion?.id) {
                    onUpdateSession((prev) => {
                      const existing = prev.highlights[currentQuestion.id] || [];
                      return {
                        ...prev,
                        highlights: {
                          ...prev.highlights,
                          [currentQuestion.id]: [
                            ...existing.filter((h) => h.text !== snippet),
                            {
                              id: `HL-${Date.now()}`,
                              text: snippet,
                              color: swatch.color,
                            },
                          ],
                        },
                      };
                    });
                    showToast(`Highlighted in ${swatch.color}`);
                  }
                  setSelectedText(null);
                  window.getSelection()?.removeAllRanges();
                }}
                className={`w-4 h-4 rounded-full ${swatch.bg} hover:scale-110 transition-transform shadow-xs`}
                title={swatch.label}
              />
            ))}
          </div>

          {/* Tools */}
          <button
            onClick={() => {
              handleSaveNotes(selectedText);
              showToast('Selection added to Notes!');
              setSelectedText(null);
            }}
            className="p-1 hover:bg-blue-800 rounded transition-colors text-white"
            title="Add to Notes"
          >
            <MessageSquare className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(selectedText);
              showToast('Copied text to clipboard!');
              setSelectedText(null);
            }}
            className="p-1 hover:bg-blue-800 rounded transition-colors text-white"
            title="Copy Text"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              if (onAddNotebookEntry) {
                onAddNotebookEntry({
                  title: `Pearl from ${currentQuestion.id}`,
                  content: selectedText,
                  subject: currentQuestion.subject,
                  system: currentQuestion.system,
                });
                showToast('Saved to My Notebook!');
              }
              setSelectedText(null);
            }}
            className="p-1 hover:bg-blue-800 rounded transition-colors text-white"
            title="Add to My Notebook"
          >
            <BookMarked className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              if (onAddFlashcard) {
                setConvertInitialStyle('concept');
                setConvertInitialHighlight(selectedText);
                setShowConvertFlashcard(true);
              }
              setSelectedText(null);
            }}
            className="p-1 hover:bg-blue-800 rounded transition-colors text-white cursor-pointer"
            title="Convert selection to Flashcard"
          >
            <FlashcardIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 6. MAIN CLINICAL CONTENT CONTAINER */}
      <main className="flex-1 max-w-2xl w-full mx-auto pl-6 pr-4 sm:pl-9 sm:pr-7 md:pl-12 md:pr-8 pt-4 pb-28 space-y-4">
        {/* Session Status & Quick Bookmarks + Suggested Highlights */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {answeredCount}/{totalQuestions} Answered
            </span>
            <span>·</span>
            <span>{markedTotal} Marked</span>
            <span>·</span>
            <span>{flaggedTotal} Flagged</span>
            <button
              type="button"
              onClick={toggleFlag}
              className={`ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                isFlagged
                  ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Pin priority bookmark"
            >
              <Bookmark className={`w-3 h-3 ${isFlagged ? 'fill-current' : ''}`} />
              <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
            </button>
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-sm font-medium text-slate-800 dark:text-slate-200 select-none">
            <input
              type="checkbox"
              checked={suggestedHighlights}
              onChange={(e) => setSuggestedHighlights(e.target.checked)}
              className="w-4 h-4 rounded border-slate-400 text-blue-600 focus:ring-0"
            />
            <span>Suggested Highlights</span>
          </label>
        </div>

        {/* Question Stem Text in Inter Font (with dynamic Suggested Highlights & User Highlights) */}
        <div className={`${fontClass} text-slate-900 dark:text-slate-100 font-arial-greek select-text text-left sm:text-justify break-words whitespace-pre-line`}>
          {(() => {
            const stemText = currentQuestion.stem;
            const userHighlights = session.highlights[currentQuestion.id] || [];
            const escapeRegExp = (str: string) =>
              str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

            const patterns: Array<{ regex: RegExp; className: string }> = [];

            const colorClasses: Record<string, string> = {
              yellow: 'bg-yellow-200 text-black px-0.5 rounded-xs',
              green: 'bg-emerald-200 text-black px-0.5 rounded-xs',
              cyan: 'bg-cyan-200 text-black px-0.5 rounded-xs',
              red: 'bg-rose-200 text-black px-0.5 rounded-xs',
              pink: 'bg-pink-200 text-black px-0.5 rounded-xs',
              blue: 'bg-sky-200 text-black px-0.5 rounded-xs',
            };

            userHighlights.forEach((h) => {
              if (h.text && h.text.length >= 2) {
                patterns.push({
                  regex: new RegExp(escapeRegExp(h.text), 'gi'),
                  className: colorClasses[h.color] || colorClasses.yellow,
                });
              }
            });

            if (suggestedHighlights) {
              patterns.push({
                regex:
                  /(\b\d{1,3}-year-old\s+(?:man|woman|male|female|boy|girl|infant|child)\b|\b\d{2,3}\/\d{2,3}\s*mm\s*Hg\b|\b\d+\s*(?:mm\s*Hg|\/min|mg\/dL|g\/dL|mEq\/L|years?|months?|weeks?|days?|hours?|minutes?)\b|\b(?:elevated|decreased|distended|hypotension|diaphoretic|acute|recurrent|progressive|bilateral|fever|murmur|rash|jaundice)\b)/gi,
                className: 'bg-yellow-200 text-black px-0.5 rounded-xs',
              });
            }

            if (patterns.length === 0) {
              return stemText;
            }

            // Highlight matching spans sequentially
            const combinedParts: Array<{ text: string; className?: string }> = [
              { text: stemText },
            ];

            for (const { regex, className } of patterns) {
              for (let i = 0; i < combinedParts.length; i++) {
                const seg = combinedParts[i];
                if (seg.className) continue;
                const pieces: Array<{ text: string; className?: string }> = [];
                let lastIdx = 0;
                regex.lastIndex = 0;
                let match: RegExpExecArray | null;
                while ((match = regex.exec(seg.text)) !== null) {
                  if (match[0].length === 0) break;
                  if (match.index > lastIdx) {
                    pieces.push({ text: seg.text.slice(lastIdx, match.index) });
                  }
                  pieces.push({ text: match[0], className });
                  lastIdx = match.index + match[0].length;
                }
                if (pieces.length > 0) {
                  if (lastIdx < seg.text.length) {
                    pieces.push({ text: seg.text.slice(lastIdx) });
                  }
                  combinedParts.splice(i, 1, ...pieces);
                  i += pieces.length - 1;
                }
              }
            }

            return combinedParts.map((part, idx) =>
              part.className ? (
                <mark key={idx} className={part.className}>
                  {part.text}
                </mark>
              ) : (
                <React.Fragment key={idx}>{part.text}</React.Fragment>
              )
            );
          })()}
        </div>

        {/* Clinical Vitals Strip (when provided) */}
        {currentQuestion.clinicalVitals && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">BP</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{currentQuestion.clinicalVitals.bp}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Pulse</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{currentQuestion.clinicalVitals.hr}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Resp</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{currentQuestion.clinicalVitals.rr}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Temp</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{currentQuestion.clinicalVitals.temp}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">SpO2</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{currentQuestion.clinicalVitals.spo2}</span>
            </div>
          </div>
        )}

        {/* Lab Values Table (when provided) */}
        {currentQuestion.labTable && currentQuestion.labTable.length > 0 && (
          <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-1.5 px-3 border-b border-slate-200 dark:border-slate-700">Laboratory Test</th>
                  <th className="py-1.5 px-3 border-b border-slate-200 dark:border-slate-700">Result</th>
                  <th className="py-1.5 px-3 border-b border-slate-200 dark:border-slate-700">Reference Range</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {currentQuestion.labTable.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td className="py-1.5 px-3 font-medium text-slate-800 dark:text-slate-200">{row.test}</td>
                    <td className="py-1.5 px-3 font-semibold text-slate-900 dark:text-white">{row.value}</td>
                    <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400">{row.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Clinical Stem Multimedia Exhibits (multiple images, diagrams, audio, video, PDFs + v1 imageUrl) */}
        <QuestionMediaGallery
          question={currentQuestion}
          placement="stem"
          qbankSlug={session.qbankSlug}
          isDark={isDark}
          onZoomImage={(url, caption) => setZoomedImage({ url, caption })}
        />

        {/* 7. OPTIONS BOX (DYNAMIC N-OPTIONS WITH A-Z, AA, AB... DISPLAY LABELS) */}
        <div className="border border-b-[3px] border-[#324991] dark:border-[#4b64b3] rounded-none px-2.5 py-3.5 sm:px-5 sm:py-4 mt-4 space-y-1.5 sm:space-y-2">
          {displayOptions.map(({ option: opt, label }) => {
            const isSelected = Boolean(
              matchedCurrentOption
                ? matchedCurrentOption.id === opt.id
                : currentAnswer === opt.id
            );
            const isCorrectOption = opt.id === currentQuestion.correctOptionId;
            const isStruck = struckList.includes(opt.id);
            const peerPctText = formatPeerPercentage(opt.peerPercentage);
            const hasOptionMedia =
              getQuestionMediaByPlacement(currentQuestion, 'option', opt.id).length > 0;

            return (
              <div
                key={opt.id}
                onClick={() => selectOption(opt.id)}
                className={`flex items-start gap-2.5 sm:gap-3 cursor-pointer group min-h-[44px] py-2 px-1 sm:px-2 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/50 active:bg-blue-50/80 dark:active:bg-slate-800 transition-colors select-none ${
                  isStruck ? 'opacity-40 line-through' : ''
                }`}
              >
                {/* Green checkmark to the left of choice if evaluated and correct */}
                <div className="w-5 pt-0.5 flex items-center justify-center shrink-0">
                  {isSubmitted && isCorrectOption && (
                    <Check className="w-5 h-5 text-[#5cb85c] stroke-[3]" />
                  )}
                </div>

                {/* Radio button circle */}
                <div
                  className={`w-5 h-5 mt-0.5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    isSelected
                      ? 'border-slate-400 dark:border-blue-400 bg-slate-200/75 dark:bg-slate-800'
                      : 'border-slate-400 bg-slate-200/60 dark:bg-slate-700/50 group-hover:border-slate-500'
                  }`}
                >
                  {isSelected && <div className="w-2.5 h-2.5 rounded-full bg-[#388be3]" />}
                </div>

                {/* Display Label + Option Text + Nullable Peer Percentage + Optional Option Media */}
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] sm:text-[16px] leading-snug text-slate-900 dark:text-slate-100 break-words">
                    <span className="font-semibold mr-2">{label}.</span>
                    <span>{opt.text.trim()}</span>
                    {isSubmitted && showPeerStats && peerPctText !== null && (
                      <span className="ml-2 text-slate-600 dark:text-slate-300 font-normal text-sm whitespace-nowrap">
                        ({peerPctText})
                      </span>
                    )}
                  </div>
                  {hasOptionMedia && (
                    <QuestionMediaGallery
                      question={currentQuestion}
                      placement="option"
                      optionId={opt.id}
                      qbankSlug={session.qbankSlug}
                      compact
                      isDark={isDark}
                      onZoomImage={(url, caption) => setZoomedImage({ url, caption })}
                    />
                  )}
                </div>

                {/* Strike button (touch-visible on mobile, hover-revealed on desktop) */}
                <button
                  type="button"
                  onClick={(e) => toggleStrikeOption(opt.id, e)}
                  className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-2 py-1.5 min-h-[32px] rounded hover:bg-slate-200/60 dark:hover:bg-slate-700/60 shrink-0 cursor-pointer"
                  title="Strike out option"
                >
                  strike
                </button>
              </div>
            );
          })}
        </div>

        {/* SUBMIT BUTTON */}
        {!isSubmitted && (
          <div className="flex justify-center pt-2 pb-1">
            <button
              onClick={handleSubmitAnswer}
              className="w-full sm:w-auto px-12 py-2.5 bg-[#324991] hover:bg-[#273a75] text-white font-semibold text-sm rounded-sm shadow-xs transition-colors active:scale-98 cursor-pointer min-h-[44px]"
            >
              Submit
            </button>
          </div>
        )}

        {/* 8. RESULT SUMMARY BOX (UWORLD 2x2 METRICS CARD) */}
        {isSubmitted && (
          <div
            className={`border border-slate-300/90 dark:border-slate-700 border-t-2 ${
              isCorrect ? 'border-t-[#7cb342]' : 'border-t-[#9e3a38] dark:border-t-[#b8605d]'
            } rounded-none px-4 sm:px-5 py-4 mt-4 animate-fade-in`}
          >
            <div className="grid grid-cols-2 gap-y-4 gap-x-4 items-center">
              {/* Cell 1: Correct / Incorrect */}
              <div>
                <div
                  className={`text-[18px] font-bold ${
                    isCorrect
                      ? 'text-[#7cb342] dark:text-lime-400'
                      : 'text-[#9e3a38] dark:text-[#d68c89]'
                  }`}
                >
                  {isCorrect ? 'Correct' : 'Incorrect'}
                </div>
              </div>

              {/* Cell 2: Peer Stats (only when real peer stats exist) */}
              <div className="flex items-center gap-2.5">
                {correctPeerPct !== null ? (
                  <>
                    <BarChart2 className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-slate-800 dark:text-slate-100 font-mono-tabular leading-tight">
                        {correctPeerPct}%
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Answered correctly
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <TrendingUp className="w-5 h-5 text-[#e67e22] shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-slate-800 dark:text-slate-100 leading-tight">
                        {currentQuestion.difficulty || 'Medium'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Difficulty level
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Cell 3: Time spent */}
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-100 font-mono-tabular leading-tight">
                    {currentQTime < 60
                      ? `${currentQTime.toString().padStart(2, '0')} secs`
                      : `${Math.floor(currentQTime / 60)}m ${(currentQTime % 60)
                          .toString()
                          .padStart(2, '0')}s`}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Time spent
                  </div>
                </div>
              </div>

              {/* Cell 4: Last updated / Year */}
              <div className="flex items-center gap-2.5">
                <Calendar className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-100 font-mono-tabular leading-tight">
                    2026
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Last updated
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 9. EXPLANATION SECTION — borderless directly on background, flush with question stem */}
        {isSubmitted && (
          <div className="pt-4 animate-fade-in space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">
              Explanation
            </h3>
            <div className={`space-y-4 ${fontClass} leading-relaxed text-left sm:text-justify break-words`}>
              <div className="whitespace-pre-line text-slate-900 dark:text-slate-100 font-normal">
                {currentQuestion.explanation}
              </div>

              {/* Explanation-level media (diagrams, teaching figures, clips, PDFs) */}
              <QuestionMediaGallery
                question={currentQuestion}
                placement="explanation"
                qbankSlug={session.qbankSlug}
                isDark={isDark}
                onZoomImage={(url, caption) => setZoomedImage({ url, caption })}
              />

              {/* Comparison table if present */}
              {currentQuestion.comparisonTable && (
                <div className="mt-4 pt-3 border-t border-slate-300/80 dark:border-slate-700 overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse border border-slate-300/90 dark:border-slate-700">
                    <thead className="font-bold uppercase text-[11px] text-slate-800 dark:text-slate-100">
                      <tr>
                        {currentQuestion.comparisonTable.headers.map((h, i) => (
                          <th key={i} className="py-1.5 px-3 border border-slate-300/90 dark:border-slate-700">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {currentQuestion.comparisonTable.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-slate-300/80 dark:border-slate-700">
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="py-1.5 px-3 border border-slate-300/90 dark:border-slate-700">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Option-by-option incorrect explanations */}
              {currentQuestion.incorrectExplanations &&
                Object.keys(currentQuestion.incorrectExplanations).length > 0 && (
                  <div className="mt-4 pt-4 border-t border-slate-300/80 dark:border-slate-700 space-y-2.5">
                    <span className="font-bold text-slate-700 dark:text-slate-300 block uppercase tracking-wide text-xs">
                      Incorrect Choice Rationales:
                    </span>
                    <div className="space-y-3">
                      {displayOptions
                        .filter(
                          ({ option: opt }) =>
                            opt.id !== currentQuestion.correctOptionId &&
                            currentQuestion.incorrectExplanations[opt.id]
                        )
                        .map(({ option: opt, label }) => (
                          <div
                            key={opt.id}
                            className="text-slate-800 dark:text-slate-200 leading-relaxed"
                          >
                            <span className="font-bold text-[#9e3a38] dark:text-[#d68c89] mr-1.5">
                              Choice {label} ({opt.text}):
                            </span>
                            <span>{currentQuestion.incorrectExplanations[opt.id]}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

              {/* Educational Objective (placed at the end of the last option explanation) */}
              <div className="mt-4 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="font-bold text-[#8d3331] dark:text-[#d68c89] uppercase tracking-wide text-xs">
                    Educational Objective:
                  </span>
                </div>
                <p className={`font-semibold text-slate-900 dark:text-slate-100 ${fontClass}`}>
                  {currentQuestion.educationalObjective}
                </p>
              </div>

              {/* Educational References & Reference-level Media Attachments */}
              {((Array.isArray(currentQuestion.references) && currentQuestion.references.length > 0) ||
                getQuestionMediaByPlacement(currentQuestion, 'reference').length > 0) && (
                <div className="mt-4 pt-4 border-t border-slate-300/80 dark:border-slate-700 space-y-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 block uppercase tracking-wide text-xs">
                    References:
                  </span>
                  {Array.isArray(currentQuestion.references) && currentQuestion.references.length > 0 && (
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
                      {currentQuestion.references.map((refItem, idx) => {
                        const trimmed = String(refItem || '').trim();
                        const isSafeUrl = /^https?:\/\//i.test(trimmed);
                        return (
                          <li key={idx}>
                            {isSafeUrl ? (
                              <a
                                href={trimmed}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#324991] dark:text-blue-400 hover:underline break-all"
                              >
                                <span>{trimmed}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span>{trimmed}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <QuestionMediaGallery
                    question={currentQuestion}
                    placement="reference"
                    qbankSlug={session.qbankSlug}
                    isDark={isDark}
                    onZoomImage={(url, caption) => setZoomedImage({ url, caption })}
                  />
                </div>
              )}

              {/* Question Metadata Tags (only shown when tags exist in review mode) */}
              {Array.isArray(currentQuestion.tags) && currentQuestion.tags.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-300/80 dark:border-slate-700 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="font-semibold uppercase tracking-wide mr-1">Tags:</span>
                  {currentQuestion.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-xs border border-slate-300/80 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* 10. MINIMAL TRANSLUCENT CHATGPT LOGO ACTION BUTTON */}
      <div className="fixed bottom-19 right-3 sm:right-4 z-30">
        <a
          href={chatGptPayload.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleOpenChatGptClick}
          className="w-9 h-9 rounded-full flex items-center justify-center bg-[#324991]/12 hover:bg-[#324991]/22 dark:bg-white/10 dark:hover:bg-white/18 backdrop-blur-xs border border-[#324991]/18 dark:border-white/15 text-[#324991]/85 hover:text-[#324991] dark:text-white/80 dark:hover:text-white transition-all hover:scale-105 active:scale-95 cursor-pointer"
          title="Ask ChatGPT"
          aria-label="Ask ChatGPT for detailed explanation"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 fill-current"
            aria-hidden="true"
          >
            <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
          </svg>
        </a>
      </div>

      {/* 11. BOTTOM #324991 NAVIGATION BAR — Balanced, Zero-Overlap Layout */}
      <footer className="bg-[#324991] dark:bg-[#213163] text-white min-h-14 sm:min-h-15 pb-[env(safe-area-inset-bottom)] px-1.5 sm:px-4 flex items-center justify-between gap-2 select-none fixed bottom-0 left-0 right-0 z-40 border-t border-[#253770] dark:border-[#2e4282] shadow-xs transition-colors">
        {/* Left side: End Block | Pause | Timer (never truncates or gets masked) */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 lg:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowEndBlockConfirm(true)}
            className="w-9 h-10 sm:w-11 sm:h-11 rounded-sm text-[#e8a8a6] hover:text-white hover:bg-white/15 flex items-center justify-center transition-colors shrink-0 cursor-pointer active:scale-95"
            title="End Block"
            aria-label="End Block"
          >
            <StopCircle className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onSuspendTest}
            className="w-9 h-10 sm:w-11 sm:h-11 lg:w-auto lg:px-3 rounded-sm text-white/95 hover:bg-white/15 flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors shrink-0 cursor-pointer active:scale-95"
            title="Pause & Save Block"
            aria-label="Pause Test"
          >
            <PauseCircle className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px] shrink-0" />
            <span className="hidden lg:inline">Pause</span>
          </button>

          {studyPreferences?.showTimer !== false && (() => {
            const isTimedMode = session.mode === 'timed';
            const displaySeconds = isTimedMode
              ? Math.max(0, session.timeRemaining ?? 0)
              : currentQTime;
            const isUrgent = isTimedMode && displaySeconds <= 60;
            const isWarning = isTimedMode && !isUrgent && displaySeconds <= 300;
            return (
              <>
                <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-white/20 mx-0.5 shrink-0" />
                <span
                  className={`inline-flex items-center gap-1.5 font-mono-tabular text-[12.5px] sm:text-[14px] font-bold tracking-wide px-1.5 sm:px-2.5 py-1 rounded-sm shrink-0 whitespace-nowrap ${
                    isUrgent
                      ? 'bg-rose-500/85 text-white'
                      : isWarning
                      ? 'bg-amber-400/25 text-amber-200'
                      : 'bg-white/12 text-white'
                  }`}
                  title={
                    isTimedMode
                      ? 'Block time remaining'
                      : 'Time spent on this question'
                  }
                  aria-label={
                    isTimedMode ? 'Block Timer' : 'Question Timer'
                  }
                >
                  <Clock className="hidden md:inline-block w-3.5 h-3.5 opacity-85 shrink-0" />
                  <span>{formatElapsed(displaySeconds)}</span>
                </span>
              </>
            );
          })()}
        </div>

        {/* Right side: Flashcard | Note | Previous | Next */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 lg:gap-2 shrink-0">
          {onAddFlashcard && currentQuestion && (() => {
            const isSavedAsCard = flashcards.some(
              (c) =>
                c.questionId === currentQuestion.id ||
                c.sourceQuestion?.questionId === currentQuestion.id
            );
            const isJustSaved = flashcardSavedPulseId === currentQuestion.id;
            return (
              <button
                type="button"
                onClick={() => {
                  setConvertInitialStyle('question');
                  setConvertInitialHighlight('');
                  setShowConvertFlashcard(true);
                }}
                aria-pressed={isJustSaved}
                className={`w-9 h-10 sm:w-11 sm:h-11 lg:w-auto lg:px-3 rounded-sm flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors shrink-0 cursor-pointer active:scale-95 text-white ${
                  isJustSaved
                    ? 'bg-white/15 hover:bg-white/20'
                    : 'text-white/95 hover:bg-white/15'
                }`}
                title={isSavedAsCard ? 'Saved to Flashcards (click to manage or add another)' : 'Convert Question to Flashcard'}
                aria-label={isJustSaved ? 'Added to Flashcards' : 'Convert Question to Flashcard'}
              >
                <FlashcardIcon
                  filled={isJustSaved}
                  className="w-[19px] h-[19px] sm:w-[20px] sm:h-[20px] shrink-0"
                />
                <span className="hidden lg:inline">{isJustSaved ? 'Saved' : 'Flashcard'}</span>
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => setShowNotes(true)}
            className="w-9 h-10 sm:w-11 sm:h-11 lg:w-auto lg:px-3 rounded-sm text-white/95 hover:bg-white/15 flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors shrink-0 cursor-pointer active:scale-95"
            title="Add / Save Note"
            aria-label="Add or Save Note"
          >
            <Clipboard className="w-[19px] h-[19px] sm:w-[21px] sm:h-[21px] shrink-0" />
            <span className="hidden lg:inline">Note</span>
          </button>

          <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-white/20 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={handlePrev}
            disabled={currentQIndex === 0}
            className={`w-9 h-10 sm:w-11 sm:h-11 lg:w-auto lg:px-3 rounded-sm flex items-center justify-center gap-1 text-white text-[13px] font-semibold transition-colors shrink-0 cursor-pointer ${
              currentQIndex === 0 ? 'opacity-40 cursor-not-allowed' : 'hover:bg-white/15 active:scale-95'
            }`}
            title="Previous Question (Alt + P)"
            aria-label="Previous Question"
          >
            <ChevronLeft className="w-5 h-5 stroke-[2.6] shrink-0" />
            <span className="hidden lg:inline">Previous</span>
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={currentQIndex === totalQuestions - 1}
            className={`w-9 h-10 sm:w-11 sm:h-11 lg:w-auto lg:px-3.5 rounded-sm text-white flex items-center justify-center gap-1 text-[13px] font-bold transition-colors shrink-0 cursor-pointer ${
              currentQIndex === totalQuestions - 1
                ? 'opacity-40 cursor-not-allowed'
                : 'hover:bg-white/15 active:scale-95'
            }`}
            title="Next Question (Alt + N)"
            aria-label="Next Question"
          >
            <span className="hidden lg:inline">Next</span>
            <ChevronRight className="w-5 h-5 stroke-[2.8] shrink-0" />
          </button>
        </div>
      </footer>

      {/* MODALS */}
      <LabValuesModal isOpen={showLabValues} onClose={() => setShowLabValues(false)} isDark={isDark} />
      <CalculatorModal isOpen={showCalculator} onClose={() => setShowCalculator(false)} isDark={isDark} />
      <QuestionNotesModal
        isOpen={showNotes}
        questionId={currentQuestion.id}
        initialNote={session.notes[currentQuestion.id] || ''}
        onSave={handleSaveNotes}
        onClose={() => setShowNotes(false)}
        isDark={isDark}
      />
      <FeedbackModal isOpen={showFeedback} questionId={currentQuestion.id} onClose={() => setShowFeedback(false)} isDark={isDark} />
      <ShortcutsModal isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} isDark={isDark} />
      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        colorTheme={colorTheme}
        onChangeColorTheme={onChangeColorTheme}
        fontSize={fontSize}
        onChangeFontSize={setFontSize}
        authUser={authUser}
        onOpenAuth={onOpenAuth}
        onLogout={onLogout}
        studyPreferences={studyPreferences}
        onChangeStudyPreferences={onChangeStudyPreferences}
        onNotify={showToast}
      />
      {onAddFlashcard && currentQuestion && (() => {
        const correctEntry = displayOptions.find(
          ({ option }) => option.id === currentQuestion.correctOptionId
        );
        const userEntry = matchedCurrentOption
          ? displayOptions.find(({ option }) => option.id === matchedCurrentOption.id)
          : null;
        const stemMedia = getQuestionMediaByPlacement(currentQuestion, 'stem').find(
          (m) => m.mediaType === 'image' && (m.objectUrl || m.url)
        );
        const resolvedImgUrl =
          stemMedia?.objectUrl || stemMedia?.url || currentQuestion.imageUrl;
        const resolvedImgCaption =
          stemMedia?.caption || currentQuestion.imageCaption;

        return (
          <ConvertQuestionModal
            isOpen={showConvertFlashcard}
            question={currentQuestion}
            optionsWithLabels={displayOptions.map(({ option, label }) => ({
              id: option.id,
              label,
              text: option.text,
              peerPercentage: showPeerStats ? option.peerPercentage : null,
              isCorrect: option.id === currentQuestion.correctOptionId,
            }))}
            correctOptionLabel={
              correctEntry?.label ||
              formatOptionLabel(
                currentQuestion,
                currentQuestion.correctOptionId,
                undefined,
                session.id
              )
            }
            correctOptionText={
              correctEntry?.option.text ||
              findOptionById(currentQuestion, currentQuestion.correctOptionId)?.text ||
              ''
            }
            selectedOptionLabel={userEntry?.label}
            questionNote={session.notes[currentQuestion.id] || ''}
            imageUrl={resolvedImgUrl}
            imageCaption={resolvedImgCaption}
            initialStyle={convertInitialStyle}
            initialHighlightText={convertInitialHighlight}
            existingFlashcards={flashcards}
            onSaveFlashcard={(card) => {
              onAddFlashcard(card);
              const qId = currentQuestion.id;
              setFlashcardSavedPulseId(qId);
              if (flashcardPulseTimerRef.current !== null) {
                window.clearTimeout(flashcardPulseTimerRef.current);
              }
              flashcardPulseTimerRef.current = window.setTimeout(() => {
                setFlashcardSavedPulseId((prev) => (prev === qId ? null : prev));
                flashcardPulseTimerRef.current = null;
              }, 3500);
            }}
            onClose={() => setShowConvertFlashcard(false)}
            onNotify={showToast}
          />
        );
      })()}

      {/* END BLOCK CONFIRMATION */}
      {showEndBlockConfirm && (
        <div
          onClick={() => setShowEndBlockConfirm(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs font-arial-greek"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md bg-white dark:bg-slate-900 p-5 shadow-2xl border border-slate-300 dark:border-slate-700"
          >
            <div className="flex items-center gap-3 mb-3">
              <AlertTriangle className="w-6 h-6 text-amber-500" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">End Practice Review</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-4">
              Submit practice block to calculate your final diagnostic score and record performance metrics?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowEndBlockConfirm(false)}
                className="px-4 py-1.5 text-xs rounded border border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowEndBlockConfirm(false);
                  onFinishTest();
                }}
                className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded"
              >
                End & Calculate Score
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMAGE ZOOM LIGHTBOX MODAL */}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs cursor-zoom-out"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full bg-slate-950 rounded-lg border border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 text-white border-b border-slate-800">
              <span className="text-xs font-bold">
                {zoomedImage.caption || currentQuestion.imageCaption || currentQuestion.highYieldTopic}
              </span>
              <button
                onClick={() => setZoomedImage(null)}
                className="p-1 text-slate-300 hover:text-white rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 flex items-center justify-center max-h-[82vh] overflow-auto bg-black">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.caption || currentQuestion.imageCaption || currentQuestion.highYieldTopic}
                referrerPolicy="no-referrer"
                className="max-h-[76vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
