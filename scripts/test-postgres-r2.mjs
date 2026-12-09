import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync as read, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

const { DEVTRACE_PG_CLIENT, DEVTRACE_PG_PORT, PGPASSWORD } = process.env;
if (!DEVTRACE_PG_CLIENT || !DEVTRACE_PG_PORT || !PGPASSWORD) {
  throw new Error('Use a disposable local PostgreSQL cluster and set DEVTRACE_PG_CLIENT, DEVTRACE_PG_PORT and PGPASSWORD.');
}
const { default: { Client } } = await import(pathToFileURL(DEVTRACE_PG_CLIENT));
const open = async (database = 'postgres') => {
  const db = new Client({ host: '127.0.0.1', port: Number(DEVTRACE_PG_PORT), database,
    user: 'postgres', password: PGPASSWORD, ssl: false, connectionTimeoutMillis: 5000 });
  await db.connect();
  await db.query("set statement_timeout='15s'");
  return db;
};
const migrations = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();
const sql = name => read(`supabase/tests/${name}.sql`, 'utf8');
const rows = async (db, statement, params) => (await db.query(statement, params)).rows;
const migration = async (db, from, to) => {
  for (const name of migrations.slice(from, to)) await db.query(read(`supabase/migrations/${name}`, 'utf8'));
};

async function testCover(db, database) {
  const first = await open(database);
  const second = await open(database);
  const owner = randomUUID(), id = randomUUID();
  const change = async (client, action, expected, path = null) =>
    (await rows(client, 'select public.change_project_cover($1,$2,$3,$4,$5) as path', [id, owner, action, expected, path]))[0].path;
  const reserveWithObject = async (client, expected) => {
    const path = await change(client, 'reserve', expected);
    await db.query("insert into storage.objects(bucket_id,name) values('project-covers',$1)", [path]);
    return path;
  };
  try {
    await db.query('insert into auth.users values($1)', [owner]);
    await db.query("insert into public.projects(id,owner_id,name) values($1,$2,'Cover R2')", [id, owner]);
    await first.query('set role service_role');
    await second.query('set role service_role');
    const initial = await reserveWithObject(first, null);
    assert.equal(await change(first, 'attach', null, initial), initial);
    const paths = await Promise.all([reserveWithObject(first, initial), reserveWithObject(second, initial)]);
    const attempts = await Promise.allSettled([change(first, 'attach', initial, paths[0]), change(second, 'attach', initial, paths[1])]);
    const [winner] = attempts.filter(item => item.status === 'fulfilled');
    assert.equal(attempts.filter(item => item.status === 'fulfilled').length, 1);
    assert.equal(attempts.find(item => item.status === 'rejected')?.reason.code, 'PT409');
    await change(first, 'release', initial, paths.find(path => path !== winner.value));

    const late = await reserveWithObject(first, winner.value);
    await db.query('begin');
    await db.query('select id from public.projects where id=$1 for update', [id]);
    await second.query('reset role');
    const [{ pid }] = await rows(first, 'select pg_backend_pid() as pid');
    const pending = change(first, 'attach', winner.value, late).then(value => ({ value }), error => ({ code: error.code }));
    // Require PostgreSQL to report the exact blocker and query start before expiry.
    let blocked;
    for (let attempt = 0; attempt < 100; attempt++) {
      [blocked] = await rows(second, `
        select activity.query_start < q.upload_until as started_in_time, activity.wait_event_type,
          extract(epoch from q.upload_until-clock_timestamp())::float8 as remaining
        from pg_stat_activity activity cross join private.project_cover_cleanup q
        where activity.pid=$1 and q.path=$2 and $3::int=any(pg_blocking_pids(activity.pid))`,
      [pid, late, db.processID]);
      if (blocked) break;
      await pause(20);
    }
    assert.equal(blocked?.wait_event_type, 'Lock');
    assert.equal(blocked.started_in_time, true);
    assert.ok(blocked.remaining > 0);
    // Shorten the synthetic lease after observing the real wait, without changing query_start.
    await second.query(`update private.project_cover_cleanup q set upload_until=clock_timestamp()+interval '100 milliseconds'
      from pg_stat_activity a where q.path=$1 and a.pid=$2 and a.query_start < clock_timestamp()`, [late, pid]);
    await second.query(`select pg_sleep(greatest(0,extract(epoch from upload_until-clock_timestamp()))::float8+0.02)
      from private.project_cover_cleanup where path=$1`, [late]);
    assert.deepEqual(await rows(second, `select clock_timestamp()>q.upload_until as expired,
       a.query_start<q.upload_until as started_in_time, $3::int=any(pg_blocking_pids(a.pid)) as blocked
       from private.project_cover_cleanup q cross join pg_stat_activity a where q.path=$1 and a.pid=$2`, [late,pid,db.processID]),
    [{ expired: true, started_in_time: true, blocked: true }]);
    await db.query('commit');
    assert.deepEqual(await pending, { code: 'PT409' });
    assert.deepEqual(await rows(db, 'select cover_path from public.projects where id=$1', [id]), [{ cover_path: winner.value }]);
    await change(first, 'release', winner.value, late);
    assert.deepEqual(await rows(db, 'select upload_until, ready_at>clock_timestamp() as deferred from private.project_cover_cleanup where path=$1', [late]),
      [{ upload_until:null, deferred:true }]);
    await db.query("update private.project_cover_cleanup set ready_at=clock_timestamp()-interval '1 second' where path=$1", [late]);
    assert.deepEqual(await rows(first, 'select path from public.claim_project_cover_cleanup() as jobs(path) where path=$1', [late]),
      [{ path: late }]);
    console.log('PASS: valid attach, exactly one concurrent winner, expired blocked attach rejected, prior cover preserved, object claimable');
  } finally {
    await db.query('rollback');
    await Promise.all([first.end(), second.end()]);
  }
}

const admin = await open();
const bootstrap = read('scripts/test-isolated-sql.mjs', 'utf8').match(/await db.exec\(`([\s\S]*?)`\);/)[1];
async function withDatabase(run) {
  const database = `devtrace_r2_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`create database ${database}`);
  const db = await open(database);
  try {
    await db.query(bootstrap.replace(/create role [^;]+;/g, ''));
    await run(db, database);
  } finally { await db.end(); }
}

async function testMutants(db) {
  const definition = async name =>
    (await rows(db, 'select pg_get_functiondef($1::regprocedure) as ddl', [name]))[0].ddl;
  async function verify(name, suite, changes, error) {
    const original = await definition(name);
    await db.query(sql(suite));
    for (const [label, mutate] of changes) {
      const mutant = mutate(original);
      assert.notEqual(mutant, original);
      await db.query(mutant);
      try {
        await assert.rejects(db.query(sql(suite)), error);
        console.log(`PASS: ${suite} rejects ${label}`);
      } finally {
        await db.query('rollback');
        await db.query(original);
      }
    }
  }
  await verify('public.create_devlog_draft(uuid,uuid,text,text,uuid[])', 'demo_mode',
    [['NULL body', ddl => ddl.replaceAll('return result;', 'result.body:=null; return result;')],
      ['absent simulation label', ddl => ddl.replaceAll('return result;', "result.body:='Example'; return result;")]],
    /demo draft missing label/);
  const genres = /'genres', coalesce\([\s\S]*?(?='projects',)/;
  await verify('public.explore_public_gallery(text,text,text,text,text,uuid)', 'public_project_explore',
    [['missing genres', ddl => ddl.replace(genres, '')],
      ...[['NULL genres', 'null'], ['non-array genres', "'{}'::jsonb"], ['missing public genre', "'[]'::jsonb"],
        ['private genre', "'[\"Puzzle\",\"Hidden genre\"]'::jsonb"]]
        .map(([label, value]) => [label, ddl => ddl.replace(genres, `'genres', ${value},\n    `)])],
    /invalid gallery genres/);
}

async function testUpgrade(db, previous) {
  await migration(db, 0, previous);
  await db.query(sql('devlog_pagination').split('set local role')[0] + 'commit');
  const project = 'a8220000-0000-4000-8000-000000000003';
  const owner = 'a8220000-0000-4000-8000-000000000001';
  const current = `${project}/${randomUUID()}.webp`;
  const args = [project,owner,current];
  await db.query('update public.projects set cover_path=$2 where id=$1', [project,current]);
  const reserve = "select public.change_project_cover($1,$2,'reserve',$3) as path";
  const [{ path }] = await rows(db, reserve, args);
  await db.query("insert into storage.objects(bucket_id,name) values('project-covers',$1),('project-covers',$2)", [current,path]);
  const countActive = async () => (await rows(db,
    'select count(*)::int as count from private.project_cover_cleanup where upload_until>clock_timestamp()'))[0].count;
  assert.equal(await countActive(), 1);
  if (previous === 21) {
    // No uploader is running. Use a short fixture lease and wait for the actual database deadline.
    await db.query("update private.project_cover_cleanup set upload_until=clock_timestamp()+interval '100 milliseconds' where path=$1", [path]);
    await db.query(`select pg_sleep(greatest(0,extract(epoch from upload_until-clock_timestamp()))::float8+0.02)
      from private.project_cover_cleanup where path=$1`, [path]);
    assert.equal(await countActive(), 0);
  }
  const rowsToPreserve = ['public.projects','public.devlogs','public.community_messages','storage.objects','storage.buckets',
    'private.development_overview_consents','private.project_cover_cleanup'];
  if (previous === 25) rowsToPreserve.push('private.project_cover_attempts');
  const snapshot = () => Promise.all([
    ...rowsToPreserve.map(table => rows(db,
      `select to_jsonb(t)${previous === 21 ? " - 'upload_owner'" : ''} as value from ${table} t order by 1`)),
    rows(db, "select * from pg_policies where tablename<>'project_cover_attempts' order by schemaname,tablename,policyname"),
    rows(db, "select routine_name,grantee,privilege_type from information_schema.routine_privileges where specific_schema='public' order by 1,2,3"),
  ]);
  const before = await snapshot();
  const coverFunctions = () => rows(db, `select n.nspname,p.proacl,p.prosecdef,p.proconfig,
    pg_get_function_arguments(p.oid) as args,pg_get_function_result(p.oid) as result
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname='change_project_cover' order by n.nspname`);
  if (previous === 21) await migration(db, 21, 25);
  const contracts = await coverFunctions();
  await migration(db, 25, migrations.length);
  assert.deepEqual(await coverFunctions(), contracts);
  assert.deepEqual(await snapshot(), before);
  const [{ public_access, private_access, user_access }] = await rows(db, `select
    has_function_privilege('service_role','public.change_project_cover(uuid,uuid,text,text,text)','execute') as public_access,
    has_function_privilege('service_role','private.change_project_cover(uuid,uuid,text,text,text)','execute') as private_access,
    has_function_privilege('authenticated','public.change_project_cover(uuid,uuid,text,text,text)','execute') as user_access`);
  assert.deepEqual({ public_access, private_access, user_access }, { public_access: true, private_access: false, user_access: false });
  await db.query('set role service_role');
  if (previous === 21) {
    await db.query(reserve, args);
    await db.query(reserve, args);
    await assert.rejects(db.query(reserve, args), { code: 'PT429' });
  } else {
    assert.deepEqual(await rows(db, "select public.change_project_cover($1,$2,'attach',$3,$4) as path", [...args,path]), [{ path }]);
  }
  console.log(`PASS: data and grants preserved on upgrade from ${previous}; ${previous === 21 ? 'drained legacy lease and new two-slot limit verified' : 'in-flight reservation still attaches'}`);
}

try {
  await admin.query(bootstrap.match(/create role [^;]+;/g).join('\n'));
  await withDatabase(async (db, database) => {
    await migration(db, 0, process.argv.includes('--before') ? 25 : migrations.length);
    await testCover(db, database);
    const tests = readdirSync('supabase/tests').filter(name => name.endsWith('.sql')).sort();
    for (const name of tests) await db.query(sql(name.slice(0,-4)));
    console.log(`PASS: ${migrations.length}/${migrations.length} migrations; ${tests.length}/${tests.length} SQL suites`);
    await testMutants(db);
  });
  await withDatabase(db => testUpgrade(db, 21));
  await withDatabase(db => testUpgrade(db, 25));
} finally { await admin.end(); }
