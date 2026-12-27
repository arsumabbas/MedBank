/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  EXCEL_META_COLUMNS,
  EXCEL_QUESTION_COLUMNS,
  formatIncorrectExplanationsText,
  sanitizeSlug,
  validateQBankData,
  writeValidationReport,
} from './schema.mjs';
import { parseDocxQBank } from './docx-parser.mjs';

export async function writeQBankWorkbook({ meta, questions, xlsxPath }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Coursology QBank Converter';
  workbook.created = new Date();

  const metaSheet = workbook.addWorksheet('QBank_Meta');
  metaSheet.columns = EXCEL_META_COLUMNS;
  metaSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  metaSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1963B3' },
  };
  metaSheet.addRow({
    slug: meta.slug || '',
    name: meta.name || '',
    step: meta.step || 'Step 1',
    version: meta.version || '1.0.0',
    description: meta.description || '',
  });
  metaSheet.views = [{ state: 'frozen', ySplit: 1 }];

  const qSheet = workbook.addWorksheet('Questions');
  qSheet.columns = EXCEL_QUESTION_COLUMNS;
  qSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  qSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1963B3' },
  };

  for (const q of questions) {
    const incorrectText =
      typeof q.incorrect_options_explanation === 'string'
        ? q.incorrect_options_explanation
        : formatIncorrectExplanationsText(q.incorrect_explanations);

    const optionsJson =
      typeof q.options_json === 'string' && q.options_json.trim()
        ? q.options_json
        : Array.isArray(q.options) && q.options.length > 0
        ? JSON.stringify(q.options)
        : '';

    const mediaJson =
      typeof q.media_json === 'string' && q.media_json.trim()
        ? q.media_json
        : Array.isArray(q.media) && q.media.length > 0
        ? JSON.stringify(q.media)
        : '';

    const tagsJson =
      typeof q.tags_json === 'string' && q.tags_json.trim()
        ? q.tags_json
        : Array.isArray(q.tags) && q.tags.length > 0
        ? JSON.stringify(q.tags)
        : '';

    qSheet.addRow({
      question_id: q.question_id ?? q.id ?? '',
      step: q.step || meta.step || 'Step 1',
      subject: q.subject || '',
      system: q.system || '',
      topic: q.topic ?? q.high_yield_topic ?? '',
      difficulty: q.difficulty || '',
      question_type: q.question_type || 'single_best_answer',
      vignette: q.vignette ?? q.stem ?? '',
      option_a: q.option_a ?? '',
      option_b: q.option_b ?? '',
      option_c: q.option_c ?? '',
      option_d: q.option_d ?? '',
      option_e: q.option_e ?? '',
      option_f: q.option_f ?? '',
      options_json: optionsJson,
      correct_answer: q.correct_answer ?? q.correct_option_id ?? '',
      detailed_explanation: q.detailed_explanation ?? q.explanation ?? '',
      incorrect_options_explanation: incorrectText,
      learning_objective: q.learning_objective ?? q.educational_objective ?? '',
      image_filename: q.image_filename ?? '',
      image_caption: q.image_caption ?? '',
      media_json: mediaJson,
      tags_json: tagsJson,
      randomize_options: q.randomize_options ? 'true' : '',
      clinical_vitals_json: q.clinical_vitals_json ?? '',
      lab_table_json: q.lab_table_json ?? '',
      comparison_table_json: q.comparison_table_json ?? '',
      references: q.references ?? '',
    });
  }

  qSheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'top', wrapText: true };
    }
  });
  qSheet.views = [{ state: 'frozen', ySplit: 1 }];

  await fs.mkdir(path.dirname(xlsxPath), { recursive: true });
  await workbook.xlsx.writeFile(xlsxPath);
  return xlsxPath;
}

export async function convertDocxToXlsx({
  docxPath,
  xlsxPath,
  mediaDir,
  reportBasePath,
}) {
  const absDocx = path.resolve(docxPath);
  const absXlsx = path.resolve(xlsxPath);
  const resolvedMediaDir = mediaDir
    ? path.resolve(mediaDir)
    : path.join(path.dirname(absXlsx), `${sanitizeSlug(path.basename(absDocx, '.docx')) || 'qbank'}-media`);

  const parsed = await parseDocxQBank(absDocx, {
    mediaOutputDir: resolvedMediaDir,
  });

  if (!parsed.meta.slug) {
    parsed.meta.slug = sanitizeSlug(path.basename(absDocx, '.docx'));
  }
  if (!parsed.meta.name) {
    parsed.meta.name = path.basename(absDocx, '.docx');
  }

  await writeQBankWorkbook({
    meta: parsed.meta,
    questions: parsed.questions,
    xlsxPath: absXlsx,
  });

  const report = await validateQBankData({
    meta: parsed.meta,
    questions: parsed.questions,
    parseIssues: parsed.parseIssues,
    mediaDir: resolvedMediaDir,
  });

  const reportPaths = await writeValidationReport(
    report,
    reportBasePath || absXlsx.replace(/\.xlsx$/i, '')
  );

  return {
    xlsxPath: absXlsx,
    mediaDir: resolvedMediaDir,
    extractedImagesCount: parsed.extractedImagesCount,
    report,
    reportPaths,
  };
}
