# Word-to-SQLite QBank Generator Guide (Schema v2)

This guide explains how to write USMLE-style questions in Microsoft Word (`.docx`), review/edit them in Excel (`.xlsx`), and compile a validated Schema v2 `.sqlite` database compatible with your USMLE QBank app.

---

## Starter Files

- **Word Template**: `scripts/qbank-converter/templates/qbank-template.docx`
- **Excel Template**: `scripts/qbank-converter/templates/qbank-template.xlsx`
- **Converter CLI**: `scripts/convert-qbank.mjs`

To regenerate the starter templates at any time:
```bash
npm run qbank:templates
```

---

## Step 1 — Write Questions in Word (`.docx`)

Start your `.docx` file with QBank metadata, then separate each question with `---` (or `===`):

```text
Slug: my-step1-cardio
Name: My Step 1 Cardiology Bank
Step: Step 1
Version: 2.0.0
Description: Original Step 1 practice vignettes.
---
ID: MYQ-1001
Step: Step 1
Subject: Pathology
System: Cardiovascular System
Topic: Acute Pericarditis
Difficulty: Medium
Tags: pericarditis, ecg, chest-pain
Vignette:
First paragraph of the clinical case.

Second paragraph with exam findings.
Vitals: BP: 122/76 mmHg; HR: 98/min; RR: 18/min; Temp: 37.8°C; SpO2: 99%
Lab Findings:
[Insert a 3-column Word Table: Laboratory Test | Result | Reference Range]
[Embed 1 or more clinical images in Vignette, Options, Explanation, or References]
Image Caption: Optional figure caption.
A. Choice A text
B. Choice B text
C. Choice C text
D. Choice D text
E. Choice E text
F. Optional 6th choice (or G..Z, AA, AB, or opt_01..opt_12)
Correct Answer: A
Explanation:
Detailed explanation for why A is correct.
Comparison Table:
[Optional Word Table summarizing key differentials]
Incorrect Options:
B: Why B is incorrect.
C: Why C is incorrect.
D: Why D is incorrect.
E: Why E is incorrect.
F: Why F is incorrect.
Learning Objective:
One-sentence high-yield takeaway.
References:
First Aid for the USMLE Step 1
---
```

### Dynamic Answer Choices & Nullable Peer Percentages
- Questions require **at least 2 options** with **no fixed upper limit** (supports 4, 5, 6, 7, 8, 10, 12, 26+ options labeled `A–Z`, `AA`, `AB`... or stable internal IDs like `opt_01`–`opt_12`).
- **Multiple Embedded Images & Rich Media**: You can embed multiple images inside a single `.docx` question (under the stem, specific options, explanation, or references) or specify audio (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`), video (`.mp4`, `.webm`, `.mov`), and PDF attachments via `media_json` in Excel.
- **Nullable Peer Percentages**: Omitted peer percentages are stored cleanly as `null` (unavailable) so no fake statistics are invented. Explicit numeric percentages (`0–100`) provided via `options_json` are preserved verbatim, including partial peer stats.

### Accepted Values (Must Match `TestCreator`)
- **Step**: `Step 1`, `Step 2 CK`, `Step 3`
- **Difficulty**: `Easy`, `Medium`, `Hard`
- **Subject** (10): `Anatomy`, `Behavioral Science`, `Biochemistry`, `Embryology`, `Genetics`, `Immunology`, `Microbiology`, `Pathology`, `Pharmacology`, `Physiology`
- **System** (14): `General Principles`, `Behavioral Health`, `Blood & Lymphoreticular`, `Cardiovascular System`, `Endocrine System`, `Gastrointestinal System`, `Immune System`, `Multisystem Processes`, `Musculoskeletal System`, `Nervous System & Special Senses`, `Renal & Urinary System`, `Reproductive System`, `Respiratory System`, `Skin & Subcutaneous Tissue`

---

## Step 2 — Convert Word → Excel → Validated SQLite

### Option A: Single-Command Full Conversion
```bash
npm run qbank:convert -- --docx path/to/questions.docx --out-dir path/to/output
```
This produces:
1. `<name>.xlsx` — Structured Excel workbook (`QBank_Meta` + `Questions`)
2. `<slug>-media/` — Extracted embedded clinical media with stable filenames
3. `<slug>.validation.json` & `<slug>.validation.md` — Validation report
4. `<slug>.sqlite` — Schema v2 SQLite created **only** if there are zero blocking validation errors

### Option B: Two-Stage Workflow (Edit in Excel First)
1. Convert Word to Excel:
   ```bash
   npm run qbank:docx-to-xlsx -- --docx path/to/questions.docx --xlsx path/to/questions.xlsx
   ```
2. Open `questions.xlsx` in Excel/LibreOffice to review or edit `options_json`, `media_json`, `tags_json`, or `option_a`..`option_f`+ (see `Field_Reference` tab in `qbank-template.xlsx`).
3. Compile Excel to SQLite:
   ```bash
   npm run qbank:xlsx-to-sqlite -- --xlsx path/to/questions.xlsx --sqlite path/to/my-bank.sqlite
   ```

> **Overwrite protection**: Existing `.sqlite` files are never overwritten unless you explicitly pass `--force`. Built-in banks (`uworld-sample.sqlite` and `mock-usmle-step1.sqlite`) can never be overwritten by the converter.
