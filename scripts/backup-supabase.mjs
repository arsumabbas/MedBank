#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Non-secret Supabase catalog, subscription, pricing, and private Storage backup helper.
 * Exports a date-stamped JSON backup bundle (never includes .env secrets or tokens)
 * with SHA-256 verification checksums.
 *
 * Usage:
 *   node scripts/backup-supabase.mjs --out backups/coursology-backup-2026-12-13.json
 *   node scripts/backup-supabase.mjs --include-sqlite
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const includeSqlite = args.includes('--include-sqlite');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outPath =
  outIdx >= 0 && args[outIdx + 1]
    ? path.resolve(process.cwd(), args[outIdx + 1])
    : path.resolve(process.cwd(), 'backups', `coursology-backup-${stamp}.json`);

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const qbankBucket = (process.env.SUPABASE_QBANK_BUCKET || 'qbanks').trim() || 'qbanks';

if (!supabaseUrl || !serviceKey) {
  console.error(
    'Backup aborted: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment.'
  );
  process.exit(1);
}

const client = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const tablesToExport = [
  'qbank_catalog',
  'qbank_versions',
  'pricing_plans',
  'user_subscriptions',
  'subscription_audit_logs',
  'payment_transactions',
  'payment_webhook_events',
  'email_notifications',
];

const tables = {};
for (const table of tablesToExport) {
  const { data, error } = await client.from(table).select('*').limit(5000);
  if (error) {
    tables[table] = { exported: false, error: error.message, rows: [] };
  } else {
    tables[table] = { exported: true, count: (data || []).length, rows: data || [] };
  }
}

const { data: storageList, error: listErr } = await client.storage
  .from(qbankBucket)
  .list('', { limit: 500 });

const storageObjects = [];
if (!listErr && Array.isArray(storageList)) {
  for (const item of storageList) {
    if (!item.name || item.name.startsWith('progress/')) continue;
    const entry = {
      name: item.name,
      sizeBytes: item.metadata?.size ?? null,
      updatedAt: item.updated_at || item.created_at || null,
      sha256: null,
    };
    if (includeSqlite && (item.name.endsWith('.sqlite') || item.name.endsWith('.db'))) {
      const { data: blob } = await client.storage.from(qbankBucket).download(item.name);
      if (blob) {
        const buf = Buffer.from(await blob.arrayBuffer());
        entry.sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const sqliteOutDir = path.join(path.dirname(outPath), `sqlite-${stamp}`);
        await fs.mkdir(sqliteOutDir, { recursive: true });
        await fs.writeFile(path.join(sqliteOutDir, path.basename(item.name)), buf);
      }
    }
    storageObjects.push(entry);
  }
}

const bundle = {
  exportedAt: new Date().toISOString(),
  note: 'Contains PostgreSQL metadata & QBank catalog inventory only. Zero plaintext API keys or session tokens included.',
  supabaseHost: new URL(supabaseUrl).host,
  qbankBucket,
  tables,
  storageObjects,
};

const jsonText = JSON.stringify(bundle, null, 2);
const sha256 = crypto.createHash('sha256').update(jsonText, 'utf8').digest('hex');

await fs.mkdir(path.dirname(outPath), { recursive: true });
await fs.writeFile(outPath, jsonText, 'utf8');
await fs.writeFile(`${outPath}.sha256`, `${sha256}  ${path.basename(outPath)}\n`, 'utf8');

console.log(`Backup written: ${outPath}`);
console.log(`SHA-256: ${sha256}`);
