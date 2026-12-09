import { createClient } from '@supabase/supabase-js';
import { setTimeout as delay } from 'node:timers/promises';
import { cleanupProjectCovers } from '../apps/web/src/lib/project-cover-cleanup.mjs';

try { process.loadEnvFile('apps/web/.env.local'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const secret = process.env.SUPABASE_SECRET_KEY?.trim();
if (!url || !secret?.startsWith('sb_secret_')) throw new Error('Supabase server configuration is required.');
const client = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10000) }) },
});
const watch = process.argv.includes('--watch');
do {
  try {
    let count = 0;
    let batch;
    do {
      batch = await cleanupProjectCovers(client);
      count += batch;
    } while (batch);
    console.log(`Cover cleanup jobs completed: ${count}`);
    process.exitCode = 0;
  } catch {
    console.error('Cover cleanup failed. Pending jobs will be retried when their lease expires.');
    process.exitCode = 1;
  }
  if (watch) await delay(60_000);
} while (watch);
