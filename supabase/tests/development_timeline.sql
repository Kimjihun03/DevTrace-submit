-- Run as postgres after 005. All fixtures are rolled back.
begin;
set local statement_timeout = '30s';

insert into auth.users(id) values ('a7500000-0000-4000-8000-000000000001'), ('a7500000-0000-4000-8000-000000000002');
-- Before 006, public projects did not require an overview consent row.
do $fixture$
begin
  if to_regclass('private.development_overview_consents') is not null then
    execute 'insert into private.development_overview_consents(project_id, version) values ($1, $2)'
      using 'a7500000-0000-4000-8000-000000000003'::uuid, 'development-overview-v1';
  end if;
end $fixture$;

insert into public.projects(id, owner_id, name, visibility)
values ('a7500000-0000-4000-8000-000000000003', 'a7500000-0000-4000-8000-000000000001', 'Timeline fixture', 'public');
insert into public.project_connections(id, project_id, tool)
values ('a7500000-0000-4000-8000-000000000004', 'a7500000-0000-4000-8000-000000000003', 'unity');
insert into public.development_events(project_id, connection_id, event_id, kind, source, occurred_at, received_at)
select 'a7500000-0000-4000-8000-000000000003', 'a7500000-0000-4000-8000-000000000004',
       gen_random_uuid(), kind, 'system_auto', occurred_at, now()
from (values ('script.changed', now()), ('play.entered', now()), ('script.changed', now() - interval '8 days')) e(kind, occurred_at);

do $$
begin
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'development_events')
    or has_function_privilege('anon', 'public.development_activity(uuid,text,text)', 'EXECUTE')
    or has_table_privilege('anon', 'public.development_events', 'SELECT')
    or has_table_privilege('authenticated', 'public.development_events', 'INSERT')
  then raise exception 'FAIL: publication or grants'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7500000-0000-4000-8000-000000000001', true);
do $$
declare
  project uuid := 'a7500000-0000-4000-8000-000000000003';
begin
  if (select count(*) from public.development_events where project_id = project) <> 3
    or (select sum(total) from public.development_activity(project, 'Asia/Seoul')) is distinct from 2::numeric
    or (select total from public.development_activity(project, 'Asia/Seoul', 'script.changed')
      where day = (now() at time zone 'Asia/Seoul')::date) is distinct from 1::bigint
  then raise exception 'FAIL: owner rows, date window or filter'; end if;
end $$;

select set_config('request.jwt.claim.sub', 'a7500000-0000-4000-8000-000000000002', true);
do $$
declare
  project uuid := 'a7500000-0000-4000-8000-000000000003';
begin
  if exists (select from public.development_events where project_id = project)
    or exists (select from public.development_activity(project, 'Asia/Seoul'))
  then raise exception 'FAIL: non-owner can read public project events'; end if;
end $$;
reset role;
do $$ begin raise notice 'PASS: timeline publication, privileges, owner isolation and daily activity; rolling back fixtures'; end $$;
rollback;
