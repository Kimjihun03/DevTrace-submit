begin;
insert into auth.users(id) values ('a8220000-0000-4000-8000-000000000001'),('a8220000-0000-4000-8000-000000000002');
insert into private.development_overview_consents(project_id,version)
values ('a8220000-0000-4000-8000-000000000003','development-overview-v1');
insert into public.projects(id,owner_id,name,visibility)
values ('a8220000-0000-4000-8000-000000000003','a8220000-0000-4000-8000-000000000001','Long history','public');
insert into public.devlogs(id,project_id,title,body,visibility,created_at,published_at,author_kind)
values ('a8220000-0000-4000-8000-000000000004','a8220000-0000-4000-8000-000000000003','Oldest','Body',
  'public',now()-interval '3 days',now()-interval '3 days','system'),
 ('a8220000-0000-4000-8000-000000000005','a8220000-0000-4000-8000-000000000003','Old draft','Body',
  'private',now()-interval '1 year',null,'developer'),
 ('a8220000-0000-4000-8000-000000000006','a8220000-0000-4000-8000-000000000003','Scheduled','Body',
  'public',now()-interval '2 days',now()+interval '3 days','developer');
insert into public.devlogs(project_id,title,body,visibility)
select 'a8220000-0000-4000-8000-000000000003','Draft '||n,'Body','private' from generate_series(1,50) n;
insert into public.community_messages(project_id,devlog_id,actor_id,body)
values ('a8220000-0000-4000-8000-000000000003','a8220000-0000-4000-8000-000000000004','a8220000-0000-4000-8000-000000000002','Public before withdrawal'),
 ('a8220000-0000-4000-8000-000000000003','a8220000-0000-4000-8000-000000000006','a8220000-0000-4000-8000-000000000002','Scheduled comment');

set local role authenticated;
select set_config('request.jwt.claim.sub','a8220000-0000-4000-8000-000000000001',true);
do $$
declare
  project constant uuid := 'a8220000-0000-4000-8000-000000000003';
  oldest constant uuid := 'a8220000-0000-4000-8000-000000000004';
  draft constant uuid := 'a8220000-0000-4000-8000-000000000005';
  scheduled constant uuid := 'a8220000-0000-4000-8000-000000000006';
begin
  if exists(select from (select * from public.devlogs where project_id=project order by created_at desc,id desc limit 50) recent
    where id=oldest) then raise exception 'fixture did not reproduce old limit'; end if;
  if (select array_agg(id) from public.devlogs where project_id=project and visibility='public'
      and published_at<=statement_timestamp()) is distinct from array[oldest] then
    raise exception 'private drafts hid an older public log';
  end if;
  if (select array_agg(id) from public.devlogs where project_id=project and visibility='public'
      and published_at>statement_timestamp()) is distinct from array[scheduled] then raise exception 'scheduled bucket wrong'; end if;
  if public.read_community(project,scheduled) is not null then raise exception 'scheduled comments visible'; end if;
  if public.read_community(project,oldest)->'messages'->0->>'body' is distinct from 'Public before withdrawal' then
    raise exception 'public comment positive control missing';
  end if;
  begin
    perform public.change_community(project,'comment',scheduled,null,'Too early');
    raise exception 'scheduled comments writable';
  exception when no_data_found then null; end;
  perform public.set_devlog_publication(draft,true);
end $$;
reset role;

insert into public.devlogs(project_id,title,body,visibility,published_at)
select 'a8220000-0000-4000-8000-000000000003','Same time '||n,'Body','public',now()-interval '1 day'
from generate_series(1,49) n;
set local role authenticated;
do $$
declare
  project constant uuid := 'a8220000-0000-4000-8000-000000000003';
  oldest constant uuid := 'a8220000-0000-4000-8000-000000000004';
  draft constant uuid := 'a8220000-0000-4000-8000-000000000005';
  anchor public.devlogs;
  page uuid[];
begin
  select array_agg(id order by published_at desc,id desc) into page from (
    select id,published_at from public.devlogs where project_id=project and visibility='public' and published_at<=statement_timestamp()
    order by published_at desc,id desc limit 50
  ) first_page;
  if cardinality(page) is distinct from 50 or page[1] is distinct from draft or oldest=any(page)
  then raise exception 'first page order or size incorrect'; end if;
  select * into strict anchor from public.devlogs where id=page[50];
  perform public.set_devlog_publication(anchor.id,false);
  if (select array_agg(id order by published_at desc,id desc) from public.devlogs
    where project_id=project and visibility='public' and published_at<=statement_timestamp()
      and (published_at < anchor.published_at or (published_at = anchor.published_at and id < anchor.id)))
    is distinct from array[oldest] then raise exception 'cursor failed after anchor withdrawal'; end if;
  perform public.set_devlog_publication(oldest,false);
end $$;

select set_config('request.jwt.claim.sub','a8220000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists(select from public.devlogs where id in ('a8220000-0000-4000-8000-000000000004','a8220000-0000-4000-8000-000000000006'))
    or public.read_community('a8220000-0000-4000-8000-000000000003','a8220000-0000-4000-8000-000000000004') is not null
  then raise exception 'non-owner can read withdrawn log/comments or scheduled log'; end if;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if exists(select from public.devlogs where id in ('a8220000-0000-4000-8000-000000000004','a8220000-0000-4000-8000-000000000006'))
    or public.read_community('a8220000-0000-4000-8000-000000000003','a8220000-0000-4000-8000-000000000004') is not null
  then raise exception 'anon can read withdrawn log/comments or scheduled log'; end if;
end $$;
rollback;
select 'PASS: devlog buckets, keyset ordering, anchor withdrawal and comment visibility' as result;
