/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Clock,
  Database,
  Eye,
  Flame,
  HelpCircle,
  Keyboard,
  Link2,
  ListOrdered,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Trophy,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { ExamQuestion } from '../types';
import {
  generateDrillsFromQuestions,
  type GeneratedDrillsPack,
} from '../lib/qbankDrillsGenerator';
import {
  loadDrillsPreferences,
  playDrillSound,
  saveDrillsPreferences,
  type DrillsPreferences,
} from '../lib/drillsPreferences';
import { DrillsAppearanceDrawer } from './DrillsAppearanceDrawer';
import {
  BUBBLE_ROUNDS,
  DRILL_SYSTEMS,
  GUESS_DX_DRILLS,
  MATCH_PAIR_SETS,
  ORDER_STEPS_DRILLS,
  TRUE_FALSE_DRILLS,
  WORD_RECALL_DRILLS,
  shuffleArray,
  type BubbleRound,
  type DrillGameId,
  type DrillSystem,
  type GuessDxDrill,
  type MatchPairSet,
  type OrderStepsDrill,
  type TrueFalseDrill,
  type WordRecallDrill,
} from '../data/drillsData';

interface DrillGameStats {
  bestScore: number;
  bestStreak: number;
  roundsPlayed: number;
  totalCorrect: number;
  totalXp?: number;
}

type DrillsStatsMap = Partial<Record<DrillGameId, DrillGameStats>>;

const STORAGE_KEY_STATS = 'stepflow_drills_stats_v1';

function loadDrillStats(): DrillsStatsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_STATS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DrillsStatsMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDrillStats(stats: DrillsStatsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_STATS, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

function getComboMultiplier(streak: number): number {
  if (streak >= 8) return 2.5;
  if (streak >= 5) return 2;
  if (streak >= 3) return 1.5;
  return 1;
}

function getAccuracyRank(accuracy: number): {
  label: string;
  headline: string;
  badge: string;
  bar: string;
} {
  if (accuracy >= 90) {
    return {
      label: 'Mastery',
      headline: 'Outstanding precision.',
      badge:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
      bar: 'bg-emerald-500',
    };
  }
  if (accuracy >= 75) {
    return {
      label: 'Sharp',
      headline: 'Strong clinical recall.',
      badge:
        'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
      bar: 'bg-sky-500',
    };
  }
  if (accuracy >= 50) {
    return {
      label: 'Progressing',
      headline: 'Solid momentum — keep building.',
      badge:
        'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
      bar: 'bg-amber-500',
    };
  }
  return {
    label: 'Warm-Up',
    headline: 'Review the pearls and run it back.',
    badge:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
    bar: 'bg-rose-500',
  };
}

const SYSTEM_BADGE_STYLES: Record<Exclude<DrillSystem, 'All'>, string> = {
  Cardiology:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/45 dark:text-rose-300 dark:border-rose-800/70',
  Neurology:
    'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/45 dark:text-indigo-300 dark:border-indigo-800/70',
  Pharmacology:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/45 dark:text-emerald-300 dark:border-emerald-800/70',
  Microbiology:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-800/70',
  Renal:
    'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/45 dark:text-sky-300 dark:border-sky-800/70',
  Endocrine:
    'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/45 dark:text-violet-300 dark:border-violet-800/70',
};

const SystemLabel: React.FC<{ system: Exclude<DrillSystem, 'All'> }> = ({ system }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${SYSTEM_BADGE_STYLES[system]}`}
  >
    {system}
  </span>
);

interface GameMeta {
  id: DrillGameId;
  title: string;
  tag: string;
  tagStyle: string;
  subtitle: string;
  accentBar: string;
  icon: React.ComponentType<{ className?: string }>;
  iconTone: string;
}

const DRILL_GAMES: GameMeta[] = [
  {
    id: 'bubble-pop',
    title: 'Bubble Pop',
    tag: 'Arcade Recall',
    tagStyle:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/45 dark:text-sky-300 dark:border-sky-800/70',
    subtitle: 'Burst matching findings and drugs while skipping distractors.',
    accentBar: 'bg-sky-500',
    icon: CircleDot,
    iconTone: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    id: 'true-false',
    title: 'True or False Sprint',
    tag: 'Speed Drill',
    tagStyle:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/45 dark:text-emerald-300 dark:border-emerald-800/70',
    subtitle: 'Rapid-fire clinical statements built for thumb speed.',
    accentBar: 'bg-emerald-500',
    icon: Zap,
    iconTone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'guess-dx',
    title: 'Rapid Diagnose',
    tag: 'Case Clue',
    tagStyle:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/45 dark:text-indigo-300 dark:border-indigo-800/70',
    subtitle: 'Reveal clues one by one — solve early for max points.',
    accentBar: 'bg-indigo-500',
    icon: HelpCircle,
    iconTone: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'match-pairs',
    title: 'Match Pairs',
    tag: 'Association',
    tagStyle:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-800/70',
    subtitle: 'Connect drugs, organisms, stains, and classic signs.',
    accentBar: 'bg-amber-500',
    icon: Link2,
    iconTone: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'word-recall',
    title: 'Term Recall',
    tag: 'Active Spelling',
    tagStyle:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/45 dark:text-rose-300 dark:border-rose-800/70',
    subtitle: 'Spell the high-yield drug, bug, or syndrome from a clue.',
    accentBar: 'bg-rose-500',
    icon: Keyboard,
    iconTone: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'order-steps',
    title: 'Order the Steps',
    tag: 'Protocol',
    tagStyle:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/45 dark:text-violet-300 dark:border-violet-800/70',
    subtitle: 'Sequence acute management protocols step by step.',
    accentBar: 'bg-violet-500',
    icon: ListOrdered,
    iconTone: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  },
];

interface RoundResult {
  score: number;
  correct: number;
  total: number;
  bestStreak: number;
  pearls?: Array<{ title: string; pearl: string }>;
}

interface GameProps<T> {
  items: T[];
  system: DrillSystem;
  prefs: DrillsPreferences;
  onOpenSettings: () => void;
  onFinish: (result: RoundResult) => void;
}

/* =========================================================================
 * Shared Game Status Bar, Pearl Feedback & End-of-Round Progress Card
 * ========================================================================= */

const GameStatusStrip: React.FC<{
  system: Exclude<DrillSystem, 'All'>;
  progressLabel: string;
  progressPct: number;
  accentBar: string;
  score: number;
  streak: number;
  timerLabel?: string;
  rightSlot?: React.ReactNode;
  onOpenSettings?: () => void;
}> = ({
  system,
  progressLabel,
  progressPct,
  accentBar,
  score,
  streak,
  timerLabel,
  rightSlot,
  onOpenSettings,
}) => {
  const combo = getComboMultiplier(streak);
  const clampedPct = Math.max(0, Math.min(100, Math.round(progressPct)));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <SystemLabel system={system} />
          <span className="drill-muted text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {progressLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 text-xs tabular-nums shrink-0">
          {rightSlot}
          {timerLabel && (
            <span className="drill-inner-panel inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] dark:bg-[#171D28] text-slate-700 dark:text-slate-200 font-semibold">
              <Clock className="w-3 h-3 opacity-70" />
              <span>{timerLabel}</span>
            </span>
          )}
          {streak > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 font-bold">
              <Flame className="w-3 h-3" />
              <span>
                {streak}
                {combo > 1 ? ` · ${combo}×` : ''}
              </span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-[#D2DDEA] dark:border-[#2B3D5B] bg-[#EEF3F9] dark:bg-[#1A263A] text-[#324991] dark:text-[#AFC9ED] font-bold">
            {score.toLocaleString()} pts
          </span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Themes and accessibility settings"
              title="Themes & Accessibility"
              className="drill-inner-panel w-7 h-7 rounded-md border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Crisp thin progress bar */}
      <div className="h-1.5 w-full rounded-full bg-[#EAEFF5] dark:bg-[#202836] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${accentBar}`}
          style={{ width: `${clampedPct}%` }}
        />
      </div>
    </div>
  );
};

const PearlBanner: React.FC<{
  ok: boolean;
  headline: string;
  pearl: string;
}> = ({ ok, headline, pearl }) => (
  <div
    className={`rounded-xl border p-3.5 sm:p-4 text-xs sm:text-[13px] leading-relaxed flex items-start gap-2.5 ${
      ok
        ? 'bg-emerald-50/85 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100'
        : 'bg-rose-50/85 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/80 text-rose-950 dark:text-rose-100'
    }`}
  >
    {ok ? (
      <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
    ) : (
      <XCircle className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
    )}
    <div className="space-y-0.5 min-w-0">
      <div className="font-bold">{headline}</div>
      <div className="opacity-90">{pearl}</div>
    </div>
  </div>
);

const RoundSummaryCard: React.FC<{
  game: GameMeta;
  result: RoundResult;
  bestScore: number;
  totalRounds: number;
  totalXp: number;
  isNewBest: boolean;
  xpEarned: number;
  nextGame: GameMeta;
  onReplay: () => void;
  onNextGame: () => void;
  onAllDrills: () => void;
}> = ({
  game,
  result,
  bestScore,
  totalRounds,
  totalXp,
  isNewBest,
  xpEarned,
  nextGame,
  onReplay,
  onNextGame,
  onAllDrills,
}) => {
  const accuracy =
    result.total > 0 ? Math.round((result.correct / result.total) * 100) : 0;
  const rank = getAccuracyRank(accuracy);
  const level = Math.floor(totalXp / 1000) + 1;
  const xpIntoLevel = totalXp % 1000;
  const levelPct = Math.round((xpIntoLevel / 1000) * 100);

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EAEFF5] dark:border-[#202836]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${rank.badge}`}
            >
              {rank.label}
            </span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {game.title} · Round #{totalRounds}
            </span>
            {isNewBest && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
                <Trophy className="w-3 h-3" />
                <span>New Best</span>
              </span>
            )}
          </div>
          <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {rank.headline}
          </h3>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D2DDEA] dark:border-[#2B3D5B] bg-[#EEF3F9] dark:bg-[#1A263A] text-[#324991] dark:text-[#AFC9ED] text-sm font-bold tabular-nums shrink-0 self-start sm:self-center">
          <Award className="w-4 h-4" />
          <span>+{xpEarned} XP</span>
        </div>
      </div>

      {/* Accuracy Progress Meter */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="text-slate-600 dark:text-slate-300">Round accuracy</span>
          <span className="text-slate-900 dark:text-slate-100 tabular-nums">
            {result.correct} / {result.total} ({accuracy}%)
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#EAEFF5] dark:bg-[#202836] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${rank.bar}`}
            style={{ width: `${accuracy}%` }}
          />
        </div>
      </div>

      {/* Key Scoreboard Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="rounded-lg border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#171D28] p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Score
          </div>
          <div className="text-xl font-bold text-[#324991] dark:text-[#AFC9ED] mt-0.5">
            {result.score.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#171D28] p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Best Streak
          </div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">
            {result.bestStreak}
          </div>
        </div>
        <div className="rounded-lg border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#171D28] p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            All-Time Best
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {bestScore.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#171D28] p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Drills Level
          </div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
            Lv {level}
          </div>
        </div>
      </div>

      {/* Cumulative Level Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>Level {level} progress</span>
          <span>
            {xpIntoLevel} / 1,000 XP
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-[#EAEFF5] dark:bg-[#202836] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#324991] dark:bg-[#5E8ED4] transition-all duration-500"
            style={{ width: `${levelPct}%` }}
          />
        </div>
      </div>

      {result.pearls && result.pearls.length > 0 && (
        <div className="pt-4 border-t border-[#EAEFF5] dark:border-[#202836] space-y-2.5">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
            Key pearls to lock in
          </div>
          <ul className="divide-y divide-[#EAEFF5] dark:divide-[#202836]">
            {result.pearls.slice(0, 4).map((p, idx) => (
              <li key={`${p.title}-${idx}`} className="py-2.5 text-xs sm:text-[13px]">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {p.title}:
                </span>{' '}
                <span className="text-slate-600 dark:text-slate-400">{p.pearl}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={onReplay}
          className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Play Again</span>
        </button>
        <button
          type="button"
          onClick={onNextGame}
          className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D2DDEA] dark:border-[#2B3D5B] bg-[#EEF3F9] hover:bg-[#E1EBF5] dark:bg-[#1A263A] dark:hover:bg-[#22314A] text-[#324991] dark:text-[#AFC9ED] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <span>Next: {nextGame.title}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onAllDrills}
          className="min-h-[42px] px-4 py-2 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer transition-colors"
        >
          All Drills
        </button>
      </div>
    </div>
  );
};

/* =========================================================================
 * Game 1: Bubble Pop
 * ========================================================================= */

const BubblePopGame: React.FC<GameProps<BubbleRound>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<BubbleRound[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [roundIdx, setRoundIdx] = useState(0);
  const current = pool[roundIdx];
  const [bubbles, setBubbles] = useState<
    Array<{
      id: string;
      label: string;
      isCorrect: boolean;
      offsetX: number;
      offsetY: number;
      rotate: number;
      sizeClass: string;
      colorTone: string;
    }>
  >([]);
  const [poppedIds, setPoppedIds] = useState<string[]>([]);
  const [shakingId, setShakingId] = useState<string | null>(null);
  const [mistakesInRound, setMistakesInRound] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [totalCorrect, setTotalCorrect] = useState(0);
  const [totalTargets, setTotalTargets] = useState(0);
  const [pearls, setPearls] = useState<Array<{ title: string; pearl: string }>>([]);
  const shakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!current) return;
    const tones = [
      'border-sky-200 dark:border-sky-800/70 bg-sky-50/85 dark:bg-sky-950/40 hover:border-sky-400 text-sky-950 dark:text-sky-100',
      'border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/85 dark:bg-indigo-950/40 hover:border-indigo-400 text-indigo-950 dark:text-indigo-100',
      'border-teal-200 dark:border-teal-800/70 bg-teal-50/85 dark:bg-teal-950/40 hover:border-teal-400 text-teal-950 dark:text-teal-100',
      'border-violet-200 dark:border-violet-800/70 bg-violet-50/85 dark:bg-violet-950/40 hover:border-violet-400 text-violet-950 dark:text-violet-100',
    ];
    const scatterSizes = [
      'px-5 sm:px-6 py-3 sm:py-3.5 min-h-[58px] sm:min-h-[64px]',
      'px-6 sm:px-7 py-3.5 sm:py-4 min-h-[64px] sm:min-h-[70px]',
      'px-5 sm:px-7 py-3 min-h-[56px] sm:min-h-[62px]',
    ];
    const items = shuffleArray([
      ...current.correct.map((label, i) => ({
        id: `${current.id}-c-${i}`,
        label,
        isCorrect: true,
      })),
      ...current.distractors.map((label, i) => ({
        id: `${current.id}-d-${i}`,
        label,
        isCorrect: false,
      })),
    ]).map((b, idx) => {
      // Fixed, organic scatter offsets (breaks vertical/horizontal grid alignment without overlap)
      const offsetX = Math.round((Math.random() * 2 - 1) * 9);
      const offsetY = Math.round((Math.random() * 2 - 1) * 10);
      const rotate = Number(((Math.random() * 2 - 1) * 3.2).toFixed(1));
      return {
        ...b,
        offsetX,
        offsetY,
        rotate,
        sizeClass: scatterSizes[idx % scatterSizes.length],
        colorTone: tones[idx % tones.length],
      };
    });
    setBubbles(items);
    setPoppedIds([]);
    setMistakesInRound(0);
    setShakingId(null);
  }, [current]);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  if (!current) return null;

  const poppedCorrectCount = bubbles.filter(
    (b) => b.isCorrect && poppedIds.includes(b.id)
  ).length;
  const roundDone = poppedCorrectCount >= current.correct.length;
  const pct =
    ((roundIdx + (roundDone ? 1 : poppedCorrectCount / Math.max(1, current.correct.length))) /
      pool.length) *
    100;

  const handlePop = (bubble: (typeof bubbles)[number]) => {
    if (roundDone || poppedIds.includes(bubble.id)) return;
    if (bubble.isCorrect) {
      playDrillSound('pop', prefs.soundEnabled);
      const nextStreak = streak + 1;
      const mult = getComboMultiplier(nextStreak);
      setPoppedIds((prev) => [...prev, bubble.id]);
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      setScore((s) => s + Math.round(100 * mult));
      setTotalCorrect((c) => c + 1);
      setTotalTargets((t) => t + 1);
    } else {
      playDrillSound('wrong', prefs.soundEnabled);
      setStreak(0);
      setMistakesInRound((m) => m + 1);
      setTotalTargets((t) => t + 1);
      setScore((s) => Math.max(0, s - 25));
      setShakingId(bubble.id);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = window.setTimeout(() => setShakingId(null), 380);
    }
  };

  const handleNext = () => {
    const nextPearls = [
      ...pearls,
      { title: current.system, pearl: current.pearl },
    ];
    if (roundIdx + 1 >= pool.length) {
      onFinish({
        score,
        correct: totalCorrect,
        total: Math.max(totalTargets, 1),
        bestStreak,
        pearls: nextPearls,
      });
      return;
    }
    setPearls(nextPearls);
    setRoundIdx((i) => i + 1);
  };

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 space-y-5">
      <GameStatusStrip
        system={current.system}
        progressLabel={`Wave ${roundIdx + 1} / ${pool.length}`}
        progressPct={pct}
        accentBar="bg-sky-500"
        score={score}
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <div className="space-y-2 text-center max-w-2xl mx-auto">
        <p className="drill-readable-text text-base sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug text-balance">
          {current.prompt}
        </p>
        <div className="flex items-center justify-center gap-2 text-xs tabular-nums">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-700 dark:text-emerald-300 font-semibold">
            {poppedCorrectCount} / {current.correct.length} popped
          </span>
          {mistakesInRound > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300 font-semibold">
              {mistakesInRound} missed
            </span>
          )}
        </div>
      </div>

      <div className="drill-inner-panel min-h-[280px] sm:min-h-[340px] rounded-xl border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#0F141D] px-6 py-8 sm:px-8 sm:py-10 flex flex-wrap items-center justify-around gap-x-5 sm:gap-x-7 gap-y-6 sm:gap-y-8 content-center overflow-hidden">
        {bubbles.map((bubble) => {
          const isPopped = poppedIds.includes(bubble.id);
          const isShaking = shakingId === bubble.id;
          return (
            <button
              key={bubble.id}
              type="button"
              onClick={() => handlePop(bubble)}
              disabled={isPopped || roundDone}
              style={{
                transform: `translate(${bubble.offsetX}px, ${bubble.offsetY}px) rotate(${bubble.rotate}deg)`,
              }}
              className={`drill-option-text ${bubble.sizeClass} max-w-full rounded-full border font-semibold transition-colors cursor-pointer select-none ${
                isPopped
                  ? 'drill-bubble-pop border-emerald-500 bg-emerald-500 text-white'
                  : isShaking
                  ? 'drill-shake border-rose-400 dark:border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200'
                  : roundDone && !bubble.isCorrect
                  ? 'opacity-35 border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#131822] text-slate-500 dark:text-slate-400 cursor-default'
                  : `drill-choice-btn ${bubble.colorTone} active:scale-95`
              }`}
            >
              {bubble.label}
            </button>
          );
        })}
      </div>

      {roundDone && (
        <div className="space-y-3">
          <PearlBanner
            ok={mistakesInRound === 0}
            headline={
              mistakesInRound === 0
                ? 'Clean sweep — every matching bubble popped.'
                : `Wave cleared (${mistakesInRound} wrong ${mistakesInRound === 1 ? 'tap' : 'taps'}).`
            }
            pearl={current.pearl}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {roundIdx + 1 >= pool.length ? 'Finish Round' : 'Next Wave'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 * Game 2: True or False Sprint (Right-Thumb Vertical Stack on Bottom Right)
 * ========================================================================= */

const TrueFalseSprintGame: React.FC<GameProps<TrueFalseDrill>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<TrueFalseDrill[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [timedMode, setTimedMode] = useState(prefs.timerDefault === 'timed');
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [total, setTotal] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [pearls, setPearls] = useState<Array<{ title: string; pearl: string }>>([]);

  const current = pool[index];

  const finishNow = useCallback(() => {
    onFinish({
      score,
      correct,
      total: Math.max(total, 1),
      bestStreak,
      pearls,
    });
  }, [score, correct, total, bestStreak, pearls, onFinish]);

  useEffect(() => {
    if (!timedMode) return;
    if (secondsLeft <= 0) {
      finishNow();
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timedMode, secondsLeft, finishNow]);

  const handleNext = useCallback(() => {
    if (index + 1 >= pool.length) {
      finishNow();
      return;
    }
    setAnswered(null);
    setIndex((i) => i + 1);
  }, [index, pool.length, finishNow]);

  const handleGuess = useCallback(
    (value: boolean) => {
      if (!current || answered !== null) return;
      const isRight = value === current.answer;
      playDrillSound(isRight ? 'correct' : 'wrong', prefs.soundEnabled);
      const nextStreak = isRight ? streak + 1 : 0;
      const mult = getComboMultiplier(nextStreak);
      setAnswered(value);
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      if (isRight) {
        setScore((s) => s + Math.round(100 * mult));
        setCorrect((c) => c + 1);
      } else {
        setPearls((prev) => [...prev, { title: current.system, pearl: current.pearl }]);
      }
      setTotal((t) => t + 1);
    },
    [current, answered, streak, prefs.soundEnabled]
  );

  // Auto-advance after correct answer if enabled
  useEffect(() => {
    if (!prefs.autoAdvance || answered === null || !current) return;
    if (answered !== current.answer) return;
    const t = window.setTimeout(() => {
      handleNext();
    }, 950);
    return () => window.clearTimeout(t);
  }, [prefs.autoAdvance, answered, current, handleNext]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (answered === null) {
        if (e.key === 'f' || e.key === 'F' || e.key === 'ArrowDown') {
          e.preventDefault();
          handleGuess(false);
        } else if (e.key === 't' || e.key === 'T' || e.key === 'ArrowUp') {
          e.preventDefault();
          handleGuess(true);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answered, handleGuess, handleNext]);

  if (!current) return null;
  const isRight = answered !== null && answered === current.answer;
  const pct = ((index + (answered !== null ? 1 : 0)) / pool.length) * 100;

  return (
    <div className="pb-44">
      <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 flex flex-col gap-5">
        <GameStatusStrip
          system={current.system}
          progressLabel={`${index + 1} / ${pool.length}`}
          progressPct={pct}
          accentBar="bg-emerald-500"
          score={score}
          streak={streak}
          timerLabel={timedMode ? `${secondsLeft}s` : undefined}
          onOpenSettings={onOpenSettings}
          rightSlot={
            <button
              type="button"
              onClick={() => {
                setTimedMode((t) => !t);
                setSecondsLeft(60);
              }}
              className="drill-inner-panel h-6 px-2 rounded-md border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] dark:bg-[#171D28] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Timer className="w-3 h-3" />
              <span>{timedMode ? '60s' : 'Calm'}</span>
            </button>
          }
        />

        {/* Statement Card */}
        <div className="drill-inner-panel min-h-[180px] sm:min-h-[210px] rounded-xl border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#0F141D] p-6 sm:p-8 flex flex-col items-center justify-center text-center">
          <p className="drill-readable-text text-base sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-relaxed max-w-2xl text-balance">
            {current.statement}
          </p>
        </div>

        {answered !== null && (
          <PearlBanner
            ok={isRight}
            headline={
              isRight
                ? `Correct — ${current.answer ? 'True' : 'False'}.`
                : `Incorrect — the answer is ${current.answer ? 'True' : 'False'}.`
            }
            pearl={current.pearl}
          />
        )}

        {prefs.showHints && (
          <div className="drill-muted hidden sm:block text-xs text-slate-400 dark:text-slate-500 pt-1">
            Keys: <span className="font-semibold">T</span> / <span className="font-semibold">↑</span> True · <span className="font-semibold">F</span> / <span className="font-semibold">↓</span> False
          </div>
        )}
      </div>

      {/* Fixed Bottom-Edge Vertically Stacked Thumb Controls (Right or Left Handed) */}
      <div
        className={`fixed ${
          prefs.leftHandedControls ? 'left-4' : 'right-4'
        } bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 w-[164px] sm:w-[204px] flex flex-col gap-2.5`}
      >
        {answered !== null ? (
          <button
            type="button"
            onClick={handleNext}
            className={`drill-accent-btn w-full ${
              prefs.largeTargets ? 'min-h-[68px]' : 'min-h-[60px]'
            } px-5 rounded-xl bg-[#324991] hover:bg-[#273a75] text-white text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-md`}
          >
            <span>{index + 1 >= pool.length ? 'Finish' : 'Next'}</span>
            <ArrowRight className="w-4.5 h-4.5" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => handleGuess(true)}
              className={`w-full ${
                prefs.largeTargets ? 'min-h-[68px]' : 'min-h-[60px]'
              } rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-[#0F2A22] dark:hover:bg-[#14372C] active:scale-[0.98] text-emerald-800 dark:text-emerald-200 text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md`}
            >
              <Check className="w-4.5 h-4.5 stroke-[2.6]" />
              <span>True</span>
            </button>
            <button
              type="button"
              onClick={() => handleGuess(false)}
              className={`w-full ${
                prefs.largeTargets ? 'min-h-[68px]' : 'min-h-[60px]'
              } rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 hover:bg-rose-100 dark:bg-[#2C141A] dark:hover:bg-[#3A1A22] active:scale-[0.98] text-rose-800 dark:text-rose-200 text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md`}
            >
              <X className="w-4.5 h-4.5 stroke-[2.6]" />
              <span>False</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/* =========================================================================
 * Game 3: Rapid Diagnose (Progressive Clue Reveal)
 * ========================================================================= */

const GuessDxGame: React.FC<GameProps<GuessDxDrill>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<GuessDxDrill[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [index, setIndex] = useState(0);
  const [cluesShown, setCluesShown] = useState(1);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [pearls, setPearls] = useState<Array<{ title: string; pearl: string }>>([]);

  const current = pool[index];
  if (!current) return null;

  const potentialPoints = Math.max(100, (5 - cluesShown) * 100);
  const isCorrect = picked === current.correctIndex;
  const pct = ((index + (picked !== null ? 1 : 0)) / pool.length) * 100;

  const handlePick = (optIdx: number) => {
    if (picked !== null) return;
    setPicked(optIdx);
    const ok = optIdx === current.correctIndex;
    playDrillSound(ok ? 'correct' : 'wrong', prefs.soundEnabled);
    const nextStreak = ok ? streak + 1 : 0;
    const mult = getComboMultiplier(nextStreak);
    setStreak(nextStreak);
    setBestStreak((b) => Math.max(b, nextStreak));
    if (ok) {
      setScore((s) => s + Math.round(potentialPoints * mult));
      setCorrect((c) => c + 1);
    } else {
      setPearls((prev) => [
        ...prev,
        { title: current.options[current.correctIndex], pearl: current.pearl },
      ]);
    }
  };

  const handleNext = () => {
    if (index + 1 >= pool.length) {
      onFinish({ score, correct, total: pool.length, bestStreak, pearls });
      return;
    }
    setIndex((i) => i + 1);
    setCluesShown(1);
    setPicked(null);
  };

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 space-y-5">
      <GameStatusStrip
        system={current.system}
        progressLabel={`Case ${index + 1} / ${pool.length}`}
        progressPct={pct}
        accentBar="bg-indigo-500"
        score={score}
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Clues revealed:{' '}
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
              {cluesShown} / 4
            </strong>
          </span>
          {picked === null && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-300 font-bold tabular-nums">
              +{potentialPoints} pts
            </span>
          )}
        </div>

        <ol className="drill-inner-panel divide-y divide-[#EAEFF5] dark:divide-[#202836] rounded-xl border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#0F141D] px-4">
          {current.clues.slice(0, picked !== null ? 4 : cluesShown).map((clue, i) => (
            <li
              key={i}
              className="drill-readable-text py-3 text-sm text-slate-800 dark:text-slate-100 leading-relaxed flex gap-3"
            >
              <span className="w-5 h-5 rounded-md bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold inline-flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                {i + 1}
              </span>
              <span>{clue}</span>
            </li>
          ))}
        </ol>

        {picked === null && cluesShown < 4 && (
          <button
            type="button"
            onClick={() => setCluesShown((c) => Math.min(4, c + 1))}
            className="h-9 px-3.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 hover:bg-indigo-100/80 dark:bg-indigo-950/35 dark:hover:bg-indigo-900/45 text-xs font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Reveal next clue (−100 pts)</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {current.options.map((opt, idx) => {
          const isAnswer = idx === current.correctIndex;
          const isSelected = idx === picked;
          return (
            <button
              key={opt}
              type="button"
              disabled={picked !== null}
              onClick={() => handlePick(idx)}
              className={`drill-option-text min-h-[52px] px-4 py-3 rounded-lg border text-left font-semibold transition-colors cursor-pointer disabled:cursor-default ${
                picked === null
                  ? 'drill-choice-btn border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#171D28] hover:border-[#324991] dark:hover:border-[#5E8ED4] hover:bg-[#EEF3F9] dark:hover:bg-[#1D2534] text-slate-900 dark:text-slate-100'
                  : isAnswer
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100'
                  : isSelected
                  ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
                  : 'opacity-45 border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#131822] text-slate-500'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {picked !== null && (
        <div className="space-y-3">
          <PearlBanner
            ok={isCorrect}
            headline={
              isCorrect
                ? `Solved on clue ${cluesShown} — ${current.options[current.correctIndex]}`
                : `Answer: ${current.options[current.correctIndex]}`
            }
            pearl={current.pearl}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {index + 1 >= pool.length ? 'Finish Round' : 'Next Case'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 * Game 4: Match Pairs
 * ========================================================================= */

const MatchPairsGame: React.FC<GameProps<MatchPairSet>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<MatchPairSet[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [setIdx, setSetIdx] = useState(0);
  const current = pool[setIdx];

  const [leftItems, setLeftItems] = useState<string[]>([]);
  const [rightItems, setRightItems] = useState<string[]>([]);
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [matchedLefts, setMatchedLefts] = useState<string[]>([]);
  const [wrongPair, setWrongPair] = useState<{ left: string; right: string } | null>(null);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [hits, setHits] = useState(0);
  const wrongTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!current) return;
    setLeftItems(shuffleArray(current.pairs.map((p) => p.left)));
    setRightItems(shuffleArray(current.pairs.map((p) => p.right)));
    setSelectedLeft(null);
    setMatchedLefts([]);
    setWrongPair(null);
  }, [current]);

  useEffect(() => {
    return () => {
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
    };
  }, []);

  if (!current) return null;

  const pairMap = new Map(current.pairs.map((p) => [p.left, p.right]));
  const matchedRights = new Set(
    matchedLefts.map((l) => pairMap.get(l)).filter(Boolean) as string[]
  );
  const setDone = matchedLefts.length >= current.pairs.length;
  const pct =
    ((setIdx + matchedLefts.length / Math.max(1, current.pairs.length)) / pool.length) *
    100;

  const handlePickRight = (right: string) => {
    if (!selectedLeft || matchedRights.has(right)) return;
    setAttempts((a) => a + 1);
    if (pairMap.get(selectedLeft) === right) {
      playDrillSound('correct', prefs.soundEnabled);
      const nextStreak = streak + 1;
      const mult = getComboMultiplier(nextStreak);
      setMatchedLefts((prev) => [...prev, selectedLeft]);
      setSelectedLeft(null);
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      setScore((s) => s + Math.round(120 * mult));
      setHits((h) => h + 1);
    } else {
      playDrillSound('wrong', prefs.soundEnabled);
      setStreak(0);
      setWrongPair({ left: selectedLeft, right });
      setScore((s) => Math.max(0, s - 20));
      if (wrongTimerRef.current !== null) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => {
        setWrongPair(null);
        setSelectedLeft(null);
      }, 420);
    }
  };

  const handleNext = () => {
    if (setIdx + 1 >= pool.length) {
      onFinish({
        score,
        correct: hits,
        total: Math.max(attempts, 1),
        bestStreak,
      });
      return;
    }
    setSetIdx((i) => i + 1);
  };

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 space-y-5">
      <GameStatusStrip
        system={current.system}
        progressLabel={`${current.title} · ${setIdx + 1} / ${pool.length}`}
        progressPct={pct}
        accentBar="bg-amber-500"
        score={score}
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
        Tap a term on the left, then select its matching partner on the right.
      </p>

      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        <div className="space-y-2">
          {leftItems.map((left) => {
            const matched = matchedLefts.includes(left);
            const selected = selectedLeft === left;
            const isWrong = wrongPair?.left === left;
            return (
              <button
                key={left}
                type="button"
                disabled={matched}
                onClick={() => setSelectedLeft(left)}
                className={`drill-option-text w-full min-h-[52px] px-3.5 py-2.5 rounded-lg border text-left font-semibold transition-colors cursor-pointer disabled:cursor-default ${
                  matched
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/75 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : isWrong
                    ? 'drill-shake border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    : selected
                    ? 'border-amber-500 dark:border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                    : 'drill-choice-btn border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-slate-900 dark:text-slate-100'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span>{left}</span>
                  {matched && <Check className="w-3.5 h-3.5 shrink-0" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          {rightItems.map((right) => {
            const matched = matchedRights.has(right);
            const isWrong = wrongPair?.right === right;
            return (
              <button
                key={right}
                type="button"
                disabled={matched || !selectedLeft}
                onClick={() => handlePickRight(right)}
                className={`drill-option-text w-full min-h-[52px] px-3.5 py-2.5 rounded-lg border text-left font-semibold transition-colors cursor-pointer disabled:cursor-default ${
                  matched
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/75 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : isWrong
                    ? 'drill-shake border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    : selectedLeft
                    ? 'drill-choice-btn border-[#DCE0E8] dark:border-[#232B38] bg-white hover:border-amber-500 hover:bg-amber-50/60 dark:bg-[#131822] dark:hover:border-amber-500/70 dark:hover:bg-amber-950/25 text-slate-900 dark:text-slate-100'
                    : 'drill-choice-btn opacity-75 border-[#EAEFF5] dark:border-[#202836] bg-white/70 dark:bg-[#131822] text-slate-600 dark:text-slate-400'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span>{right}</span>
                  {matched && <Check className="w-3.5 h-3.5 shrink-0" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {setDone && (
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#EAEFF5] dark:border-[#202836]">
          <div className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>All pairs matched</span>
          </div>
          <button
            type="button"
            onClick={handleNext}
            className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            {setIdx + 1 >= pool.length ? 'Finish Round' : 'Next Board'}
          </button>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 * Game 5: Term Recall (Scrambled Letter Tiles)
 * ========================================================================= */

const WordRecallGame: React.FC<GameProps<WordRecallDrill>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<WordRecallDrill[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [index, setIndex] = useState(0);
  const current = pool[index];
  const [tiles, setTiles] = useState<Array<{ id: number; ch: string }>>([]);
  const [pickedIds, setPickedIds] = useState<number[]>([]);
  const [hintShown, setHintShown] = useState(false);
  const [status, setStatus] = useState<'playing' | 'solved' | 'skipped'>('playing');
  const [wrongFlash, setWrongFlash] = useState(false);
  const [score, setScore] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [pearls, setPearls] = useState<Array<{ title: string; pearl: string }>>([]);

  useEffect(() => {
    if (!current) return;
    setTiles(
      shuffleArray(current.answer.split('').map((ch, id) => ({ id, ch })))
    );
    setPickedIds([]);
    setHintShown(false);
    setStatus('playing');
    setWrongFlash(false);
  }, [current]);

  const assembled = pickedIds
    .map((id) => tiles.find((t) => t.id === id)?.ch || '')
    .join('');

  const handleTapTile = useCallback(
    (tileId: number) => {
      if (!current || status !== 'playing' || pickedIds.includes(tileId)) return;
      playDrillSound('tap', prefs.soundEnabled);
      const nextIds = [...pickedIds, tileId];
      setPickedIds(nextIds);
      if (nextIds.length === current.answer.length) {
        const word = nextIds
          .map((id) => tiles.find((t) => t.id === id)?.ch || '')
          .join('');
        if (word === current.answer) {
          playDrillSound('correct', prefs.soundEnabled);
          const nextStreak = streak + 1;
          const mult = getComboMultiplier(nextStreak);
          setStatus('solved');
          setStreak(nextStreak);
          setBestStreak((b) => Math.max(b, nextStreak));
          setCorrect((c) => c + 1);
          setScore((s) => s + Math.round((hintShown ? 150 : 250) * mult));
        } else {
          playDrillSound('wrong', prefs.soundEnabled);
          setWrongFlash(true);
          window.setTimeout(() => {
            setWrongFlash(false);
            setPickedIds([]);
          }, 420);
        }
      }
    },
    [current, status, pickedIds, tiles, streak, hintShown, prefs.soundEnabled]
  );

  const handleBackspace = useCallback(() => {
    if (status !== 'playing') return;
    setPickedIds((prev) => prev.slice(0, -1));
  }, [status]);

  const handleRevealNextLetter = () => {
    if (!current || status !== 'playing') return;
    setHintShown(true);
    const prefixMatches = current.answer.startsWith(assembled);
    const baseIds = prefixMatches ? pickedIds : [];
    const targetPos = baseIds.length;
    if (targetPos >= current.answer.length) return;
    const charToPick = current.answer[targetPos];
    const matchTile = tiles.find(
      (t) => t.ch === charToPick && !baseIds.includes(t.id)
    );
    if (!matchTile) return;
    const nextIds = [...baseIds, matchTile.id];
    setPickedIds(nextIds);
    if (nextIds.length === current.answer.length) {
      setStatus('solved');
      setCorrect((c) => c + 1);
      setStreak((s) => {
        const ns = s + 1;
        setBestStreak((b) => Math.max(b, ns));
        return ns;
      });
      setScore((s) => s + 100);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!current || status !== 'playing') return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }
      if (/^[a-zA-Z]$/.test(e.key)) {
        const ch = e.key.toUpperCase();
        const available = tiles.find(
          (t) => t.ch === ch && !pickedIds.includes(t.id)
        );
        if (available) handleTapTile(available.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, status, tiles, pickedIds, handleTapTile, handleBackspace]);

  if (!current) return null;
  const pct = ((index + (status !== 'playing' ? 1 : 0)) / pool.length) * 100;

  const handleSkip = () => {
    setStatus('skipped');
    setStreak(0);
    setPearls((prev) => [
      ...prev,
      { title: current.displayAnswer, pearl: current.pearl },
    ]);
  };

  const handleNext = () => {
    if (index + 1 >= pool.length) {
      onFinish({ score, correct, total: pool.length, bestStreak, pearls });
      return;
    }
    setIndex((i) => i + 1);
  };

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 space-y-5">
      <GameStatusStrip
        system={current.system}
        progressLabel={`Word ${index + 1} / ${pool.length}`}
        progressPct={pct}
        accentBar="bg-rose-500"
        score={score}
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <div className="drill-inner-panel rounded-xl border border-[#EAEFF5] dark:border-[#202836] bg-[#F7F8FA] dark:bg-[#0F141D] p-5 text-center space-y-1.5">
        <p className="drill-readable-text text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed max-w-2xl mx-auto">
          {current.clue}
        </p>
        {hintShown && (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
            {current.hint}
          </p>
        )}
      </div>

      <div
        className={`flex flex-wrap justify-center gap-1.5 sm:gap-2 ${
          wrongFlash ? 'drill-shake' : ''
        }`}
      >
        {current.answer.split('').map((_, idx) => {
          const id = pickedIds[idx];
          const ch = id !== undefined ? tiles.find((t) => t.id === id)?.ch : '';
          return (
            <button
              key={idx}
              type="button"
              disabled={status !== 'playing' || id === undefined}
              onClick={() => {
                if (id !== undefined) {
                  setPickedIds((prev) => prev.filter((p) => p !== id));
                }
              }}
              className={`w-9 h-11 sm:w-10 sm:h-12 rounded-lg border text-base font-bold tabular-nums inline-flex items-center justify-center transition-colors ${
                status === 'solved'
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : status === 'skipped'
                  ? 'border-slate-300 dark:border-slate-700 bg-[#F3F4F6] dark:bg-[#171D28] text-slate-600 dark:text-slate-300'
                  : wrongFlash
                  ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
                  : ch
                  ? 'border-rose-400 dark:border-rose-500 bg-rose-50 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200 cursor-pointer'
                  : 'border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#0F141D] text-slate-400'
              }`}
            >
              {status === 'skipped' ? current.answer[idx] : ch}
            </button>
          );
        })}
      </div>

      {status === 'playing' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-center gap-2 max-w-xl mx-auto">
            {tiles.map((tile) => {
              const used = pickedIds.includes(tile.id);
              return (
                <button
                  key={tile.id}
                  type="button"
                  disabled={used}
                  onClick={() => handleTapTile(tile.id)}
                  className={`w-11 h-11 sm:w-12 sm:h-12 rounded-lg border text-base font-bold transition-colors cursor-pointer disabled:cursor-default ${
                    used
                      ? 'opacity-25 border-[#EAEFF5] dark:border-[#202836] bg-[#F3F4F6] dark:bg-[#0F141D] text-slate-400'
                      : 'drill-choice-btn border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] hover:border-[#324991] dark:hover:border-[#5E8ED4] text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {tile.ch}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleBackspace}
              disabled={pickedIds.length === 0}
              className="drill-choice-btn h-9 px-3.5 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setPickedIds([])}
              disabled={pickedIds.length === 0}
              className="drill-choice-btn h-9 px-3.5 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleRevealNextLetter}
              className="h-9 px-3.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-xs font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
            >
              Hint Letter
            </button>
            <button
              type="button"
              onClick={handleSkip}
              className="drill-choice-btn h-9 px-3.5 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-white hover:bg-[#F7F8FA] dark:bg-[#131822] dark:hover:bg-[#171D28] text-xs font-semibold text-slate-500 dark:text-slate-400 cursor-pointer"
            >
              Show Answer
            </button>
          </div>
        </div>
      )}

      {status !== 'playing' && (
        <div className="space-y-3">
          <PearlBanner
            ok={status === 'solved'}
            headline={
              status === 'solved'
                ? `${current.displayAnswer} — exact recall.`
                : `Answer: ${current.displayAnswer}`
            }
            pearl={current.pearl}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {index + 1 >= pool.length ? 'Finish Round' : 'Next Word'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 * Game 6: Order the Steps (Clinical Sequence)
 * ========================================================================= */

const OrderStepsGame: React.FC<GameProps<OrderStepsDrill>> = ({ items, system, prefs, onOpenSettings, onFinish }) => {
  const pool = useMemo<OrderStepsDrill[]>(() => {
    const filtered =
      system === 'All'
        ? items
        : items.filter((r) => r.system === system);
    return shuffleArray(filtered.length > 0 ? filtered : items);
  }, [items, system]);

  const [index, setIndex] = useState(0);
  const current = pool[index];
  const [shuffled, setShuffled] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [pearls, setPearls] = useState<Array<{ title: string; pearl: string }>>([]);

  useEffect(() => {
    if (!current) return;
    setShuffled(shuffleArray(current.steps));
    setChosen([]);
    setSubmitted(false);
  }, [current]);

  if (!current) return null;

  const isExact =
    chosen.length === current.steps.length &&
    chosen.every((step, i) => step === current.steps[i]);
  const pct = ((index + (submitted ? 1 : 0)) / pool.length) * 100;

  const handleSelect = (step: string) => {
    if (submitted) return;
    if (chosen.includes(step)) {
      setChosen((prev) => prev.filter((s) => s !== step));
    } else {
      setChosen((prev) => [...prev, step]);
    }
  };

  const handleCheck = () => {
    if (chosen.length !== current.steps.length || submitted) return;
    setSubmitted(true);
    const ok = chosen.every((step, i) => step === current.steps[i]);
    playDrillSound(ok ? 'correct' : 'wrong', prefs.soundEnabled);
    if (ok) {
      const nextStreak = streak + 1;
      const mult = getComboMultiplier(nextStreak);
      setStreak(nextStreak);
      setBestStreak((b) => Math.max(b, nextStreak));
      setScore((s) => s + Math.round(250 * mult));
      setCorrect((c) => c + 1);
    } else {
      setStreak(0);
      setPearls((prev) => [...prev, { title: current.title, pearl: current.pearl }]);
    }
  };

  const handleNext = () => {
    if (index + 1 >= pool.length) {
      onFinish({ score, correct, total: pool.length, bestStreak, pearls });
      return;
    }
    setIndex((i) => i + 1);
  };

  return (
    <div className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-4 sm:p-6 space-y-5">
      <GameStatusStrip
        system={current.system}
        progressLabel={`Protocol ${index + 1} / ${pool.length}`}
        progressPct={pct}
        accentBar="bg-violet-500"
        score={score}
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <div className="space-y-1.5">
        <h4 className="drill-readable-text text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
          {current.title}
        </h4>
        <p className="drill-muted text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          {current.prompt}
        </p>
      </div>

      <div className="space-y-2.5">
        {shuffled.map((step) => {
          const orderIdx = chosen.indexOf(step);
          const isChosen = orderIdx !== -1;
          const correctPos = current.steps.indexOf(step);
          const slotRight = submitted && orderIdx === correctPos;
          return (
            <button
              key={step}
              type="button"
              disabled={submitted}
              onClick={() => handleSelect(step)}
              className={`drill-option-text w-full min-h-[54px] px-4 py-3 rounded-lg border text-left font-medium flex items-center justify-between gap-3 transition-colors cursor-pointer disabled:cursor-default ${
                submitted
                  ? slotRight
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100'
                    : 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
                  : isChosen
                  ? 'border-violet-400 dark:border-violet-500 bg-violet-50 dark:bg-violet-950/35 text-slate-900 dark:text-slate-100'
                  : 'drill-choice-btn border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-slate-800 dark:text-slate-200'
              }`}
            >
              <span>{step}</span>
              <span className="shrink-0 w-7 h-7 rounded-md border border-current/25 inline-flex items-center justify-center text-xs font-bold tabular-nums">
                {submitted ? correctPos + 1 : isChosen ? orderIdx + 1 : '·'}
              </span>
            </button>
          );
        })}
      </div>

      {!submitted ? (
        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setChosen([])}
            disabled={chosen.length === 0}
            className="h-10 px-4 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-[#F7F8FA] hover:bg-[#EEF3F9] dark:bg-[#171D28] dark:hover:bg-[#1D2534] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            Reset Order
          </button>
          <button
            type="button"
            disabled={chosen.length !== current.steps.length}
            onClick={handleCheck}
            className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold disabled:opacity-45 cursor-pointer transition-colors"
          >
            Check Sequence
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <PearlBanner
            ok={isExact}
            headline={
              isExact
                ? 'Exact sequence locked in.'
                : 'Correct order shown by the numbers on the right.'
            }
            pearl={current.pearl}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="drill-accent-btn min-h-[42px] px-5 py-2 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {index + 1 >= pool.length ? 'Finish Round' : 'Next Protocol'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 * Main Drills Hub View
 * ========================================================================= */

interface DrillQBankOption {
  slug: string;
  name: string;
  questionCount: number;
}

interface DrillsViewProps {
  onNotify?: (msg: string) => void;
  onActiveDrillChange?: (title: string | null) => void;
  onScrollToTop?: () => void;
  onRegisterExitDrill?: (fn: (() => void) | null) => void;
  availableQbanks?: DrillQBankOption[];
  activeQBankSlug?: string | null;
  activeQBankQuestions?: ExamQuestion[];
  onLoadQBankQuestions?: (slug: string) => Promise<ExamQuestion[]>;
  openAppearanceSignal?: number;
}

const BUILTIN_QBANK_SLUG = '__builtin__';

export const DrillsView: React.FC<DrillsViewProps> = ({
  onNotify,
  onActiveDrillChange,
  onScrollToTop,
  onRegisterExitDrill,
  availableQbanks = [],
  activeQBankSlug = null,
  activeQBankQuestions = [],
  onLoadQBankQuestions,
  openAppearanceSignal = 0,
}) => {
  const hasInitializedQBankRef = useRef(false);
  const [selectedQBankSlug, setSelectedQBankSlug] = useState<string>(() => {
    if (
      activeQBankSlug &&
      availableQbanks.some(
        (b) => b.slug.toLowerCase() === activeQBankSlug.toLowerCase()
      )
    ) {
      hasInitializedQBankRef.current = true;
      return activeQBankSlug;
    }
    return BUILTIN_QBANK_SLUG;
  });
  const [qbankQuestions, setQbankQuestions] = useState<ExamQuestion[]>(() =>
    selectedQBankSlug !== BUILTIN_QBANK_SLUG ? activeQBankQuestions : []
  );
  const [loadingQbank, setLoadingQbank] = useState(false);

  const [prefs, setPrefs] = useState<DrillsPreferences>(() =>
    loadDrillsPreferences()
  );
  const [showAppearance, setShowAppearance] = useState(false);

  useEffect(() => {
    if (openAppearanceSignal > 0) {
      setShowAppearance(true);
    }
  }, [openAppearanceSignal]);

  const handleChangePrefs = useCallback((next: DrillsPreferences) => {
    setPrefs(next);
    saveDrillsPreferences(next);
  }, []);

  const [selectedSystem, setSelectedSystem] = useState<DrillSystem>('All');
  const [activeGame, setActiveGame] = useState<DrillGameId | null>(null);
  const [roundSeed, setRoundSeed] = useState(0);
  const [summary, setSummary] = useState<{
    gameId: DrillGameId;
    result: RoundResult;
    isNewBest: boolean;
    xpEarned: number;
  } | null>(null);
  const [stats, setStats] = useState<DrillsStatsMap>(() => loadDrillStats());

  // Sync default selection once activeQBankSlug / availableQbanks finishes loading
  useEffect(() => {
    if (hasInitializedQBankRef.current) return;
    if (
      activeQBankSlug &&
      availableQbanks.some(
        (b) => b.slug.toLowerCase() === activeQBankSlug.toLowerCase()
      )
    ) {
      hasInitializedQBankRef.current = true;
      setSelectedQBankSlug(activeQBankSlug);
    }
  }, [activeQBankSlug, availableQbanks]);

  // Load questions whenever selected QBank changes
  useEffect(() => {
    let cancelled = false;
    if (selectedQBankSlug === BUILTIN_QBANK_SLUG) {
      setQbankQuestions([]);
      setLoadingQbank(false);
      return;
    }
    if (
      activeQBankSlug &&
      selectedQBankSlug.toLowerCase() === activeQBankSlug.toLowerCase() &&
      activeQBankQuestions.length > 0
    ) {
      setQbankQuestions(activeQBankQuestions);
      setLoadingQbank(false);
      return;
    }
    if (!onLoadQBankQuestions) {
      setQbankQuestions([]);
      setLoadingQbank(false);
      return;
    }
    setLoadingQbank(true);
    onLoadQBankQuestions(selectedQBankSlug)
      .then((qs) => {
        if (!cancelled) setQbankQuestions(qs);
      })
      .catch(() => {
        if (!cancelled) {
          setQbankQuestions([]);
          onNotify?.('Could not load questions from that QBank.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingQbank(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    selectedQBankSlug,
    activeQBankSlug,
    activeQBankQuestions,
    onLoadQBankQuestions,
    onNotify,
  ]);

  // Build active drills pack from the selected QBank (falling back per-game to built-in only if empty)
  const generatedPack = useMemo<GeneratedDrillsPack | null>(() => {
    if (selectedQBankSlug === BUILTIN_QBANK_SLUG || qbankQuestions.length === 0) {
      return null;
    }
    return generateDrillsFromQuestions(qbankQuestions);
  }, [selectedQBankSlug, qbankQuestions]);

  const activePack = useMemo(
    () => ({
      systems:
        generatedPack && generatedPack.systems.length > 1
          ? generatedPack.systems
          : DRILL_SYSTEMS,
      bubbles:
        generatedPack && generatedPack.bubbles.length > 0
          ? generatedPack.bubbles
          : BUBBLE_ROUNDS,
      trueFalse:
        generatedPack && generatedPack.trueFalse.length > 0
          ? generatedPack.trueFalse
          : TRUE_FALSE_DRILLS,
      guessDx:
        generatedPack && generatedPack.guessDx.length > 0
          ? generatedPack.guessDx
          : GUESS_DX_DRILLS,
      matchPairs:
        generatedPack && generatedPack.matchPairs.length > 0
          ? generatedPack.matchPairs
          : MATCH_PAIR_SETS,
      wordRecall:
        generatedPack && generatedPack.wordRecall.length > 0
          ? generatedPack.wordRecall
          : WORD_RECALL_DRILLS,
      orderSteps:
        generatedPack && generatedPack.orderSteps.length > 0
          ? generatedPack.orderSteps
          : ORDER_STEPS_DRILLS,
    }),
    [generatedPack]
  );

  const selectedQBankMeta = useMemo(
    () =>
      availableQbanks.find(
        (b) => b.slug.toLowerCase() === selectedQBankSlug.toLowerCase()
      ) || null,
    [availableQbanks, selectedQBankSlug]
  );

  const scrollTop = useCallback(() => {
    onScrollToTop?.();
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [onScrollToTop]);

  // Sync active game title to TopBar
  useEffect(() => {
    if (!activeGame) {
      onActiveDrillChange?.(null);
      return;
    }
    const meta = DRILL_GAMES.find((g) => g.id === activeGame);
    onActiveDrillChange?.(meta ? meta.title : null);
  }, [activeGame, onActiveDrillChange]);

  // Register swipe-back handler so leaving an active game returns to the Drills hub
  useEffect(() => {
    if (!onRegisterExitDrill) return;
    if (activeGame) {
      onRegisterExitDrill(() => {
        setSummary(null);
        setActiveGame(null);
      });
    } else {
      onRegisterExitDrill(null);
    }
    return () => {
      onRegisterExitDrill(null);
    };
  }, [activeGame, onRegisterExitDrill]);

  // Clear TopBar override on unmount
  useEffect(() => {
    return () => {
      onActiveDrillChange?.(null);
    };
  }, [onActiveDrillChange]);

  // Always start game and summary views cleanly at the top
  useEffect(() => {
    scrollTop();
  }, [activeGame, roundSeed, summary, scrollTop]);

  const aggregate = useMemo(() => {
    let rounds = 0;
    let bestStreak = 0;
    let mastered = 0;
    let totalXp = 0;
    for (const s of Object.values(stats)) {
      if (!s) continue;
      rounds += s.roundsPlayed;
      bestStreak = Math.max(bestStreak, s.bestStreak);
      mastered += s.totalCorrect;
      totalXp += s.totalXp ?? s.totalCorrect * 40;
    }
    const level = Math.floor(totalXp / 1000) + 1;
    const xpPct = Math.round(((totalXp % 1000) / 1000) * 100);
    return { rounds, bestStreak, mastered, totalXp, level, xpPct };
  }, [stats]);

  const handleStart = (gameId: DrillGameId) => {
    setSummary(null);
    setRoundSeed((s) => s + 1);
    setActiveGame(gameId);
    scrollTop();
  };

  const handleFinish = useCallback(
    (gameId: DrillGameId, result: RoundResult) => {
      const accuracy =
        result.total > 0 ? result.correct / result.total : 0;
      const xpEarned = Math.max(
        25,
        Math.round(result.score * 0.25 + accuracy * 120)
      );
      let isNewBest = false;
      setStats((prev) => {
        const existing = prev[gameId] || {
          bestScore: 0,
          bestStreak: 0,
          roundsPlayed: 0,
          totalCorrect: 0,
          totalXp: 0,
        };
        isNewBest = result.score > existing.bestScore;
        const next: DrillsStatsMap = {
          ...prev,
          [gameId]: {
            bestScore: Math.max(existing.bestScore, result.score),
            bestStreak: Math.max(existing.bestStreak, result.bestStreak),
            roundsPlayed: existing.roundsPlayed + 1,
            totalCorrect: existing.totalCorrect + result.correct,
            totalXp: (existing.totalXp ?? existing.totalCorrect * 40) + xpEarned,
          },
        };
        saveDrillStats(next);
        return next;
      });
      if (isNewBest && result.score > 0) {
        onNotify?.(
          `New best in ${DRILL_GAMES.find((g) => g.id === gameId)?.title || 'Drill'}: ${result.score.toLocaleString()} pts`
        );
      }
      playDrillSound('complete', prefs.soundEnabled);
      setSummary({ gameId, result, isNewBest, xpEarned });
    },
    [onNotify, prefs.soundEnabled]
  );

  const themeDataAttrs = {
    'data-drill-theme': prefs.theme,
    'data-font-size': prefs.fontSize,
    'data-font-style': prefs.fontStyle,
    'data-line-spacing': prefs.lineSpacing,
    'data-letter-spacing': prefs.letterSpacing,
    'data-font-weight': prefs.fontWeight,
    'data-high-contrast': prefs.highContrast ? 'true' : 'false',
    'data-reduce-motion': prefs.reduceMotion ? 'true' : 'false',
    'data-large-targets': prefs.largeTargets ? 'true' : 'false',
  };

  // Active Drill or Summary View (no inner Back button — game title sits in TopBar)
  if (activeGame) {
    const metaIdx = DRILL_GAMES.findIndex((g) => g.id === activeGame);
    const meta = DRILL_GAMES[metaIdx];
    const nextGame = DRILL_GAMES[(metaIdx + 1) % DRILL_GAMES.length];
    const gameStats = stats[activeGame];

    return (
      <div
        className="drills-theme-root max-w-4xl mx-auto pb-8 space-y-4"
        {...themeDataAttrs}
      >
        {summary && summary.gameId === activeGame ? (
          <RoundSummaryCard
            game={meta}
            result={summary.result}
            bestScore={gameStats?.bestScore ?? summary.result.score}
            totalRounds={gameStats?.roundsPlayed ?? 1}
            totalXp={aggregate.totalXp}
            isNewBest={summary.isNewBest}
            xpEarned={summary.xpEarned}
            nextGame={nextGame}
            onReplay={() => handleStart(activeGame)}
            onNextGame={() => handleStart(nextGame.id)}
            onAllDrills={() => {
              setSummary(null);
              setActiveGame(null);
            }}
          />
        ) : (
          <React.Fragment key={`${activeGame}-${selectedQBankSlug}-${selectedSystem}-${roundSeed}-${prefs.timerDefault}`}>
            {activeGame === 'bubble-pop' && (
              <BubblePopGame
                items={activePack.bubbles}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('bubble-pop', r)}
              />
            )}
            {activeGame === 'true-false' && (
              <TrueFalseSprintGame
                items={activePack.trueFalse}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('true-false', r)}
              />
            )}
            {activeGame === 'guess-dx' && (
              <GuessDxGame
                items={activePack.guessDx}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('guess-dx', r)}
              />
            )}
            {activeGame === 'match-pairs' && (
              <MatchPairsGame
                items={activePack.matchPairs}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('match-pairs', r)}
              />
            )}
            {activeGame === 'word-recall' && (
              <WordRecallGame
                items={activePack.wordRecall}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('word-recall', r)}
              />
            )}
            {activeGame === 'order-steps' && (
              <OrderStepsGame
                items={activePack.orderSteps}
                system={selectedSystem}
                prefs={prefs}
                onOpenSettings={() => setShowAppearance(true)}
                onFinish={(r) => handleFinish('order-steps', r)}
              />
            )}
          </React.Fragment>
        )}

        <DrillsAppearanceDrawer
          open={showAppearance}
          prefs={prefs}
          onChange={handleChangePrefs}
          onClose={() => setShowAppearance(false)}
        />
      </div>
    );
  }

  return (
    <div
      className="drills-theme-root max-w-5xl mx-auto space-y-5 pb-24"
      {...themeDataAttrs}
    >
      {/* Clean QBank Content Source Selector (Theme & Font sits in TopBar) */}
      <section className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] p-3 sm:p-3.5">
        <div className="flex items-center gap-2.5">
          <Database className="drill-muted w-4 h-4 text-[#324991] dark:text-[#6DA4E0] shrink-0" />
          <div className="relative flex-1 min-w-0 sm:max-w-[400px]">
            <select
              id="drills-qbank-select"
              aria-label="Drills QBank Source"
              value={selectedQBankSlug}
              onChange={(e) => {
                hasInitializedQBankRef.current = true;
                setSelectedQBankSlug(e.target.value);
                setSelectedSystem('All');
              }}
              className="drill-inner-panel w-full appearance-none h-9 sm:h-10 pl-3 pr-8 rounded-lg border border-[#DCE0E8] dark:border-[#232B38] bg-white dark:bg-[#0F141D] text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#324991] dark:focus:ring-[#5E8ED4] cursor-pointer truncate"
            >
              <option value={BUILTIN_QBANK_SLUG}>
                Built-in High-Yield Pack
              </option>
              {availableQbanks.map((bank) => (
                <option key={bank.slug} value={bank.slug}>
                  {bank.name} ({bank.questionCount.toLocaleString()} Qs)
                </option>
              ))}
            </select>
            <ChevronDown className="drill-muted w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>
          {loadingQbank && (
            <span className="drill-muted text-[11px] font-medium text-slate-400 shrink-0">
              Loading…
            </span>
          )}
        </div>
      </section>

      {/* Quiet Score & Progress Summary */}
      <section className="drill-surface rounded-xl border border-[#DDE2EB] dark:border-[#232B38] bg-white dark:bg-[#131822] px-4 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-[13px] tabular-nums">
          <div className="flex items-center gap-2 font-semibold">
            <Award className="w-4 h-4 text-[#324991] dark:text-[#6DA4E0] shrink-0" />
            <span>Level {aggregate.level}</span>
            <span className="drill-muted text-slate-400">·</span>
            <span className="drill-muted text-slate-600 dark:text-slate-300 font-medium">
              {aggregate.totalXp.toLocaleString()} XP
            </span>
          </div>

          <div className="drill-muted flex items-center gap-2.5 text-slate-500 dark:text-slate-400 font-medium">
            <span>{aggregate.rounds} played</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              Best {aggregate.bestStreak}
            </span>
            {selectedQBankMeta && generatedPack && (
              <>
                <span className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">
                  {qbankQuestions.length.toLocaleString()} Qs
                </span>
              </>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full rounded-full bg-[#EAEFF5] dark:bg-[#202836] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#324991] dark:bg-[#5E8ED4] transition-all duration-300"
            style={{ width: `${aggregate.xpPct}%` }}
          />
        </div>
      </section>

      {/* System Filter Segmented Bar */}
      <div className="flex items-center gap-1 p-1 rounded-xl border border-[#E2E5EB] dark:border-[#232B38] bg-[#F3F4F6] dark:bg-[#0D1117] overflow-x-auto">
        {activePack.systems.map((sys) => {
          const active = selectedSystem === sys;
          return (
            <button
              key={sys}
              type="button"
              onClick={() => setSelectedSystem(sys)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EEF3F9] dark:bg-[#1A263A] border border-[#D2DDEA] dark:border-[#2B3D5B] text-[#324991] dark:text-[#AFC9ED] shadow-xs'
                  : 'border border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {sys}
            </button>
          );
        })}
      </div>

      {/* Mini-Game Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {DRILL_GAMES.map((game) => {
          const Icon = game.icon;
          const gStats = stats[game.id];
          return (
            <article
              key={game.id}
              onClick={() => handleStart(game.id)}
              className="drill-surface rounded-xl border border-[#DDE2EB] hover:border-[#BFC9D9] dark:border-[#232B38] dark:hover:border-[#334155] bg-white dark:bg-[#131822] p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`w-10 h-10 rounded-lg inline-flex items-center justify-center shrink-0 ${game.iconTone}`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${game.tagStyle}`}
                  >
                    {game.tag}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3 className="text-base sm:text-[17px] font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {game.title}
                  </h3>
                  <p className="drill-muted text-xs sm:text-[13.5px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {game.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#EAEFF5] dark:border-[#202836]">
                <span className="drill-muted text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {gStats && gStats.bestScore > 0
                    ? `Best ${gStats.bestScore.toLocaleString()} pts`
                    : selectedSystem === 'All'
                    ? 'All systems'
                    : selectedSystem}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStart(game.id);
                  }}
                  className="drill-accent-btn min-h-[38px] px-4 py-1.5 rounded-lg bg-[#324991] hover:bg-[#273a75] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {aggregate.rounds > 0 && (
        <div className="pt-1 flex justify-end px-0.5">
          <button
            type="button"
            onClick={() => {
              setStats({});
              saveDrillStats({});
              onNotify?.('Drill stats cleared.');
            }}
            className="drill-muted text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Reset stats</span>
          </button>
        </div>
      )}

      <DrillsAppearanceDrawer
        open={showAppearance}
        prefs={prefs}
        onChange={handleChangePrefs}
        onClose={() => setShowAppearance(false)}
      />
    </div>
  );
};
