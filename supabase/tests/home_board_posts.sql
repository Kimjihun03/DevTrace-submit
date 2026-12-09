begin;
insert into auth.users(id) values ('a8210000-0000-4000-8000-000000000001');
insert into public.projects(id,owner_id,name,is_demo) values
 ('a8210000-0000-4000-8000-000000000002','a8210000-0000-4000-8000-000000000001','Home public',false),
 ('a8210000-0000-4000-8000-000000000003','a8210000-0000-4000-8000-000000000001','Home private',false),
 ('a8210000-0000-4000-8000-000000000004','a8210000-0000-4000-8000-000000000001','Home demo',true),
 ('a8210000-0000-4000-8000-000000000005','a8210000-0000-4000-8000-000000000001','Home withdrawn',false);
insert into private.development_overview_consents(project_id,version)
select id,'development-overview-v1' from public.projects
where owner_id='a8210000-0000-4000-8000-000000000001' and name<>'Home private';
update public.projects set visibility='public'
where owner_id='a8210000-0000-4000-8000-000000000001' and name<>'Home private';
update private.development_overview_consents set withdrawn_at=now()
where project_id='a8210000-0000-4000-8000-000000000005';

insert into public.project_board_posts(id,project_id,kind,title,body,created_at) values
 ('a8210000-0000-4000-8000-000000000006','a8210000-0000-4000-8000-000000000002','technical','Home technical','test',now()+interval '1 minute'),
 ('a8210000-0000-4000-8000-000000000007','a8210000-0000-4000-8000-000000000004','ideas','Home idea','test',now()+interval '2 minutes'),
 ('a8210000-0000-4000-8000-000000000008','a8210000-0000-4000-8000-000000000002','feedback','Home feedback','test',now()+interval '3 minutes'),
 ('a8210000-0000-4000-8000-000000000009','a8210000-0000-4000-8000-000000000002','announcement','Not home announcement','test',now()+interval '4 minutes'),
 ('a8210000-0000-4000-8000-000000000010','a8210000-0000-4000-8000-000000000003','technical','Not home private','test',now()+interval '5 minutes'),
 ('a8210000-0000-4000-8000-000000000011','a8210000-0000-4000-8000-000000000005','technical','Not home withdrawn','test',now()+interval '6 minutes');
insert into public.project_board_comments(post_id,actor_id,body)
select 'a8210000-0000-4000-8000-000000000008','a8210000-0000-4000-8000-000000000001','test'
from generate_series(1,12);

create function pg_temp.matches_home_feed(feed jsonb)
returns boolean language plpgsql as $$
begin
  if jsonb_typeof(feed) is distinct from 'array' then return false; end if;
  if jsonb_array_length(feed) is distinct from 3 then return false; end if;
  return feed is not distinct from '[
    {"id":"a8210000-0000-4000-8000-000000000008","project_id":"a8210000-0000-4000-8000-000000000002","project_name":"Home public","is_demo":false,"kind":"feedback","title":"Home feedback","comment_count":12},
    {"id":"a8210000-0000-4000-8000-000000000007","project_id":"a8210000-0000-4000-8000-000000000004","project_name":"Home demo","is_demo":true,"kind":"ideas","title":"Home idea","comment_count":0},
    {"id":"a8210000-0000-4000-8000-000000000006","project_id":"a8210000-0000-4000-8000-000000000002","project_name":"Home public","is_demo":false,"kind":"technical","title":"Home technical","comment_count":0}
  ]'::jsonb;
end $$;

set local role anon;
do $$
declare feed jsonb; actual_count integer;
begin
  select count(*), jsonb_agg(to_jsonb(f) - 'ordinality' order by f.ordinality)
    into actual_count, feed from public.home_board_posts() with ordinality as f;
  if actual_count is distinct from 3 or not pg_temp.matches_home_feed(feed)
    or has_table_privilege('public.project_board_posts','select')
    or has_function_privilege('service_role','public.home_board_posts()','execute')
  then raise exception 'home feed leaks protected data or returned incorrect order or counts'; end if;
  if pg_temp.matches_home_feed(null) or pg_temp.matches_home_feed('null')
    or pg_temp.matches_home_feed('{}') or pg_temp.matches_home_feed('[]')
    or pg_temp.matches_home_feed(feed - 2) or pg_temp.matches_home_feed(feed #- '{0,kind}')
    or pg_temp.matches_home_feed(jsonb_set(feed,'{0,comment_count}','null'))
    or pg_temp.matches_home_feed(jsonb_set(feed,'{0,comment_count}','11'))
    or pg_temp.matches_home_feed(jsonb_set(feed,'{0,title}','"Not home private"'))
    or pg_temp.matches_home_feed(jsonb_set(feed,'{0,owner_id}','"forbidden"'))
  then raise exception 'invalid home feed passed the assertion'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8210000-0000-4000-8000-000000000001',true);
do $$ begin
  if exists(select from public.home_board_posts() where title like 'Not home%')
  then raise exception 'home feed uses owner privileges'; end if;
end $$;
rollback;
select 'PASS: global public board feed, consent, demo and full comment counts; fixtures rolled back' as result;
