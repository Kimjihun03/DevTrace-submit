import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('workspace remains private and runtime dependencies stay in web', () => {
  const root = JSON.parse(read('package.json'));
  const web = JSON.parse(read('apps/web/package.json'));
  assert.equal(root.private, true);
  assert.equal(web.private, true);
  assert.deepEqual(root.workspaces, ['apps/web']);
  assert.ok(web.dependencies.next);
  assert.ok(web.dependencies['@supabase/supabase-js']);
  assert.ok(web.dependencies['@supabase/ssr']);
});

test('environment template contains no values or public secret key', () => {
  const entries = read('.env.example').split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  for (const entry of entries) {
    assert.match(entry, /^[A-Z_]+=$/);
    assert.doesNotMatch(entry, /^NEXT_PUBLIC_.*(?:SECRET|SERVICE_ROLE)/);
  }
  const ignore = read('.gitignore').split(/\r?\n/);
  assert.ok(ignore.includes('.env*'));
  assert.ok(ignore.includes('!.env.example'));
});

test('baseline SQL keeps all defined tables behind explicit RLS', () => {
  const sql = read('supabase/migrations/202612050001_initial.sql');
  const tables = [...sql.matchAll(/create table ([a-z_.]+)/g)].map(match => match[1]);
  assert.equal(tables.length, 6);
  for (const table of tables) {
    assert.ok(sql.includes(`alter table ${table} enable row level security;`), table);
  }
  assert.match(sql, /grant select, insert on public\.development_events to service_role;/);
  assert.match(sql, /unique \(connection_id, event_id\)/);
  assert.match(sql, /devlogs\.visibility = 'public'/);
  assert.doesNotMatch(sql, /grant all/i);
});
