begin;
set local statement_timeout = '30s';
insert into auth.users(id) values ('a7900000-0000-4000-8000-000000000001'),('a7900000-0000-4000-8000-000000000002');
insert into public.projects(id,owner_id,name) values
 ('a7900000-0000-4000-8000-000000000003','a7900000-0000-4000-8000-000000000001','Owner fixture'),
 ('a7900000-0000-4000-8000-000000000004','a7900000-0000-4000-8000-000000000002','Other fixture');
insert into public.project_connections(id,project_id,tool) values
 ('a7900000-0000-4000-8000-000000000005','a7900000-0000-4000-8000-000000000003','unity'),
 ('a7900000-0000-4000-8000-000000000006','a7900000-0000-4000-8000-000000000004','unity');
insert into public.development_events(id,project_id,connection_id,event_id,kind,source,occurred_at,asset_ref) values
 ('a7900000-0000-4000-8000-000000000007','a7900000-0000-4000-8000-000000000003','a7900000-0000-4000-8000-000000000005',gen_random_uuid(),'script.changed','system_auto',now(),gen_random_uuid()),
 ('a7900000-0000-4000-8000-000000000008','a7900000-0000-4000-8000-000000000004','a7900000-0000-4000-8000-000000000006',gen_random_uuid(),'play.entered','system_auto',now(),null);
do $$ begin
 if has_function_privilege('anon','public.create_devlog_draft(uuid,uuid,text,text,uuid[])','EXECUTE')
 or has_function_privilege('anon','public.set_devlog_publication(uuid,boolean)','EXECUTE')
 or has_table_privilege('authenticated','public.devlogs','UPDATE')
 then raise exception 'FAIL: write grant boundary'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a7900000-0000-4000-8000-000000000001',true);
do $$
declare
 p constant uuid := 'a7900000-0000-4000-8000-000000000003';
 draft constant uuid := 'a7900000-0000-4000-8000-000000000009';
 chosen uuid[] := array['a7900000-0000-4000-8000-000000000007'::uuid];
 r public.devlogs;
begin
 begin
  perform public.create_devlog_draft(p,draft,'Draft','Body',array['a7900000-0000-4000-8000-000000000008'::uuid]);
  raise exception 'FAIL: cross-project selection accepted';
 exception when sqlstate 'PT400' then null; end;
 r := public.create_devlog_draft(p,draft,'Draft','Body',chosen);
 if r.visibility <> 'private' or r.author_kind <> 'developer' or r.published_at is not null
   or r.body not like '%스크립트 변경 · 1건' or r.body like '%a7900000-%'
 then raise exception 'FAIL: draft snapshot'; end if;
 perform public.create_devlog_draft(p,draft,'Draft','Body',chosen);
 begin
  perform public.create_devlog_draft(p,draft,'Other','Body',chosen);
  raise exception 'FAIL: conflicting retry accepted';
 exception when sqlstate 'PT409' then null; end;
 begin
  perform public.set_devlog_publication(draft,true);
  raise exception 'FAIL: private project published a devlog';
 exception when sqlstate 'PT422' then null; end;
 perform public.set_project_publication(p,'public','development-overview-v1');
end $$;

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if exists(select from public.devlogs where id='a7900000-0000-4000-8000-000000000009')
 then raise exception 'FAIL: anonymous draft read'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a7900000-0000-4000-8000-000000000002',true);
do $$ begin
 begin
  perform public.set_devlog_publication('a7900000-0000-4000-8000-000000000009',true);
  raise exception 'FAIL: non-owner publication';
 exception when sqlstate 'PT404' then null; end;
end $$;
select set_config('request.jwt.claim.sub','a7900000-0000-4000-8000-000000000001',true);
select public.set_devlog_publication('a7900000-0000-4000-8000-000000000009',true);
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if not exists(select from public.devlogs where id='a7900000-0000-4000-8000-000000000009' and visibility='public')
 then raise exception 'FAIL: published item unavailable'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a7900000-0000-4000-8000-000000000001',true);
select public.set_devlog_publication('a7900000-0000-4000-8000-000000000009',false);
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if exists(select from public.devlogs where id='a7900000-0000-4000-8000-000000000009')
 then raise exception 'FAIL: withdrawn item still visible'; end if;
end $$;
rollback;
select 'PASS: selected draft, owner approval and withdrawal; fixtures rolled back' as result;
