/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  ExternalLink,
  FileText,
  NotebookPen,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

type ResourceKind = 'pdf' | 'note';

interface BookOrNoteItem {
  id: string;
  kind: ResourceKind;
  title: string;
  subject: string;
  meta: string;
  description: string;
  content: string;
  pdfUrl?: string;
  isCustom?: boolean;
}

const STORAGE_KEY_ITEMS = 'coursology_books_notes_custom_v1';
const STORAGE_KEY_BOOKMARKS = 'coursology_books_notes_bookmarks_v1';

const STARTER_ITEMS: BookOrNoteItem[] = [
  {
    id: 'pdf-first-aid',
    kind: 'pdf',
    title: 'High-Yield Board Review Compendium (PDF)',
    subject: 'Mixed Systems',
    meta: 'PDF · 420 pages',
    description: 'Rapid-reference organ-system review covering classic associations, triads, and formulas.',
    content:
      'Sections Included:\n• Biochemistry & Genetics Essentials\n• Immunology & Microbiology Rapid Tables\n• Cardiology, Pulmonology & Renal Summaries\n• Neurology Localization & Visual Fields\n• Pharmacology Antidotes & Mechanisms',
  },
  {
    id: 'pdf-pathology',
    kind: 'pdf',
    title: 'General & Systemic Pathology Guide (PDF)',
    subject: 'Pathology',
    meta: 'PDF · 215 pages',
    description: 'Fundamentals of inflammation, neoplasia, hemostasis, and organ pathology pearls.',
    content:
      'Key Chapters:\n1. Cellular Injury, Adaptation & Death\n2. Acute vs. Chronic Inflammation\n3. Hemodynamic Disorders & Shock\n4. Neoplasia & Tumor Suppressors\n5. Hematologic & Glomerular Pathology',
  },
  {
    id: 'pdf-pharm',
    kind: 'pdf',
    title: 'Rapid Review Pharmacology Atlas (PDF)',
    subject: 'Pharmacology',
    meta: 'PDF · 168 pages',
    description: 'Concise drug classes with mechanism of action, clinical uses, and hallmark toxicities.',
    content:
      'Highlights:\n• Autonomic Receptor Chart\n• Cardiovascular & Diuretic Drugs\n• Antimicrobial Spectrum Matrix\n• CNS, Psych & Anesthetic Pearls\n• Oncology & Immunosuppressants',
  },
  {
    id: 'pdf-ecg',
    kind: 'pdf',
    title: 'ECG Interpretation Workbook (PDF)',
    subject: 'Cardiology',
    meta: 'PDF · 94 pages',
    description: 'Stepwise ECG reading method covering axis, blocks, ischemia territories, and arrhythmias.',
    content:
      'Workbook Contents:\n• Systematic Rate/Rhythm/Axis Approach\n• AV Blocks (1st, Mobitz I, Mobitz II, 3rd)\n• STEMI Lead Localization (LAD, LCx, RCA)\n• WPW, Brugada, Torsades & Pericarditis',
  },
  {
    id: 'note-shock',
    kind: 'note',
    title: 'Shock Hemodynamics Quick Sheet',
    subject: 'Cardiology',
    meta: 'Note · 5 min read',
    description: 'PCWP, Cardiac Output, and SVR changes across all 4 shock types.',
    content:
      '• Hypovolemic Shock: ↓ CO | ↑ SVR | ↓ PCWP\n• Cardiogenic Shock: ↓ CO | ↑ SVR | ↑ PCWP\n• Obstructive Shock (Tamponade/PE/Tension PTX): ↓ CO | ↑ SVR | ↑/↓ PCWP\n• Distributive / Septic Shock (early): ↑ CO | ↓ SVR | ↓ PCWP\n• Neurogenic Shock: ↓ CO | ↓ SVR | ↓ PCWP (bradycardia!)\n\nPearl: Cold, clammy extremities = ↑ SVR (hypovolemic/cardiogenic). Warm extremities = ↓ SVR (early septic).',
  },
  {
    id: 'note-murmurs',
    kind: 'note',
    title: 'Heart Murmurs & Dynamic Maneuvers',
    subject: 'Cardiology',
    meta: 'Note · 4 min read',
    description: 'How preload/afterload maneuvers separate HCM, MVP, and aortic stenosis.',
    content:
      '• ↓ Preload (Valsalva, standing): ↑ HCM & ↑ MVP (softer everything else!)\n• ↑ Preload (Squatting, leg raise): ↓ HCM & ↓ MVP (louder everything else!)\n• ↑ Afterload (Handgrip): ↑ AR, ↑ MR, ↑ VSD | ↓ AS, ↓ HCM, ↓ MVP\n• Inspiration: ↑ Right-sided murmurs (Carvallo sign — TR, PR, TS, PS)',
  },
  {
    id: 'note-abx',
    kind: 'note',
    title: 'Antibiotic Spectrum & Classic Side Effects',
    subject: 'Pharmacology',
    meta: 'Note · 6 min read',
    description: 'High-yield coverage gaps and board-favorite toxicities.',
    content:
      '• Cephalosporins: LAME coverage gap (Listeria, Atypicals, MRSA, Enterococci) — Ceftaroline covers MRSA!\n• Aztreonam: Gram-negatives only; safe in penicillin-allergic patients\n• Aminoglycosides: Ototoxicity, nephrotoxicity, neuromuscular blockade (no anaerobes!)\n• Fluoroquinolones: Tendon rupture, QT prolongation, cartilage damage\n• Linezolid: Serotonin syndrome + thrombocytopenia + bone marrow suppression',
  },
  {
    id: 'note-neph',
    kind: 'note',
    title: 'Nephrotic vs. Nephritic Comparison Note',
    subject: 'Renal',
    meta: 'Note · 4 min read',
    description: 'Proteinuria thresholds, RBC casts, and classic biopsy hallmarks.',
    content:
      'Nephrotic (>3.5 g/day protein, edema, hyperlipidemia, fatty casts, thrombosis risk):\n• Minimal change (children, Hodgkin, foot process effacement)\n• FSGS (HIV, heroin, sickle cell, African American)\n• Membranous (anti-PLA2R, spike & dome, renal vein thrombosis)\n\nNephritic (RBC casts, dysmorphic RBCs, HTN, oliguria):\n• PSGN (subepithelial humps, low C3, 2–3 wks post-strep)\n• IgA nephropathy (synpharyngitic hematuria, normal C3)\n• Alport syndrome (X-linked type IV collagen, hearing loss, ocular defects)',
  },
];

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const BooksNotesView: React.FC<{
  onNotify?: (msg: string) => void;
}> = ({ onNotify }) => {
  const [kindFilter, setKindFilter] = useState<'all' | 'pdf' | 'note' | 'saved'>('all');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [customItems, setCustomItems] = useState<BookOrNoteItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_ITEMS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [bookmarks, setBookmarks] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BOOKMARKS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [activeItem, setActiveItem] = useState<BookOrNoteItem | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  // Add form state
  const [newKind, setNewKind] = useState<ResourceKind>('note');
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState('Cardiology');
  const [newDescription, setNewDescription] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newPdfUrl, setNewPdfUrl] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ITEMS, JSON.stringify(customItems));
    } catch {
      // ignore
    }
  }, [customItems]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks]);

  const allItems = useMemo(() => [...customItems, ...STARTER_ITEMS], [customItems]);

  const subjects = useMemo(() => {
    const uniq = Array.from(new Set(allItems.map((i) => i.subject))).sort();
    return ['All', ...uniq];
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return allItems.filter((item) => {
      if (kindFilter === 'pdf' && item.kind !== 'pdf') return false;
      if (kindFilter === 'note' && item.kind !== 'note') return false;
      if (kindFilter === 'saved' && !bookmarks.includes(item.id)) return false;
      if (subjectFilter !== 'All' && item.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
      );
    });
  }, [allItems, kindFilter, subjectFilter, bookmarks, appliedSearch, searchInput]);

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const safeUrl = newPdfUrl.trim() && isSafeHttpUrl(newPdfUrl.trim()) ? newPdfUrl.trim() : undefined;
    if (newKind === 'pdf' && newPdfUrl.trim() && !safeUrl) {
      onNotify?.('Please enter a valid http:// or https:// PDF link.');
      return;
    }
    const created: BookOrNoteItem = {
      id: `custom-${Date.now()}`,
      kind: newKind,
      title: newTitle.trim(),
      subject: newSubject.trim() || 'General',
      meta: newKind === 'pdf' ? 'PDF · Custom Link' : 'Note · Custom',
      description:
        newDescription.trim() ||
        (newKind === 'pdf' ? 'Personal PDF reference.' : 'Personal high-yield study note.'),
      content: newContent.trim() || (safeUrl ? `PDF URL: ${safeUrl}` : 'No content added yet.'),
      pdfUrl: safeUrl,
      isCustom: true,
    };
    setCustomItems((prev) => [created, ...prev]);
    setNewTitle('');
    setNewDescription('');
    setNewContent('');
    setNewPdfUrl('');
    setShowAddModal(false);
    onNotify?.(`${newKind === 'pdf' ? 'PDF book' : 'Note'} added to library.`);
  };

  const handleDeleteCustom = (id: string) => {
    setCustomItems((prev) => prev.filter((x) => x.id !== id));
    if (activeItem?.id === id) setActiveItem(null);
    onNotify?.('Item removed.');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5 font-arial-greek pb-24">
      {/* Header Banner */}
      <div className="bg-[#324991] dark:bg-[#213163] text-white rounded-sm border border-[#253770] dark:border-[#2e4282] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-sm bg-white/15 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight leading-snug">Books &amp; Notes</h2>
            <p className="text-xs text-white/85 mt-0.5">
              PDF books, rapid-review manuals, and high-yield clinical study notes in one place.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-sm bg-white text-[#324991] hover:bg-blue-50 text-xs font-bold shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add PDF / Note</span>
        </button>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: `All (${allItems.length})` },
            { id: 'pdf', label: `PDF Books (${allItems.filter((i) => i.kind === 'pdf').length})` },
            { id: 'note', label: `Notes (${allItems.filter((i) => i.kind === 'note').length})` },
            { id: 'saved', label: `Saved (${bookmarks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setKindFilter(tab.id)}
            className={`px-3 py-1.5 rounded-sm text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
              kindFilter === tab.id
                ? 'bg-[#324991] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Joined Search + Subject Filter */}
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
              placeholder="Search PDF books, review sheets, or subjects..."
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
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s === 'All' ? 'All Subjects' : s}
            </option>
          ))}
        </select>
      </form>

      {/* Books & Notes Grid */}
      {filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-sm p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No books or notes match your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const isSaved = bookmarks.includes(item.id);
            const isPdf = item.kind === 'pdf';
            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-sm p-4 flex flex-col justify-between gap-3 hover:border-[#324991] dark:hover:border-blue-400 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-sm flex items-center justify-center shrink-0 ${
                      isPdf
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                    }`}
                  >
                    {isPdf ? <FileText className="w-5 h-5" /> : <NotebookPen className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wide">
                      <span
                        className={
                          isPdf
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-sky-700 dark:text-sky-300'
                        }
                      >
                        {item.meta}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{item.subject}</span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleBookmark(item.id)}
                      title={isSaved ? 'Remove bookmark' : 'Bookmark'}
                      className={`p-1.5 rounded-sm border cursor-pointer ${
                        isSaved
                          ? 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustom(item.id)}
                        title="Delete"
                        className="p-1.5 rounded-sm border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveItem(item)}
                    className="shrink-0 w-[108px] py-1.5 px-3 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold cursor-pointer"
                  >
                    {isPdf ? 'Open PDF' : 'Read Note'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reader Modal */}
      {activeItem && (
        <div
          onClick={() => setActiveItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs font-arial-greek"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88dvh] rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/80">
                  {activeItem.meta} · {activeItem.subject}
                </div>
                <div className="text-sm font-bold truncate">{activeItem.title}</div>
              </div>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                className="p-1.5 hover:bg-white/15 rounded-sm cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeItem.description}
              </p>
              <div className="p-4 rounded-sm border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-sm leading-relaxed whitespace-pre-line text-slate-900 dark:text-slate-100">
                {activeItem.content}
              </div>
              {activeItem.pdfUrl && isSafeHttpUrl(activeItem.pdfUrl) && (
                <a
                  href={activeItem.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white text-xs font-bold"
                >
                  <span>Open External PDF</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add PDF / Note Modal */}
      {showAddModal && (
        <div
          onClick={() => setShowAddModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs font-arial-greek"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between">
              <span className="text-xs font-bold">Add PDF Book or Study Note</span>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddItem} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewKind('note')}
                  className={`py-2 rounded-sm border font-bold cursor-pointer ${
                    newKind === 'note'
                      ? 'border-[#324991] bg-[#324991]/14 text-[#324991] dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  High-Yield Note
                </button>
                <button
                  type="button"
                  onClick={() => setNewKind('pdf')}
                  className={`py-2 rounded-sm border font-bold cursor-pointer ${
                    newKind === 'pdf'
                      ? 'border-[#324991] bg-[#324991]/14 text-[#324991] dark:border-blue-400 dark:bg-blue-400/20 dark:text-blue-200'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  PDF Book Link
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Title</label>
                  <input
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Vasculitides Cheat Sheet"
                    className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Subject</label>
                  <input
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    placeholder="e.g. Rheumatology"
                    className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Short Description</label>
                <input
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Brief summary..."
                  className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              {newKind === 'pdf' && (
                <div>
                  <label className="block font-bold mb-1">PDF URL (https://...)</label>
                  <input
                    type="url"
                    value={newPdfUrl}
                    onChange={(e) => setNewPdfUrl(e.target.value)}
                    placeholder="https://example.com/book.pdf"
                    className="w-full p-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              )}
              <div>
                <label className="block font-bold mb-1">
                  {newKind === 'pdf' ? 'Table of Contents / Notes' : 'Note Content'}
                </label>
                <textarea
                  rows={4}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Enter key facts, summaries, or chapters..."
                  className="w-full p-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-bold cursor-pointer"
                >
                  Save to Library
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
