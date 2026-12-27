/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  ExternalLink,
  Link2,
  Play,
  PlayCircle,
  Search,
  Video,
  X,
} from 'lucide-react';

export type LectureStyleId = 'bnb' | 'kaplan' | 'ninjanerd' | 'pathoma' | 'sketchy';

interface LectureItem {
  id: string;
  title: string;
  style: LectureStyleId;
  styleLabel: string;
  subject: string;
  topic: string;
  duration: string;
  instructorNote: string;
  summary: string;
  chapters: Array<{ time: string; label: string }>;
  accentClass: string;
  badgeClass: string;
}

const STORAGE_KEY_COMPLETED = 'coursology_lectures_completed_v1';
const STORAGE_KEY_BOOKMARKS = 'coursology_lectures_bookmarks_v1';
const STORAGE_KEY_CUSTOM_URLS = 'coursology_lectures_custom_urls_v1';

const STYLE_FILTERS: Array<{ id: 'all' | LectureStyleId; label: string }> = [
  { id: 'all', label: 'All Styles' },
  { id: 'bnb', label: 'BNB Type' },
  { id: 'kaplan', label: 'Kaplan Type' },
  { id: 'ninjanerd', label: 'Ninja Nerd Type' },
  { id: 'pathoma', label: 'Pathoma Type' },
  { id: 'sketchy', label: 'Sketchy Type' },
];

const LECTURES_CATALOG: LectureItem[] = [
  {
    id: 'lec-bnb-cardio-1',
    title: 'Heart Failure: HFrEF vs HFpEF Hemodynamics',
    style: 'bnb',
    styleLabel: 'BNB Type',
    subject: 'Cardiology',
    topic: 'Heart Failure',
    duration: '24:15',
    instructorNote: 'Concise board-style slide walkthrough with pressure-volume loops.',
    summary:
      'Breaks down systolic vs. diastolic dysfunction, Starling curves, neurohormonal activation, and the four mortality-reducing drug pillars in HFrEF.',
    chapters: [
      { time: '00:00', label: 'Systolic vs. Diastolic PV Loops' },
      { time: '06:40', label: 'RAAS & Sympathetic Remodeling' },
      { time: '14:10', label: 'Mortality-Reducing Therapies' },
      { time: '20:30', label: 'High-Yield Vignette Traps' },
    ],
    accentClass: 'from-blue-700 to-indigo-800',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'lec-bnb-renal-1',
    title: 'Nephrotic & Nephritic Syndromes Rapid Review',
    style: 'bnb',
    styleLabel: 'BNB Type',
    subject: 'Renal',
    topic: 'Glomerulopathies',
    duration: '28:40',
    instructorNote: 'Structured diagnostic tables comparing LM, IF, and EM findings.',
    summary:
      'Covers minimal change, FSGS, membranous nephropathy, PSGN, IgA nephropathy, RPGN subtypes, and complement levels in board-style questions.',
    chapters: [
      { time: '00:00', label: 'Defining Nephrotic vs. Nephritic' },
      { time: '07:55', label: 'Membranous vs. FSGS vs. MCD' },
      { time: '16:20', label: 'Low C3 Differential' },
      { time: '23:15', label: 'RPGN Immunofluorescence Patterns' },
    ],
    accentClass: 'from-blue-700 to-sky-700',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'lec-kaplan-pharm-1',
    title: 'Autonomic Nervous System Pharmacology Deep Dive',
    style: 'kaplan',
    styleLabel: 'Kaplan Type',
    subject: 'Pharmacology',
    topic: 'Autonomics',
    duration: '46:20',
    instructorNote: 'Classic classroom lecture style with dose-response curve graphing.',
    summary:
      'Complete breakdown of cholinergic agonists/antagonists, adrenergic α/β selectivity, epinephrine reversal, and classic toxicology antidotes.',
    chapters: [
      { time: '00:00', label: 'G-Protein Pathways (Gq, Gi, Gs)' },
      { time: '12:30', label: 'Muscarinic & Nicotinic Drugs' },
      { time: '26:10', label: 'Catecholamine BP Tracings' },
      { time: '38:45', label: 'α-Blockers & β-Blocker Selectivity' },
    ],
    accentClass: 'from-violet-700 to-purple-800',
    badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'lec-kaplan-neuro-1',
    title: 'Brainstem Rule of 4s & Stroke Localization',
    style: 'kaplan',
    styleLabel: 'Kaplan Type',
    subject: 'Neurology',
    topic: 'Stroke Syndromes',
    duration: '39:50',
    instructorNote: 'Stepwise anatomical mapping of cranial nerve nuclei and tracts.',
    summary:
      'Master medial vs. lateral brainstem syndromes (Weber, Wallenberg, AICA, medial medullary) using the Rule of 4s for fast exam localization.',
    chapters: [
      { time: '00:00', label: 'Midline vs. Lateral Structures' },
      { time: '11:20', label: 'CN III, VI, XII Rules' },
      { time: '22:00', label: 'PICA (Wallenberg) vs. AICA' },
      { time: '31:40', label: 'Case Practice Drills' },
    ],
    accentClass: 'from-violet-700 to-fuchsia-800',
    badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'lec-ninja-cardio-1',
    title: 'Cardiac Cycle & Wiggers Diagram Whiteboard',
    style: 'ninjanerd',
    styleLabel: 'Ninja Nerd Type',
    subject: 'Cardiology',
    topic: 'Cardiac Physiology',
    duration: '52:10',
    instructorNote: 'Full whiteboard visual physiology walkthrough from first principles.',
    summary:
      'Detailed visual explanation linking ECG waves, heart sounds (S1–S4), JVP waveforms (a, c, v, x, y), and valve events across systole and diastole.',
    chapters: [
      { time: '00:00', label: 'Isovolumetric Contraction' },
      { time: '14:00', label: 'Rapid & Reduced Ejection' },
      { time: '28:35', label: 'JVP Waveforms & Pathologies' },
      { time: '41:10', label: 'Murmur Timing Correlations' },
    ],
    accentClass: 'from-emerald-700 to-teal-800',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'lec-ninja-pulm-1',
    title: 'Ventilation-Perfusion (V/Q) & A-a Gradient Mastery',
    style: 'ninjanerd',
    styleLabel: 'Ninja Nerd Type',
    subject: 'Pulmonology',
    topic: 'Gas Exchange',
    duration: '44:05',
    instructorNote: 'Step-by-step whiteboard physiology with alveolar gas equation examples.',
    summary:
      'Clarifies shunt vs. dead space, West lung zones, hypoxic vasoconstriction, and causes of hypoxemia with normal vs. elevated A-a gradient.',
    chapters: [
      { time: '00:00', label: 'Alveolar Gas Equation Setup' },
      { time: '12:50', label: 'Shunt (V/Q = 0) vs. Dead Space' },
      { time: '25:40', label: 'West Zones 1, 2, and 3' },
      { time: '36:15', label: 'Evaluating Hypoxemia Algorithm' },
    ],
    accentClass: 'from-teal-700 to-cyan-800',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'lec-pathoma-path-1',
    title: 'Neoplasia Hallmarks, Oncogenes & Tumor Suppressors',
    style: 'pathoma',
    styleLabel: 'Pathoma Type',
    subject: 'Pathology',
    topic: 'Neoplasia',
    duration: '33:25',
    instructorNote: 'High-yield fundamental concepts highlighting every classic board pearl.',
    summary:
      'Covers dysplasia vs. carcinoma in situ, RB/p53 two-hit hypothesis, RAS/MYC/BCR-ABL oncogenes, and paraneoplastic syndromes.',
    chapters: [
      { time: '00:00', label: 'Benign vs. Malignant Features' },
      { time: '09:15', label: 'Key Oncogenes & Translocations' },
      { time: '19:40', label: 'p53 & Rb Cell Cycle Gates' },
      { time: '27:10', label: 'Tumor Markers & Grading' },
    ],
    accentClass: 'from-rose-700 to-red-800',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'lec-sketchy-micro-1',
    title: 'Staphylococcus & Streptococcus Visual Memory Review',
    style: 'sketchy',
    styleLabel: 'Sketchy Type',
    subject: 'Microbiology',
    topic: 'Gram-Positive Cocci',
    duration: '31:45',
    instructorNote: 'Story-driven visual memory hooks for virulence factors & labs.',
    summary:
      'High-yield recall cues separating S. aureus, S. epidermidis, S. saprophyticus, GAS, GBS, S. pneumoniae, and Viridans strep.',
    chapters: [
      { time: '00:00', label: 'Catalase & Coagulase Branching' },
      { time: '08:20', label: 'Novobiocin: Epi vs. Sapro' },
      { time: '16:50', label: 'Hemolysis & Bacitracin/Optochin' },
      { time: '25:00', label: 'Antibiotic Resistance Hooks' },
    ],
    accentClass: 'from-amber-600 to-orange-700',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'lec-sketchy-pharm-1',
    title: 'Cell-Wall Active Antibiotics (β-Lactams & Vancomycin)',
    style: 'sketchy',
    styleLabel: 'Sketchy Type',
    subject: 'Pharmacology',
    topic: 'Antimicrobials',
    duration: '36:10',
    instructorNote: 'Visual memory associations linking spectrum, resistance & toxicities.',
    summary:
      'Fast recall for penicillins, cephalosporin generations, carbapenems, aztreonam, and vancomycin mechanisms and classic adverse effects.',
    chapters: [
      { time: '00:00', label: 'Transpeptidase & PBP Mechanisms' },
      { time: '10:30', label: 'Cephalosporin Generations 1–5' },
      { time: '22:15', label: 'Carbapenems & Aztreonam' },
      { time: '29:50', label: 'Vancomycin & D-Ala-D-Lac' },
    ],
    accentClass: 'from-amber-600 to-yellow-700',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
];

function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readCustomUrls(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_URLS);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const VideoLecturesView: React.FC<{
  onNotify?: (msg: string) => void;
}> = ({ onNotify }) => {
  const [styleFilter, setStyleFilter] = useState<'all' | LectureStyleId>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [completedIds, setCompletedIds] = useState<string[]>(() =>
    readStringArray(STORAGE_KEY_COMPLETED)
  );
  const [bookmarkIds, setBookmarkIds] = useState<string[]>(() =>
    readStringArray(STORAGE_KEY_BOOKMARKS)
  );
  const [customUrls, setCustomUrls] = useState<Record<string, string>>(() => readCustomUrls());
  const [activeLecture, setActiveLecture] = useState<LectureItem | null>(null);
  const [urlDraft, setUrlDraft] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_COMPLETED, JSON.stringify(completedIds));
    } catch {
      // ignore
    }
  }, [completedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(bookmarkIds));
    } catch {
      // ignore
    }
  }, [bookmarkIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CUSTOM_URLS, JSON.stringify(customUrls));
    } catch {
      // ignore
    }
  }, [customUrls]);

  const subjects = useMemo(() => {
    const unique = Array.from(new Set(LECTURES_CATALOG.map((l) => l.subject))).sort();
    return ['All', ...unique];
  }, []);

  const filteredLectures = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return LECTURES_CATALOG.filter((l) => {
      if (styleFilter !== 'all' && l.style !== styleFilter) return false;
      if (subjectFilter !== 'All' && l.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.subject.toLowerCase().includes(q) ||
        l.topic.toLowerCase().includes(q) ||
        l.styleLabel.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q)
      );
    });
  }, [styleFilter, subjectFilter, appliedSearch, searchInput]);

  const toggleComplete = (id: string) => {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleBookmark = (id: string) => {
    setBookmarkIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openLecture = (lec: LectureItem) => {
    setActiveLecture(lec);
    setUrlDraft(customUrls[lec.id] || '');
  };

  const saveLectureUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLecture) return;
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      setCustomUrls((prev) => {
        const next = { ...prev };
        delete next[activeLecture.id];
        return next;
      });
      onNotify?.('Removed attached lecture link.');
      return;
    }
    if (!isSafeHttpUrl(trimmed)) {
      onNotify?.('Please enter a valid http:// or https:// video URL.');
      return;
    }
    setCustomUrls((prev) => ({ ...prev, [activeLecture.id]: trimmed }));
    onNotify?.('Saved video link to lecture.');
  };

  const progressPct = Math.round((completedIds.length / LECTURES_CATALOG.length) * 100);

  return (
    <div className="max-w-6xl mx-auto space-y-5 font-arial-greek pb-24">
      {/* Header Banner */}
      <div className="bg-[#324991] dark:bg-[#213163] text-white rounded-sm border border-[#253770] dark:border-[#2e4282] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-sm bg-white/15 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight leading-snug">Video Lectures</h2>
            <p className="text-xs text-white/85 mt-0.5">
              Organized by teaching style: BNB type, Kaplan type, Ninja Nerd type, Pathoma type &amp; Sketchy type.
            </p>
          </div>
        </div>
        <div className="text-xs bg-white/10 border border-white/20 rounded-sm px-3 py-1.5 self-start sm:self-auto font-mono-tabular">
          <strong>{completedIds.length}</strong> / {LECTURES_CATALOG.length} watched ({progressPct}%)
        </div>
      </div>

      {/* Style Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {STYLE_FILTERS.map((sf) => (
          <button
            key={sf.id}
            type="button"
            onClick={() => setStyleFilter(sf.id)}
            className={`px-3 py-1.5 rounded-sm text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
              styleFilter === sf.id
                ? 'bg-[#324991] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {sf.label}
          </button>
        ))}
      </div>

      {/* Search + Subject Filter */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSearch(searchInput);
        }}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <div className="flex flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (!e.target.value) setAppliedSearch('');
              }}
              placeholder="Search lectures, topics, or teaching styles..."
              className="w-full h-10 pl-9 pr-3 text-xs rounded-l-sm rounded-r-none border border-r-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-[#324991]"
            />
          </div>
          <button
            type="submit"
            className="shrink-0 w-[86px] sm:w-[100px] h-10 bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold rounded-r-sm rounded-l-none cursor-pointer"
          >
            Search
          </button>
        </div>

        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="h-10 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0"
        >
          {subjects.map((sub) => (
            <option key={sub} value={sub}>
              {sub === 'All' ? 'All Subjects' : sub}
            </option>
          ))}
        </select>
      </form>

      {/* Lecture Cards Grid */}
      {filteredLectures.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-sm p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No lectures match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLectures.map((lec) => {
            const isDone = completedIds.includes(lec.id);
            const isSaved = bookmarkIds.includes(lec.id);
            const hasLink = Boolean(customUrls[lec.id]);
            return (
              <div
                key={lec.id}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-sm overflow-hidden flex flex-col hover:border-[#324991] dark:hover:border-blue-400 transition-colors"
              >
                {/* Stylized Video Preview Header */}
                <button
                  type="button"
                  onClick={() => openLecture(lec)}
                  className={`relative h-32 w-full bg-gradient-to-br ${lec.accentClass} text-white flex flex-col justify-between p-3.5 text-left cursor-pointer group`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm bg-black/25 backdrop-blur-xs">
                      {lec.styleLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular bg-black/30 px-2 py-0.5 rounded-sm">
                      <Clock className="w-3 h-3" />
                      {lec.duration}
                    </span>
                  </div>
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-semibold text-white/90 truncate pr-2">
                      {lec.subject} · {lec.topic}
                    </span>
                    <span className="w-9 h-9 rounded-full bg-white/20 group-hover:bg-white/30 flex items-center justify-center transition-colors shrink-0">
                      <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                    </span>
                  </div>
                </button>

                {/* Lecture Body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-sm ${lec.badgeClass}`}>
                        {lec.subject}
                      </span>
                      {hasLink && (
                        <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Linked
                        </span>
                      )}
                      {isDone && (
                        <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Watched
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {lec.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {lec.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleComplete(lec.id)}
                        title={isDone ? 'Mark unwatched' : 'Mark watched'}
                        className={`p-1.5 rounded-sm border text-xs cursor-pointer ${
                          isDone
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleBookmark(lec.id)}
                        title={isSaved ? 'Remove bookmark' : 'Bookmark lecture'}
                        className={`p-1.5 rounded-sm border text-xs cursor-pointer ${
                          isSaved
                            ? 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => openLecture(lec)}
                      className="shrink-0 w-[108px] py-1.5 px-3 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lecture Details & Player Modal */}
      {activeLecture && (
        <div
          onClick={() => setActiveLecture(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs font-arial-greek"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/80">
                  {activeLecture.styleLabel} · {activeLecture.subject} · {activeLecture.duration}
                </div>
                <div className="text-sm font-bold truncate">{activeLecture.title}</div>
              </div>
              <button
                type="button"
                onClick={() => setActiveLecture(null)}
                className="p-1.5 hover:bg-white/15 rounded-sm shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              <div className={`rounded-sm p-6 bg-gradient-to-br ${activeLecture.accentClass} text-white flex flex-col items-center justify-center text-center gap-3`}>
                <PlayCircle className="w-12 h-12 text-white/95" />
                <div>
                  <div className="text-sm font-bold">{activeLecture.instructorNote}</div>
                  <div className="text-[11px] text-white/80 mt-1">
                    {customUrls[activeLecture.id]
                      ? 'Your video link is attached below and ready to open.'
                      : 'Attach your preferred lecture URL below to launch it directly from here.'}
                  </div>
                </div>
                {customUrls[activeLecture.id] && isSafeHttpUrl(customUrls[activeLecture.id]) && (
                  <a
                    href={customUrls[activeLecture.id]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-white text-slate-900 font-bold hover:bg-slate-100"
                  >
                    <span>Open Video</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div>
                <h4 className="font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                  Lecture Overview
                </h4>
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {activeLecture.summary}
                </p>
              </div>

              <div>
                <h4 className="font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  Chapters &amp; Outline
                </h4>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-sm">
                  {activeLecture.chapters.map((ch) => (
                    <div key={ch.time} className="flex items-center gap-3 px-3 py-2">
                      <span className="font-mono-tabular font-bold text-[#324991] dark:text-blue-400 w-12 shrink-0">
                        {ch.time}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 font-medium">
                        {ch.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={saveLectureUrl} className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Attach Personal Video Link (optional)</span>
                </label>
                <div className="flex">
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 h-9 px-3 rounded-l-sm rounded-r-none border border-r-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                  <button
                    type="submit"
                    className="shrink-0 px-4 h-9 bg-[#324991] hover:bg-[#273a75] text-white font-bold rounded-r-sm rounded-l-none cursor-pointer"
                  >
                    Save Link
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => toggleComplete(activeLecture.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-sm font-bold cursor-pointer ${
                    completedIds.includes(activeLecture.id)
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {completedIds.includes(activeLecture.id) ? 'Watched' : 'Mark as Watched'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveLecture(null)}
                  className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
