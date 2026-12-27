/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

interface NuggetItem {
  id: string;
  subject: string;
  topic: string;
  headline: string;
  pearl: string;
  takeaway: string;
  isCustom?: boolean;
}

const STORAGE_KEY_CUSTOM = 'coursology_nuggets_custom_v1';
const STORAGE_KEY_MASTERED = 'coursology_nuggets_mastered_v1';
const STORAGE_KEY_BOOKMARKS = 'coursology_nuggets_bookmarks_v1';

const STARTER_NUGGETS: NuggetItem[] = [
  // Cardiology
  {
    id: 'nug-card-1',
    subject: 'Cardiology',
    topic: 'Cardiac Tamponade',
    headline: 'Pulsus paradoxus >10 mm Hg + electrical alternans',
    pearl: 'Rapid pericardial fluid prevents diastolic filling → IVS bows left on inspiration → decreased LV stroke volume.',
    takeaway: 'Pericardiocentesis is life-saving; avoid aggressive diuresis.',
  },
  {
    id: 'nug-card-2',
    subject: 'Cardiology',
    topic: 'Murmurs',
    headline: 'Valsalva makes HCM & MVP LOUDER',
    pearl: 'Decreased venous return shrinks LV cavity size, bringing mitral leaflets/septum closer together earlier in systole.',
    takeaway: 'Almost every other murmur gets quieter with Valsalva.',
  },
  {
    id: 'nug-card-3',
    subject: 'Cardiology',
    topic: 'Acute Coronary Syndrome',
    headline: 'II, III, aVF elevation = Inferior MI (RCA)',
    pearl: 'Check right-sided leads (V4R) for RV infarction — avoid nitrates because RV depends heavily on preload.',
    takeaway: 'RCA supplies AV node in ~90% of people → watch for bradycardia/AV block.',
  },
  {
    id: 'nug-card-4',
    subject: 'Cardiology',
    topic: 'Heart Failure',
    headline: '4 drug classes reduce mortality in HFrEF',
    pearl: 'ARNI/ACEi/ARB, β-blocker (carvedilol, metoprolol succinate, bisoprolol), MRA (spironolactone), and SGLT2 inhibitor.',
    takeaway: 'Loop diuretics relieve symptoms ONLY (no mortality benefit).',
  },
  // Neurology
  {
    id: 'nug-neuro-1',
    subject: 'Neurology',
    topic: 'Brainstem Strokes',
    headline: 'Hoarseness + dysphagia + hiccups = Wallenberg (PICA)',
    pearl: 'Lateral medullary lesion hits nucleus ambiguus, sympathetic chain (ipsilateral Horner), and spinothalamic tract.',
    takeaway: 'Pain/temp lost ipsilaterally on face and contralaterally on body.',
  },
  {
    id: 'nug-neuro-2',
    subject: 'Neurology',
    topic: 'Visual Field Defects',
    headline: 'Temporal = Pie in the Sky | Parietal = Pie on the Floor',
    pearl: 'Meyer loop carries inferior retinal fibers (superior visual field) through the temporal lobe.',
    takeaway: 'Always map retinal quadrant opposite to the visual field cut.',
  },
  {
    id: 'nug-neuro-3',
    subject: 'Neurology',
    topic: 'Neuromuscular Junction',
    headline: 'Lambert-Eaton gets STRONGER with use',
    pearl: 'Presynaptic voltage-gated Ca²⁺ channel antibodies (associated with small-cell lung cancer) allow ACh accumulation with repetition.',
    takeaway: 'Contrast with Myasthenia Gravis (postsynaptic AChR Ab), which fatigues.',
  },
  // Pharmacology
  {
    id: 'nug-pharm-1',
    subject: 'Pharmacology',
    topic: 'Anticoagulants',
    headline: 'HIT II = paradox of LOW platelets + CLOTTING',
    pearl: 'IgG against heparin–PF4 activates platelets 5–10 days after exposure, dropping platelets >50%.',
    takeaway: 'Stop ALL heparin immediately; start argatroban or bivalirudin.',
  },
  {
    id: 'nug-pharm-2',
    subject: 'Pharmacology',
    topic: 'Toxicology',
    headline: 'Methanol → blindness | Ethylene glycol → oxalate stones',
    pearl: 'Both cause high-anion-gap metabolic acidosis AND high osmolar gap.',
    takeaway: 'First-line antidote for both: Fomepizole (inhibits alcohol dehydrogenase).',
  },
  {
    id: 'nug-pharm-3',
    subject: 'Pharmacology',
    topic: 'Cardiovascular Drugs',
    headline: 'ACEi cough = bradykinin accumulation',
    pearl: 'ACE normally degrades bradykinin; inhibiting ACE triggers dry cough or life-threatening angioedema.',
    takeaway: 'Switch to an ARB (blocks AT1 receptor without raising bradykinin).',
  },
  // Microbiology
  {
    id: 'nug-micro-1',
    subject: 'Microbiology',
    topic: 'Pneumonia',
    headline: 'Pneumonia + diarrhea + low Na⁺ = Legionella',
    pearl: 'Transmitted via aerosolized water (AC towers, cruise ships). Fails to stain well on routine Gram stain.',
    takeaway: 'Order urine antigen test; culture on BCYE agar with iron & cysteine.',
  },
  {
    id: 'nug-micro-2',
    subject: 'Microbiology',
    topic: 'Fungi',
    headline: 'Cryptococcus = soap bubbles + India ink halo',
    pearl: 'Thick polysaccharide capsule in HIV patients with CD4 <100 causing subacute meningitis.',
    takeaway: 'Treat induction with amphotericin B + flucytosine, then fluconazole.',
  },
  {
    id: 'nug-micro-3',
    subject: 'Microbiology',
    topic: 'Bacterial Toxins',
    headline: 'Diphtheria & Pseudomonas both inactivate EF-2',
    pearl: 'ADP-ribosylation of Elongation Factor-2 halts host protein synthesis, causing cell death.',
    takeaway: 'Pseudomonas causes ecthyma gangrenosum in neutropenic patients.',
  },
  // Renal
  {
    id: 'nug-renal-1',
    subject: 'Renal',
    topic: 'Glomerulopathies',
    headline: 'Anti-PLA2R = Primary Membranous Nephropathy',
    pearl: 'Subepithelial immune complexes yield "spike and dome" on silver stain and granular IgG/C3 on IF.',
    takeaway: 'Highest nephrotic risk for renal vein thrombosis (loss of ATIII).',
  },
  {
    id: 'nug-renal-2',
    subject: 'Renal',
    topic: 'Electrolytes',
    headline: 'Bartter = HIGH urine Ca²⁺ | Gitelman = LOW urine Ca²⁺',
    pearl: 'Bartter mirrors loop diuretics (NKCC2); Gitelman mirrors thiazides (NCC) with hypomagnesemia.',
    takeaway: 'Both show metabolic alkalosis, hypokalemia, and normal blood pressure.',
  },
  {
    id: 'nug-renal-3',
    subject: 'Renal',
    topic: 'Acid-Base & RTAs',
    headline: 'Type 1 (Distal) RTA = urine pH >5.5 + kidney stones',
    pearl: 'α-intercalated cells fail to secrete H⁺ → hypokalemia + hypercalciuria + calcium phosphate stones.',
    takeaway: 'Type 4 RTA is the ONLY one with HYPERkalemia.',
  },
  // Endocrine
  {
    id: 'nug-endo-1',
    subject: 'Endocrine',
    topic: 'Thyroid Disorders',
    headline: 'Subacute (de Quervain) = PAINFUL jaw-radiating thyroid',
    pearl: 'Post-viral granulomatous inflammation causes ↑ ESR and ↓ radioactive iodine uptake.',
    takeaway: 'Self-limited; treat pain with NSAIDs (steroids if severe).',
  },
  {
    id: 'nug-endo-2',
    subject: 'Endocrine',
    topic: 'Adrenal Disorders',
    headline: 'Conn syndrome = HTN + hypokalemia + metabolic alkalosis',
    pearl: 'High aldosterone / low renin ratio (>20) — NO peripheral edema due to aldosterone escape.',
    takeaway: 'Confirm with salt-loading test, then adrenal CT.',
  },
];

export const NuggetsView: React.FC<{
  onNotify?: (msg: string) => void;
}> = ({ onNotify }) => {
  const [groupMode, setGroupMode] = useState<'subject' | 'topic' | 'all' | 'saved'>('subject');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [topicFilter, setTopicFilter] = useState('All');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [customNuggets, setCustomNuggets] = useState<NuggetItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CUSTOM);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [masteredIds, setMasteredIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_MASTERED);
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
  const [showAddModal, setShowAddModal] = useState(false);
  const [newSubject, setNewSubject] = useState('Cardiology');
  const [newTopic, setNewTopic] = useState('');
  const [newHeadline, setNewHeadline] = useState('');
  const [newPearl, setNewPearl] = useState('');
  const [newTakeaway, setNewTakeaway] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(customNuggets));
    } catch {
      // ignore
    }
  }, [customNuggets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MASTERED, JSON.stringify(masteredIds));
    } catch {
      // ignore
    }
  }, [masteredIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks]);

  const allNuggets = useMemo(
    () => [...customNuggets, ...STARTER_NUGGETS],
    [customNuggets]
  );

  const subjects = useMemo(
    () => ['All', ...Array.from(new Set(allNuggets.map((n) => n.subject))).sort()],
    [allNuggets]
  );

  const topics = useMemo(() => {
    const pool =
      subjectFilter === 'All'
        ? allNuggets
        : allNuggets.filter((n) => n.subject === subjectFilter);
    return ['All', ...Array.from(new Set(pool.map((n) => n.topic))).sort()];
  }, [allNuggets, subjectFilter]);

  useEffect(() => {
    if (!topics.includes(topicFilter)) setTopicFilter('All');
  }, [topics, topicFilter]);

  const filteredNuggets = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return allNuggets.filter((n) => {
      if (groupMode === 'saved' && !bookmarks.includes(n.id)) return false;
      if (subjectFilter !== 'All' && n.subject !== subjectFilter) return false;
      if (topicFilter !== 'All' && n.topic !== topicFilter) return false;
      if (!q) return true;
      return (
        n.headline.toLowerCase().includes(q) ||
        n.pearl.toLowerCase().includes(q) ||
        n.takeaway.toLowerCase().includes(q) ||
        n.subject.toLowerCase().includes(q) ||
        n.topic.toLowerCase().includes(q)
      );
    });
  }, [allNuggets, groupMode, bookmarks, subjectFilter, topicFilter, appliedSearch, searchInput]);

  const grouped = useMemo(() => {
    if (groupMode === 'all' || groupMode === 'saved') {
      return [['All Matching Nuggets', filteredNuggets] as const];
    }
    const map = new Map<string, NuggetItem[]>();
    for (const item of filteredNuggets) {
      const key = groupMode === 'subject' ? item.subject : `${item.topic} (${item.subject})`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredNuggets, groupMode]);

  const toggleMastered = (id: string) => {
    setMasteredIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddNugget = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHeadline.trim() || !newPearl.trim()) return;
    const item: NuggetItem = {
      id: `nug-custom-${Date.now()}`,
      subject: newSubject.trim() || 'General',
      topic: newTopic.trim() || 'High-Yield',
      headline: newHeadline.trim(),
      pearl: newPearl.trim(),
      takeaway: newTakeaway.trim() || 'Review before exam day.',
      isCustom: true,
    };
    setCustomNuggets((prev) => [item, ...prev]);
    setNewTopic('');
    setNewHeadline('');
    setNewPearl('');
    setNewTakeaway('');
    setShowAddModal(false);
    onNotify?.('Nugget saved.');
  };

  const handleDeleteCustom = (id: string) => {
    setCustomNuggets((prev) => prev.filter((x) => x.id !== id));
    onNotify?.('Nugget deleted.');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 font-arial-greek antialiased pb-24">
      {/* Header Banner */}
      <div className="bg-[#324991] dark:bg-[#213163] text-white rounded-sm border border-[#253770] dark:border-[#2e4282] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-sm bg-white/15 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight leading-snug">High-Yield Nuggets</h2>
            <p className="text-sm text-white/90 mt-0.5 leading-relaxed">
              Bite-sized board pearls organized subject-wise and topic-wise for rapid recall.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-[13px] bg-white/10 border border-white/20 rounded-sm px-3 py-1.5 font-mono-tabular whitespace-nowrap">
            <strong>{masteredIds.length}</strong> / {allNuggets.length} mastered
          </span>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-white text-[#324991] hover:bg-blue-50 text-[13px] font-bold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Nugget</span>
          </button>
        </div>
      </div>

      {/* Group Mode Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'subject', label: 'By Subject' },
            { id: 'topic', label: 'By Topic' },
            { id: 'all', label: `All (${allNuggets.length})` },
            { id: 'saved', label: `Saved (${bookmarks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setGroupMode(tab.id)}
            className={`px-3.5 py-2 rounded-sm text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              groupMode === tab.id
                ? 'bg-[#324991] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Joined Search + Subject/Topic Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSearch(searchInput);
        }}
        className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5"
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
              placeholder="Search nuggets, buzzwords, or mechanisms..."
              className="w-full h-11 pl-9 pr-3 text-sm rounded-l-sm rounded-r-none border border-r-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:border-[#324991]"
            />
          </div>
          <button
            type="submit"
            className="shrink-0 w-[88px] sm:w-[104px] h-11 bg-[#324991] hover:bg-[#273a75] text-white text-sm font-semibold rounded-r-sm rounded-l-none cursor-pointer"
          >
            Search
          </button>
        </div>

        <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="h-11 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-800 dark:text-slate-100"
          >
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s === 'All' ? 'All Subjects' : s}
              </option>
            ))}
          </select>

          <select
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="h-11 px-3 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-800 dark:text-slate-100"
          >
            {topics.map((t) => (
              <option key={t} value={t}>
                {t === 'All' ? 'All Topics' : t}
              </option>
            ))}
          </select>
        </div>
      </form>

      {/* Grouped Nuggets */}
      {filteredNuggets.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-sm p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No nuggets match your current filter.
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(([groupTitle, items]) => (
            <section key={groupTitle} className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-300 dark:border-slate-800 pb-2">
                <h3 className="text-base font-bold tracking-tight text-[#324991] dark:text-blue-400">
                  {groupTitle}
                </h3>
                <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  {items.length} {items.length === 1 ? 'nugget' : 'nuggets'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {items.map((nug) => {
                  const isMastered = masteredIds.includes(nug.id);
                  const isSaved = bookmarks.includes(nug.id);
                  return (
                    <div
                      key={nug.id}
                      className={`rounded-sm border p-5 flex flex-col justify-between gap-4 transition-colors ${
                        isMastered
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-300 dark:border-emerald-900'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold tracking-wide">
                          <span className="px-2 py-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            {nug.subject}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-[#324991] dark:text-blue-300">{nug.topic}</span>
                        </div>
                        <h4 className="text-[16.5px] font-bold text-slate-900 dark:text-slate-50 leading-snug tracking-[-0.01em]">
                          {nug.headline}
                        </h4>
                        <p className="text-[15px] text-slate-700 dark:text-slate-200 leading-[1.6]">
                          {nug.pearl}
                        </p>
                        <p className="text-[13.5px] leading-relaxed text-amber-900 dark:text-amber-200 bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-900/60 rounded-sm px-3 py-2">
                          <span className="font-bold">Exam Takeaway:</span>{' '}
                          <span className="font-medium">{nug.takeaway}</span>
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleBookmark(nug.id)}
                            title={isSaved ? 'Remove bookmark' : 'Bookmark nugget'}
                            className={`p-2 rounded-sm border cursor-pointer ${
                              isSaved
                                ? 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                          {nug.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustom(nug.id)}
                              title="Delete nugget"
                              className="p-2 rounded-sm border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleMastered(nug.id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm text-[13px] font-semibold cursor-pointer ${
                            isMastered
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isMastered ? 'Mastered' : 'Mark Mastered'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Add Nugget Modal */}
      {showAddModal && (
        <div
          onClick={() => setShowAddModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs font-arial-greek antialiased"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#324991] dark:bg-[#213163] text-white flex items-center justify-between">
              <span className="text-sm font-bold">Add High-Yield Nugget</span>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 hover:bg-white/15 rounded-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddNugget} className="p-4 space-y-3.5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Subject</label>
                  <input
                    required
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    placeholder="e.g. Cardiology"
                    className="w-full px-3 py-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Topic</label>
                  <input
                    required
                    value={newTopic}
                    onChange={(e) => setNewTopic(e.target.value)}
                    placeholder="e.g. Arrhythmias"
                    className="w-full px-3 py-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Headline / Buzzword</label>
                <input
                  required
                  value={newHeadline}
                  onChange={(e) => setNewHeadline(e.target.value)}
                  placeholder="e.g. Sawtooth baseline in leads II, III, aVF = Atrial Flutter"
                  className="w-full px-3 py-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Pearl / Mechanism</label>
                <textarea
                  required
                  rows={3}
                  value={newPearl}
                  onChange={(e) => setNewPearl(e.target.value)}
                  placeholder="Key clinical explanation..."
                  className="w-full px-3 py-2.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 resize-none leading-relaxed"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Exam Takeaway (optional)</label>
                <input
                  value={newTakeaway}
                  onChange={(e) => setNewTakeaway(e.target.value)}
                  placeholder="What the test loves to ask..."
                  className="w-full px-3 py-2 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-sm border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-sm bg-[#324991] hover:bg-[#273a75] text-white font-semibold cursor-pointer"
                >
                  Save Nugget
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
