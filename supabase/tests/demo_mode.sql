begin;
insert into auth.users(id) values ('a8100000-0000-4000-8000-000000000001'),('a8100000-0000-4000-8000-000000000002');
set local role service_role;
do $$
declare
  a constant uuid := 'a8100000-0000-4000-8000-000000000001';
  b constant uuid := 'a8100000-0000-4000-8000-000000000002';
  req constant uuid := 'a8100000-0000-4000-8000-000000000003';
  event constant uuid := 'a8100000-0000-4000-8000-000000000004';
  target uuid;
begin
  target := (public.create_demo_project(a,req)).id;
  if target is distinct from (public.create_demo_project(a,req)).id then raise exception 'demo create retry'; end if;
  perform public.simulate_demo_event(a,target,event,'script.changed');
  perform public.simulate_demo_event(a,target,event,'script.changed');
  if (select count(*) from public.demo_events where project_id=target and source='simulation') <> 1
    or exists(select from public.development_events where project_id=target) then raise exception 'demo separation'; end if;
  begin
    perform public.simulate_demo_event(b,target,event,'script.changed');
    raise exception 'foreign demo write';
  exception when sqlstate 'PT404' then null; end;
  begin
    insert into public.project_connections(project_id,tool) values(target,'unity');
    raise exception 'real connection on demo';
  exception when sqlstate 'PT422' then null; end;
  begin
    update public.projects set is_demo=false where id=target;
    raise exception 'changed demo flag';
  exception when sqlstate 'PT409' then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000001',true);
do $$
declare
  target uuid := (select id from public.projects where request_id='a8100000-0000-4000-8000-000000000003');
  today date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  calendar jsonb;
  draft_body text;
begin
  if not exists(select from public.demo_events where project_id=target)
    or has_function_privilege('authenticated','public.simulate_demo_event(uuid,uuid,uuid,text)','EXECUTE')
  then raise exception 'demo owner/grant invalid'; end if;
  draft_body := (public.create_devlog_draft(target,gen_random_uuid(),'Demo','Example',
    array['a8100000-0000-4000-8000-000000000004'::uuid])).body;
  if (draft_body like '%선택한 시뮬레이션 기록%') is distinct from true
  then raise exception 'demo draft missing label'; end if;
  calendar := public.demo_activity_calendar(target);
  if jsonb_array_length(calendar) is distinct from 30
    or calendar->0 is distinct from jsonb_build_object('date',today-29,'active',false)
    or calendar->29 is distinct from jsonb_build_object('date',today,'active',true)
  then raise exception 'demo owner calendar missing today'; end if;
  perform public.set_project_publication(target,'public','development-overview-v1');
  if (public.public_development_overview(target)->>'activity_days')::int is distinct from 0
    or (public.public_development_overview(target)->'patterns'->>'total_changes')::int is distinct from 0
  then raise exception 'demo contaminated actual aggregates'; end if;
end $$;
select set_config('devtrace.test.demo_id',(select id::text from public.projects where request_id='a8100000-0000-4000-8000-000000000003'),true);
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if (public.demo_activity_calendar(current_setting('devtrace.test.demo_id')::uuid)->29->>'active')::boolean is distinct from true
    or has_table_privilege('anon','public.demo_events','SELECT')
  then raise exception 'public demo calendar or raw access boundary'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000001',true);
select public.set_project_publication(current_setting('devtrace.test.demo_id')::uuid,'private',null);
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if public.demo_activity_calendar(current_setting('devtrace.test.demo_id')::uuid) is not null
  then raise exception 'private demo calendar exposed to anon'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists(select from public.demo_events where id='a8100000-0000-4000-8000-000000000004')
    or public.demo_activity_calendar(current_setting('devtrace.test.demo_id')::uuid) is not null
  then raise exception 'foreign demo read'; end if;
end $$;
rollback;
select 'PASS: demo isolation, immutable type, owner access and devlogs; fixtures rolled back' as result;
