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
  buildAndVerifySqlite,
  validateQBankData,
  writeValidationReport,
} from './schema.mjs';

function cellToString(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if ('result' in value && value.result != null) {
      return String(value.result).trim();
    }
    if ('text' in value && value.text != null) {
      return String(value.text).trim();
    }
  }
  return String(value).trim();
}

async function loadExcelWorkbookSafely(absXlsxPath) {
  const rawBuffer = await fs.readFile(absXlsxPath);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(rawBuffer);
    return workbook;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/comments|vmlDrawing/i.test(msg)) {
      throw err;
    }

    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(rawBuffer);
    for (const entryName of Object.keys(zip.files)) {
      if (/^xl\/worksheets\/_rels\/.*\.rels$/.test(entryName)) {
        const relXml = await zip.file(entryName).async('string');
        const cleaned = relXml.replace(
          /<Relationship[^>]*Type="[^"]*\/(comments|vmlDrawing)"[^>]*\/>/g,
          ''
        );
        zip.file(entryName, cleaned);
      }
    }
    const sanitizedBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    const cleanWorkbook = new ExcelJS.Workbook();
    await cleanWorkbook.xlsx.load(sanitizedBuffer);
    return cleanWorkbook;
  }
}

export async function readQBankWorkbook(xlsxPath) {
  const workbook = await loadExcelWorkbookSafely(path.resolve(xlsxPath));
  const parseIssues = [];

  const metaSheet = workbook.getWorksheet('QBank_Meta');
  const qSheet = workbook.getWorksheet('Questions');

  if (!metaSheet) {
    parseIssues.push({
      severity: 'error',
      code: 'MISSING_META_SHEET',
      questionId: null,
      field: null,
      message: 'Excel workbook is missing required worksheet "QBank_Meta".',
    });
  }
  if (!qSheet) {
    parseIssues.push({
      severity: 'error',
      code: 'MISSING_QUESTIONS_SHEET',
      questionId: null,
      field: null,
      message: 'Excel workbook is missing required worksheet "Questions".',
    });
  }

  const meta = {
    slug: '',
    name: '',
    step: 'Step 1',
    version: '1.0.0',
    description: '',
  };

  if (metaSheet) {
    const headerRow = metaSheet.getRow(1);
    const colMap = new Map();
    headerRow.eachCell((cell, colNum) => {
      const h = cellToString(cell.value).toLowerCase();
      if (h) colMap.set(h, colNum);
    });
    if (colMap.has('field') && colMap.has('value')) {
      const fieldCol = colMap.get('field');
      const valueCol = colMap.get('value');
      for (let r = 2; r <= metaSheet.rowCount; r++) {
        const row = metaSheet.getRow(r);
        const key = cellToString(row.getCell(fieldCol).value).toLowerCase();
        if (key in meta) {
          meta[key] = cellToString(row.getCell(valueCol).value);
        }
      }
    } else {
      for (const reqCol of EXCEL_META_COLUMNS.map((c) => c.key)) {
        if (!colMap.has(reqCol)) {
          parseIssues.push({
            severity: 'error',
            code: 'MISSING_META_COLUMN',
            questionId: null,
            field: reqCol,
            message: `Worksheet "QBank_Meta" is missing column "${reqCol}".`,
          });
        }
      }
      const dataRow = metaSheet.getRow(2);
      for (const [key, colNum] of colMap.entries()) {
        if (key in meta) {
          meta[key] = cellToString(dataRow.getCell(colNum).value);
        }
      }
    }
  }

  const questions = [];
  if (qSheet) {
    const headerRow = qSheet.getRow(1);
    const colMap = new Map();
    const expectedKeys = new Set(EXCEL_QUESTION_COLUMNS.map((c) => c.key));
    const dynamicOptionCols = [];

    headerRow.eachCell((cell, colNum) => {
      const h = cellToString(cell.value).toLowerCase();
      if (h) {
        colMap.set(h, colNum);
        const isDynamicOptCol = /^option_[a-z]+$/.test(h);
        if (isDynamicOptCol) {
          dynamicOptionCols.push(h);
        }
        if (!expectedKeys.has(h) && !isDynamicOptCol) {
          parseIssues.push({
            severity: 'warning',
            code: 'UNKNOWN_EXCEL_COLUMN',
            questionId: null,
            field: h,
            message: `Worksheet "Questions" contains unrecognized column "${h}" (it will not be mapped into SQLite).`,
          });
        }
      }
    });

    // Core non-option columns required in every v1 or v2 spreadsheet
    const coreRequiredCols = [
      'question_id',
      'step',
      'subject',
      'system',
      'topic',
      'difficulty',
      'vignette',
      'correct_answer',
      'detailed_explanation',
      'incorrect_options_explanation',
      'learning_objective',
    ];
    for (const reqCol of coreRequiredCols) {
      if (!colMap.has(reqCol)) {
        parseIssues.push({
          severity: 'error',
          code: 'MISSING_QUESTION_COLUMN',
          questionId: null,
          field: reqCol,
          message: `Worksheet "Questions" is missing required column "${reqCol}".`,
        });
      }
    }

    // Must have either options_json OR at least two option_* columns
    if (!colMap.has('options_json') && dynamicOptionCols.length < 2) {
      parseIssues.push({
        severity: 'error',
        code: 'MISSING_QUESTION_COLUMN',
        questionId: null,
        field: 'options_json',
        message: 'Worksheet "Questions" must provide either "options_json" or at least two option columns (e.g. option_a, option_b).',
      });
    }

    const keysToRead = Array.from(
      new Set([...EXCEL_QUESTION_COLUMNS.map((c) => c.key), ...dynamicOptionCols])
    );

    for (let r = 2; r <= qSheet.rowCount; r++) {
      const row = qSheet.getRow(r);
      const record = { _rowNumber: r };
      let hasAnyValue = false;

      for (const colKey of keysToRead) {
        const colIdx = colMap.get(colKey);
        const val = colIdx ? cellToString(row.getCell(colIdx).value) : '';
        if (val) hasAnyValue = true;
        record[colKey] = val;
      }

      if (hasAnyValue) {
        questions.push(record);
      }
    }
  }

  return { meta, questions, parseIssues };
}

export async function convertXlsxToSqlite({
  xlsxPath,
  sqlitePath,
  mediaDir,
  reportBasePath,
  overwrite = false,
  priorParseIssues = [],
}) {
  const absXlsx = path.resolve(xlsxPath);
  const absSqlite = path.resolve(sqlitePath);
  const resolvedMediaDir = mediaDir ? path.resolve(mediaDir) : path.dirname(absXlsx);

  const parsed = await readQBankWorkbook(absXlsx);
  const combinedParseIssues = [...priorParseIssues, ...parsed.parseIssues];

  const report = await validateQBankData({
    meta: parsed.meta,
    questions: parsed.questions,
    parseIssues: combinedParseIssues,
    mediaDir: resolvedMediaDir,
  });

  const baseReport = reportBasePath || absSqlite.replace(/\.(sqlite|db)$/i, '');

  if (!report.valid) {
    const reportPaths = await writeValidationReport(report, baseReport);
    return {
      success: false,
      sqlitePath: null,
      report,
      reportPaths,
    };
  }

  const verification = await buildAndVerifySqlite({
    meta: report.normalizedMeta,
    questions: report.normalizedQuestions,
    referencedMediaFiles: report.referencedMediaFiles,
    outputPath: absSqlite,
    overwrite,
  });

  report.sqliteVerification = verification;
  const reportPaths = await writeValidationReport(report, baseReport);

  return {
    success: true,
    sqlitePath: absSqlite,
    verification,
    report,
    reportPaths,
  };
}
