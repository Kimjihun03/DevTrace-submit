import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = process.env.DEVTRACE_PGLITE_ENTRY;
if (!entry) throw new Error('DEVTRACE_PGLITE_ENTRY must point to the local PGlite dist/index.js.');
const { PGlite } = await import(pathToFileURL(resolve(entry)));
const db = new PGlite();

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
        nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
    $$;
    grant usage on schema auth to anon,authenticated,service_role;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated,service_role;
    grant all on storage.objects to service_role;
    grant select on storage.objects to anon,authenticated;
    create function storage.allow_only_operation(text) returns boolean language sql stable as $$select true$$;
  `);

  const migrations = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();
  for (const name of migrations) {
    try { await db.exec(readFileSync(`supabase/migrations/${name}`, 'utf8')); }
    catch (error) { throw new Error(`Migration failed: ${name}`, { cause: error }); }
  }

  let passed = 0;
  const tests = readdirSync('supabase/tests').filter(name => name.endsWith('.sql')).sort();
  for (const name of tests) {
    try {
      await db.exec(readFileSync(`supabase/tests/${name}`, 'utf8'));
      console.log(`PASS ${name}`);
      passed++;
    } catch (error) {
      console.error(`FAIL ${name}: ${error.message}`);
      await db.exec('rollback');
    }
  }
  console.log(`${passed}/${tests.length} SQL files passed`);
  if (passed !== tests.length) process.exitCode = 1;
} finally {
  await db.close();
}
