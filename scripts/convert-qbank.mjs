#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Single-command CLI for converting USMLE QBank content:
 *   Word (.docx) -> Structured Excel (.xlsx) -> Validated SQLite (.sqlite)
 */

import path from 'node:path';
import { convertDocxToXlsx } from './qbank-converter/docx-to-xlsx.mjs';
import { convertXlsxToSqlite } from './qbank-converter/xlsx-to-sqlite.mjs';
import { generateStarterTemplates, TEMPLATES_DIR } from './qbank-converter/templates.mjs';
import { sanitizeSlug } from './qbank-converter/schema.mjs';

function parseArgs(argv) {
  const opts = {
    mode: 'all', // 'all' | 'docx-to-xlsx' | 'xlsx-to-sqlite'
    initTemplates: false,
    docx: null,
    xlsx: null,
    sqlite: null,
    outDir: null,
    mediaDir: null,
    reportBase: null,
    force: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--init-templates') opts.initTemplates = true;
    else if (arg === '--force' || arg === '--overwrite') opts.force = true;
    else if (arg === '--mode' && next) {
      opts.mode = next;
      i++;
    } else if ((arg === '--docx' || arg === '--input') && next) {
      opts.docx = next;
      i++;
    } else if (arg === '--xlsx' && next) {
      opts.xlsx = next;
      i++;
    } else if (arg === '--sqlite' && next) {
      opts.sqlite = next;
      i++;
    } else if (arg === '--out-dir' && next) {
      opts.outDir = next;
      i++;
    } else if (arg === '--media-dir' && next) {
      opts.mediaDir = next;
      i++;
    } else if (arg === '--report' && next) {
      opts.reportBase = next;
      i++;
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
Coursology Word-to-SQLite QBank Converter

Usage:
  1. Generate starter Word & Excel templates:
     node scripts/convert-qbank.mjs --init-templates [--out-dir <dir>]

  2. Full pipeline (DOCX -> XLSX -> Validated SQLite):
     node scripts/convert-qbank.mjs --docx <input.docx> [--out-dir <dir>] [--media-dir <dir>] [--force]

  3. Stage 1 only (DOCX -> XLSX + Validation Report):
     node scripts/convert-qbank.mjs --mode docx-to-xlsx --docx <input.docx> [--xlsx <out.xlsx>] [--media-dir <dir>]

  4. Stage 2 only (XLSX -> Validated SQLite + Validation Report):
     node scripts/convert-qbank.mjs --mode xlsx-to-sqlite --xlsx <input.xlsx> [--sqlite <out.sqlite>] [--media-dir <dir>] [--force]
`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (opts.initTemplates) {
    const outDir = opts.outDir ? path.resolve(opts.outDir) : TEMPLATES_DIR;
    const res = await generateStarterTemplates(outDir);
    console.log(JSON.stringify({ action: 'init-templates', ...res }, null, 2));
    return;
  }

  if (opts.mode === 'docx-to-xlsx') {
    if (!opts.docx) {
      throw new Error('--docx <input.docx> is required for --mode docx-to-xlsx');
    }
    const base = sanitizeSlug(path.basename(opts.docx, '.docx')) || 'qbank';
    const outDir = opts.outDir ? path.resolve(opts.outDir) : path.dirname(path.resolve(opts.docx));
    const xlsxPath = opts.xlsx ? path.resolve(opts.xlsx) : path.join(outDir, `${base}.xlsx`);

    const stage1 = await convertDocxToXlsx({
      docxPath: opts.docx,
      xlsxPath,
      mediaDir: opts.mediaDir,
      reportBasePath: opts.reportBase || xlsxPath.replace(/\.xlsx$/i, ''),
    });

    console.log(
      JSON.stringify(
        {
          mode: 'docx-to-xlsx',
          valid: stage1.report.valid,
          xlsxPath: stage1.xlsxPath,
          mediaDir: stage1.mediaDir,
          extractedImagesCount: stage1.extractedImagesCount,
          summary: stage1.report.summary,
          reportPaths: stage1.reportPaths,
          errors: stage1.report.errors,
          warnings: stage1.report.warnings,
        },
        null,
        2
      )
    );
    if (!stage1.report.valid) {
      process.exitCode = 1;
    }
    return;
  }

  if (opts.mode === 'xlsx-to-sqlite') {
    if (!opts.xlsx) {
      throw new Error('--xlsx <input.xlsx> is required for --mode xlsx-to-sqlite');
    }
    const base = sanitizeSlug(path.basename(opts.xlsx, '.xlsx')) || 'qbank';
    const outDir = opts.outDir ? path.resolve(opts.outDir) : path.dirname(path.resolve(opts.xlsx));
    const sqlitePath = opts.sqlite ? path.resolve(opts.sqlite) : path.join(outDir, `${base}.sqlite`);

    const stage2 = await convertXlsxToSqlite({
      xlsxPath: opts.xlsx,
      sqlitePath,
      mediaDir: opts.mediaDir,
      reportBasePath: opts.reportBase || sqlitePath.replace(/\.(sqlite|db)$/i, ''),
      overwrite: opts.force,
    });

    console.log(
      JSON.stringify(
        {
          mode: 'xlsx-to-sqlite',
          success: stage2.success,
          sqlitePath: stage2.sqlitePath,
          summary: stage2.report.summary,
          verification: stage2.verification || null,
          reportPaths: stage2.reportPaths,
          errors: stage2.report.errors,
          warnings: stage2.report.warnings,
        },
        null,
        2
      )
    );
    if (!stage2.success) {
      process.exitCode = 1;
    }
    return;
  }

  // Full pipeline: DOCX -> XLSX -> Validated SQLite
  if (!opts.docx) {
    printHelp();
    throw new Error('--docx <input.docx> is required.');
  }

  const base = sanitizeSlug(path.basename(opts.docx, '.docx')) || 'qbank';
  const outDir = opts.outDir ? path.resolve(opts.outDir) : path.dirname(path.resolve(opts.docx));
  const xlsxPath = opts.xlsx ? path.resolve(opts.xlsx) : path.join(outDir, `${base}.xlsx`);
  const mediaDir = opts.mediaDir
    ? path.resolve(opts.mediaDir)
    : path.join(outDir, `${base}-media`);

  const stage1 = await convertDocxToXlsx({
    docxPath: opts.docx,
    xlsxPath,
    mediaDir,
    reportBasePath: opts.reportBase || path.join(outDir, base),
  });

  if (!stage1.report.valid) {
    console.log(
      JSON.stringify(
        {
          mode: 'all',
          success: false,
          abortedBeforeSqlite: true,
          xlsxPath: stage1.xlsxPath,
          mediaDir: stage1.mediaDir,
          summary: stage1.report.summary,
          reportPaths: stage1.reportPaths,
          errors: stage1.report.errors,
          warnings: stage1.report.warnings,
        },
        null,
        2
      )
    );
    process.exitCode = 1;
    return;
  }

  const finalSlug = stage1.report.normalizedMeta.slug || base;
  const sqlitePath = opts.sqlite
    ? path.resolve(opts.sqlite)
    : path.join(outDir, `${finalSlug}.sqlite`);

  // Pass DOCX parse warnings forward while letting XLSX re-validate clean workbook
  const nonBlockingIssues = stage1.report.warnings.map((w) => ({
    severity: 'warning',
    code: w.code,
    questionId: w.questionId,
    field: w.field,
    message: w.message,
  }));

  const stage2 = await convertXlsxToSqlite({
    xlsxPath: stage1.xlsxPath,
    sqlitePath,
    mediaDir: stage1.mediaDir,
    reportBasePath: opts.reportBase || path.join(outDir, finalSlug),
    overwrite: opts.force,
    priorParseIssues: nonBlockingIssues,
  });

  console.log(
    JSON.stringify(
      {
        mode: 'all',
        success: stage2.success,
        xlsxPath: stage1.xlsxPath,
        mediaDir: stage1.mediaDir,
        extractedImagesCount: stage1.extractedImagesCount,
        sqlitePath: stage2.sqlitePath,
        summary: stage2.report.summary,
        verification: stage2.verification || null,
        reportPaths: stage2.reportPaths,
        errors: stage2.report.errors,
        warnings: stage2.report.warnings,
      },
      null,
      2
    )
  );

  if (!stage2.success) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify(
      {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
      null,
      2
    )
  );
  process.exit(1);
});
