#!/usr/bin/env node
/**
 * Generates public/mock-usmle-step1.sqlite with original USMLE Step 1 vignettes
 * using Schema v2, varied option counts (4, 5, 6, 8 options), mixed legacy A-F
 * and stable opt_01..opt_08 IDs, nullable/partial peer stats, tags, and
 * embedded clinical diagram media attachments.
 *
 * Run: npx tsx scripts/generate-mock-qbank.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { CREATE_SCHEMA_V2_SQL } from './qbank-converter/schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'mock-usmle-step1.sqlite');

const SLUG = 'mock-usmle-step1';
const NAME = 'Mock USMLE Step 1 QBank';
const STEP = 'Step 1';
const VERSION = '2.0.0';
const DESCRIPTION =
  'Original USMLE Step 1 Schema v2 mock SQLite QBank covering Anatomy, Pathology, Pharmacology, Physiology, and Microbiology with dynamic options and clinical diagrams.';

const RENAL_HEMODYNAMICS_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 180">
  <rect width="420" height="180" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="210" y="24" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">Bilateral Renal Artery Stenosis + ACE Inhibitor</text>
  <rect x="20" y="52" width="110" height="44" rx="6" fill="#dbeafe" stroke="#2563eb"/>
  <text x="75" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="bold" fill="#1e3a8a">Afferent Arteriole</text>
  <text x="75" y="87" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#1e40af">Fixed Stenosis Upstream</text>
  <ellipse cx="210" cy="74" rx="52" ry="30" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>
  <text x="210" y="71" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="bold" fill="#7f1d1d">Glomerulus</text>
  <text x="210" y="86" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#991b1b">PGC drops sharply</text>
  <rect x="290" y="52" width="110" height="44" rx="6" fill="#fef3c7" stroke="#d97706"/>
  <text x="345" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="bold" fill="#78350f">Efferent Arteriole</text>
  <text x="345" y="87" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#92400e">ACEi dilates (↓Ang II)</text>
  <line x1="130" y1="74" x2="156" y2="74" stroke="#334155" stroke-width="2"/>
  <line x1="264" y1="74" x2="290" y2="74" stroke="#334155" stroke-width="2"/>
  <text x="210" y="142" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" fill="#334155">Result: ↓ PGC → Acute ↓ GFR + ↑ Serum Creatinine + Hyperkalemia</text>
</svg>`,
  'utf8'
);

const CGD_DHR_FLOW_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 170">
  <rect width="420" height="170" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="210" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#0f172a">Dihydrorhodamine-123 (DHR) Flow Cytometry Assay</text>
  <line x1="40" y1="130" x2="390" y2="130" stroke="#475569" stroke-width="1.5"/>
  <line x1="40" y1="38" x2="40" y2="130" stroke="#475569" stroke-width="1.5"/>
  <path d="M55,130 Q75,52 95,130" fill="#fecaca" stroke="#dc2626" stroke-width="2"/>
  <text x="82" y="48" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="bold" fill="#991b1b">CGD Patient (Flat)</text>
  <path d="M245,130 Q290,44 335,130" fill="#bbf7d0" stroke="#16a34a" stroke-width="2"/>
  <text x="290" y="44" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="bold" fill="#166534">Normal Control (Shifted)</text>
  <text x="215" y="152" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#334155">Fluorescence Intensity After PMA Stimulation</text>
</svg>`,
  'utf8'
);

const EMBEDDED_ASSETS = new Map([
  [
    'renal-ras-acei.svg',
    {
      mediaId: 'med_mock_ras_diagram',
      filename: 'renal-ras-acei.svg',
      mediaType: 'diagram',
      mimeType: 'image/svg+xml',
      data: RENAL_HEMODYNAMICS_SVG,
    },
  ],
  [
    'cgd-dhr-flow.svg',
    {
      mediaId: 'med_mock_cgd_dhr',
      filename: 'cgd-dhr-flow.svg',
      mediaType: 'diagram',
      mimeType: 'image/svg+xml',
      data: CGD_DHR_FLOW_SVG,
    },
  ],
]);

const MOCK_QUESTIONS = [
  {
    id: 'MOCK-1001',
    question_type: 'single_best_answer',
    tags: ['brachial-plexus', 'shoulder-dislocation', 'anatomy'],
    stem:
      'A 24-year-old rugby player is tackled forcefully while his right arm is abducted and externally rotated. On arrival to the emergency department, he holds his right shoulder slightly abducted and externally rotated, with flattening of the normally rounded deltoid contour and a palpable prominence inferior to the coracoid process. Active abduction of the right shoulder past 15 degrees is weak, and pinprick sensation is reduced over a small patch of skin along the lateral upper arm. Which peripheral nerve courses closest to the surgical neck of the humerus and was most likely injured during this event?',
    clinical_vitals: {
      bp: '124/78 mmHg',
      hr: '92/min',
      rr: '18/min',
      temp: '36.9°C (98.4°F)',
      spo2: '99% on room air',
    },
    lab_table: null,
    image_url: null,
    image_caption: null,
    media: [],
    options: [
      { id: 'A', text: 'Axillary nerve', peerPercentage: 78 },
      { id: 'B', text: 'Musculocutaneous nerve', peerPercentage: 7 },
      { id: 'C', text: 'Radial nerve', peerPercentage: 8 },
      { id: 'D', text: 'Suprascapular nerve', peerPercentage: 5 },
      { id: 'E', text: 'Thoracodorsal nerve', peerPercentage: 2 },
    ],
    correct_option_id: 'A',
    educational_objective:
      'Anterior glenohumeral dislocation places the axillary nerve at risk as it winds posteriorly around the surgical neck of the humerus, producing deltoid weakness (abduction 15°–90°) and sensory loss over the lateral deltoid ("regimental badge" area).',
    explanation:
      'Anterior shoulder dislocation is the most common type of glenohumeral dislocation and typically results from a fall or forceful blow on an abducted, externally rotated arm. The humeral head is displaced anteriorly and inferiorly beneath the coracoid process, producing loss of the rounded shoulder contour. Because the axillary nerve (C5–C6) passes through the quadrangular space and wraps directly around the surgical neck of the humerus alongside the posterior circumflex humeral artery, it is the nerve most frequently injured. Axillary nerve palsy impairs the deltoid (abduction from 15° to 90°) and teres minor (external rotation) and causes numbness over the lateral upper arm.',
    incorrect_explanations: {
      B: 'The musculocutaneous nerve (C5–C7) pierces the coracobrachialis and innervates elbow flexors plus the lateral forearm via the lateral antebrachial cutaneous nerve; it is much less commonly injured in anterior dislocation.',
      C: 'The radial nerve runs in the radial groove at the midshaft of the humerus; injury causes wrist drop and triceps/extensor weakness rather than isolated deltoid palsy and lateral shoulder numbness.',
      D: 'The suprascapular nerve passes through the suprascapular notch to innervate the supraspinatus (initiating the first 15° of abduction) and infraspinatus without a cutaneous sensory territory over the lateral upper arm.',
      E: 'The thoracodorsal nerve innervates the latissimus dorsi (shoulder adduction, extension, and internal rotation) and does not wrap around the humeral surgical neck.',
    },
    comparison_table: {
      title: 'Upper Extremity Nerve Injuries by Humeral Location',
      headers: ['Location', 'Injured Nerve', 'Motor Deficit', 'Sensory Deficit'],
      rows: [
        ['Surgical neck', 'Axillary nerve', 'Deltoid (abduction 15°–90°)', 'Lateral upper arm'],
        ['Midshaft (radial groove)', 'Radial nerve', 'Wrist & finger extension', 'Dorsum of lateral hand'],
        ['Distal supracondylar', 'Median nerve', 'Thumb opposition & flexion', 'Lateral 3.5 palmar digits'],
        ['Medial epicondyle', 'Ulnar nerve', 'Intrinsic hand muscles', 'Medial 1.5 digits'],
      ],
    },
    system: 'Musculoskeletal System',
    subject: 'Anatomy',
    difficulty: 'Easy',
    high_yield_topic: 'Shoulder Dislocation & Axillary Nerve Palsy',
  },
  {
    id: 'MOCK-1002',
    question_type: 'single_best_answer',
    tags: ['hcm', 'sudden-cardiac-death', 'pathology', '6-options'],
    stem:
      'A 19-year-old collegiate basketball player collapses suddenly during practice and is successfully resuscitated from ventricular fibrillation with an automated external defibrillator. He reports two brief exertional syncopal episodes over the past year, and a paternal uncle died suddenly at age 26 while jogging. Cardiac auscultation detects a harsh systolic crescendo-decrescendo murmur along the left lower sternal border that becomes louder when he moves quickly from squatting to standing and softer with sustained handgrip. Echocardiography reveals asymmetric thickening of the interventricular septum and systolic anterior motion of the anterior mitral valve leaflet. Biopsy of the affected myocardium is most likely to reveal which histologic feature?',
    clinical_vitals: {
      bp: '112/72 mmHg',
      hr: '64/min',
      rr: '16/min',
      temp: '36.8°C (98.2°F)',
      spo2: '99% on room air',
    },
    lab_table: [
      { test: 'Troponin I', value: '0.02 ng/mL', reference: '<0.04 ng/mL' },
      { test: 'B-type natriuretic peptide', value: '240 pg/mL', reference: '<100 pg/mL' },
    ],
    image_url: null,
    image_caption: null,
    media: [],
    options: [
      { id: 'A', text: 'Granulomatous foci containing multinucleated Aschoff giant cells', peerPercentage: 6 },
      { id: 'B', text: 'Hypertrophied myocytes arranged in disorganized, branching whorls', peerPercentage: 74 },
      { id: 'C', text: 'Dense subendocardial fibrosis accompanied by eosinophilic infiltration', peerPercentage: 5 },
      { id: 'D', text: 'Patchy lymphocytic infiltration with focal myocyte necrosis', peerPercentage: 8 },
      { id: 'E', text: 'Extensive golden-brown iron deposition within cardiomyocytes', peerPercentage: 4 },
      { id: 'F', text: 'Fibrofatty replacement predominantly involving the right ventricular free wall', peerPercentage: 3 },
    ],
    correct_option_id: 'B',
    educational_objective:
      'Hypertrophic cardiomyopathy is most often an autosomal dominant sarcomeric disorder (commonly MYBPC3 or MYH7) characterized by asymmetric septal hypertrophy, dynamic LVOT obstruction, and histologic myofibrillar disarray.',
    explanation:
      'This young athlete presents with classic hypertrophic cardiomyopathy (HCM), an autosomal dominant disorder of cardiac sarcomere proteins (most frequently β-myosin heavy chain or myosin-binding protein C). Dynamic left ventricular outflow tract (LVOT) obstruction worsens when ventricular preload decreases (abrupt standing, Valsalva), increasing murmur intensity, and improves when afterload or preload rises (sustained handgrip, squatting). Grossly, the interventricular septum is asymmetrically thickened compared to the free wall, causing systolic anterior motion of the mitral leaflet. Histopathology classically demonstrates markedly hypertrophied cardiac myocytes arranged haphazardly ("myocyte/myofibrillar disarray") with interstitial fibrosis.',
    incorrect_explanations: {
      A: 'Aschoff bodies with Anitschkow cells are pathognomonic for acute rheumatic carditis following group A streptococcal pharyngitis, not familial HCM.',
      C: 'Endomyocardial fibrosis with eosinophilic infiltrates describes Loeffler endocarditis, a restrictive cardiomyopathy that presents with impaired diastolic filling rather than dynamic LVOT obstruction.',
      D: 'A lymphocytic infiltrate with myocyte necrosis is characteristic of viral myocarditis (e.g., Coxsackie B), not genetic asymmetric septal hypertrophy.',
      E: 'Cardiomyocyte iron deposition (seen with Prussian blue stain) occurs in hemochromatosis, which causes restrictive or dilated cardiomyopathy.',
      F: 'Right ventricular fibrofatty replacement characterizes arrhythmogenic right ventricular cardiomyopathy (ARVC), rather than asymmetric left ventricular septal hypertrophy.',
    },
    comparison_table: null,
    system: 'Cardiovascular System',
    subject: 'Pathology',
    difficulty: 'Medium',
    high_yield_topic: 'Hypertrophic Cardiomyopathy',
  },
  {
    id: 'MOCK-1003',
    question_type: 'single_best_answer',
    tags: ['copd', 'muscarinic-antagonists', '4-options'],
    stem:
      'A 67-year-old man with a 45-pack-year smoking history presents for routine management of chronic productive cough and exertional dyspnea. Spirometry demonstrates an FEV1/FVC ratio of 0.58 and an FEV1 of 54% predicted with minimal response to inhaled albuterol. His physician prescribes a long-acting inhaled maintenance bronchodilator that blocks parasympathetic bronchomotor tone via a quaternary ammonium structure, preventing significant systemic or central nervous system adverse effects. Inhibition of which intracellular signaling step directly mediates smooth muscle relaxation from this drug?',
    clinical_vitals: {
      bp: '136/82 mmHg',
      hr: '78/min',
      rr: '18/min',
      temp: '36.7°C (98.1°F)',
      spo2: '93% on room air',
    },
    lab_table: [
      { test: 'Arterial pH', value: '7.38', reference: '7.35–7.45' },
      { test: 'PaCO2', value: '46 mmHg', reference: '35–45 mmHg' },
      { test: 'PaO2', value: '68 mmHg', reference: '75–100 mmHg' },
    ],
    image_url: null,
    image_caption: null,
    media: [],
    options: [
      { id: 'A', text: 'Gs-coupled stimulation of adenylyl cyclase raising intracellular cAMP', peerPercentage: null },
      { id: 'B', text: 'Gq-mediated phospholipase C cleavage of PIP2 into IP3 and DAG', peerPercentage: null },
      { id: 'C', text: 'Phosphorylation of IκB triggering NF-κB inflammatory gene transcription', peerPercentage: null },
      { id: 'D', text: 'CysLT1 receptor activation promoting leukotriene-driven bronchospasm', peerPercentage: null },
    ],
    correct_option_id: 'B',
    educational_objective:
      'Inhaled muscarinic antagonists such as tiotropium and ipratropium competitively block M3 receptors on airway smooth muscle, preventing Gq-PLC-IP3/DAG-mediated intracellular calcium release and bronchoconstriction.',
    explanation:
      'The patient has moderate chronic obstructive pulmonary disease (COPD) and is started on a long-acting muscarinic antagonist (LAMA) such as tiotropium. Because tiotropium and ipratropium are permanently charged quaternary ammonium derivatives, they cross lipid membranes poorly and remain localized to the airways with minimal CNS or systemic antimuscarinic effects. Airway smooth muscle M3 muscarinic receptors are Gq-protein coupled; acetylcholine binding activates phospholipase C (PLC), which hydrolyzes phosphatidylinositol 4,5-bisphosphate (PIP2) into inositol trisphosphate (IP3) and diacylglycerol (DAG) to elevate intracellular Ca2+ and trigger contraction. Blocking M3 receptors halts this IP3/DAG cascade and promotes bronchodilation.',
    incorrect_explanations: {
      A: 'Gs-coupled adenylyl cyclase activation is stimulated by beta-2 agonists (e.g., albuterol, salmeterol) to relax smooth muscle, rather than inhibited by muscarinic blockers.',
      C: 'Suppression of NF-κB-driven cytokine transcription is a primary genomic mechanism of inhaled corticosteroids (e.g., fluticasone, budesonide).',
      D: 'Montelukast and zafirlukast antagonize CysLT1 leukotriene receptors rather than M3 cholinergic receptors.',
    },
    comparison_table: null,
    system: 'Respiratory System',
    subject: 'Pharmacology',
    difficulty: 'Medium',
    high_yield_topic: 'Antimuscarinic Bronchodilators (COPD)',
  },
  {
    id: 'MOCK-1004',
    question_type: 'multimedia',
    tags: ['renal-artery-stenosis', 'glomerular-autoregulation', 'diagram', '8-options'],
    stem:
      'A 64-year-old woman with longstanding hypertension and peripheral arterial disease begins a new daily antihypertensive pill. Three weeks later, she returns with progressive fatigue and mild nausea. Abdominal auscultation reveals a high-pitched continuous bruit over both flanks near the periumbilical region. Repeat basic metabolic panel shows that her serum creatinine has climbed from a baseline of 1.0 mg/dL to 2.6 mg/dL alongside newly elevated serum potassium. Based on the hemodynamic diagram below, which renal hemodynamic alteration best explains the acute drop in her glomerular filtration rate?',
    clinical_vitals: {
      bp: '154/92 mmHg',
      hr: '74/min',
      rr: '16/min',
      temp: '36.8°C (98.2°F)',
      spo2: '98% on room air',
    },
    lab_table: [
      { test: 'Serum Sodium', value: '139 mEq/L', reference: '136–145 mEq/L' },
      { test: 'Serum Potassium', value: '5.6 mEq/L', reference: '3.5–5.0 mEq/L' },
      { test: 'Blood Urea Nitrogen (BUN)', value: '34 mg/dL', reference: '7–20 mg/dL' },
      { test: 'Serum Creatinine', value: '2.6 mg/dL', reference: '0.6–1.2 mg/dL' },
    ],
    image_url: 'media://renal-ras-acei.svg',
    image_caption: 'Glomerular filtration pressure dynamics in bilateral renal artery stenosis following ACE inhibition.',
    media: [
      {
        mediaId: 'med_mock_ras_diagram',
        filename: 'renal-ras-acei.svg',
        mediaType: 'diagram',
        mimeType: 'image/svg+xml',
        placement: 'stem',
        caption: 'Glomerular filtration pressure dynamics in bilateral renal artery stenosis following ACE inhibition.',
        altText: 'Diagram showing efferent arteriolar dilation reducing glomerular capillary hydrostatic pressure after ACE inhibitor initiation',
        sortOrder: 0,
      },
    ],
    options: [
      { id: 'opt_01', text: 'Sympathetic constriction of the afferent arteriole lowering renal blood flow', peerPercentage: 11 },
      { id: 'opt_02', text: 'Dilation of the efferent arteriole reducing glomerular capillary hydrostatic pressure', peerPercentage: 76 },
      { id: 'opt_03', text: 'Impaired macula densa Na+/K+/2Cl- uptake disrupting tubuloglomerular feedback', peerPercentage: null },
      { id: 'opt_04', text: 'Elevated Bowman space oncotic pressure from glomerular basement damage', peerPercentage: 4 },
      { id: 'opt_05', text: 'Prostaglandin-mediated vasodilation increasing afferent arteriolar resistance', peerPercentage: null },
      { id: 'opt_06', text: 'Thrombotic occlusion of the arcuate arteries causing bilateral cortical necrosis', peerPercentage: 3 },
      { id: 'opt_07', text: 'Excess aldosterone-mediated sodium retention raising peritubular oncotic pressure', peerPercentage: 4 },
      { id: 'opt_08', text: 'Obstruction of distal collecting tubules by uric acid crystals', peerPercentage: 2 },
    ],
    correct_option_id: 'opt_02',
    educational_objective:
      'In bilateral renal artery stenosis, glomerular filtration depends on angiotensin II-mediated efferent arteriolar constriction; ACE inhibitors or ARBs dilate the efferent arteriole, sharply lowering glomerular capillary hydrostatic pressure (PGC) and GFR.',
    explanation:
      'Bilateral abdominal bruits in an older patient with atherosclerosis strongly suggest bilateral atherosclerotic renal artery stenosis. Chronic hypoperfusion activates the renin-angiotensin-aldosterone system, generating angiotensin II, which preferentially constricts the efferent arteriole to preserve glomerular capillary hydrostatic pressure (PGC) and maintain glomerular filtration rate (GFR) despite reduced renal blood flow. Initiating an ACE inhibitor or ARB blocks angiotensin II formation/action, causing efferent arteriolar dilation, a sudden fall in PGC and GFR (manifesting as rising creatinine), and hypoaldosteronism-related hyperkalemia.',
    incorrect_explanations: {
      opt_01: 'NSAIDs reduce afferent arteriolar prostaglandin dilation (causing unopposed afferent constriction), whereas ACE inhibitors/ARBs primarily dilate the efferent arteriole.',
      opt_03: 'Loop diuretics inhibit the NKCC2 transporter at the macula densa and impair tubuloglomerular feedback, but they do not produce this classic post-RAAS-blockade hyperkalemic azotemia with renal bruits.',
      opt_04: 'Normally Bowman space oncotic pressure is negligible (~0 mmHg), and ACE inhibition lowers rather than increases proteinuria.',
      opt_05: 'Prostaglandins dilate the afferent arteriole (decreasing resistance), not increasing resistance.',
      opt_06: 'Bilateral renal cortical necrosis presents with acute anuria and flank pain during septic shock or obstetric emergencies, not subacute ACE-inhibitor initiation.',
      opt_07: 'ACE inhibitors lower aldosterone (causing hyperkalemia and natriuresis) rather than increasing aldosterone.',
      opt_08: 'Uric acid crystal nephropathy typically follows tumor lysis syndrome rather than antihypertensive initiation in atherosclerotic RAS.',
    },
    comparison_table: {
      title: 'Arteriolar Effects on Renal Hemodynamics',
      headers: ['Intervention', 'Afferent Arteriole', 'Efferent Arteriole', 'GFR Effect'],
      rows: [
        ['Angiotensin II (low dose)', 'Minimal change', 'Constricts', 'Increases / Preserved'],
        ['ACE inhibitor / ARB', 'Minimal change', 'Dilates', 'Decreases (sharp drop in bilateral RAS)'],
        ['NSAIDs', 'Constricts (blocks PGE2/PGI2)', 'Minimal change', 'Decreases'],
      ],
    },
    system: 'Renal & Urinary System',
    subject: 'Physiology',
    difficulty: 'Medium',
    high_yield_topic: 'Renal Artery Stenosis & Glomerular Autoregulation',
  },
  {
    id: 'MOCK-1005',
    question_type: 'multimedia',
    tags: ['cgd', 'nadph-oxidase', 'immunodeficiency'],
    stem:
      'A 4-year-old boy is evaluated for recurrent suppurative cervical lymphadenitis, a recent hepatic abscess, and two hospitalizations for bacterial pneumonia over the past 18 months. Cultures from his liver abscess grew Serratia marcescens, and an earlier lymph node aspirate grew Staphylococcus aureus. Serum IgG, IgA, and IgM levels as well as peripheral T- and B-cell counts are normal. Isolated peripheral neutrophils show intact chemotaxis and phagocytosis of opsonized beads, yet fail to oxidize dihydrorhodamine-123 into fluorescent rhodamine after phorbol ester stimulation. Deficient generation of which molecule explains this patient’s susceptibility to infection?',
    clinical_vitals: {
      bp: '96/62 mmHg',
      hr: '106/min',
      rr: '22/min',
      temp: '38.4°C (101.1°F)',
      spo2: '98% on room air',
    },
    lab_table: [
      { test: 'White Blood Cell Count', value: '16,800/mm³', reference: '4,500–13,500/mm³' },
      { test: 'Serum IgG', value: '920 mg/dL', reference: '500–1,300 mg/dL' },
      { test: 'Serum IgA', value: '110 mg/dL', reference: '45–235 mg/dL' },
      { test: 'Serum IgM', value: '105 mg/dL', reference: '40–180 mg/dL' },
    ],
    image_url: null,
    image_caption: null,
    media: [
      {
        mediaId: 'med_mock_cgd_dhr',
        filename: 'cgd-dhr-flow.svg',
        mediaType: 'diagram',
        mimeType: 'image/svg+xml',
        placement: 'explanation',
        caption: 'DHR-123 flow cytometry comparison showing absent respiratory burst fluorescence shift in CGD.',
        altText: 'DHR flow cytometry curve comparing flat CGD neutrophil response against normal control',
        sortOrder: 0,
      },
    ],
    options: [
      { id: 'A', text: 'Nitric oxide produced by macrophage inducible nitric oxide synthase', peerPercentage: 6 },
      { id: 'B', text: 'Superoxide anion produced by the phagocyte NADPH oxidase complex', peerPercentage: 80 },
      { id: 'C', text: 'Hypochlorous acid due to isolated deficiency of myeloperoxidase', peerPercentage: 9 },
      { id: 'D', text: 'Perforin and granzyme B released from cytotoxic lymphocyte granules', peerPercentage: 3 },
      { id: 'E', text: 'Terminal complement C5b-9 membrane attack complex', peerPercentage: 2 },
    ],
    correct_option_id: 'B',
    educational_objective:
      'Chronic granulomatous disease results from defective NADPH oxidase, impairing superoxide anion generation during the respiratory burst and causing recurrent infections by catalase-positive organisms (e.g., Staphylococcus aureus, Serratia marcescens, Aspergillus).',
    explanation:
      'This boy has chronic granulomatous disease (CGD), most commonly X-linked recessive due to a CYBB mutation encoding the gp91phox subunit of phagocyte NADPH oxidase. Phagocytes successfully chemotax and engulf bacteria, but cannot reduce molecular oxygen into superoxide anion (O2•−) during the respiratory burst—resulting in an abnormal dihydrorhodamine-123 (DHR) flow cytometry test and negative nitroblue tetrazolium test. Catalase-negative bacteria generate enough endogenous H2O2 for neutrophil myeloperoxidase to kill them, whereas catalase-positive organisms (such as Staphylococcus aureus, Serratia marcescens, Burkholderia cepacia, Nocardia, and Aspergillus) neutralize their own H2O2 and survive intracellularly, leading to recurrent abscesses and granuloma formation.',
    incorrect_explanations: {
      A: 'Inducible nitric oxide synthase contributes to macrophage microbicidal activity, but NADPH oxidase deficiency—not iNOS failure—is the cause of abnormal DHR testing in CGD.',
      C: 'Myeloperoxidase deficiency impairs conversion of H2O2 to hypochlorous acid (HOCl), but superoxide production (and thus DHR/NBT testing for respiratory burst initiation) remains intact and most patients are asymptomatic.',
      D: 'Perforin/granzyme defects impair NK and CD8+ T-cell cytotoxicity (seen in familial hemophagocytic lymphohistiocytosis), not neutrophil oxidative burst.',
      E: 'Terminal complement (C5–C9) deficiency predisposes primarily to recurrent Neisseria infections rather than catalase-positive liver abscesses with abnormal DHR oxidation.',
    },
    comparison_table: null,
    system: 'Immune System',
    subject: 'Microbiology',
    difficulty: 'Medium',
    high_yield_topic: 'Chronic Granulomatous Disease (Catalase-Positive Organisms)',
  },
];

function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('Expected at least 1 mock question.');
  }

  const seenIds = new Set();

  for (const q of questions) {
    const requiredTextFields = [
      'id',
      'stem',
      'correct_option_id',
      'educational_objective',
      'explanation',
      'system',
      'subject',
      'difficulty',
      'high_yield_topic',
    ];
    for (const field of requiredTextFields) {
      if (typeof q[field] !== 'string' || !q[field].trim()) {
        throw new Error(`Question ${q.id || '(unknown)'} is missing required field: ${field}`);
      }
    }

    if (seenIds.has(q.id)) {
      throw new Error(`Duplicate question ID detected: ${q.id}`);
    }
    seenIds.add(q.id);

    if (!Array.isArray(q.options) || q.options.length < 2) {
      throw new Error(`Question ${q.id} must have at least 2 options`);
    }

    const optIds = q.options.map((o) => o.id);
    if (new Set(optIds).size !== optIds.length) {
      throw new Error(`Question ${q.id} has duplicate option IDs`);
    }
    for (const opt of q.options) {
      if (typeof opt.id !== 'string' || !opt.id.trim()) {
        throw new Error(`Question ${q.id} has option with missing ID`);
      }
      if (typeof opt.text !== 'string' || !opt.text.trim()) {
        throw new Error(`Question ${q.id} option ${opt.id} has empty text`);
      }
      if (
        opt.peerPercentage !== null &&
        opt.peerPercentage !== undefined &&
        (typeof opt.peerPercentage !== 'number' ||
          !Number.isFinite(opt.peerPercentage) ||
          opt.peerPercentage < 0 ||
          opt.peerPercentage > 100)
      ) {
        throw new Error(`Question ${q.id} option ${opt.id} has invalid peerPercentage`);
      }
    }

    if (!optIds.includes(q.correct_option_id)) {
      throw new Error(
        `Question ${q.id} correct_option_id "${q.correct_option_id}" does not match any option ID`
      );
    }

    if (!q.incorrect_explanations || typeof q.incorrect_explanations !== 'object') {
      throw new Error(`Question ${q.id} must include incorrect_explanations object`);
    }
    for (const optId of optIds) {
      if (optId !== q.correct_option_id && !String(q.incorrect_explanations[optId] || '').trim()) {
        throw new Error(`Question ${q.id} is missing incorrect rationale for option ${optId}`);
      }
    }
  }
}

async function main() {
  validateQuestions(MOCK_QUESTIONS);

  const SQL = await initSqlJs({
    locateFile: (file) => path.join(ROOT_DIR, 'node_modules/sql.js/dist', file),
  });
  const db = new SQL.Database();

  try {
    db.run(CREATE_SCHEMA_V2_SQL);
    const nowIso = new Date().toISOString();

    const mStmt = db.prepare(`
      INSERT OR REPLACE INTO media (
        media_id, filename, media_type, mime_type, data, file_size, sha256, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const asset of EMBEDDED_ASSETS.values()) {
      const sha = crypto.createHash('sha256').update(asset.data).digest('hex');
      const bytes = new Uint8Array(asset.data);
      mStmt.run([
        asset.mediaId,
        asset.filename,
        asset.mediaType,
        asset.mimeType,
        bytes,
        bytes.byteLength,
        sha,
        nowIso,
      ]);
    }
    mStmt.free();

    const metaStmt = db.prepare(`
      INSERT OR REPLACE INTO qbank_meta (
        slug, name, step, description, version, schema_version, question_count, media_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    metaStmt.run([
      SLUG,
      NAME,
      STEP,
      DESCRIPTION,
      VERSION,
      2,
      MOCK_QUESTIONS.length,
      EMBEDDED_ASSETS.size,
      nowIso,
      nowIso,
    ]);
    metaStmt.free();

    const qStmt = db.prepare(`
      INSERT OR REPLACE INTO questions (
        id, qbank_slug, question_type, stem, clinical_vitals_json, lab_table_json,
        image_url, image_caption, options_json, correct_option_id,
        educational_objective, explanation, incorrect_explanations_json,
        comparison_table_json, references_json, tags_json,
        system, subject, difficulty, high_yield_topic,
        media_in_stem, randomize_options, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const qmStmt = db.prepare(`
      INSERT OR REPLACE INTO question_media (
        id, question_id, media_id, placement, option_id, caption, alt_text, transcript, sort_order, duration, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let qmIdx = 0;
    for (const q of MOCK_QUESTIONS) {
      const mediaInStem = (q.media || []).some((m) => m.placement === 'stem') ? 1 : 0;
      qStmt.run([
        q.id,
        SLUG,
        q.question_type || 'single_best_answer',
        q.stem,
        q.clinical_vitals ? JSON.stringify(q.clinical_vitals) : null,
        q.lab_table ? JSON.stringify(q.lab_table) : null,
        q.image_url || null,
        q.image_caption || null,
        JSON.stringify(q.options),
        q.correct_option_id,
        q.educational_objective,
        q.explanation,
        JSON.stringify(q.incorrect_explanations),
        q.comparison_table ? JSON.stringify(q.comparison_table) : null,
        null,
        q.tags ? JSON.stringify(q.tags) : null,
        q.system,
        q.subject,
        q.difficulty,
        q.high_yield_topic,
        mediaInStem,
        0,
        nowIso,
        nowIso,
      ]);

      for (const att of q.media || []) {
        qmIdx += 1;
        qmStmt.run([
          `qm_mock_${qmIdx}`,
          q.id,
          att.mediaId,
          att.placement,
          att.optionId || null,
          att.caption || null,
          att.altText || null,
          att.transcript || null,
          att.sortOrder ?? 0,
          null,
          null,
        ]);
      }
    }
    qStmt.free();
    qmStmt.free();

    const countRes = db.exec('SELECT COUNT(*) FROM questions');
    const dbQuestionCount = Number(countRes?.[0]?.values?.[0]?.[0] ?? 0);
    if (dbQuestionCount !== MOCK_QUESTIONS.length) {
      throw new Error(
        `Inserted question count mismatch: expected ${MOCK_QUESTIONS.length}, got ${dbQuestionCount}`
      );
    }

    const integrityRes = db.exec('PRAGMA integrity_check');
    const integrityStatus = String(integrityRes?.[0]?.values?.[0]?.[0] ?? '');
    if (integrityStatus !== 'ok') {
      throw new Error(`PRAGMA integrity_check failed: ${integrityStatus}`);
    }

    const fkRes = db.exec('PRAGMA foreign_key_check');
    const fkIssues = fkRes?.[0]?.values?.length ?? 0;
    if (fkIssues > 0) {
      throw new Error(`PRAGMA foreign_key_check failed with ${fkIssues} violation(s)`);
    }

    const bytes = db.export();
    await fs.writeFile(OUTPUT_PATH, Buffer.from(bytes));

    console.log(
      JSON.stringify(
        {
          file: path.relative(ROOT_DIR, OUTPUT_PATH),
          slug: SLUG,
          name: NAME,
          step: STEP,
          version: VERSION,
          schemaVersion: 2,
          questionCount: dbQuestionCount,
          mediaCount: EMBEDDED_ASSETS.size,
          optionCounts: MOCK_QUESTIONS.map((q) => ({ id: q.id, count: q.options.length })),
          sizeBytes: bytes.byteLength,
          integrityCheck: integrityStatus,
          foreignKeyIssues: fkIssues,
          questionIds: MOCK_QUESTIONS.map((q) => q.id),
        },
        null,
        2
      )
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Mock QBank generation failed:', err);
  process.exit(1);
});
