begin;
insert into auth.users(id) values ('a8130000-0000-4000-8000-000000000001');
insert into public.projects(id,owner_id,name,genre,is_demo) values
 ('a8130000-0000-4000-8000-000000000002','a8130000-0000-4000-8000-000000000001','Explore Alpha','Puzzle',false),
 ('a8130000-0000-4000-8000-000000000003','a8130000-0000-4000-8000-000000000001','Explore Demo','Puzzle',true),
 ('a8130000-0000-4000-8000-000000000004','a8130000-0000-4000-8000-000000000001','Explore Private','Puzzle',false);
insert into public.project_connections(project_id,tool) values ('a8130000-0000-4000-8000-000000000002','unity');
set local role authenticated;
select set_config('request.jwt.claim.sub','a8130000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a8130000-0000-4000-8000-000000000002','public','development-overview-v1');
select public.set_project_publication('a8130000-0000-4000-8000-000000000003','public','development-overview-v1');
do $$ begin
 begin
  update public.projects set game_url='javascript:alert(1)' where id='a8130000-0000-4000-8000-000000000002';
  raise exception 'unsafe URL accepted';
 exception when check_violation then null; end;
 update public.projects set game_url='https://example.test/play' where id='a8130000-0000-4000-8000-000000000002';
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if (select count(*) from public.explore_public_projects('Explore','puzzle','','all',null))<>2
 or (select count(*) from public.explore_public_projects('Explore','','','demo',null))<>1
 or (select count(*) from public.explore_public_projects('Explore','','unity','real',null))<>1
 or (select count(*) from public.explore_public_projects('Explore','','','all','a8130000-0000-4000-8000-000000000003'))<>1
 or exists(select from public.explore_public_projects('Explore Private','','','all',null))
 then raise exception 'invalid public search boundary'; end if;
end $$;
reset role;
insert into public.projects(id,owner_id,name,description,genre,visibility,is_demo,created_at)
select gen_random_uuid(),'a8130000-0000-4000-8000-000000000001','Cursor '||lpad(n::text,2,'0'),
  'Cursor fixture','Cursor genre','private',n=26,now()-n*interval '1 minute'
from generate_series(1,26) n;
insert into private.development_overview_consents(project_id,version)
select id,'development-overview-v1' from public.projects where genre='Cursor genre';
update public.projects set visibility='public' where genre='Cursor genre';
do $$
declare
  ordering text;
  first_page jsonb;
  missing jsonb;
  anchor uuid;
begin
  foreach ordering in array array['activity','new','name'] loop
    first_page := public.explore_public_gallery('Cursor','Cursor genre','','all',ordering,null);
    anchor := (first_page->'projects'->23->>'id')::uuid;
    if first_page->'cursor_missing' is distinct from 'false'::jsonb or anchor is null
      or jsonb_array_length(first_page->'projects') is distinct from 25
    then raise exception 'first page fixture failed for %',ordering; end if;
    update public.projects set visibility='private' where id=anchor;
    missing := public.explore_public_gallery('Cursor','Cursor genre','','all',ordering,anchor);
    if missing->'cursor_missing' is distinct from 'true'::jsonb or missing->'projects' is distinct from '[]'::jsonb
      or missing->'total' is distinct from '25'::jsonb then raise exception 'lost private cursor failed for %',ordering; end if;
    begin
      delete from public.projects where id=anchor;
      missing := public.explore_public_gallery('Cursor','Cursor genre','','all',ordering,anchor);
      if missing->'cursor_missing' is distinct from 'true'::jsonb or missing->'projects' is distinct from '[]'::jsonb
        then raise exception 'lost deleted cursor failed for %',ordering; end if;
      raise sqlstate 'PT001';
    exception when sqlstate 'PT001' then null; end;
    insert into private.development_overview_consents(project_id,version) values(anchor,'development-overview-v1');
    update public.projects set visibility='public' where id=anchor;
  end loop;
end $$;
rollback;
select 'PASS: public search, demo filter, cursor and game link; fixtures rolled back' as result;

begin;
insert into auth.users(id) values ('a8190000-0000-4000-8000-000000000001');
insert into public.profiles(id,display_name) values ('a8190000-0000-4000-8000-000000000001','Gallery Fixture Studio');
insert into public.projects(id,owner_id,name,genre,is_demo,created_at) values
 ('a8190000-0000-4000-8000-000000000002','a8190000-0000-4000-8000-000000000001','Gallery Zebra','Puzzle',false,'2026-01-01Z'),
 ('a8190000-0000-4000-8000-000000000003','a8190000-0000-4000-8000-000000000001','Gallery Alpha','Puzzle',true,'2026-01-02Z'),
 ('a8190000-0000-4000-8000-000000000004','a8190000-0000-4000-8000-000000000001','Gallery Private','Hidden genre',false,'2026-01-03Z');
insert into public.projects(id,owner_id,name,genre,created_at)
select ('a8190000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
 'a8190000-0000-4000-8000-000000000001','Gallery Middle ' || n,'Puzzle','2026-01-01Z'
from generate_series(10,33) n;
update public.projects set cover_path=id::text || '/a8190000-0000-4000-8000-000000000005.webp'
where id='a8190000-0000-4000-8000-000000000002';
insert into private.development_overview_consents(project_id,version)
select id,'development-overview-v1' from public.projects
where owner_id='a8190000-0000-4000-8000-000000000001' and name<>'Gallery Private';
update public.projects set visibility='public'
where owner_id='a8190000-0000-4000-8000-000000000001' and name<>'Gallery Private';
with connection as (
  insert into public.project_connections(project_id,tool)
  values ('a8190000-0000-4000-8000-000000000002','unity') returning id,project_id
)
insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at)
select project_id,id,gen_random_uuid(),'script.changed','system_auto',now() from connection;
insert into public.demo_events(project_id,id,kind,occurred_at)
values ('a8190000-0000-4000-8000-000000000003',gen_random_uuid(),'script.changed',now()-interval '1 day');
insert into public.project_follows(project_id,actor_id)
values ('a8190000-0000-4000-8000-000000000002','a8190000-0000-4000-8000-000000000001');

set local role anon;
do $$
declare
  result jsonb := public.explore_public_gallery('Gallery Fixture Studio','puzzle','','all','activity',null);
  next_page jsonb := public.explore_public_gallery('Gallery Fixture Studio','puzzle','','all','activity',
    (result->'projects'->23->>'id')::uuid);
  entry jsonb := result->'projects'->0;
begin
  if (result->>'total')::int is distinct from 26 or jsonb_array_length(result->'projects') is distinct from 25
    or (next_page->>'total')::int is distinct from 26 or jsonb_array_length(next_page->'projects') is distinct from 2
    or result->'projects'->24 is distinct from next_page->'projects'->0
    or entry->>'name' is distinct from 'Gallery Zebra' or (entry->>'followers')::int is distinct from 1
    or entry->>'developer_name' is distinct from 'Gallery Fixture Studio' or entry->>'cover_path' is null
    or entry->>'last_activity_date' is distinct from (now() at time zone 'Asia/Seoul')::date::text
    or entry ?| array['owner_id','occurred_at','activity_key','actor_id']
    or (public.explore_public_gallery('Gallery Private','','','all','new',null)->>'total')::int is distinct from 0
    or (public.explore_public_gallery('Gallery Fixture Studio','','','real','new',null)->>'total')::int is distinct from 25
    or (public.explore_public_gallery('Gallery Fixture Studio','','unity','all','new',null)->>'total')::int is distinct from 1
    or public.explore_public_gallery('Gallery Fixture Studio','','','all','new',null)->'projects'->0->>'name' is distinct from 'Gallery Alpha'
    or public.explore_public_gallery('Gallery Fixture Studio','','','all','name',null)->'projects'->0->>'name' is distinct from 'Gallery Alpha'
    or public.explore_public_gallery('Gallery Fixture Studio','','','demo','activity',null)->'projects'->0->>'last_activity_date'
      is distinct from ((now()-interval '1 day') at time zone 'Asia/Seoul')::date::text
    or has_table_privilege('public.project_follows','select') or has_table_privilege('public.development_events','select')
    or has_function_privilege('service_role','public.explore_public_gallery(text,text,text,text,text,uuid)','execute')
  then raise exception 'invalid gallery results or public boundaries'; end if;
  if jsonb_typeof(result->'genres') is distinct from 'array'
    or (result->'genres' ? 'Puzzle') is distinct from true
    or (result->'genres' ? 'Hidden genre') is distinct from false
  then raise exception 'invalid gallery genres'; end if;
end $$;

reset role;
update private.development_overview_consents set withdrawn_at=now()
where project_id='a8190000-0000-4000-8000-000000000002';
set local role anon;
do $$
declare entry jsonb := public.explore_public_gallery('Gallery Zebra','','','all','activity',null)->'projects'->0;
begin
  if entry->>'name' is distinct from 'Gallery Zebra' or entry->>'last_activity_date' is not null
    or entry->'tools' is distinct from '[]'::jsonb
  then raise exception 'legacy metadata or activity consent boundary changed'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8190000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a8190000-0000-4000-8000-000000000002','private',null);
do $$ begin
  if (public.explore_public_gallery('Gallery Zebra','','','all','activity',null)->>'total')::int is distinct from 0
  then raise exception 'private project exposed to owner in public gallery'; end if;
end $$;
rollback;
select 'PASS: gallery search, sort, cursor, count, demo, consent, cover and aggregate boundaries; fixtures rolled back' as result;
