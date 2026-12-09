begin;
set local statement_timeout = '30s';
insert into auth.users(id) values ('a7600000-0000-4000-8000-000000000001'), ('a7600000-0000-4000-8000-000000000002');
insert into public.projects(id, owner_id, name) values
  ('a7600000-0000-4000-8000-000000000003','a7600000-0000-4000-8000-000000000001','Fixture');
insert into public.project_connections(id, project_id, tool) values
  ('a7600000-0000-4000-8000-000000000004','a7600000-0000-4000-8000-000000000003','unity');
insert into public.development_events(project_id, connection_id, event_id, kind, source, occurred_at)
select 'a7600000-0000-4000-8000-000000000003', 'a7600000-0000-4000-8000-000000000004',
  gen_random_uuid(), kind, 'system_auto', ((now() at time zone 'Asia/Seoul')::date - days + time '12:00') at time zone 'Asia/Seoul'
from (values ('script.changed',2),('play.entered',2),('recording.started',1),('recording.stopped',0),('play.exited',30)) v(kind, days);

set local role authenticated;
select set_config('request.jwt.claim.sub','a7600000-0000-4000-8000-000000000001',true);
do $$
declare p constant uuid := 'a7600000-0000-4000-8000-000000000003';
begin
  begin
    update public.projects set visibility = 'public' where id = p;
    raise exception 'FAIL: raw publication bypass';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.create_project(gen_random_uuid(),'No consent','','','planning','public');
    raise exception 'FAIL: legacy creation RPC bypass';
  exception when sqlstate 'PT422' then null; end;
  perform public.create_project('a7600000-0000-4000-8000-000000000005','New public','','','planning','public','development-overview-v1');
  perform public.set_project_publication(p,'public','development-overview-v1');
end $$;

set local role anon;
do $$
declare
  p constant uuid := 'a7600000-0000-4000-8000-000000000003';
  overview jsonb := public.public_development_overview(p);
begin
  if overview is null or (overview->>'activity_days')::int is distinct from 1
    or jsonb_array_length(overview->'calendar') is distinct from 30
    or overview->>'last_activity_date' is distinct from ((now() at time zone 'Asia/Seoul')::date - 2)::text
    or overview->>'ai_activity' is distinct from 'not_observed'
    or overview->'tools' is distinct from '[{"tool":"unity","status":"unknown"}]'::jsonb
    or has_table_privilege('anon','public.development_events','SELECT')
    or has_table_privilege('anon',(select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'private' and c.relname = 'development_overview_consents'),'SELECT')
    or has_function_privilege('anon','public.set_project_publication(uuid,text,text)','EXECUTE')
  then raise exception 'FAIL: public field exposure, dates or permissions'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a7600000-0000-4000-8000-000000000002',true);
do $$
declare p constant uuid := 'a7600000-0000-4000-8000-000000000003';
begin
  if exists(select from public.development_events where project_id = p) then
    raise exception 'FAIL: non-owner raw access';
  end if;
  begin
    perform public.set_project_publication(p,'private',null);
    raise exception 'FAIL: non-owner publication mutation';
  exception when sqlstate 'PT404' then null; end;
end $$;

-- Simulate a pre-existing public project without granting consent retroactively.
reset role;
delete from private.development_overview_consents where project_id = 'a7600000-0000-4000-8000-000000000003';
set local role anon;
do $$
declare p constant uuid := 'a7600000-0000-4000-8000-000000000003';
begin
  if not exists(select from public.projects where id = p and visibility = 'public')
    or public.public_development_overview(p) is not null then raise exception 'FAIL: legacy project boundary'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a7600000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a7600000-0000-4000-8000-000000000003','public','development-overview-v1');
select public.set_project_publication('a7600000-0000-4000-8000-000000000003','private',null);
set local role anon;
do $$
begin
  if public.public_development_overview('a7600000-0000-4000-8000-000000000003') is not null then
    raise exception 'FAIL: private project overview';
  end if;
end $$;
reset role;
set constraints all immediate;
do $$
begin
  if not exists (select from private.development_overview_consents
    where project_id = 'a7600000-0000-4000-8000-000000000003' and withdrawn_at is not null)
  then raise exception 'FAIL: consent history'; end if;
end $$;
rollback;
select 'PASS: consent, public overview, activity dates and owner isolation; fixtures rolled back' as result;
