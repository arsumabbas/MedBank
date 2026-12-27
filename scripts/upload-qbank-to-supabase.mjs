#!/usr/bin/env node
/**
 * Coursology QBank - Bulk Uploader for 3,600+ Questions & Clinical Media to Supabase
 *
 * Usage:
 *   SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY" \
 *   node scripts/upload-qbank-to-supabase.mjs \
 *     --sqlite ./my-usmle1-3600.sqlite \
 *     --slug usmle-step-1 \
 *     --name "USMLE Step 1 Complete (3,600 Qs)" \
 *     --step "Step 1" \
 *     --media-dir ./my-qbank-images
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import initSqlJs from 'sql.js';

function getArg(flag, fallback = '') {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const QBANK_BUCKET = process.env.SUPABASE_QBANK_BUCKET || 'qbanks';
const MEDIA_BUCKET = process.env.SUPABASE_MEDIA_BUCKET || 'qbank-media';

const sqlitePath = getArg('--sqlite');
const slug = getArg('--slug', 'usmle-step-1');
const name = getArg('--name', 'USMLE Step 1 QBank');
const step = getArg('--step', 'Step 1');
const version = getArg('--version', '1.0.0');
const mediaDir = getArg('--media-dir');

if (!SUPABASE_URL || !SUPABASE_KEY || !sqlitePath) {
  console.error(
    'Missing required env vars (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) or --sqlite <path>.'
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  // 1. Optional: Upload clinical images folder to Supabase `qbank-media` bucket
  if (mediaDir) {
    const files = await fs.readdir(mediaDir);
    console.log(`Uploading ${files.length} media files to bucket "${MEDIA_BUCKET}"...`);
    for (const file of files) {
      const ext = path.extname(file).toLowerCase();
      const mimeMap = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
      };
      if (!mimeMap[ext]) continue;
      const buf = await fs.readFile(path.join(mediaDir, file));
      const { error } = await supabase.storage
        .from(MEDIA_BUCKET)
        .upload(`${slug}/${file}`, buf, {
          contentType: mimeMap[ext],
          upsert: true,
        });
      if (error) {
        console.error(`Failed uploading ${file}:`, error.message);
      }
    }
    console.log(
      `Media CDN base URL: ${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${slug}/<filename>`
    );
  }

  // 2. Read & inspect local .sqlite database
  const sqliteBytes = await fs.readFile(sqlitePath);
  const SQL = await initSqlJs();
  const db = new SQL.Database(new Uint8Array(sqliteBytes));

  let questionCount = 0;
  try {
    const res = db.exec('SELECT COUNT(*) FROM questions');
    questionCount = Number(res[0]?.values?.[0]?.[0] || 0);
  } catch {
    console.warn('Could not count rows in `questions` table.');
  } finally {
    db.close();
  }

  // 3. Upload .sqlite binary to private `qbanks` Storage bucket
  const storagePath = `${slug}.sqlite`;
  console.log(
    `Uploading ${storagePath} (${(sqliteBytes.length / 1024 / 1024).toFixed(2)} MB, ${questionCount} questions)...`
  );
  const { error: uploadErr } = await supabase.storage
    .from(QBANK_BUCKET)
    .upload(storagePath, sqliteBytes, {
      contentType: 'application/vnd.sqlite3',
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(`Storage upload error: ${uploadErr.message}`);
  }

  // 4. Register / update entry in `qbank_catalog`
  const { error: catErr } = await supabase.from('qbank_catalog').upsert(
    {
      slug,
      name,
      step,
      description: `${questionCount} USMLE-style clinical vignettes organized by Subject & System`,
      version,
      question_count: questionCount,
      storage_path: storagePath,
      size_bytes: sqliteBytes.length,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'slug' }
  );

  if (catErr) {
    throw new Error(`Catalog upsert error: ${catErr.message}`);
  }

  console.log(`Done! "${name}" is now live on Supabase for authenticated downloads.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
