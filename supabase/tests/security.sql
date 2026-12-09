-- Run as postgres against an APPROVED disposable Supabase database, after both migrations.
-- All fixtures and helper functions are rolled back. No real passwords or tokens are used.
begin;
set local statement_timeout = '30s';

create function pg_temp.assert_true(actual boolean, label text) returns void
language plpgsql as $$
begin
  if actual is distinct from true then raise exception 'FAIL: %', label; end if;
end;
$$;
create function pg_temp.expect_sqlstate(statement text, expected text, label text) returns void
language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate = expected then return; end if;
    raise exception 'FAIL: %, expected %, got %', label, expected, sqlstate;
  end;
  raise exception 'FAIL: %, statement unexpectedly succeeded', label;
end;
$$;

select pg_temp.assert_true(to_regprocedure('public.create_project(uuid,text,text,text,text,text)') is not null, 'creation RPC exists');
select pg_temp.assert_true((select count(*) = 6 and bool_and(c.relrowsecurity)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where (n.nspname, c.relname) in (('public','profiles'),('public','projects'),
    ('public','project_connections'),('private','connection_secrets'),
    ('public','development_events'),('public','devlogs'))), 'all six tables enable RLS');
select pg_temp.assert_true(not has_any_column_privilege('authenticated','public.projects','INSERT'), 'direct project INSERT revoked');
select pg_temp.assert_true(not has_column_privilege('authenticated','public.projects','owner_id','UPDATE'), 'owner UPDATE revoked');
select pg_temp.assert_true(not has_column_privilege('authenticated','public.projects','request_id','UPDATE'), 'request ID UPDATE revoked');
select pg_temp.assert_true(not has_schema_privilege('authenticated','private','USAGE'), 'private schema denied');
select pg_temp.assert_true(not has_table_privilege('service_role','public.development_events','UPDATE')
  and not has_table_privilege('service_role','public.development_events','DELETE'), 'even service role cannot modify original events');
select pg_temp.assert_true(has_function_privilege('authenticated','public.create_project(uuid,text,text,text,text,text)','EXECUTE')
  and not has_function_privilege('anon','public.create_project(uuid,text,text,text,text,text)','EXECUTE')
  and not has_function_privilege('service_role','public.create_project(uuid,text,text,text,text,text)','EXECUTE'), 'RPC least privilege');

-- Fixed dummy IDs deliberately fail on collision instead of changing any existing user.
insert into auth.users(id) values
  ('a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000001'),
  ('c1000000-0000-4000-8000-000000000001');
insert into public.profiles(id,display_name) values
  ('a1000000-0000-4000-8000-000000000001','Test A'),
  ('b1000000-0000-4000-8000-000000000001','Test B');
-- Before 006, public projects did not require an overview consent row.
do $fixture$
begin
  if to_regclass('private.development_overview_consents') is not null then
    execute 'insert into private.development_overview_consents(project_id, version) values ($1, $2)'
      using 'a2000000-0000-4000-8000-000000000002'::uuid, 'development-overview-v1';
  end if;
end $fixture$;

insert into public.projects(id,owner_id,name,visibility,created_at) values
  ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','A private','private',now()-interval '1 day'),
  ('a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000001','A public','public',now()-interval '1 day'),
  ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','B private','private',now()-interval '1 day');
insert into public.projects(owner_id,name,created_at)
  select 'c1000000-0000-4000-8000-000000000001', 'Cap fixture ' || i, now()-interval '1 day'
  from generate_series(1,100) i;
insert into public.project_connections(id,project_id,tool) values
  ('a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','unity'),
  ('b3000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','unity');
insert into private.connection_secrets(connection_id,token_hash,expires_at) values
  ('a3000000-0000-4000-8000-000000000001',repeat('0',64),now()+interval '1 day');
insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at) values
  ('a2000000-0000-4000-8000-000000000002','a3000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','play.entered','system_auto',now()),
  ('b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','play.entered','system_auto',now());
insert into public.devlogs(project_id,title,body,visibility,published_at) values
  ('a2000000-0000-4000-8000-000000000002','Private draft','test','private',null),
  ('a2000000-0000-4000-8000-000000000002','Future publication','test','public',now()+interval '1 day'),
  ('a2000000-0000-4000-8000-000000000002','Published','test','public',now()-interval '1 day'),
  ('a2000000-0000-4000-8000-000000000001','Private project publication','test','public',now()-interval '1 day');

set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select pg_temp.assert_true((select count(*) = 1 from public.projects where owner_id = 'a1000000-0000-4000-8000-000000000001'), 'anon sees only public project');
select pg_temp.assert_true((select count(*) = 1 from public.devlogs where project_id in ('a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002')), 'anon sees only published public devlog');
select pg_temp.expect_sqlstate('select * from public.development_events','42501','anon original events denied');
select pg_temp.expect_sqlstate('select * from public.project_connections','42501','anon connections denied');
select pg_temp.expect_sqlstate('select * from private.connection_secrets','42501','anon secrets denied');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'No','','','planning','private')$q$,'42501','anon RPC denied');

reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a1000000-0000-4000-8000-000000000001"}',true);
select pg_temp.assert_true((select count(*) = 2 from public.projects where owner_id = 'a1000000-0000-4000-8000-000000000001'), 'A sees own public and private');
select pg_temp.assert_true((select count(*) = 0 from public.projects where owner_id = 'b1000000-0000-4000-8000-000000000001'), 'A cannot see B private');
select pg_temp.assert_true((select count(*) = 1 from public.development_events where connection_id in ('a3000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001')), 'A only own events');
select pg_temp.assert_true((select count(*) = 1 from public.project_connections where id in ('a3000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001')), 'A only own connections');
select pg_temp.assert_true((select count(*) = 4 from public.devlogs where project_id in ('a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002')), 'owner sees all own devlogs');
select pg_temp.expect_sqlstate($q$insert into public.projects(owner_id,name) values ('b1000000-0000-4000-8000-000000000001','Spoof')$q$,'42501','owner spoof insert denied');
select pg_temp.expect_sqlstate($q$insert into public.projects(owner_id,name) values ('a1000000-0000-4000-8000-000000000001','Bypass')$q$,'42501','direct insert rate bypass denied');
select pg_temp.expect_sqlstate($q$update public.projects set owner_id = 'b1000000-0000-4000-8000-000000000001' where id = 'a2000000-0000-4000-8000-000000000001'$q$,'42501','ownership transfer denied');
select pg_temp.expect_sqlstate('update public.projects set request_id = gen_random_uuid()','42501','idempotency ID tampering denied');
select pg_temp.expect_sqlstate('delete from public.projects','42501','project deletion denied');
select pg_temp.expect_sqlstate('select * from private.connection_secrets','42501','A secrets denied');
select pg_temp.expect_sqlstate('insert into public.development_events default values','42501','event insert denied');
select pg_temp.expect_sqlstate($q$update public.development_events set kind = 'play.exited'$q$,'42501','event update denied');
select pg_temp.expect_sqlstate('delete from public.development_events','42501','event delete denied');
select pg_temp.expect_sqlstate('update public.project_connections set revoked_at = now()','42501','connection mutation denied');
select pg_temp.expect_sqlstate('insert into public.devlogs default values','42501','direct devlog insert denied');
select pg_temp.expect_sqlstate('update public.profiles set created_at = now()','42501','profile timestamp tamper denied');
select pg_temp.expect_sqlstate($q$insert into public.profiles(id,display_name) values ('c1000000-0000-4000-8000-000000000001','Spoof')$q$,'42501','profile owner spoof denied');
do $$ declare changed integer; begin
  update public.profiles set display_name = 'Spoof' where id = 'b1000000-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  perform pg_temp.assert_true(changed = 0, 'A cannot update B profile');
  update public.projects set name = 'Spoof' where id = 'b2000000-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  perform pg_temp.assert_true(changed = 0, 'A cannot update B project');
  update public.projects set name = 'A renamed' where id = 'a2000000-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  perform pg_temp.assert_true(changed = 1, 'A may update own editable fields');
end $$;

do $$ declare first_row public.projects; retry_row public.projects; begin
  first_row := public.create_project('a5000000-0000-4000-8000-000000000001','  New project  ','description','puzzle','planning','private');
  retry_row := public.create_project('a5000000-0000-4000-8000-000000000001','New project','description','puzzle','planning','private');
  perform pg_temp.assert_true(first_row.id = retry_row.id and first_row.owner_id = auth.uid() and first_row.name = 'New project', 'normalized idempotent creation and server ownership');
end $$;
select pg_temp.expect_sqlstate($q$select public.create_project('a5000000-0000-4000-8000-000000000001','Different','description','puzzle','planning','private')$q$,'PT409','request payload conflict');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'   ','','','planning','private')$q$,'PT400','blank name');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),repeat('a',101),'','','planning','private')$q$,'PT400','name limit');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'x',repeat('a',5001),'','planning','private')$q$,'PT400','description limit');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'x','',repeat('a',81),'planning','private')$q$,'PT400','genre limit');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'x','','','invalid','private')$q$,'PT400','status enum');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'x','','','planning','invalid')$q$,'PT400','visibility enum');
select pg_temp.expect_sqlstate($q$select public.create_project(null,'x','','','planning','private')$q$,'PT400','null request ID');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'x',null,'','planning','private')$q$,'PT400','null payload');
do $$ begin
  for i in 1..4 loop perform public.create_project(gen_random_uuid(),'Rate ' || i,'','','planning','private'); end loop;
end $$;
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'Sixth','','','planning','private')$q$,'PT429','sixth per minute denied');
select pg_temp.assert_true((public.create_project('a5000000-0000-4000-8000-000000000001','New project','description','puzzle','planning','private')).name = 'New project','retry remains possible at rate cap');

select set_config('request.jwt.claims','{"role":"authenticated","sub":"b1000000-0000-4000-8000-000000000001"}',true);
select pg_temp.assert_true((select count(*) = 1 from public.projects where owner_id = 'a1000000-0000-4000-8000-000000000001'), 'B sees only A public');
select pg_temp.assert_true((select count(*) = 0 from public.development_events where project_id = 'a2000000-0000-4000-8000-000000000002'), 'public project does not expose original events');
select pg_temp.assert_true((select count(*) = 1 from public.devlogs where project_id in ('a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002')), 'B cannot see A draft or future publication');
select pg_temp.assert_true((public.create_project('a5000000-0000-4000-8000-000000000001','B independent','','','planning','private')).owner_id = auth.uid(), 'request ID scoped to user');

select set_config('request.jwt.claims','{"role":"authenticated","sub":"c1000000-0000-4000-8000-000000000001"}',true);
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'101st','','','planning','private')$q$,'PT429','total project cap');
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
select pg_temp.assert_true((select count(*) = 1 from public.projects where owner_id = 'a1000000-0000-4000-8000-000000000001'), 'missing identity does not reveal private data');
select pg_temp.expect_sqlstate($q$select public.create_project(gen_random_uuid(),'No identity','','','planning','private')$q$,'PT401','missing JWT identity denied');

reset role;
set local role service_role;
select pg_temp.assert_true((select count(*) = 1 from private.connection_secrets where connection_id = 'a3000000-0000-4000-8000-000000000001'), 'service role can read token hash');
select pg_temp.expect_sqlstate('update public.development_events set occurred_at = now()','42501','service role cannot update original events');
select pg_temp.expect_sqlstate('delete from public.development_events','42501','service role cannot delete original events');
select pg_temp.expect_sqlstate($q$insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at) values ('a2000000-0000-4000-8000-000000000002','a3000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','play.entered','system_auto',now())$q$,'23505','duplicate original event denied');
select pg_temp.expect_sqlstate($q$insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at) values ('b2000000-0000-4000-8000-000000000001','a3000000-0000-4000-8000-000000000001',gen_random_uuid(),'play.entered','system_auto',now())$q$,'23503','cross-project connection denied');
reset role;
select 'PASS: role/RLS/GRANT/creation assertions completed; rolling back fixtures' as result;
rollback;
