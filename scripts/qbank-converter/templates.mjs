/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  Document as DocxDocument,
  Packer as DocxPacker,
  Paragraph as DocxParagraph,
  Table as DocxTable,
  TableCell as DocxTableCell,
  TableRow as DocxTableRow,
  TextRun as DocxTextRun,
  WidthType as DocxWidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import {
  EXCEL_META_COLUMNS,
  EXCEL_QUESTION_COLUMNS,
  ROOT_DIR,
  VALID_DIFFICULTIES,
  VALID_STEPS,
  VALID_SUBJECTS,
  VALID_SYSTEMS,
} from './schema.mjs';

export const TEMPLATES_DIR = path.join(ROOT_DIR, 'scripts', 'qbank-converter', 'templates');

function p(text, { bold = false } = {}) {
  return new DocxParagraph({
    children: [new DocxTextRun({ text, bold })],
  });
}

function makeWordTable(headers, rows) {
  const allRows = [headers, ...rows];
  return new DocxTable({
    width: { size: 100, type: DocxWidthType.PERCENTAGE },
    rows: allRows.map(
      (cells, rIdx) =>
        new DocxTableRow({
          children: cells.map(
            (cellText) =>
              new DocxTableCell({
                children: [
                  new DocxParagraph({
                    children: [
                      new DocxTextRun({
                        text: String(cellText),
                        bold: rIdx === 0,
                      }),
                    ],
                  }),
                ],
              })
          ),
        })
    ),
  });
}

export async function generateStarterTemplates(outDir = TEMPLATES_DIR) {
  await fs.mkdir(outDir, { recursive: true });

  const exampleMeta = {
    slug: 'template-step1-sample',
    name: 'Template Step 1 Sample QBank',
    step: 'Step 1',
    version: '2.0.0',
    description:
      'Starter v2 template demonstrating dynamic option counts, nullable peer percentages, tags, tables, and rationales.',
  };

  const exampleRow1 = {
    question_id: 'TPL-1001',
    step: 'Step 1',
    subject: 'Pathology',
    system: 'Cardiovascular System',
    topic: 'Acute Pericarditis',
    difficulty: 'Medium',
    question_type: 'single_best_answer',
    vignette:
      'A 34-year-old man comes to the emergency department with sharp substernal chest pain that began 12 hours ago. Two weeks earlier, he had a brief upper respiratory viral illness.\n\nThe pain worsens when he lies supine and improves when he sits upright and leans forward. Auscultation reveals a high-pitched scratchy sound heard best along the left lower sternal border during expiration.',
    option_a: 'Diffuse concave ST-segment elevations with PR-segment depression',
    option_b: 'Convex ST-segment elevations restricted to leads II, III, and aVF',
    option_c: 'Deep symmetric T-wave inversions isolated to leads V1 and V2',
    option_d: 'Delta waves with a shortened PR interval across precordial leads',
    option_e: 'Electrical alternans with low-voltage QRS complexes throughout',
    option_f: '',
    options_json: '',
    correct_answer: 'A',
    detailed_explanation:
      'This patient presents with acute fibrinous pericarditis following a viral prodrome. Positional pleuritic chest pain relieved by leaning forward and a pericardial friction rub are classic clinical features.\n\nElectrocardiography in early acute pericarditis characteristically shows diffuse, concave-upward ("saddle-shaped") ST-segment elevations across multiple vascular territories alongside PR-segment depression (and PR elevation in aVR).',
    incorrect_options_explanation:
      'B: Convex ST-segment elevations in a single coronary territory (II, III, aVF) indicate an acute inferior myocardial infarction rather than diffuse pericardial inflammation.\nC: Deep symmetric precordial T-wave inversions suggest localized myocardial ischemia (Wellens pattern) rather than early acute pericarditis.\nD: Shortened PR intervals with delta waves characterize ventricular pre-excitation (Wolff-Parkinson-White syndrome).\nE: Low-voltage QRS complexes with beat-to-beat electrical alternans suggest large pericardial effusion with cardiac tamponade rather than uncomplicated acute pericarditis.',
    learning_objective:
      'Acute pericarditis causes positional chest pain improved by leaning forward, a friction rub, and diffuse concave ST elevations with PR depression on ECG.',
    image_filename: '',
    image_caption: '',
    media_json: '',
    tags_json: JSON.stringify(['pericarditis', 'ecg', 'chest-pain']),
    randomize_options: '',
    clinical_vitals_json: JSON.stringify({
      bp: '122/76 mmHg',
      hr: '98/min',
      rr: '18/min',
      temp: '37.8°C (100.0°F)',
      spo2: '99% on room air',
    }),
    lab_table_json: JSON.stringify([
      { test: 'Troponin I', value: '0.02 ng/mL', reference: '<0.04 ng/mL' },
      { test: 'C-Reactive Protein (CRP)', value: '48 mg/L', reference: '<10 mg/L' },
    ]),
    comparison_table_json: JSON.stringify({
      headers: ['Condition', 'Chest Pain Character', 'Classic ECG Finding'],
      rows: [
        ['Acute Pericarditis', 'Sharp, improves leaning forward', 'Diffuse concave ST elevation + PR depression'],
        ['Acute STEMI', 'Crushing pressure, unchanged by position', 'Localized convex ST elevation + reciprocal depression'],
      ],
    }),
    references: 'Harrison Principles of Internal Medicine: Pericardial Disease',
  };

  const exampleRow2Options = [
    { id: 'opt_01', text: 'Acetazolamide (carbonic anhydrase inhibitor)', peerPercentage: null },
    { id: 'opt_02', text: 'Furosemide (loop NKCC2 inhibitor)', peerPercentage: 11 },
    { id: 'opt_03', text: 'Hydrochlorothiazide (early DCT NCC inhibitor)', peerPercentage: 76 },
    { id: 'opt_04', text: 'Spironolactone (mineralocorticoid receptor antagonist)', peerPercentage: null },
    { id: 'opt_05', text: 'Amiloride (collecting duct ENaC blocker)', peerPercentage: 4 },
    { id: 'opt_06', text: 'Mannitol (osmotic diuretic)', peerPercentage: 3 },
    { id: 'opt_07', text: 'Tolvaptan (V2 vasopressin antagonist)', peerPercentage: null },
  ];

  const exampleRow2 = {
    question_id: 'TPL-1002',
    step: 'Step 1',
    subject: 'Pharmacology',
    system: 'Renal & Urinary System',
    topic: 'Thiazide Diuretics & Calcium Homeostasis (7-Option Example)',
    difficulty: 'Medium',
    question_type: 'single_best_answer',
    vignette:
      'A 52-year-old man with recurrent calcium oxalate nephrolithiasis and stage 1 hypertension is started on a single daily antihypertensive agent that also lowers urinary calcium excretion. Which medication best matches this dual therapeutic effect?',
    option_a: '',
    option_b: '',
    option_c: '',
    option_d: '',
    option_e: '',
    option_f: '',
    options_json: JSON.stringify(exampleRow2Options),
    correct_answer: 'opt_03',
    detailed_explanation:
      'Thiazide diuretics (e.g., hydrochlorothiazide, chlorthalidone) inhibit the Na+/Cl- cotransporter (NCC) in the early distal convoluted tubule and enhance basolateral Na+/Ca2+ exchange, increasing calcium reabsorption and lowering urinary calcium excretion.',
    incorrect_options_explanation:
      'opt_01: Acetazolamide alkalinizes urine and can predispose to calcium phosphate stones.\n' +
      'opt_02: Loop diuretics abolish the lumen-positive potential and worsen hypercalciuria.\n' +
      'opt_04: Spironolactone is potassium-sparing and not first-line to reduce urinary calcium.\n' +
      'opt_05: Amiloride blocks ENaC without matching thiazide hypocalciuric efficacy.\n' +
      'opt_06: Mannitol is an intravenous osmotic diuretic not used chronically for hypertension.\n' +
      'opt_07: Tolvaptan promotes free-water aquaresis for hyponatremia or ADPKD.',
    learning_objective:
      'Thiazide diuretics inhibit NCC in the early distal convoluted tubule and reduce urinary calcium excretion in patients with calcium nephrolithiasis.',
    image_filename: '',
    image_caption: '',
    media_json: '',
    tags_json: JSON.stringify(['nephrolithiasis', 'thiazides', 'dynamic-7-options']),
    randomize_options: 'false',
    clinical_vitals_json: '',
    lab_table_json: '',
    comparison_table_json: '',
    references: 'Katzung Basic & Clinical Pharmacology: Diuretic Agents',
  };

  // 1. Starter Word (.docx) Template (shows both 5-option and 7-option A–G blocks)
  const docxPath = path.join(outDir, 'qbank-template.docx');
  const doc = new DocxDocument({
    sections: [
      {
        children: [
          p(`Slug: ${exampleMeta.slug}`),
          p(`Name: ${exampleMeta.name}`),
          p(`Step: ${exampleMeta.step}`),
          p(`Version: ${exampleMeta.version}`),
          p(`Description: ${exampleMeta.description}`),
          p('---'),
          p(`ID: ${exampleRow1.question_id}`),
          p(`Step: ${exampleRow1.step}`),
          p(`Subject: ${exampleRow1.subject}`),
          p(`System: ${exampleRow1.system}`),
          p(`Topic: ${exampleRow1.topic}`),
          p(`Difficulty: ${exampleRow1.difficulty}`),
          p('Tags: pericarditis, ecg, chest-pain'),
          p('Vignette:'),
          p(
            'A 34-year-old man comes to the emergency department with sharp substernal chest pain that began 12 hours ago. Two weeks earlier, he had a brief upper respiratory viral illness.'
          ),
          p(
            'The pain worsens when he lies supine and improves when he sits upright and leans forward. Auscultation reveals a high-pitched scratchy sound heard best along the left lower sternal border during expiration.'
          ),
          p('Vitals: BP: 122/76 mmHg; HR: 98/min; RR: 18/min; Temp: 37.8°C (100.0°F); SpO2: 99% on room air'),
          p('Lab Findings:'),
          makeWordTable(
            ['Laboratory Test', 'Result', 'Reference Range'],
            [
              ['Troponin I', '0.02 ng/mL', '<0.04 ng/mL'],
              ['C-Reactive Protein (CRP)', '48 mg/L', '<10 mg/L'],
            ]
          ),
          p(`A. ${exampleRow1.option_a}`),
          p(`B. ${exampleRow1.option_b}`),
          p(`C. ${exampleRow1.option_c}`),
          p(`D. ${exampleRow1.option_d}`),
          p(`E. ${exampleRow1.option_e}`),
          p(`Correct Answer: ${exampleRow1.correct_answer}`),
          p('Explanation:'),
          p(
            'This patient presents with acute fibrinous pericarditis following a viral prodrome. Positional pleuritic chest pain relieved by leaning forward and a pericardial friction rub are classic clinical features.'
          ),
          p(
            'Electrocardiography in early acute pericarditis characteristically shows diffuse, concave-upward ("saddle-shaped") ST-segment elevations across multiple vascular territories alongside PR-segment depression (and PR elevation in aVR).'
          ),
          p('Comparison Table:'),
          makeWordTable(
            ['Condition', 'Chest Pain Character', 'Classic ECG Finding'],
            [
              ['Acute Pericarditis', 'Sharp, improves leaning forward', 'Diffuse concave ST elevation + PR depression'],
              ['Acute STEMI', 'Crushing pressure, unchanged by position', 'Localized convex ST elevation + reciprocal depression'],
            ]
          ),
          p('Incorrect Options:'),
          p(
            'B: Convex ST-segment elevations in a single coronary territory (II, III, aVF) indicate an acute inferior myocardial infarction rather than diffuse pericardial inflammation.'
          ),
          p(
            'C: Deep symmetric precordial T-wave inversions suggest localized myocardial ischemia (Wellens pattern) rather than early acute pericarditis.'
          ),
          p(
            'D: Shortened PR intervals with delta waves characterize ventricular pre-excitation (Wolff-Parkinson-White syndrome).'
          ),
          p(
            'E: Low-voltage QRS complexes with beat-to-beat electrical alternans suggest large pericardial effusion with cardiac tamponade rather than uncomplicated acute pericarditis.'
          ),
          p(`Learning Objective: ${exampleRow1.learning_objective}`),
          p('---'),
          p(`ID: ${exampleRow2.question_id}`),
          p(`Step: ${exampleRow2.step}`),
          p(`Subject: ${exampleRow2.subject}`),
          p(`System: ${exampleRow2.system}`),
          p(`Topic: ${exampleRow2.topic}`),
          p(`Difficulty: ${exampleRow2.difficulty}`),
          p('Tags: nephrolithiasis, thiazides, dynamic-7-options'),
          p('Vignette:'),
          p(exampleRow2.vignette),
          p('A. Acetazolamide (carbonic anhydrase inhibitor)'),
          p('B. Furosemide (loop NKCC2 inhibitor)'),
          p('C. Hydrochlorothiazide (early DCT NCC inhibitor)'),
          p('D. Spironolactone (mineralocorticoid receptor antagonist)'),
          p('E. Amiloride (collecting duct ENaC blocker)'),
          p('F. Mannitol (osmotic diuretic)'),
          p('G. Tolvaptan (V2 vasopressin antagonist)'),
          p('Correct Answer: C'),
          p(`Explanation: ${exampleRow2.detailed_explanation}`),
          p('Incorrect Options:'),
          p('A: Acetazolamide alkalinizes urine and can predispose to calcium phosphate stones.'),
          p('B: Loop diuretics abolish the lumen-positive potential and worsen hypercalciuria.'),
          p('D: Spironolactone is potassium-sparing and not first-line to reduce urinary calcium.'),
          p('E: Amiloride blocks ENaC without matching thiazide hypocalciuric efficacy.'),
          p('F: Mannitol is an intravenous osmotic diuretic not used chronically for hypertension.'),
          p('G: Tolvaptan promotes free-water aquaresis for hyponatremia or ADPKD.'),
          p(`Learning Objective: ${exampleRow2.learning_objective}`),
          p('---'),
        ],
      },
    ],
  });

  const docxBuf = await DocxPacker.toBuffer(doc);
  await fs.writeFile(docxPath, docxBuf);

  // 2. Starter Excel (.xlsx) Template (with v2 columns + Field_Reference helper sheet)
  const xlsxPath = path.join(outDir, 'qbank-template.xlsx');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Coursology QBank Converter';
  wb.created = new Date();

  const metaSheet = wb.addWorksheet('QBank_Meta');
  metaSheet.columns = EXCEL_META_COLUMNS;
  metaSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  metaSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1963B3' } };
  metaSheet.addRow(exampleMeta);
  metaSheet.views = [{ state: 'frozen', ySplit: 1 }];

  const qSheet = wb.addWorksheet('Questions');
  qSheet.columns = EXCEL_QUESTION_COLUMNS;
  qSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  qSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1963B3' } };
  qSheet.addRow(exampleRow1);
  qSheet.addRow(exampleRow2);
  qSheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'top', wrapText: true };
    }
  });
  qSheet.views = [{ state: 'frozen', ySplit: 1 }];

  const refSheet = wb.addWorksheet('Field_Reference');
  refSheet.columns = [
    { key: 'field', header: 'Allowed Field', width: 24 },
    { key: 'values', header: 'Accepted Values & Notes', width: 88 },
  ];
  refSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  refSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2240' } };
  refSheet.addRow({ field: 'step', values: VALID_STEPS.join(' | ') });
  refSheet.addRow({ field: 'difficulty', values: VALID_DIFFICULTIES.join(' | ') });
  refSheet.addRow({
    field: 'options_json',
    values:
      'Optional JSON array of >= 2 options: [{"id":"opt_01","text":"...","peerPercentage":null}, ...] (no fixed limit; preserves case-sensitive IDs & nullable peer percentages)',
  });
  refSheet.addRow({
    field: 'correct_answer',
    values: 'Exact matching option ID (e.g. A..Z, AA.., or opt_01..opt_NN)',
  });
  refSheet.addRow({
    field: 'media_json',
    values:
      'Optional JSON array of media attachments: [{"filename":"ecg.png","placement":"stem|option|explanation|reference","optionId":"opt_01","caption":"...","transcript":"..."}]',
  });
  refSheet.addRow({
    field: 'tags_json',
    values: 'Optional JSON array or comma-separated list of topic tags',
  });
  VALID_SUBJECTS.forEach((s) => refSheet.addRow({ field: 'subject', values: s }));
  VALID_SYSTEMS.forEach((s) => refSheet.addRow({ field: 'system', values: s }));

  await wb.xlsx.writeFile(xlsxPath);

  return { docxPath, xlsxPath };
}
