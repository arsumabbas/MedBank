/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  BookOpen,
  Search,
  ChevronRight,
  Folder,
  FileText,
  Activity,
  Heart,
  Wind,
  Dna,
  Pill,
  Sparkles,
  ExternalLink,
  Tag,
} from 'lucide-react';
import { LAB_VALUES_DATA } from '../data/labValues';

interface MedicalLibraryViewProps {
  onStartSystemTest: (system: string) => void;
  onOpenLabValues: () => void;
  isDark?: boolean;
}

interface LibraryArticle {
  id: string;
  system: string;
  title: string;
  summary: string;
  highYieldPoints: string[];
  pharmacologyPearl: string;
  associatedGenes?: string[];
}

const LIBRARY_ARTICLES: LibraryArticle[] = [
  {
    id: 'lib-1',
    system: 'Genetics & Oncology',
    title: 'BRCA1/BRCA2 Mutations & Hereditary Breast/Ovarian Cancer',
    summary:
      'BRCA1 (chromosome 17q21) and BRCA2 (chromosome 13q12) encode tumor suppressor proteins involved in homologous recombination repair of double-stranded DNA breaks. Inherited in autosomal dominant fashion with incomplete penetrance.',
    highYieldPoints: [
      'Normal function: Repair of double-strand DNA breaks via homologous recombination.',
      'Associated malignancies: High-grade serous ovarian carcinoma, triple-negative breast cancer, pancreatic cancer, male breast cancer (BRCA2), and aggressive prostate cancer.',
      'Therapeutic vulnerability: Poly (ADP-ribose) polymerase (PARP) inhibitors (e.g. olaparib) exploit synthetic lethality.',
    ],
    pharmacologyPearl:
      'PARP inhibitors trap PARP1 on single-strand breaks, creating double-strand breaks during replication that BRCA-deficient cells cannot repair.',
    associatedGenes: ['BRCA1', 'BRCA2', 'PARP1', 'RAD51', 'TP53'],
  },
  {
    id: 'lib-2',
    system: 'Cardiovascular System',
    title: 'Coronary Artery Anatomy & Myocardial Infarction Localization',
    summary:
      'Localization of ST elevations corresponds to specific anatomical coronary arterial branches. Left anterior descending (LAD) supplies anterior wall and anterior 2/3 of interventricular septum. Right coronary artery (RCA) supplies inferior wall and AV node.',
    highYieldPoints: [
      'V1–V2: Anteroseptal (LAD occlusion).',
      'V3–V4: Anterior wall (LAD occlusion).',
      'II, III, aVF: Inferior wall (RCA occlusion; reciprocal ST depression in I and aVL).',
      'I, aVL, V5, V6: Lateral wall (Left Circumflex - LCx occlusion).',
      'V1–V3 ST depression + tall R: Posterior wall (Posterior Descending Artery - PDA).',
    ],
    pharmacologyPearl:
      'Avoid nitrates and diuretics in isolated Right Ventricular Infarction (RCA) due to severe preload dependence and profound hypotension.',
    associatedGenes: ['CYP2C19 (Clopidogrel metabolism)'],
  },
  {
    id: 'lib-3',
    system: 'Respiratory System',
    title: 'Obstructive vs Restrictive Pulmonary Disease',
    summary:
      'Differentiation of pulmonary disorders based on spirometry: FEV1/FVC ratio < 0.70 defines obstruction (COPD, asthma, bronchiectasis). Normal or increased FEV1/FVC ratio with reduced TLC (<80%) defines restriction.',
    highYieldPoints: [
      'Obstructive: FEV1 significantly decreased, FVC moderately decreased, FEV1/FVC < 0.70, increased TLC and RV.',
      'Intrinsic Restrictive (Idiopathic Pulmonary Fibrosis): FEV1/FVC normal or >80%, reduced TLC, reduced DLCO.',
      'Extrinsic Restrictive (Kyphoscoliosis, Obesity hypoventilation): Reduced TLC, NORMAL DLCO.',
    ],
    pharmacologyPearl:
      'Pirfenidone (anti-fibrotic TGF-beta inhibitor) and nintedanib (tyrosine kinase inhibitor) slow FVC decline in Idiopathic Pulmonary Fibrosis.',
    associatedGenes: ['TERT', 'TERC', 'SFTPC'],
  },
  {
    id: 'lib-4',
    system: 'Renal & Urinary System',
    title: 'Glomerulonephritis & Nephrotic vs Nephritic Syndromes',
    summary:
      'Nephrotic syndrome characterized by heavy proteinuria (>3.5 g/day), hypoalbuminemia, generalized edema, and hyperlipidemia. Nephritic syndrome features hematuria with RBC casts, hypertension, and azotemia.',
    highYieldPoints: [
      'Membranous Nephropathy: Subepithelial immune complex deposition with "spike and dome" appearance on silver stain; anti-PLA2R antibodies.',
      'Minimal Change Disease: Normal LM, podocyte foot process effacement on EM, excellent response to corticosteroids.',
      'FSGS: Segmental sclerosis on LM, hyalinosis, most common cause of nephrotic syndrome in adults of African descent; associated with APOL1 risk alleles.',
      'PSGN: "Lumpy-bumpy" subepithelial humps on EM, IgG/C3 granular deposition, low serum C3, occurs 2–4 weeks post-pharyngeal or skin strep infection.',
    ],
    pharmacologyPearl:
      'ACE inhibitors/ARBs reduce intraglomerular capillary hypertension and slow progression of diabetic and non-diabetic chronic kidney disease.',
    associatedGenes: ['PLA2R1', 'APOL1', 'NPHS1 (Nephrin)', 'NPHS2 (Podocin)'],
  },
  {
    id: 'lib-5',
    system: 'Endocrine & Metabolic',
    title: 'Multiple Endocrine Neoplasia (MEN 1, 2A, 2B)',
    summary:
      'Inherited cancer predisposition syndromes involving multiple endocrine glands. MEN 1 involves 3 Ps (Pituitary, Parathyroid, Pancreas). MEN 2 syndromes are driven by activating mutations in the RET proto-oncogene.',
    highYieldPoints: [
      'MEN 1 (Wermer syndrome): Menin gene mutation; Parathyroid hyperplasia (hypercalcemia), Pancreatic neuroendocrine tumors (gastrinoma, insulinoma), Pituitary adenoma (prolactinoma).',
      'MEN 2A: RET proto-oncogene mutation; Medullary thyroid cancer (calcitonin), Pheochromocytoma, Parathyroid hyperplasia.',
      'MEN 2B: RET proto-oncogene mutation (M918T); Medullary thyroid cancer, Pheochromocytoma, Mucosal neuromas (lips/tongue), Marfanoid habitus.',
    ],
    pharmacologyPearl:
      'Prophylactic total thyroidectomy is indicated in infancy/early childhood for RET mutation carriers to prevent lethal metastatic medullary thyroid carcinoma.',
    associatedGenes: ['MEN1', 'RET proto-oncogene'],
  },
  {
    id: 'lib-6',
    system: 'Hematology & Oncology',
    title: 'Microcytic Anemias: Iron Deficiency, Thalassemia, Anemia of Chronic Disease',
    summary:
      'Evaluation of microcytic hypochromic anemias (MCV < 80 fL) using serum ferritin, serum iron, total iron binding capacity (TIBC), and free erythrocyte protoporphyrin (FEP).',
    highYieldPoints: [
      'Iron Deficiency: Low ferritin, low serum iron, HIGH TIBC (>400 mcg/dL), low transferrin saturation (<15%), high FEP.',
      'Anemia of Chronic Disease (ACD): HIGH or normal ferritin, low serum iron, LOW TIBC, increased hepatic hepcidin synthesis.',
      'Beta-Thalassemia Minor: Normal/high ferritin, elevated HbA2 (>3.5%) on hemoglobin electrophoresis, target cells on peripheral smear.',
      'Sideroblastic Anemia: HIGH ferritin, ringed sideroblasts with Prussian blue stain in bone marrow; often X-linked ALAS2 defect or lead poisoning.',
    ],
    pharmacologyPearl:
      'Lead poisoning inhibits ferrochelatase and ALA dehydratase, causing microcytic anemia with basophilic stippling; treated with calcium disodium EDTA or dimercaprol.',
    associatedGenes: ['HBB', 'HBA1', 'HBA2', 'ALAS2', 'HAMP (Hepcidin)'],
  },
];

export const MedicalLibraryView: React.FC<MedicalLibraryViewProps> = ({
  onStartSystemTest,
  onOpenLabValues,
  isDark,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedArticle, setSelectedArticle] = useState<LibraryArticle>(LIBRARY_ARTICLES[0]);
  const [selectedSystemFilter, setSelectedSystemFilter] = useState<string>('All');

  const systems = ['All', ...Array.from(new Set(LIBRARY_ARTICLES.map((a) => a.system)))];

  const filteredArticles = LIBRARY_ARTICLES.filter((art) => {
    const matchesSystem = selectedSystemFilter === 'All' || art.system === selectedSystemFilter;
    const matchesQuery =
      art.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      art.summary.toLowerCase().includes(searchTerm.toLowerCase()) ||
      art.highYieldPoints.some((p) => p.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (art.associatedGenes &&
        art.associatedGenes.some((g) => g.toLowerCase().includes(searchTerm.toLowerCase())));
    return matchesSystem && matchesQuery;
  });

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-arial-greek select-text">
      {/* Top Banner */}
      <div className="bg-[#1963b3] text-white rounded-xl p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-blue-200 text-xs font-bold uppercase tracking-wider mb-1">
            <BookOpen className="w-4 h-4" />
            <span>StepFlow Medical Reference</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            USMLE Step 1 Clinical Library
          </h1>
          <p className="text-xs text-blue-100 mt-1 max-w-xl">
            High-yield organ system summaries, diagnostic pearls, pathophysiologic mechanisms, and First Aid alignments.
          </p>
        </div>

        <button
          onClick={onOpenLabValues}
          className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-white text-[#1963b3] font-bold text-xs rounded-lg shadow-sm hover:bg-blue-50 flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
        >
          View Normal Lab Values
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div
        className={`p-4 rounded-xl border shadow-xs flex flex-col md:flex-row items-center gap-3 ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search clinical topics, genes (e.g. BRCA, RCA, PLA2R, MEN1)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={`w-full pl-9 pr-3 py-2 text-xs rounded-lg border focus:outline-hidden focus:ring-1 focus:ring-blue-500 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
            }`}
          />
        </div>

        {/* System Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0 scrollbar-none">
          {systems.map((sys) => (
            <button
              key={sys}
              onClick={() => setSelectedSystemFilter(sys)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedSystemFilter === sys
                  ? 'bg-[#1963b3] text-white'
                  : isDark
                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {sys}
            </button>
          ))}
        </div>
      </div>

      {/* 2-Column Split: Topic List + Reading View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Topics List */}
        <div className="lg:col-span-5 space-y-2">
          {filteredArticles.map((art) => {
            const isSelected = selectedArticle.id === art.id;
            return (
              <div
                key={art.id}
                onClick={() => setSelectedArticle(art)}
                className={`p-4 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? 'border-[#1963b3] bg-blue-50/70 dark:bg-blue-950/40 shadow-xs'
                    : isDark
                    ? 'bg-slate-900 border-slate-800 hover:border-slate-700'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-[#1963b3] dark:text-blue-400 mb-1">
                  <span>{art.system}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                  {art.title}
                </h3>
                <p className="text-[11px] text-slate-500 line-clamp-2 mt-1">
                  {art.summary}
                </p>
              </div>
            );
          })}
        </div>

        {/* Right Column: Detailed Reader */}
        <div className="lg:col-span-7">
          <div
            className={`p-6 rounded-xl border shadow-xs space-y-5 ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
              <span className="text-xs font-bold text-[#1963b3] dark:text-blue-400 uppercase tracking-wide">
                {selectedArticle.system}
              </span>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1 leading-tight">
                {selectedArticle.title}
              </h2>
            </div>

            {/* Pathophysiology & Summary */}
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                Pathophysiology & Core Mechanism
              </h4>
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 text-justify">
                {selectedArticle.summary}
              </p>
            </div>

            {/* High Yield Key Associations */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-lg border border-slate-200 dark:border-slate-700/60">
              <h4 className="text-xs font-bold text-[#1963b3] dark:text-blue-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>High-Yield Board Pearls</span>
              </h4>
              <ul className="space-y-2 text-xs text-slate-800 dark:text-slate-200">
                {selectedArticle.highYieldPoints.map((point, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1963b3] shrink-0 mt-1.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Pharmacology Connection */}
            <div className="bg-amber-50 dark:bg-amber-950/30 p-4 rounded-lg border border-amber-200 dark:border-amber-800">
              <h4 className="text-xs font-bold text-amber-900 dark:text-amber-300 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <Pill className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Pharmacology & Therapeutics</span>
              </h4>
              <p className="text-xs text-slate-800 dark:text-amber-100 leading-relaxed">
                {selectedArticle.pharmacologyPearl}
              </p>
            </div>

            {/* Associated Genes & Biomarkers */}
            {selectedArticle.associatedGenes && (
              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Dna className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Associated Genes & Targets</span>
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {selectedArticle.associatedGenes.map((gene) => (
                    <span
                      key={gene}
                      className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded font-mono text-[11px] font-bold border border-indigo-200 dark:border-indigo-800"
                    >
                      {gene}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Action Footer */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <span className="text-[11px] text-slate-400">
                Aligned with USMLE Step 1 Content Outline
              </span>
              <button
                onClick={() => onStartSystemTest(selectedArticle.system)}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-[#1963b3] hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
              >
                Practice {selectedArticle.system} Qs
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
