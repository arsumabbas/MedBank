/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type DrillSystem =
  | 'All'
  | 'Cardiology'
  | 'Neurology'
  | 'Pharmacology'
  | 'Microbiology'
  | 'Renal'
  | 'Endocrine';

export const DRILL_SYSTEMS: DrillSystem[] = [
  'All',
  'Cardiology',
  'Neurology',
  'Pharmacology',
  'Microbiology',
  'Renal',
  'Endocrine',
];

export type DrillGameId =
  | 'bubble-pop'
  | 'true-false'
  | 'guess-dx'
  | 'match-pairs'
  | 'word-recall'
  | 'order-steps';

export interface TrueFalseDrill {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  statement: string;
  answer: boolean;
  pearl: string;
}

export interface GuessDxDrill {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  clues: [string, string, string, string];
  options: [string, string, string, string];
  correctIndex: number;
  pearl: string;
}

export interface BubbleRound {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  prompt: string;
  correct: string[];
  distractors: string[];
  pearl: string;
}

export interface MatchPairSet {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  title: string;
  pairs: Array<{ left: string; right: string }>;
}

export interface WordRecallDrill {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  answer: string; // uppercase A-Z only for clean letter tiles
  displayAnswer: string;
  clue: string;
  hint: string;
  pearl: string;
}

export interface OrderStepsDrill {
  id: string;
  system: Exclude<DrillSystem, 'All'>;
  title: string;
  prompt: string;
  steps: string[]; // in exact correct order
  pearl: string;
}

export const TRUE_FALSE_DRILLS: TrueFalseDrill[] = [
  {
    id: 'tf-card-1',
    system: 'Cardiology',
    statement: 'The Valsalva maneuver makes the murmur of hypertrophic cardiomyopathy louder.',
    answer: true,
    pearl: 'Reduced venous return shrinks LV cavity size, bringing the septum and anterior mitral leaflet closer together earlier in systole.',
  },
  {
    id: 'tf-card-2',
    system: 'Cardiology',
    statement: 'Loop diuretics reduce all-cause mortality in chronic HFrEF.',
    answer: false,
    pearl: 'Loop diuretics improve symptoms only. Mortality benefit comes from ARNI/ACEi/ARB, beta-blockers, MRAs, and SGLT2 inhibitors.',
  },
  {
    id: 'tf-card-3',
    system: 'Cardiology',
    statement: 'ST elevation in leads II, III, and aVF indicates an inferior myocardial infarction, most often from the RCA.',
    answer: true,
    pearl: 'Always check right-sided lead V4R for RV infarction and avoid nitrates because the RV depends on preload.',
  },
  {
    id: 'tf-card-4',
    system: 'Cardiology',
    statement: 'Cardiac tamponade typically presents with a narrow pulse pressure and pulsus paradoxus >10 mm Hg.',
    answer: true,
    pearl: 'Inspiration shifts the interventricular septum toward the LV, dropping stroke volume and systolic pressure.',
  },
  {
    id: 'tf-neuro-1',
    system: 'Neurology',
    statement: 'Patients with Lambert-Eaton myasthenic syndrome become weaker with repeated muscle contraction.',
    answer: false,
    pearl: 'Lambert-Eaton gets stronger with use as presynaptic Ca²⁺ influx builds ACh. Myasthenia gravis fatigues with use.',
  },
  {
    id: 'tf-neuro-2',
    system: 'Neurology',
    statement: 'A lateral medullary (Wallenberg) stroke produces hoarseness, dysphagia, and ipsilateral Horner syndrome.',
    answer: true,
    pearl: 'Occlusion of PICA damages nucleus ambiguus, descending sympathetics, and the spinothalamic tract.',
  },
  {
    id: 'tf-neuro-3',
    system: 'Neurology',
    statement: 'A lesion of Meyer loop in the temporal lobe causes an inferior quadrantanopia.',
    answer: false,
    pearl: 'Meyer loop carries inferior retinal fibers, causing a superior quadrantanopia ("pie in the sky").',
  },
  {
    id: 'tf-pharm-1',
    system: 'Pharmacology',
    statement: 'Fomepizole is the first-line antidote for both methanol and ethylene glycol poisoning.',
    answer: true,
    pearl: 'Fomepizole competitively inhibits alcohol dehydrogenase, blocking toxic metabolite formation (formic acid / oxalic acid).',
  },
  {
    id: 'tf-pharm-2',
    system: 'Pharmacology',
    statement: 'In heparin-induced thrombocytopenia (HIT II), the safest next step is switching from unfractionated heparin to enoxaparin.',
    answer: false,
    pearl: 'Enoxaparin cross-reacts with HIT antibodies. Stop all heparin and start a direct thrombin inhibitor like argatroban or bivalirudin.',
  },
  {
    id: 'tf-pharm-3',
    system: 'Pharmacology',
    statement: 'ARBs are far less likely than ACE inhibitors to cause a dry cough because they do not elevate bradykinin levels.',
    answer: true,
    pearl: 'ACE normally degrades bradykinin; ARBs selectively block AT1 receptors while sparing ACE.',
  },
  {
    id: 'tf-micro-1',
    system: 'Microbiology',
    statement: 'Legionella pneumophila grows best on buffered charcoal yeast extract (BCYE) agar supplemented with iron and cysteine.',
    answer: true,
    pearl: 'Suspect Legionella with atypical pneumonia, watery diarrhea, and hyponatremia after aerosolized water exposure.',
  },
  {
    id: 'tf-micro-2',
    system: 'Microbiology',
    statement: 'Both diphtheria toxin and Pseudomonas exotoxin A act by activating adenylate cyclase.',
    answer: false,
    pearl: 'Both ADP-ribosylate elongation factor-2 (EF-2), halting host protein synthesis.',
  },
  {
    id: 'tf-micro-3',
    system: 'Microbiology',
    statement: 'Cryptococcus neoformans has a thick polysaccharide capsule visible as a clear halo on India ink stain.',
    answer: true,
    pearl: 'Causes subacute meningitis in HIV patients with CD4 <100; induce with amphotericin B plus flucytosine.',
  },
  {
    id: 'tf-renal-1',
    system: 'Renal',
    statement: 'Type 4 renal tubular acidosis is the only RTA characterized by hyperkalemia.',
    answer: true,
    pearl: 'Types 1 and 2 cause hypokalemia; Type 4 stems from hypoaldosteronism or aldosterone resistance.',
  },
  {
    id: 'tf-renal-2',
    system: 'Renal',
    statement: 'Bartter syndrome causes low urine calcium, mirroring chronic thiazide diuretic use.',
    answer: false,
    pearl: 'Bartter mimics loop diuretics (NKCC2 defect) with high urine calcium. Gitelman mimics thiazides with low urine calcium.',
  },
  {
    id: 'tf-renal-3',
    system: 'Renal',
    statement: 'Anti-PLA2R antibodies are strongly associated with primary membranous nephropathy.',
    answer: true,
    pearl: 'Subepithelial immune deposits produce "spike and dome" appearance on silver stain and carry high renal vein thrombosis risk.',
  },
  {
    id: 'tf-endo-1',
    system: 'Endocrine',
    statement: 'Subacute (de Quervain) thyroiditis presents with a painful thyroid and low radioactive iodine uptake.',
    answer: true,
    pearl: 'Granulomatous post-viral destruction releases preformed thyroid hormone while suppressing new iodine uptake.',
  },
  {
    id: 'tf-endo-2',
    system: 'Endocrine',
    statement: 'Primary hyperaldosteronism (Conn syndrome) classically causes severe pitting peripheral edema.',
    answer: false,
    pearl: 'Aldosterone escape via ANP prevents significant edema despite hypertension, hypokalemia, and metabolic alkalosis.',
  },
];

export const GUESS_DX_DRILLS: GuessDxDrill[] = [
  {
    id: 'gdx-card-1',
    system: 'Cardiology',
    clues: [
      'A 52-year-old man has dyspnea, hypotension, and elevated jugular venous pressure.',
      'Heart sounds are distant and muffled on auscultation.',
      'ECG demonstrates low-voltage QRS complexes with beat-to-beat alternating amplitudes.',
      'Blood pressure drops 18 mm Hg during deep inspiration.',
    ],
    options: ['Cardiac Tamponade', 'Aortic Dissection', 'Tension Pneumothorax', 'Dilated Cardiomyopathy'],
    correctIndex: 0,
    pearl: 'Beck triad + electrical alternans + pulsus paradoxus >10 mm Hg point to pericardial tamponade.',
  },
  {
    id: 'gdx-card-2',
    system: 'Cardiology',
    clues: [
      'A 22-year-old athlete collapses briefly during basketball practice.',
      'Harsh systolic murmur is heard at the left lower sternal border without radiating to the carotids.',
      'Handgrip decreases the murmur intensity while Valsalva increases it.',
      'Echocardiogram reveals asymmetric septal hypertrophy.',
    ],
    options: ['Aortic Stenosis', 'Hypertrophic Cardiomyopathy', 'Ventricular Septal Defect', 'Mitral Regurgitation'],
    correctIndex: 1,
    pearl: 'HCM is the only classic systolic ejection murmur that gets louder with Valsalva and quieter with handgrip/squatting.',
  },
  {
    id: 'gdx-neuro-1',
    system: 'Neurology',
    clues: [
      'A 61-year-old smoker develops sudden vertigo, nausea, and intractable hiccups.',
      'Exam shows hoarseness and an absent gag reflex on the left.',
      'Left pupil is constricted with mild ptosis and facial anhidrosis.',
      'Pain and temperature are lost on the left face and right trunk/extremities.',
    ],
    options: ['Weber Syndrome', 'Wallenberg Syndrome', 'Brown-Séquard Syndrome', 'Central Cord Syndrome'],
    correctIndex: 1,
    pearl: 'Lateral medullary (PICA) infarction gives dysphagia/hoarseness, ipsilateral Horner, and crossed pain/temp loss.',
  },
  {
    id: 'gdx-neuro-2',
    system: 'Neurology',
    clues: [
      'A 64-year-old woman reports difficulty climbing stairs and rising from a chair.',
      'She also complains of dry mouth and blurred vision.',
      'Deep tendon reflexes are diminished initially but return after 10 seconds of exercise.',
      'Chest CT finds a central lung mass with neuroendocrine histology.',
    ],
    options: ['Myasthenia Gravis', 'Guillain-Barré Syndrome', 'Lambert-Eaton Syndrome', 'Polymyositis'],
    correctIndex: 2,
    pearl: 'Presynaptic Ca²⁺ channel antibodies (often paraneoplastic from small-cell lung cancer) improve with repetitive use.',
  },
  {
    id: 'gdx-pharm-1',
    system: 'Pharmacology',
    clues: [
      'A hospitalized patient develops a swollen, painful calf 7 days after hip arthroplasty.',
      'Platelet count has fallen from 260,000/μL to 105,000/μL since admission.',
      'No new antibiotics were started, and coagulation times are normal.',
      'Immunoassay detects IgG antibodies against PF4 complexes.',
    ],
    options: ['TTP', 'DIC', 'Heparin-Induced Thrombocytopenia (HIT II)', 'ITP'],
    correctIndex: 2,
    pearl: 'HIT II causes thrombosis with low platelets 5–10 days after heparin exposure. Stop heparin and start argatroban.',
  },
  {
    id: 'gdx-micro-1',
    system: 'Microbiology',
    clues: [
      'A 58-year-old traveler develops fever, cough, and confusion after a cruise.',
      'She also reports non-bloody watery diarrhea and mild abdominal cramps.',
      'Labs show serum sodium of 127 mEq/L and relative bradycardia.',
      'Routine Gram stain shows plenty of neutrophils but very few visible organisms.',
    ],
    options: ['Streptococcus pneumoniae', 'Legionella pneumophila', 'Mycoplasma pneumoniae', 'Klebsiella pneumoniae'],
    correctIndex: 1,
    pearl: 'Atypical pneumonia + GI symptoms + hyponatremia points to Legionella. Order the urine antigen test.',
  },
  {
    id: 'gdx-renal-1',
    system: 'Renal',
    clues: [
      'A 47-year-old man has frothy urine, periorbital edema, and hyperlipidemia.',
      'Random urine protein-to-creatinine ratio is 6.2 g/g.',
      'Flank pain and gross hematuria develop suddenly one week later.',
      'Kidney biopsy shows "spike and dome" thickening with granular IgG and anti-PLA2R positivity.',
    ],
    options: ['Minimal Change Disease', 'FSGS', 'Primary Membranous Nephropathy', 'IgA Nephropathy'],
    correctIndex: 2,
    pearl: 'Membranous nephropathy carries the highest nephrotic risk of renal vein thrombosis due to antithrombin III loss.',
  },
  {
    id: 'gdx-endo-1',
    system: 'Endocrine',
    clues: [
      'A 34-year-old woman presents with palpitations, heat intolerance, and tremor.',
      'Two weeks earlier she recovered from a viral upper respiratory illness.',
      'Her thyroid gland is exquisitely tender, with pain radiating to her jaw.',
      'ESR is 72 mm/hr and radioactive iodine uptake is markedly decreased.',
    ],
    options: ['Graves Disease', 'Subacute (de Quervain) Thyroiditis', 'Toxic Multinodular Goiter', 'Riedel Thyroiditis'],
    correctIndex: 1,
    pearl: 'De Quervain thyroiditis causes painful thyrotoxicosis, high ESR, and low RAIU — treat symptomatically with NSAIDs.',
  },
];

export const BUBBLE_ROUNDS: BubbleRound[] = [
  {
    id: 'bub-card-1',
    system: 'Cardiology',
    prompt: 'Pop the 3 drug classes that improve survival in HFrEF',
    correct: ['Carvedilol', 'Spironolactone', 'Empagliflozin'],
    distractors: ['Furosemide', 'Digoxin', 'Amlodipine', 'Ibuprofen'],
    pearl: 'Core mortality-reducing pillars: ARNI/ACEi/ARB, evidence-based beta-blocker, MRA, and SGLT2 inhibitor.',
  },
  {
    id: 'bub-card-2',
    system: 'Cardiology',
    prompt: 'Pop all 3 findings of Beck triad / tamponade',
    correct: ['Hypotension', 'JVD', 'Muffled heart sounds'],
    distractors: ['Bounding pulses', 'Wide pulse pressure', 'ST depression', 'Splinter lesions'],
    pearl: 'Beck triad = hypotension + jugular venous distension + muffled heart sounds.',
  },
  {
    id: 'bub-neuro-1',
    system: 'Neurology',
    prompt: 'Pop the 3 features of ipsilateral Horner syndrome',
    correct: ['Ptosis', 'Miosis', 'Anhidrosis'],
    distractors: ['Mydriasis', 'Hyperhidrosis', 'Diplopia', 'Proptosis'],
    pearl: 'Sympathetic chain damage causes drooping eyelid (ptosis), small pupil (miosis), and lost sweating (anhidrosis).',
  },
  {
    id: 'bub-pharm-1',
    system: 'Pharmacology',
    prompt: 'Pop the 3 agents that cause drug-induced lupus',
    correct: ['Hydralazine', 'Procainamide', 'Isoniazid'],
    distractors: ['Metformin', 'Lisinopril', 'Albuterol', 'Omeprazole'],
    pearl: 'Remember SHIP: Sulfonamides, Hydralazine, Isoniazid, Procainamide (anti-histone antibodies).',
  },
  {
    id: 'bub-micro-1',
    system: 'Microbiology',
    prompt: 'Pop the 3 encapsulated bacteria needing opsonization',
    correct: ['S. pneumoniae', 'H. influenzae B', 'N. meningitidis'],
    distractors: ['E. coli O157', 'C. tetani', 'M. pneumoniae', 'B. pertussis'],
    pearl: 'Asplenic patients are vulnerable to SHiN: S. pneumoniae, H. influenzae type B, and N. meningitidis.',
  },
  {
    id: 'bub-renal-1',
    system: 'Renal',
    prompt: 'Pop the 3 classic features of Nephrotic syndrome',
    correct: ['Proteinuria >3.5 g', 'Hypoalbuminemia', 'Hyperlipidemia'],
    distractors: ['RBC casts', 'HTN emergency', 'Eosinophiluria', 'Low urine Na⁺'],
    pearl: 'Nephrotic syndrome = heavy proteinuria (>3.5 g/day), hypoalbuminemia, edema, hyperlipidemia/lipiduria.',
  },
  {
    id: 'bub-endo-1',
    system: 'Endocrine',
    prompt: 'Pop the 3 classic lab clues of Conn syndrome',
    correct: ['High aldosterone', 'Low renin', 'Hypokalemia'],
    distractors: ['High renin', 'Hyperkalemia', 'Metabolic acidosis', 'Severe edema'],
    pearl: 'Primary hyperaldosteronism gives HTN, high aldosterone/low renin ratio (>20), hypokalemia, and metabolic alkalosis.',
  },
];

export const MATCH_PAIR_SETS: MatchPairSet[] = [
  {
    id: 'mp-pharm-1',
    system: 'Pharmacology',
    title: 'Toxicology Antidotes',
    pairs: [
      { left: 'Acetaminophen', right: 'N-acetylcysteine' },
      { left: 'Methanol', right: 'Fomepizole' },
      { left: 'Heparin', right: 'Protamine sulfate' },
      { left: 'Benzodiazepine', right: 'Flumazenil' },
      { left: 'Beta-blocker', right: 'Glucagon' },
    ],
  },
  {
    id: 'mp-card-1',
    system: 'Cardiology',
    title: 'Coronary Territories',
    pairs: [
      { left: 'II, III, aVF', right: 'Inferior (RCA)' },
      { left: 'V1–V4', right: 'Anterior (LAD)' },
      { left: 'I, aVL, V5–V6', right: 'Lateral (LCx)' },
      { left: 'V7–V9', right: 'Posterior (PDA)' },
      { left: 'V4R elevation', right: 'RV infarction' },
    ],
  },
  {
    id: 'mp-micro-1',
    system: 'Microbiology',
    title: 'Special Media & Stains',
    pairs: [
      { left: 'Legionella', right: 'BCYE agar' },
      { left: 'Cryptococcus', right: 'India ink halo' },
      { left: 'Mycobacterium', right: 'Ziehl-Neelsen' },
      { left: 'C. diphtheriae', right: 'Tellurite agar' },
      { left: 'B. pertussis', right: 'Regan-Lowe' },
    ],
  },
  {
    id: 'mp-neuro-1',
    system: 'Neurology',
    title: 'Classic Neurological Signs',
    pairs: [
      { left: 'PICA stroke', right: 'Wallenberg' },
      { left: 'Temporal lobe', right: 'Pie in the sky' },
      { left: 'Parietal lobe', right: 'Pie on the floor' },
      { left: 'AChR antibodies', right: 'Myasthenia Gravis' },
      { left: 'Presynaptic Ca²⁺ Ab', right: 'Lambert-Eaton' },
    ],
  },
  {
    id: 'mp-renal-1',
    system: 'Renal',
    title: 'Renal Syndromes & Transport',
    pairs: [
      { left: 'Bartter', right: 'NKCC2 (loop-like)' },
      { left: 'Gitelman', right: 'NCC (thiazide-like)' },
      { left: 'Membranous', right: 'Anti-PLA2R' },
      { left: 'Type 4 RTA', right: 'Hyperkalemia' },
      { left: 'Type 1 RTA', right: 'pH >5.5 + stones' },
    ],
  },
  {
    id: 'mp-endo-1',
    system: 'Endocrine',
    title: 'Endocrine Hallmarks',
    pairs: [
      { left: 'de Quervain', right: 'Painful + low RAIU' },
      { left: 'Graves', right: 'TSH receptor Ab' },
      { left: 'Conn', right: 'High aldo / low renin' },
      { left: 'Pheochromocytoma', right: 'Metanephrines' },
      { left: 'Addison', right: 'Hyperpigmentation' },
    ],
  },
];

export const WORD_RECALL_DRILLS: WordRecallDrill[] = [
  {
    id: 'wr-pharm-1',
    system: 'Pharmacology',
    answer: 'FOMEPIZOLE',
    displayAnswer: 'Fomepizole',
    clue: 'First-line antidote that inhibits alcohol dehydrogenase in methanol and ethylene glycol poisoning.',
    hint: 'Starts with F and ends with E (10 letters).',
    pearl: 'Prevents conversion of methanol to formic acid (blindness) and ethylene glycol to oxalic acid (renal crystals).',
  },
  {
    id: 'wr-card-1',
    system: 'Cardiology',
    answer: 'TAMPONADE',
    displayAnswer: 'Tamponade',
    clue: 'Pericardial emergency featuring pulsus paradoxus >10 mm Hg, hypotension, JVD, and electrical alternans.',
    hint: '9 letters; treat immediately with pericardiocentesis.',
    pearl: 'Fluid restricts diastolic filling across all chambers equally.',
  },
  {
    id: 'wr-neuro-1',
    system: 'Neurology',
    answer: 'WALLENBERG',
    displayAnswer: 'Wallenberg',
    clue: 'Lateral medullary syndrome caused by PICA occlusion: hoarseness, dysphagia, hiccups, and Horner syndrome.',
    hint: 'Eponym starting with W (10 letters).',
    pearl: 'Unique brainstem stroke presenting with dysphagia and crossed pain/temperature loss.',
  },
  {
    id: 'wr-micro-1',
    system: 'Microbiology',
    answer: 'LEGIONELLA',
    displayAnswer: 'Legionella',
    clue: 'Water-borne atypical pneumonia causing watery diarrhea, hyponatremia, and a positive urine antigen test.',
    hint: 'Cultured on BCYE agar with iron & cysteine.',
    pearl: 'Treat empirically with a macrolide (azithromycin) or respiratory fluoroquinolone.',
  },
  {
    id: 'wr-pharm-2',
    system: 'Pharmacology',
    answer: 'ARGATROBAN',
    displayAnswer: 'Argatroban',
    clue: 'Parenteral direct thrombin inhibitor used to anticoagulate patients with heparin-induced thrombocytopenia (HIT II).',
    hint: '10 letters; cleared mainly by the liver.',
    pearl: 'Always stop every form of heparin (including flushes) when HIT II is suspected.',
  },
  {
    id: 'wr-renal-1',
    system: 'Renal',
    answer: 'GITELMAN',
    displayAnswer: 'Gitelman',
    clue: 'Tubulopathy mimicking thiazide diuretics with hypomagnesemia, hypokalemia, and low urine calcium.',
    hint: '8 letters; milder than Bartter syndrome.',
    pearl: 'Defect in the DCT sodium-chloride cotransporter (NCC).',
  },
  {
    id: 'wr-endo-1',
    system: 'Endocrine',
    answer: 'PROPRANOLOL',
    displayAnswer: 'Propranolol',
    clue: 'Non-selective beta-blocker used in thyroid storm because it also inhibits peripheral T4 to T3 conversion.',
    hint: '11 letters; classic beta-blocker.',
    pearl: 'Blocks both adrenergic symptoms and peripheral deiodination.',
  },
];

export const ORDER_STEPS_DRILLS: OrderStepsDrill[] = [
  {
    id: 'os-card-1',
    system: 'Cardiology',
    title: 'Anaphylaxis Stabilization',
    prompt: 'Arrange the acute steps for severe anaphylaxis in order:',
    steps: [
      'Intramuscular epinephrine (lateral thigh)',
      'Secure airway & high-flow oxygen',
      'IV crystalloid bolus for hypotension',
      'H1/H2 blockers and systemic steroids',
    ],
    pearl: 'IM epinephrine is always first-line — never delay it for antihistamines or steroids.',
  },
  {
    id: 'os-pharm-1',
    system: 'Pharmacology',
    title: 'HIT II Management Sequence',
    prompt: 'Order the steps when platelets drop >50% after heparin exposure:',
    steps: [
      'Calculate 4T pretest probability score',
      'Stop all heparin immediately (including flushes)',
      'Start non-heparin anticoagulant (e.g., argatroban)',
      'Order anti-PF4/heparin antibody immunoassay',
    ],
    pearl: 'Do not wait for lab confirmation before stopping heparin in intermediate/high 4T probability.',
  },
  {
    id: 'os-endo-1',
    system: 'Endocrine',
    title: 'Thyroid Storm Drug Order',
    prompt: 'Order the classic 4 P’s of acute thyroid storm treatment:',
    steps: [
      'Propranolol (control rate & T4→T3)',
      'PTU / Methimazole (block new synthesis)',
      'Potassium iodide (wait 1 hr after PTU)',
      'Prednisone / Hydrocortisone (block conversion)',
    ],
    pearl: 'Giving iodine before thionamides can fuel new thyroid hormone synthesis (Jod-Basedow effect).',
  },
  {
    id: 'os-renal-1',
    system: 'Renal',
    title: 'Acute Hyperkalemia (with Peaked T Waves)',
    prompt: 'Order the management priorities for severe hyperkalemia:',
    steps: [
      'IV calcium gluconate (stabilize myocardium)',
      'IV regular insulin + dextrose (shift K⁺ inward)',
      'Nebulized albuterol (adjunct intracellular shift)',
      'Loop diuretic / binder / dialysis (eliminate K⁺)',
    ],
    pearl: 'Calcium protects the heart within minutes but does not lower total body potassium.',
  },
];

export function shuffleArray<T>(input: readonly T[]): T[] {
  const arr = [...input];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
