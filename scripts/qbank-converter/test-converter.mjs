#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * End-to-end verification suite for the Word-to-SQLite QBank converter.
 * Writes only inside scripts/qbank-converter/test-output/ and never modifies
 * public/uworld-sample.sqlite or public/mock-usmle-step1.sqlite.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import {
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import initSqlJs from 'sql.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const TEST_OUT = path.join(__dirname, 'test-output');
const CLI_PATH = path.join(ROOT_DIR, 'scripts', 'convert-qbank.mjs');

function createSyntheticPng(width, height, r, g, b) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const border = x < 4 || y < 4 || x >= width - 4 || y >= height - 4;
      raw[px] = border ? 255 : r;
      raw[px + 1] = border ? 255 : g;
      raw[px + 2] = border ? 255 : b;
      raw[px + 3] = 255;
    }
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function p(text) {
  return new Paragraph({ children: [new TextRun({ text })] });
}

function makeWordTable(headers, rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headers, ...rows].map(
      (cells, rIdx) =>
        new TableRow({
          children: cells.map(
            (val) =>
              new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: String(val), bold: rIdx === 0 })],
                  }),
                ],
              })
          ),
        })
    ),
  });
}

async function runCli(args) {
  try {
    const res = await execFileAsync('node', [CLI_PATH, ...args], {
      cwd: ROOT_DIR,
    });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    return {
      code: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout || '',
      stderr: err.stderr || err.message,
    };
  }
}

async function sha256(filePath) {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function main() {
  const beforeUworld = await sha256(path.join(ROOT_DIR, 'public/uworld-sample.sqlite'));
  const beforeMock = await sha256(path.join(ROOT_DIR, 'public/mock-usmle-step1.sqlite'));

  await fs.rm(TEST_OUT, { recursive: true, force: true });
  await fs.mkdir(TEST_OUT, { recursive: true });

  const pngBlue = createSyntheticPng(96, 64, 25, 99, 179);
  const pngCrimson = createSyntheticPng(96, 64, 179, 45, 65);

  // 1. Create valid 5-question DOCX with multi-paragraph stems, soft breaks, Word tables, vitals, and embedded images
  const validDocxPath = path.join(TEST_OUT, 'valid-sample.docx');
  const validDoc = new Document({
    sections: [
      {
        children: [
          p('Slug: conv-step1-sample'),
          p('Name: Converter Verification Step 1 QBank'),
          p('Step: Step 1'),
          p('Version: 1.0.0'),
          p('Description: Five original Step 1 vignettes testing tables, vitals, images, and validation.'),
          p('---'),

          // Q1: Pathology / Cardiovascular System / Easy + Lab Table + Comparison Table + Vitals
          p('ID: CONV-1001'),
          p('Step: Step 1'),
          p('Subject: Pathology'),
          p('System: Cardiovascular System'),
          p('Topic: Infective Endocarditis of Native Valves'),
          p('Difficulty: Easy'),
          p('Vignette:'),
          new Paragraph({
            children: [
              new TextRun('A 54-year-old man develops low-grade fever, malaise, and night sweats 3 weeks after undergoing a dental root canal procedure.'),
              new TextRun({ break: 1 }),
              new TextRun('He has a history of a congenitally bicuspid aortic valve and takes no daily medications.'),
            ],
          }),
          p('Physical examination reveals a new early diastolic decrescendo murmur along the left sternal border and small tender nodules on the pads of his fingers.'),
          p('Vitals: BP: 118/64 mmHg; HR: 102/min; RR: 18/min; Temp: 38.3°C (100.9°F); SpO2: 98% on room air'),
          p('Lab Findings:'),
          makeWordTable(
            ['Laboratory Test', 'Result', 'Reference Range'],
            [
              ['Hemoglobin', '11.2 g/dL', '13.5–17.5 g/dL'],
              ['White Blood Cell Count', '14,200/mm³', '4,500–11,000/mm³'],
              ['ESR', '68 mm/hr', '0–15 mm/hr'],
            ]
          ),
          p('A. Gram-positive cocci in chains that are alpha-hemolytic and optochin-resistant'),
          p('B. Gram-positive cocci in clusters that are catalase-positive and coagulase-positive'),
          p('C. Gram-positive cocci in pairs that grow selectively in 6.5% NaCl broth'),
          p('D. Gram-negative diplococci that ferment both glucose and maltose'),
          p('E. Pleomorphic gram-negative coccobacilli requiring factors V and X'),
          p('Correct Answer: A'),
          p('Explanation:'),
          p('Subacute native-valve endocarditis following dental manipulation is most commonly caused by viridans group streptococci (e.g., Streptococcus sanguinis, S. mitis).'),
          p('Viridans streptococci are alpha-hemolytic, optochin-resistant, and bile-insoluble organisms that colonize oral mucosa and bind exposed fibrin-platelet thrombi on damaged valves via extracellular dextrans.'),
          p('Comparison Table:'),
          makeWordTable(
            ['Organism', 'Classic Setting', 'Hemolysis / Optochin'],
            [
              ['Viridans streptococci', 'Dental procedure + damaged native valve', 'Alpha-hemolytic, optochin-resistant'],
              ['Streptococcus pneumoniae', 'Community-acquired lobar pneumonia', 'Alpha-hemolytic, optochin-sensitive'],
            ]
          ),
          p('Incorrect Options:'),
          p('B: Staphylococcus aureus causes acute, rapidly destructive endocarditis typically associated with intravenous drug use or prosthetic devices rather than subacute post-dental presentation.'),
          p('C: Enterococcus faecalis grows in 6.5% NaCl and typically causes endocarditis after genitourinary or gastrointestinal tract instrumentation.'),
          p('D: Neisseria meningitidis ferments glucose and maltose and classically causes meningitis or meningococcemia rather than subacute post-dental endocarditis.'),
          p('E: Haemophilus influenzae requires factors X and V; HACEK organisms are a less common cause of subacute endocarditis compared with viridans streptococci.'),
          p('Learning Objective: Viridans group streptococci (alpha-hemolytic, optochin-resistant) are the leading cause of subacute infective endocarditis on previously abnormal native valves following dental procedures.'),
          p('---'),

          // Q2: Pharmacology / Respiratory System / Medium + Embedded Image #1
          p('ID: CONV-1002'),
          p('Step: Step 1'),
          p('Subject: Pharmacology'),
          p('System: Respiratory System'),
          p('Topic: Beta-2 Adrenergic Agonists in Acute Bronchospasm'),
          p('Difficulty: Medium'),
          p('Vignette:'),
          p('A 22-year-old woman with mild persistent asthma presents to the urgent care clinic with acute wheezing and shortness of breath triggered by cold air exposure. She is administered a nebulized short-acting bronchodilator that rapidly relaxes bronchial smooth muscle without blocking muscarinic receptors.'),
          new Paragraph({
            children: [
              new ImageRun({
                data: pngBlue,
                transformation: { width: 160, height: 100 },
                type: 'png',
              }),
            ],
          }),
          p('Image Caption: Representative spirometry flow-volume loop illustrating expiratory scooping before bronchodilator administration.'),
          p('A. Inhibition of phosphodiesterase-4 elevating intracellular cGMP'),
          p('B. Gs-coupled activation of adenylyl cyclase increasing intracellular cAMP'),
          p('C. Blockade of CysLT1 leukotriene receptors on airway mast cells'),
          p('D. Inhibition of phospholipase A2 preventing arachidonic acid release'),
          p('E. Direct blockade of M3 muscarinic cholinergic receptors'),
          p('Correct Answer: B'),
          p('Explanation:'),
          p('Short-acting beta-2 adrenergic agonists such as albuterol bind Gs-protein-coupled beta-2 receptors on bronchial smooth muscle, stimulating adenylyl cyclase to convert ATP to cAMP. Elevated cAMP activates protein kinase A, which phosphorylates myosin light-chain kinase (inactivating it) and promotes smooth muscle relaxation.'),
          p('Incorrect Options:'),
          p('A: PDE-4 inhibitors such as roflumilast raise cAMP (not cGMP) and are used as oral maintenance therapy in severe COPD, not acute asthma rescue.'),
          p('C: Montelukast blocks CysLT1 leukotriene receptors for chronic asthma prophylaxis and aspirin-exacerbated respiratory disease.'),
          p('D: Corticosteroids induce lipocortin (annexin A1) to inhibit phospholipase A2, providing anti-inflammatory control over hours to days rather than rapid rescue bronchodilation.'),
          p('E: Ipratropium blocks M3 muscarinic receptors rather than stimulating adrenergic signaling.'),
          p('Learning Objective: Beta-2 agonists relieve acute bronchospasm via Gs-coupled stimulation of adenylyl cyclase, increasing intracellular cAMP and activating protein kinase A.'),
          p('---'),

          // Q3: Physiology / Renal & Urinary System / Medium + Lab Table
          p('ID: CONV-1003'),
          p('Step: Step 1'),
          p('Subject: Physiology'),
          p('System: Renal & Urinary System'),
          p('Topic: Loop of Henle Countercurrent Multiplication'),
          p('Difficulty: Medium'),
          p('Vignette:'),
          p('A 61-year-old man with decompensated heart failure receives an intravenous loop diuretic to relieve pulmonary congestion. Urine output rises briskly over the next 4 hours, accompanied by increased urinary excretion of both sodium and calcium.'),
          p('Vitals: BP: 132/80 mmHg; HR: 88/min; RR: 20/min; Temp: 36.8°C; SpO2: 95% on 2L NC'),
          p('Lab Findings:'),
          makeWordTable(
            ['Laboratory Test', 'Result', 'Reference Range'],
            [
              ['Serum Potassium', '3.1 mEq/L', '3.5–5.0 mEq/L'],
              ['Serum Calcium', '8.2 mg/dL', '8.5–10.5 mg/dL'],
            ]
          ),
          p('A. Inhibition of apical Na+/Cl- cotransporter in the early distal convoluted tubule'),
          p('B. Blockade of ENaC sodium channels in the cortical collecting tubule'),
          p('C. Inhibition of NKCC2 reducing the lumen-positive paracellular voltage gradient'),
          p('D. Inhibition of carbonic anhydrase in the proximal convoluted tubule'),
          p('E. Antagonism of V2 vasopressin receptors along the medullary collecting duct'),
          p('Correct Answer: C'),
          p('Explanation:'),
          p('Loop diuretics (furosemide, bumetanide, torsemide) inhibit the apical Na+/K+/2Cl- cotransporter (NKCC2) in the thick ascending limb of the loop of Henle. Normally, potassium recycling through apical ROMK channels creates a lumen-positive electrical potential that drives paracellular reabsorption of Ca2+ and Mg2+. Blocking NKCC2 abolishes this lumen-positive potential and increases urinary Ca2+ and Mg2+ wasting.'),
          p('Incorrect Options:'),
          p('A: Thiazide diuretics inhibit NCC in the early distal convoluted tubule and decrease urinary calcium excretion by enhancing proximal and distal Ca2+ reabsorption.'),
          p('B: Amiloride and triamterene block ENaC channels in collecting duct principal cells, causing potassium retention rather than hypokalemia and hypercalciuria.'),
          p('D: Acetazolamide inhibits carbonic anhydrase in the proximal tubule, producing bicarbonaturia and normal anion gap metabolic acidosis.'),
          p('E: Tolvaptan antagonizes V2 receptors in collecting duct principal cells to promote free water excretion (aquaresis) without marked natriuresis or calciuria.'),
          p('Learning Objective: Loop diuretics inhibit NKCC2 in the thick ascending limb, abolishing the lumen-positive voltage needed for paracellular Ca2+ and Mg2+ reabsorption.'),
          p('---'),

          // Q4: Microbiology / Immune System / Hard + Embedded Image #2 + Comparison Table
          p('ID: CONV-1004'),
          p('Step: Step 1'),
          p('Subject: Microbiology'),
          p('System: Immune System'),
          p('Topic: Selective IgA Deficiency & Anaphylactic Transfusion Reaction'),
          p('Difficulty: Hard'),
          p('Vignette:'),
          p('A 27-year-old woman with a history of recurrent sinopulmonary infections and giardiasis develops hives, bronchospasm, and hypotension 5 minutes after starting a packed red blood cell transfusion for acute blood loss anemia.'),
          new Paragraph({
            children: [
              new ImageRun({
                data: pngCrimson,
                transformation: { width: 160, height: 100 },
                type: 'png',
              }),
            ],
          }),
          p('Image Caption: Immunoglobulin quantification profile showing undetectable mucosal and serum IgA with normal IgG and IgM.'),
          p('A. Preformed anti-IgA antibodies reacting with donor plasma IgA'),
          p('B. Recipient IgG antibodies targeting donor ABO erythrocytes'),
          p('C. Donor anti-leukocyte antibodies activating recipient neutrophils'),
          p('D. Cytokine release from donor lymphocytes within stored blood'),
          p('E. Complement-mediated lysis from cold agglutinin IgM antibodies'),
          p('Correct Answer: A'),
          p('Explanation:'),
          p('Selective IgA deficiency is the most common primary immunodeficiency and predisposes patients to mucosal infections (sinopulmonary, Giardia lamblia) and celiac disease. Because affected patients completely lack endogenous IgA, they can develop anti-IgA IgG or IgE antibodies; exposure to trace IgA in donor blood products can trigger severe anaphylaxis within minutes.'),
          p('Comparison Table:'),
          makeWordTable(
            ['Transfusion Reaction', 'Onset', 'Mechanism'],
            [
              ['Anaphylactic', 'Minutes', 'Anti-IgA antibodies in IgA-deficient recipient'],
              ['Acute Hemolytic', '<1 hour', 'ABO incompatibility causing intravascular hemolysis'],
            ]
          ),
          p('Incorrect Options:'),
          p('B: ABO incompatibility causes acute hemolytic transfusion reaction with fever, flank pain, and hemoglobinuria rather than classic IgA-mediated anaphylaxis in an IgA-deficient patient.'),
          p('C: Donor anti-HLA/anti-neutrophil antibodies mediate TRALI (noncardiogenic pulmonary edema within 6 hours).'),
          p('D: Stored-product cytokine accumulation causes febrile nonhemolytic transfusion reactions characterized by isolated fever and chills.'),
          p('E: Cold agglutinin IgM mediates complement-driven hemolysis upon cold exposure rather than rapid urticarial anaphylaxis during transfusion.'),
          p('Learning Objective: Patients with selective IgA deficiency can form anti-IgA antibodies and suffer anaphylaxis upon receiving IgA-containing blood products; washed RBCs or IgA-deficient donor blood should be used.'),
          p('---'),

          // Q5: Biochemistry / Endocrine System / Medium + Lab Table
          p('ID: CONV-1005'),
          p('Step: Step 1'),
          p('Subject: Biochemistry'),
          p('System: Endocrine System'),
          p('Topic: Primary Adrenal Insufficiency & Steroidogenesis'),
          p('Difficulty: Medium'),
          p('Vignette:'),
          p('A 36-year-old woman presents with 6 months of progressive fatigue, salt craving, orthostatic lightheadedness, and darkening of her palmar creases and buccal mucosa. Serum morning cortisol is low and fails to rise after cosyntropin stimulation, while plasma ACTH is markedly elevated.'),
          p('Lab Findings:'),
          makeWordTable(
            ['Laboratory Test', 'Result', 'Reference Range'],
            [
              ['Serum Sodium', '128 mEq/L', '136–145 mEq/L'],
              ['Serum Potassium', '5.7 mEq/L', '3.5–5.0 mEq/L'],
              ['Plasma ACTH', '410 pg/mL', '10–60 pg/mL'],
            ]
          ),
          p('A. Suppression of pro-opiomelanocortin cleavage inside anterior pituitary corticotrophs'),
          p('B. Elevated POMC synthesis co-producing ACTH and alpha-melanocyte-stimulating hormone'),
          p('C. Excess aldosterone-driven hydrogen ion wasting in intercalated cells'),
          p('D. Isolated deficiency of hypothalamic corticotropin-releasing hormone'),
          p('E. Autonomous cortisol-secreting adenoma within the zona fasciculata'),
          p('Correct Answer: B'),
          p('Explanation:'),
          p('Primary adrenal insufficiency (Addison disease) destroys all adrenal cortical layers, leading to cortisol and aldosterone deficiency (hyponatremia, hyperkalemia, metabolic acidosis). Loss of cortisol negative feedback upregulates hypothalamic CRH and pituitary pro-opiomelanocortin (POMC) transcription; POMC cleavage yields both ACTH and alpha-melanocyte-stimulating hormone (alpha-MSH), explaining diffuse mucocutaneous hyperpigmentation.'),
          p('Incorrect Options:'),
          p('A: POMC cleavage is markedly increased, not suppressed, due to loss of cortisol negative feedback.'),
          p('C: Primary adrenal insufficiency causes hypoaldosteronism (leading to potassium and H+ retention), not aldosterone excess.'),
          p('D: Tertiary (CRH) or secondary (ACTH) adrenal insufficiency presents with low ACTH and lacks hyperpigmentation or severe hyperkalemia.'),
          p('E: An autonomous cortisol-secreting adrenal adenoma causes Cushing syndrome with suppressed ACTH levels.'),
          p('Learning Objective: Primary adrenal insufficiency elevates POMC cleavage into ACTH and alpha-MSH, causing mucocutaneous hyperpigmentation alongside hyponatremia and hyperkalemia.'),
          p('---'),
        ],
      },
    ],
  });
  await fs.writeFile(validDocxPath, await Packer.toBuffer(validDoc));

  // TEST 1: Stage 1 (DOCX -> XLSX)
  const stage1OutXlsx = path.join(TEST_OUT, 'stage1', 'conv-step1.xlsx');
  await fs.mkdir(path.dirname(stage1OutXlsx), { recursive: true });
  const r1 = await runCli([
    '--mode',
    'docx-to-xlsx',
    '--docx',
    validDocxPath,
    '--xlsx',
    stage1OutXlsx,
  ]);
  assert.equal(r1.code, 0, `Stage 1 failed: ${r1.stdout}\n${r1.stderr}`);
  const r1Json = JSON.parse(r1.stdout);
  assert.equal(r1Json.valid, true);
  assert.equal(r1Json.summary.totalQuestions, 5);
  assert.equal(r1Json.extractedImagesCount, 2);

  // TEST 2: Stage 2 (XLSX -> SQLite)
  const stage2Sqlite = path.join(TEST_OUT, 'stage1', 'conv-step1.sqlite');
  const r2 = await runCli([
    '--mode',
    'xlsx-to-sqlite',
    '--xlsx',
    stage1OutXlsx,
    '--sqlite',
    stage2Sqlite,
    '--media-dir',
    r1Json.mediaDir,
  ]);
  assert.equal(r2.code, 0, `Stage 2 failed: ${r2.stdout}\n${r2.stderr}`);
  const r2Json = JSON.parse(r2.stdout);
  assert.equal(r2Json.success, true);
  assert.equal(r2Json.verification.integrityCheck, 'ok');
  assert.equal(r2Json.verification.readbackQuestionCount, 5);
  assert.equal(r2Json.verification.mediaVerifiedCount, 2);

  // TEST 3: Single-command full pipeline + overwrite protection check
  const fullOutDir = path.join(TEST_OUT, 'full-run');
  const r3 = await runCli(['--docx', validDocxPath, '--out-dir', fullOutDir]);
  assert.equal(r3.code, 0, `Full run failed: ${r3.stdout}\n${r3.stderr}`);
  const r3Json = JSON.parse(r3.stdout);
  assert.equal(r3Json.success, true);
  assert.equal(r3Json.verification.integrityCheck, 'ok');

  // Verify running again WITHOUT --force refuses overwrite
  const rOverwriteDenied = await runCli(['--docx', validDocxPath, '--out-dir', fullOutDir]);
  assert.notEqual(rOverwriteDenied.code, 0, 'Expected overwrite protection without --force');

  // Verify running WITH --force succeeds
  const rOverwriteAllowed = await runCli([
    '--docx',
    validDocxPath,
    '--out-dir',
    fullOutDir,
    '--force',
  ]);
  assert.equal(rOverwriteAllowed.code, 0, 'Expected --force overwrite to succeed');

  // TEST 4: App SQLite parser compatibility check (mirroring src/lib/sqliteEngine.ts read logic)
  const SQL = await initSqlJs({
    locateFile: (f) => path.join(ROOT_DIR, 'node_modules/sql.js/dist', f),
  });
  const sqliteBytes = new Uint8Array(await fs.readFile(r3Json.sqlitePath));
  const db = new SQL.Database(sqliteBytes);
  try {
    const tables = db
      .exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")?.[0]
      ?.values.map((v) => String(v[0]));
    assert.deepEqual(tables, ['media', 'qbank_meta', 'question_media', 'questions', 'user_progress']);

    const metaRow = db.exec(
      'SELECT slug, name, step, description, version, question_count, schema_version FROM qbank_meta LIMIT 1'
    )[0].values[0];
    assert.equal(metaRow[0], 'conv-step1-sample');
    assert.equal(metaRow[5], 5);
    assert.equal(Number(metaRow[6]), 2);

    const mediaStmt = db.prepare('SELECT filename, mime_type, length(data) as sz FROM media');
    const mediaFiles = [];
    while (mediaStmt.step()) {
      mediaFiles.push(mediaStmt.getAsObject());
    }
    mediaStmt.free();
    assert.equal(mediaFiles.length, 2);
    assert.ok(mediaFiles.every((m) => Number(m.sz) > 0 && m.mime_type === 'image/png'));

    const qStmt = db.prepare('SELECT * FROM questions ORDER BY id');
    const parsedRows = [];
    while (qStmt.step()) {
      parsedRows.push(qStmt.getAsObject());
    }
    qStmt.free();
    assert.equal(parsedRows.length, 5);

    for (const row of parsedRows) {
      const opts = JSON.parse(row.options_json);
      assert.equal(opts.length, 5);
      assert.ok(opts.every((o) => o.peerPercentage === null), 'Expected neutral peerPercentage=null');
      const inc = JSON.parse(row.incorrect_explanations_json);
      assert.equal(Object.keys(inc).length, 4);
      assert.ok(!(row.correct_option_id in inc));
    }

    assert.equal(JSON.parse(parsedRows[0].lab_table_json).length, 3);
    assert.equal(JSON.parse(parsedRows[0].comparison_table_json).rows.length, 2);
    assert.equal(JSON.parse(parsedRows[0].clinical_vitals_json).bp, '118/64 mmHg');
    assert.ok(String(parsedRows[1].image_url).startsWith('media://'));
    assert.ok(String(parsedRows[3].image_url).startsWith('media://'));
  } finally {
    db.close();
  }

  // TEST 5: Deliberately malformed DOCX detection (must fail, write detailed report, and produce NO .sqlite)
  const badDocxPath = path.join(TEST_OUT, 'malformed-sample.docx');
  const badDoc = new Document({
    sections: [
      {
        children: [
          p('Slug: bad-test-qbank'),
          p('Name: Malformed Test Bank'),
          p('Step: Step 1'),
          p('Version: 1.0.0'),
          p('---'),
          p('ID: BAD-1001'),
          p('Step: Step 1'),
          p('Subject: Cardiology'), // invalid subject
          p('System: Heart'), // invalid system
          p('Topic: Test Malformed Case'),
          p('Difficulty: Extreme'), // invalid difficulty
          p('Vignette:'),
          p('A patient presents with chest pain.'),
          p('A. Only a single option supplied (less than minimum 2 options)'),
          p('Correct Answer: Z'), // invalid correct answer!
          p('Explanation:'),
          p('Explanation text.'),
          p('Incorrect Options:'),
          p('B: B supplied even though option does not exist.'),
          p('Learning Objective: Short objective.'),
          p('Image: missing_file_not_found.png'), // missing image!
          p('---'),
          p('ID: BAD-1001'), // duplicate ID!
          p('Step: Step 1'),
          p('Subject: Pathology'),
          p('System: Cardiovascular System'),
          p('Topic: Duplicate ID Check'),
          p('Difficulty: Easy'),
          p('Vignette:'),
          p('Second block with ambiguous orphan table outside valid section.'),
          makeWordTable(['Col1', 'Col2'], [['Val1', 'Val2']]), // ambiguous table inside vignette!
          p('A. Choice 1'),
          p('B. Choice 2'),
          p('C. Choice 3'),
          p('D. Choice 4'),
          p('E. Choice 5'),
          p('Correct Answer: A'),
          p('Explanation: Detailed rationale.'),
          p('Incorrect Options:'),
          p('A: Incorrect rationale wrongly attached to correct option A!'),
          p('B: Wrong B'),
          p('C: Wrong C'),
          p('D: Wrong D'),
          // E rationale intentionally omitted!
          p('Learning Objective: Objective text.'),
          p('---'),
        ],
      },
    ],
  });
  await fs.writeFile(badDocxPath, await Packer.toBuffer(badDoc));

  const badOutDir = path.join(TEST_OUT, 'malformed-run');
  const rBad = await runCli(['--docx', badDocxPath, '--out-dir', badOutDir]);
  assert.notEqual(rBad.code, 0, 'Malformed DOCX must fail with non-zero exit code');
  const rBadJson = JSON.parse(rBad.stdout);
  assert.equal(rBadJson.success, false);
  assert.equal(rBadJson.abortedBeforeSqlite, true);

  const errorCodes = new Set(rBadJson.errors.map((e) => e.code));
  for (const expectedCode of [
    'INVALID_SUBJECT',
    'INVALID_SYSTEM',
    'INVALID_DIFFICULTY',
    'MISSING_OPTION',
    'INVALID_CORRECT_ANSWER',
    'MISSING_INCORRECT_RATIONALE',
    'MISSING_IMAGE_ASSET',
    'DUPLICATE_QUESTION_ID',
    'AMBIGUOUS_WORD_TABLE',
    'INCORRECT_RATIONALE_FOR_CORRECT_OPTION',
  ]) {
    assert.ok(errorCodes.has(expectedCode), `Expected validation error code "${expectedCode}"`);
  }

  // Confirm NO .sqlite file was written for malformed run
  const badFiles = await fs.readdir(badOutDir);
  assert.equal(
    badFiles.some((f) => f.endsWith('.sqlite')),
    false,
    'SQLite must NOT be written when validation fails'
  );

  // TEST 6: Direct XLSX -> SQLite validation & references field support using temp fixtures
  const ExcelJS = (await import('exceljs')).default;
  const goodXlsxPath = path.join(TEST_OUT, 'direct-valid.xlsx');
  const goodWb = new ExcelJS.Workbook();
  const goodMeta = goodWb.addWorksheet('QBank_Meta');
  goodMeta.columns = [
    { key: 'slug', header: 'slug' },
    { key: 'name', header: 'name' },
    { key: 'step', header: 'step' },
    { key: 'version', header: 'version' },
    { key: 'description', header: 'description' },
  ];
  goodMeta.addRow({
    slug: 'xlsx-fixture-bank',
    name: 'XLSX Fixture Bank',
    step: 'Step 1',
    version: '1.0.0',
    description: 'Direct XLSX test bank with educational references',
  });
  const goodQs = goodWb.addWorksheet('Questions');
  goodQs.columns = [
    'question_id',
    'step',
    'subject',
    'system',
    'topic',
    'difficulty',
    'vignette',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'option_e',
    'correct_answer',
    'detailed_explanation',
    'incorrect_options_explanation',
    'learning_objective',
    'references',
  ].map((h) => ({ key: h, header: h }));
  goodQs.addRow({
    question_id: 'XLSX-01',
    step: 'Step 1',
    subject: 'Pathology',
    system: 'Cardiovascular System',
    topic: 'Aortic Stenosis',
    difficulty: 'Medium',
    vignette: 'A 74-year-old man has exertional syncope and a systolic ejection murmur at the right second intercostal space.',
    option_a: 'Senile calcific degeneration',
    option_b: 'Mitral annular calcification',
    option_c: 'Viral myocarditis',
    option_d: 'Patent ductus arteriosus',
    option_e: 'Atrial myxoma',
    correct_answer: 'A',
    detailed_explanation: 'Degenerative calcification of a normal trileaflet aortic valve is the leading cause of aortic stenosis in older adults.',
    incorrect_options_explanation: 'B: Mitral ring calcium rarely causes systolic crescendo murmur. C: Causes systolic dysfunction. D: Continuous machinery murmur. E: Mid-diastolic tumor plop.',
    learning_objective: 'Age-related calcific degeneration is the most common etiology of aortic stenosis in elderly patients.',
    references: 'Robbins Basic Pathology, Ch. 11\nAHA Valvular Heart Disease Guidelines',
  });
  await goodWb.xlsx.writeFile(goodXlsxPath);

  const directSqliteOut = path.join(TEST_OUT, 'direct-valid.sqlite');
  const rXlsxValid = await runCli([
    '--mode',
    'xlsx-to-sqlite',
    '--xlsx',
    goodXlsxPath,
    '--sqlite',
    directSqliteOut,
  ]);
  assert.equal(rXlsxValid.code, 0, `Direct XLSX conversion failed: ${rXlsxValid.stdout}\n${rXlsxValid.stderr}`);
  const rXlsxValidJson = JSON.parse(rXlsxValid.stdout);
  assert.equal(rXlsxValidJson.success, true);

  const xlsxCheckDb = new SQL.Database(new Uint8Array(await fs.readFile(directSqliteOut)));
  try {
    const row = xlsxCheckDb.exec('SELECT id, references_json FROM questions LIMIT 1')[0].values[0];
    assert.equal(row[0], 'XLSX-01');
    const refs = JSON.parse(String(row[1]));
    assert.deepEqual(refs, [
      'Robbins Basic Pathology, Ch. 11',
      'AHA Valvular Heart Disease Guidelines',
    ]);
  } finally {
    xlsxCheckDb.close();
  }

  // Malformed XLSX checks (missing column + duplicate IDs + bad answer + missing explanation + unsafe reference)
  const badXlsxPath = path.join(TEST_OUT, 'direct-malformed.xlsx');
  const badWb = new ExcelJS.Workbook();
  const badMetaSheet = badWb.addWorksheet('QBank_Meta');
  badMetaSheet.columns = [{ key: 'slug', header: 'slug' }, { key: 'name', header: 'name' }];
  badMetaSheet.addRow({ slug: 'bad-xlsx', name: 'Bad XLSX' });
  const badQSheet = badWb.addWorksheet('Questions');
  badQSheet.columns = [
    'question_id',
    'step',
    'subject',
    'system',
    'topic',
    'difficulty',
    'vignette',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'option_e',
    'correct_answer',
    'detailed_explanation',
    'incorrect_options_explanation',
    'learning_objective',
    'references',
  ].map((h) => ({ key: h, header: h }));
  badQSheet.addRow({
    question_id: 'BAD-X1',
    step: 'Step 1',
    subject: 'Pathology',
    system: 'Cardiovascular System',
    topic: 'Topic',
    difficulty: 'Easy',
    vignette: 'Vignette text',
    option_a: 'A1',
    option_b: 'B1',
    option_c: 'C1',
    option_d: 'D1',
    option_e: 'E1',
    correct_answer: 'Z',
    detailed_explanation: '',
    incorrect_options_explanation: 'B: b C: c D: d E: e',
    learning_objective: 'Obj',
    references: 'javascript:alert(1)',
  });
  await badWb.xlsx.writeFile(badXlsxPath);

  const badXlsxSqliteOut = path.join(TEST_OUT, 'direct-malformed.sqlite');
  const rXlsxBad = await runCli([
    '--mode',
    'xlsx-to-sqlite',
    '--xlsx',
    badXlsxPath,
    '--sqlite',
    badXlsxSqliteOut,
  ]);
  assert.notEqual(rXlsxBad.code, 0, 'Malformed XLSX must fail');
  const rXlsxBadJson = JSON.parse(rXlsxBad.stdout);
  const badXlsxCodes = new Set(rXlsxBadJson.errors.map((e) => e.code));
  assert.ok(badXlsxCodes.has('MISSING_META_COLUMN'));
  assert.ok(badXlsxCodes.has('INVALID_CORRECT_ANSWER'));
  assert.ok(badXlsxCodes.has('MISSING_EXPLANATION'));
  assert.ok(badXlsxCodes.has('INVALID_REFERENCE'));
  await assert.rejects(fs.access(badXlsxSqliteOut));

  // TEST 7: Schema v2 Converter Capabilities (2, 4, 8, 28 options, case-sensitive IDs, multi-image placements, multi-type media, nullable/partial peer stats)
  const v2MediaDir = path.join(TEST_OUT, 'v2-media');
  await fs.mkdir(v2MediaDir, { recursive: true });
  await fs.writeFile(path.join(v2MediaDir, 'stem_ecg.png'), pngBlue);
  await fs.writeFile(path.join(v2MediaDir, 'heart_murmur.mp3'), Buffer.from('ID3mockmp3audio', 'utf8'));
  await fs.writeFile(path.join(v2MediaDir, 'echo_clip.mp4'), Buffer.from('ftypmp42mockvideo', 'utf8'));
  await fs.writeFile(path.join(v2MediaDir, 'lab_panel.pdf'), Buffer.from('%PDF-1.4\n%mock', 'utf8'));
  await fs.writeFile(path.join(v2MediaDir, 'pathway.svg'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>', 'utf8'));

  const v2DocxPath = path.join(TEST_OUT, 'v2-dynamic.docx');
  const v2Doc = new Document({
    sections: [
      {
        children: [
          p('Slug: conv-v2-dynamic'),
          p('Name: Converter v2 Dynamic Options & Multi-Media Bank'),
          p('Step: Step 2'),
          p('Version: 2.0.0'),
          p('Description: Verifies 2, 8, and 28-option MCQs plus multi-image DOCX placements.'),
          p('---'),
          // 2-option question with 3 embedded images (stem, option, explanation)
          p('ID: V2-DOCX-2OPT'),
          p('Subject: Pathology'),
          p('System: Cardiovascular System'),
          p('Topic: Binary Diagnostic Choice'),
          p('Difficulty: Easy'),
          p('Tags: cardiology; ecg; multimedia'),
          p('Question Type: multimedia'),
          p('Vignette:'),
          p('Should intravenous adenosine be administered first in this narrow-complex tachycardia?'),
          new Paragraph({
            children: [
              new ImageRun({ data: pngBlue, transformation: { width: 120, height: 80 }, type: 'png' }),
            ],
          }),
          p('Image Caption: Presenting 12-lead ECG strip.'),
          p('Options:'),
          p('opt_01. Yes — vagal maneuvers failed and rhythm is regular'),
          new Paragraph({
            children: [
              new ImageRun({ data: pngCrimson, transformation: { width: 80, height: 60 }, type: 'png' }),
            ],
          }),
          p('opt_02. No — immediate synchronized cardioversion only'),
          p('Correct Answer: opt_01'),
          p('Explanation:'),
          p('Hemodynamically stable SVT unresponsive to vagal maneuvers is treated initially with rapid IV adenosine.'),
          new Paragraph({
            children: [
              new ImageRun({ data: pngBlue, transformation: { width: 100, height: 70 }, type: 'png' }),
            ],
          }),
          p('Image Caption: Post-conversion sinus rhythm strip.'),
          p('Incorrect Options:'),
          p('opt_02: Synchronized cardioversion is reserved for hemodynamically unstable tachyarrhythmias.'),
          p('Learning Objective: Adenosine is first-line pharmacotherapy for stable regular narrow-complex SVT.'),
          p('---'),
          // 28-option extended matching question (A..Z, AA, AB)
          p('ID: V2-DOCX-28OPT'),
          p('Subject: Pharmacology'),
          p('System: Nervous System & Special Senses'),
          p('Topic: Extended Matching Neuropharmacology (28 Options)'),
          p('Difficulty: Hard'),
          p('Randomize Options: true'),
          p('Vignette:'),
          p('Identify the first-line agent matching this neurotransmitter receptor profile among 28 candidates.'),
          ...Array.from({ length: 28 }, (_, i) => {
            const label = i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(65 + (i - 26))}`;
            return p(`${label}. Candidate Pharmacologic Agent ${label}`);
          }),
          p('Correct Answer: AB'),
          p('Explanation:'),
          p('Candidate Agent AB selectively matches the target receptor kinetics described.'),
          p('Incorrect Options:'),
          ...Array.from({ length: 27 }, (_, i) => {
            const label = i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(65 + (i - 26))}`;
            return p(`${label}: Agent ${label} lacks the selective receptor profile.`);
          }),
          p('Learning Objective: Extended-matching lists beyond Z use labels AA, AB, etc.'),
          p('---'),
        ],
      },
    ],
  });
  await fs.writeFile(v2DocxPath, await Packer.toBuffer(v2Doc));
  const v2DocxOut = path.join(TEST_OUT, 'v2-docx-run');
  const rV2Docx = await runCli(['--docx', v2DocxPath, '--out-dir', v2DocxOut]);
  assert.equal(rV2Docx.code, 0, `V2 DOCX run failed: ${rV2Docx.stdout}\n${rV2Docx.stderr}`);
  const rV2DocxJson = JSON.parse(rV2Docx.stdout);
  assert.equal(rV2DocxJson.verification.schemaVersion, 2);
  assert.equal(rV2DocxJson.verification.readbackQuestionCount, 2);
  assert.equal(rV2DocxJson.verification.mediaVerifiedCount, 3);

  const v2DocxDb = new SQL.Database(new Uint8Array(await fs.readFile(rV2DocxJson.sqlitePath)));
  try {
    const q2OptRow = v2DocxDb.exec("SELECT options_json, tags_json, question_type FROM questions WHERE id='V2-DOCX-2OPT'")[0].values[0];
    const parsed2Opts = JSON.parse(String(q2OptRow[0]));
    assert.deepEqual(parsed2Opts.map((o) => o.id), ['opt_01', 'opt_02']);
    assert.deepEqual(JSON.parse(String(q2OptRow[1])), ['cardiology', 'ecg', 'multimedia']);
    assert.equal(q2OptRow[2], 'multimedia');

    const q28OptRow = v2DocxDb.exec("SELECT options_json, correct_option_id, randomize_options FROM questions WHERE id='V2-DOCX-28OPT'")[0].values[0];
    const parsed28Opts = JSON.parse(String(q28OptRow[0]));
    assert.equal(parsed28Opts.length, 28);
    assert.equal(parsed28Opts[26].id, 'AA');
    assert.equal(parsed28Opts[27].id, 'AB');
    assert.equal(q28OptRow[1], 'AB');
    assert.equal(Number(q28OptRow[2]), 1);

    const qmRows = v2DocxDb.exec("SELECT placement, option_id FROM question_media WHERE question_id='V2-DOCX-2OPT' ORDER BY sort_order")[0].values;
    assert.equal(qmRows.length, 3);
    assert.deepEqual(qmRows[0], ['stem', null]);
    assert.deepEqual(qmRows[1], ['option', 'opt_01']);
    assert.deepEqual(qmRows[2], ['explanation', null]);
  } finally {
    v2DocxDb.close();
  }

  // XLSX v2 test: case-sensitive option IDs, 8 options, partial/nullable peerPercentage, audio+video+pdf+svg media
  const v2XlsxPath = path.join(TEST_OUT, 'v2-multimedia.xlsx');
  const v2Wb = new ExcelJS.Workbook();
  const v2Meta = v2Wb.addWorksheet('QBank_Meta');
  v2Meta.columns = ['slug', 'name', 'step', 'version', 'description'].map((k) => ({ key: k, header: k }));
  v2Meta.addRow({
    slug: 'xlsx-v2-multimedia',
    name: 'XLSX v2 Multimedia Bank',
    step: 'Step 2',
    version: '2.0.0',
    description: 'Verifies case-sensitive option IDs, partial peer stats, and audio/video/pdf/svg attachments',
  });
  const v2Qs = v2Wb.addWorksheet('Questions');
  v2Qs.columns = [
    'question_id',
    'step',
    'subject',
    'system',
    'topic',
    'difficulty',
    'question_type',
    'tags_json',
    'vignette',
    'options_json',
    'correct_answer',
    'detailed_explanation',
    'incorrect_options_explanation',
    'learning_objective',
    'media_json',
  ].map((k) => ({ key: k, header: k }));
  v2Qs.addRow({
    question_id: 'V2-XLSX-8OPT',
    step: 'Step 2',
    subject: 'Pathology',
    system: 'Cardiovascular System',
    topic: 'Aortic Regurgitation Auscultation',
    difficulty: 'Medium',
    question_type: 'multimedia',
    tags_json: JSON.stringify(['murmur', 'auscultation', 'valvular']),
    vignette: 'Listen to the precordial recording and review the Doppler clip.',
    options_json: JSON.stringify([
      { id: 'Opt_Case_A', text: 'Aortic regurgitation', peerPercentage: 64.5 },
      { id: 'opt_case_a', text: 'Mitral stenosis', peerPercentage: null },
      { id: 'opt_03', text: 'Aortic stenosis', peerPercentage: 18 },
      { id: 'opt_04', text: 'Tricuspid regurgitation', peerPercentage: 0 },
      { id: 'opt_05', text: 'Pulmonic stenosis', peerPercentage: null },
      { id: 'opt_06', text: 'Ventricular septal defect', peerPercentage: 7.5 },
      { id: 'opt_07', text: 'Patent ductus arteriosus', peerPercentage: null },
      { id: 'opt_08', text: 'Atrial septal defect', peerPercentage: 10 },
    ]),
    correct_answer: 'Opt_Case_A',
    detailed_explanation: 'Early diastolic decrescendo murmur best heard at the left sternal border indicates aortic regurgitation.',
    incorrect_options_explanation: JSON.stringify({
      opt_case_a: 'Mitral stenosis produces a mid-diastolic rumble at the apex.',
      opt_03: 'Aortic stenosis is crescendo-decrescendo systolic.',
      opt_04: 'Tricuspid regurgitation is holosystolic.',
      opt_05: 'Pulmonic stenosis is systolic ejection.',
      opt_06: 'VSD is harsh holosystolic.',
      opt_07: 'PDA is continuous machinery murmur.',
      opt_08: 'ASD has fixed split S2.',
    }),
    learning_objective: 'Case-sensitive option IDs and multimodal audio/video/pdf/svg attachments round-trip cleanly.',
    media_json: JSON.stringify([
      { filename: 'heart_murmur.mp3', placement: 'stem', caption: 'Heart murmur audio', durationSeconds: 18, transcript: 'Early diastolic decrescendo murmur' },
      { filename: 'echo_clip.mp4', placement: 'option', optionId: 'Opt_Case_A', caption: 'Color Doppler jet' },
      { filename: 'pathway.svg', placement: 'explanation', caption: 'Hemodynamic pressure diagram' },
      { filename: 'lab_panel.pdf', placement: 'reference', caption: 'ACC/AHA guideline summary' },
    ]),
  });
  await v2Wb.xlsx.writeFile(v2XlsxPath);

  const v2XlsxSqlite = path.join(TEST_OUT, 'v2-multimedia.sqlite');
  const rV2Xlsx = await runCli([
    '--mode',
    'xlsx-to-sqlite',
    '--xlsx',
    v2XlsxPath,
    '--sqlite',
    v2XlsxSqlite,
    '--media-dir',
    v2MediaDir,
  ]);
  assert.equal(rV2Xlsx.code, 0, `V2 XLSX failed: ${rV2Xlsx.stdout}\n${rV2Xlsx.stderr}`);
  const rV2XlsxJson = JSON.parse(rV2Xlsx.stdout);
  assert.equal(rV2XlsxJson.verification.mediaVerifiedCount, 4);

  const v2XlsxDb = new SQL.Database(new Uint8Array(await fs.readFile(v2XlsxSqlite)));
  try {
    const qRow = v2XlsxDb.exec("SELECT options_json, correct_option_id, incorrect_explanations_json FROM questions WHERE id='V2-XLSX-8OPT'")[0].values[0];
    const opts = JSON.parse(String(qRow[0]));
    assert.equal(opts.length, 8);
    assert.equal(opts[0].id, 'Opt_Case_A');
    assert.equal(opts[1].id, 'opt_case_a');
    assert.equal(opts[0].peerPercentage, 64.5);
    assert.equal(opts[1].peerPercentage, null);
    assert.equal(opts[3].peerPercentage, 0);
    assert.equal(qRow[1], 'Opt_Case_A');
    const inc = JSON.parse(String(qRow[2]));
    assert.equal(inc.opt_case_a, 'Mitral stenosis produces a mid-diastolic rumble at the apex.');
    assert.equal('Opt_Case_A' in inc, false);

    const mediaRows = v2XlsxDb.exec('SELECT media_type FROM media ORDER BY media_type')[0].values.map((r) => r[0]);
    assert.deepEqual(mediaRows, ['audio', 'diagram', 'pdf', 'video']);
  } finally {
    v2XlsxDb.close();
  }

  // Reject invalid peerPercentage (> 100 or < 0)
  const badPeerXlsxPath = path.join(TEST_OUT, 'bad-peer.xlsx');
  const badPeerWb = new ExcelJS.Workbook();
  const bpMeta = badPeerWb.addWorksheet('QBank_Meta');
  bpMeta.columns = ['slug', 'name', 'step', 'version'].map((k) => ({ key: k, header: k }));
  bpMeta.addRow({ slug: 'bad-peer', name: 'Bad Peer', step: 'Step 1', version: '1.0.0' });
  const bpQs = badPeerWb.addWorksheet('Questions');
  bpQs.columns = ['question_id', 'step', 'subject', 'system', 'topic', 'difficulty', 'vignette', 'options_json', 'correct_answer', 'detailed_explanation', 'incorrect_options_explanation', 'learning_objective'].map((k) => ({ key: k, header: k }));
  bpQs.addRow({
    question_id: 'BAD-PEER-1',
    step: 'Step 1',
    subject: 'Pathology',
    system: 'Cardiovascular System',
    topic: 'Peer Validation',
    difficulty: 'Easy',
    vignette: 'Test invalid peer percentage.',
    options_json: JSON.stringify([
      { id: 'A', text: 'First', peerPercentage: 120 },
      { id: 'B', text: 'Second', peerPercentage: -5 },
    ]),
    correct_answer: 'A',
    detailed_explanation: 'Explanation.',
    incorrect_options_explanation: 'B: Wrong.',
    learning_objective: 'Objective.',
  });
  await badPeerWb.xlsx.writeFile(badPeerXlsxPath);
  const rBadPeer = await runCli([
    '--mode',
    'xlsx-to-sqlite',
    '--xlsx',
    badPeerXlsxPath,
    '--sqlite',
    path.join(TEST_OUT, 'bad-peer.sqlite'),
  ]);
  assert.notEqual(rBadPeer.code, 0, 'Invalid peerPercentage must be rejected');
  const badPeerErrCodes = new Set(JSON.parse(rBadPeer.stdout).errors.map((e) => e.code));
  assert.ok(badPeerErrCodes.has('INVALID_PEER_PERCENTAGE'));

  // TEST 8: Confirm existing SQLite databases are completely untouched
  const afterUworld = await sha256(path.join(ROOT_DIR, 'public/uworld-sample.sqlite'));
  const afterMock = await sha256(path.join(ROOT_DIR, 'public/mock-usmle-step1.sqlite'));
  assert.equal(afterUworld, beforeUworld, 'uworld-sample.sqlite hash changed!');
  assert.equal(afterMock, beforeMock, 'mock-usmle-step1.sqlite hash changed!');

  console.log(
    JSON.stringify(
      {
        allTestsPassed: true,
        stage1Questions: r1Json.summary.totalQuestions,
        stage1ExtractedImages: r1Json.extractedImagesCount,
        stage2SqliteBytes: r2Json.verification.sizeBytes,
        stage2Integrity: r2Json.verification.integrityCheck,
        fullRunSqlitePath: path.relative(ROOT_DIR, r3Json.sqlitePath),
        overwriteProtectionVerified: true,
        appSchemaCompatibilityVerified: true,
        xlsxDirectValidationVerified: true,
        v2ConverterCapabilitiesVerified: {
          docx2And28Options: true,
          multiImageDocxPlacements: true,
          caseSensitiveOptionIds: true,
          nullableAndPartialPeerStats: true,
          audioVideoPdfSvgMedia: true,
          invalidPeerPercentageRejected: true,
        },
        malformedDetectedErrorCodes: Array.from(errorCodes),
        protectedDatabasesUntouched: {
          'public/uworld-sample.sqlite': afterUworld,
          'public/mock-usmle-step1.sqlite': afterMock,
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
