begin;
insert into auth.users(id) values
 ('a8140000-0000-4000-8000-000000000001'), ('a8140000-0000-4000-8000-000000000002'), ('a8140000-0000-4000-8000-000000000003');
insert into public.projects(id,owner_id,name) values ('a8140000-0000-4000-8000-000000000010','a8140000-0000-4000-8000-000000000001','Community fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a8140000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a8140000-0000-4000-8000-000000000010','public','development-overview-v1');
reset role;
insert into public.devlogs(id,project_id,title,body,visibility,published_at) values
 ('a8140000-0000-4000-8000-000000000011','a8140000-0000-4000-8000-000000000010','Public log','Fixture','public',now()),
 ('a8140000-0000-4000-8000-000000000012','a8140000-0000-4000-8000-000000000010','Scheduled log','Fixture','public',now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','a8140000-0000-4000-8000-000000000002',true);
select public.change_community('a8140000-0000-4000-8000-000000000010','follow');
select public.change_community('a8140000-0000-4000-8000-000000000010','follow');
select public.change_community('a8140000-0000-4000-8000-000000000010','comment','a8140000-0000-4000-8000-000000000011',null,'Comment v1');
select public.change_community('a8140000-0000-4000-8000-000000000010','feedback',null,null,'Private feedback');
do $$
declare
 p uuid := 'a8140000-0000-4000-8000-000000000010';
 d uuid := 'a8140000-0000-4000-8000-000000000011';
 m uuid := (public.read_community(p,d)#>>'{messages,0,id}')::uuid;
begin
 if public.read_community(p,'a8140000-0000-4000-8000-000000000012') is not null then raise exception 'Scheduled discussion visible'; end if;
 begin
   perform public.change_community(p,'comment','a8140000-0000-4000-8000-000000000012',null,'Fixture');
   raise exception 'Scheduled discussion open';
 exception when no_data_found then null; end;
 if (select count(*) from public.project_follows where project_id=p)<>1 then raise exception 'Follow duplication'; end if;
 perform public.change_community(p,'edit',d,m,'Comment v2');
 perform public.change_community(p,'unfollow');
 if exists(select from public.project_follows where project_id=p) then raise exception 'Unfollow failed'; end if;
 for i in 1..4 loop perform public.change_community(p,'follow'); end loop;
 begin
   perform public.change_community(p,'follow');
   raise exception 'Missing rate limit';
 exception when sqlstate 'PT429' then null; end;
 perform set_config('request.jwt.claim.sub','a8140000-0000-4000-8000-000000000003',true);
 if (public.read_community(p)->'messages') is distinct from '[]'::jsonb or exists(select from public.project_follows where project_id=p) then
   raise exception 'Private community data exposed';
 end if;
 begin
   perform public.change_community(p,'remove',d,m);
   raise exception 'Unauthorized removal';
 exception when no_data_found then null; end;
 perform set_config('request.jwt.claim.sub','a8140000-0000-4000-8000-000000000001',true);
 if public.read_community(p)#>>'{messages,0,body}' is distinct from 'Private feedback' then raise exception 'Owner feedback unavailable'; end if;
 begin
   perform public.change_community(p,'edit',d,m,'Owner overwrote author');
   raise exception 'Unauthorized edit';
 exception when no_data_found then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
declare
 p uuid := 'a8140000-0000-4000-8000-000000000010';
 d uuid := 'a8140000-0000-4000-8000-000000000011';
begin
 if public.read_community(p,d)#>>'{messages,0,body}' is distinct from 'Comment v2'
 or public.read_community(p,d)#>'{messages,0}' ? 'actor_id'
 or public.read_community(p)->'messages' is distinct from '[]'::jsonb then raise exception 'Invalid visitor response'; end if;
 begin
   perform public.change_community(p,'follow');
   raise exception 'Anonymous write';
 exception when insufficient_privilege then null; end;
 begin
   perform 1 from public.community_messages;
   raise exception 'Anonymous raw read';
 exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8140000-0000-4000-8000-000000000001',true);
select public.change_community('a8140000-0000-4000-8000-000000000010','remove','a8140000-0000-4000-8000-000000000011',
 (public.read_community('a8140000-0000-4000-8000-000000000010','a8140000-0000-4000-8000-000000000011')#>>'{messages,0,id}')::uuid);
do $$ begin
 if public.read_community('a8140000-0000-4000-8000-000000000010','a8140000-0000-4000-8000-000000000011')->'messages' is distinct from '[]'::jsonb then
  raise exception 'Removal did not hide comment';
 end if;
end $$;
select public.set_project_publication('a8140000-0000-4000-8000-000000000010','private',null);
do $$ begin
 if public.read_community('a8140000-0000-4000-8000-000000000010') is not null then raise exception 'Private project leaked'; end if;
end $$;
rollback;
select 'PASS: community permissions, authorship, privacy and rate limit; fixtures rolled back' as result;
