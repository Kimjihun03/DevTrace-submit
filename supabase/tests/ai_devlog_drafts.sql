begin;
insert into auth.users(id) values ('a8110000-0000-4000-8000-000000000001'),('a8110000-0000-4000-8000-000000000002');
insert into public.projects(id,owner_id,name) values
 ('a8110000-0000-4000-8000-000000000003','a8110000-0000-4000-8000-000000000001','AI fixture');
insert into public.devlogs(id,project_id,title,body,author_kind) values
 ('a8110000-0000-4000-8000-000000000004','a8110000-0000-4000-8000-000000000003','AI','Counts','ai_summary');
set local role service_role;
do $$
declare actor uuid := 'a8110000-0000-4000-8000-000000000001';
begin
 for n in 1..3 loop perform public.reserve_ai_devlog_request(actor); end loop;
 begin
  perform public.reserve_ai_devlog_request(actor);
  raise exception 'quota exceeded';
 exception when sqlstate 'PT429' then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8110000-0000-4000-8000-000000000002',true);
do $$
begin
 begin
  perform public.review_ai_devlog('a8110000-0000-4000-8000-000000000004','Reviewer','Review',false);
  raise exception 'non-owner edited draft';
 exception when sqlstate 'PT404' then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if exists(select from public.devlogs where id='a8110000-0000-4000-8000-000000000004') then raise exception 'unreviewed draft leaked'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8110000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a8110000-0000-4000-8000-000000000003','public','development-overview-v1');
select public.review_ai_devlog('a8110000-0000-4000-8000-000000000004','Reviewed','Reviewed text',true);
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 if not exists(select from public.devlogs where id='a8110000-0000-4000-8000-000000000004' and body='Reviewed text')
 then raise exception 'reviewed text missing'; end if;
end $$;
rollback;
select 'PASS: AI drafting quota and review boundary; fixtures rolled back' as result;
