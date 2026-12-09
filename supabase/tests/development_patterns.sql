begin;
set local statement_timeout = '30s';

insert into auth.users(id) values ('a7800000-0000-4000-8000-000000000001');
insert into public.projects(id, owner_id, name) values
  ('a7800000-0000-4000-8000-000000000002', 'a7800000-0000-4000-8000-000000000001', 'Pattern fixture');
insert into public.project_connections(id, project_id, tool) values
  ('a7800000-0000-4000-8000-000000000003', 'a7800000-0000-4000-8000-000000000002', 'unity');

create function pg_temp.pattern_fixture(kind text, asset uuid, at_time timestamptz, received timestamptz, quantity integer)
returns void language sql as $$
  insert into public.development_events(project_id, connection_id, event_id, kind, source, occurred_at, received_at, asset_ref)
  select 'a7800000-0000-4000-8000-000000000002','a7800000-0000-4000-8000-000000000003',gen_random_uuid(),
    kind,'system_auto',at_time,received,asset from generate_series(1,quantity);
$$;
select pg_temp.pattern_fixture('script.changed','a7800000-0000-4000-8000-000000000004',now()-interval '70 minutes',now(),18);
select pg_temp.pattern_fixture('script.changed','a7800000-0000-4000-8000-000000000005',now()-interval '1 hour',now(),2);
select pg_temp.pattern_fixture('script.changed',null,now()-interval '1 hour',now(),20);
select pg_temp.pattern_fixture('play.entered',null,now()-interval '65 minutes',now(),19);
select pg_temp.pattern_fixture('script.content_revisited','a7800000-0000-4000-8000-000000000004',now()-interval '70 minutes',now(),4);
select pg_temp.pattern_fixture('script.changed',null,now()-interval '25 hours',now(),10);
select pg_temp.pattern_fixture('script.changed',null,now()+interval '1 minute',now(),1);
select pg_temp.pattern_fixture('script.changed',null,now()-interval '1 minute',now()-interval '4 minutes',1);

do $$
declare p constant uuid := 'a7800000-0000-4000-8000-000000000002';
begin
  if public.public_development_overview(p) is not null
    or has_function_privilege('anon','private.development_patterns(uuid)','EXECUTE')
    or has_function_privilege('authenticated','private.development_patterns(uuid)','EXECUTE')
    or has_table_privilege('authenticated','private.development_pattern_settings','UPDATE')
  then raise exception 'FAIL: private analysis boundary'; end if;
  begin
    insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at)
    values (p,'a7800000-0000-4000-8000-000000000003',gen_random_uuid(),'play.entered','simulation',now());
    raise exception 'FAIL: demo row allowed in real event table';
  exception when check_violation then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a7800000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a7800000-0000-4000-8000-000000000002','public','development-overview-v1');
set local role anon;
do $$
declare
  v jsonb := public.public_development_overview('a7800000-0000-4000-8000-000000000002')->'patterns';
begin
  if v->'rules' is distinct from '{"rapid_edits":"not_observed","edit_concentration":"observed","rapid_play":"insufficient_data","content_revisits":"insufficient_data"}'::jsonb
    or v->'total_changes' is distinct from '40'::jsonb
    or v->'identifiable_changes' is distinct from '20'::jsonb
    or v->'identifiable_percent' is distinct from '50'::jsonb
    or v->'clock_excluded_events' is distinct from '2'::jsonb
    or v->'delayed_events' is distinct from '63'::jsonb
    or (v->>'ends_at')::timestamptz - (v->>'starts_at')::timestamptz is distinct from interval '24 hours'
    or v::text ~ 'a7800000-|asset_ref|connection_id|event_id'
  then raise exception 'FAIL: threshold, sample, time or public output'; end if;
end $$;
reset role;

select pg_temp.pattern_fixture('script.changed','a7800000-0000-4000-8000-000000000004',now()-interval '1 hour',now(),2);
select pg_temp.pattern_fixture('play.entered',null,now()-interval '1 hour',now(),1);
select pg_temp.pattern_fixture('script.content_revisited','a7800000-0000-4000-8000-000000000004',now()-interval '1 hour',now(),1);

set local role anon;
do $$
declare v jsonb := public.public_development_overview('a7800000-0000-4000-8000-000000000002')->'patterns';
begin
  if v->'rules' is distinct from '{"rapid_edits":"observed","edit_concentration":"observed","rapid_play":"observed","content_revisits":"observed"}'::jsonb
    or v->'total_changes' is distinct from '42'::jsonb
  then raise exception 'FAIL: rolling window inclusive boundary'; end if;
end $$;
reset role;
update private.development_pattern_settings set active = false where version = 1;
insert into private.development_pattern_settings
values (2, true, 86400, 599, 20, 20, 91, 299, 20, 599, 5, 120, 600);

set local role anon;
do $$
declare v jsonb := public.public_development_overview('a7800000-0000-4000-8000-000000000002')->'patterns';
begin
  if v->'version' is distinct from '2'::jsonb
    or v->'rules' is distinct from '{"rapid_edits":"not_observed","edit_concentration":"not_observed","rapid_play":"not_observed","content_revisits":"not_observed"}'::jsonb
  then raise exception 'FAIL: active settings version'; end if;
end $$;

set local role authenticated;
select public.set_project_publication('a7800000-0000-4000-8000-000000000002','private',null);
set local role anon;
do $$ begin
  if public.public_development_overview('a7800000-0000-4000-8000-000000000002') is not null
  then raise exception 'FAIL: pattern result after publication withdrawal'; end if;
end $$;
rollback;
select 'PASS: pattern boundaries, privacy, clock handling and settings; fixtures rolled back' as result;
