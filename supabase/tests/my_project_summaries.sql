begin;
insert into auth.users(id) values
 ('a8200000-0000-4000-8000-000000000001'),
 ('a8200000-0000-4000-8000-000000000002');
insert into public.projects(id,owner_id,name,is_demo) values
 ('a8200000-0000-4000-8000-000000000003','a8200000-0000-4000-8000-000000000001','Private project',false),
 ('a8200000-0000-4000-8000-000000000004','a8200000-0000-4000-8000-000000000001','Demo project',true);
insert into public.project_connections(id,project_id,tool,revoked_at) values
 ('a8200000-0000-4000-8000-000000000005','a8200000-0000-4000-8000-000000000003','unity',null),
 ('a8200000-0000-4000-8000-000000000006','a8200000-0000-4000-8000-000000000003','codex',null),
 ('a8200000-0000-4000-8000-000000000007','a8200000-0000-4000-8000-000000000003','claude_code',now());
insert into private.connection_secrets(connection_id,token_hash,expires_at,created_at) values
 ('a8200000-0000-4000-8000-000000000005',repeat('a',64),now()+interval '1 day',now()-interval '2 day'),
 ('a8200000-0000-4000-8000-000000000006',repeat('b',64),now()+interval '1 day',now()-interval '2 day');
insert into public.development_events(project_id,connection_id,event_id,kind,source,occurred_at) values
 ('a8200000-0000-4000-8000-000000000003','a8200000-0000-4000-8000-000000000005',gen_random_uuid(),'script.changed','system_auto',now());
insert into public.demo_events(project_id,id,kind,occurred_at) values
 ('a8200000-0000-4000-8000-000000000004',gen_random_uuid(),'play.entered',now()-interval '1 day');
insert into public.devlogs(project_id,title,body) values ('a8200000-0000-4000-8000-000000000003','Draft','Example');
insert into public.project_follows(project_id,actor_id) values
 ('a8200000-0000-4000-8000-000000000003','a8200000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000001',true);
do $$
declare
  item record;
  demo record;
begin
  select * into strict item from public.my_project_summaries(array['a8200000-0000-4000-8000-000000000003']::uuid[]);
  select * into strict demo from public.my_project_summaries(array['a8200000-0000-4000-8000-000000000004']::uuid[]);
  if item.last_activity_at is distinct from now() or item.devlogs<>1 or item.followers<>1
    or not item.tools @> '[{"tool":"unity","connection":"active","recent":true},{"tool":"codex","connection":"active","recent":false},{"tool":"claude_code","connection":"revoked","recent":false}]'
    or demo.last_activity_at is distinct from now()-interval '1 day' or demo.tools<>'[]'::jsonb
    or has_function_privilege('anon','public.my_project_summaries(uuid[])','execute')
    or has_function_privilege('service_role','public.my_project_summaries(uuid[])','execute')
    or exists(select from public.my_project_summaries(array_fill(item.id,array[51])))
  then raise exception 'invalid owner summary or execution boundary'; end if;
end $$;
reset role;
insert into private.ai_tool_events(project_id,connection_id,event_id,tool,received_at) values
 ('a8200000-0000-4000-8000-000000000003','a8200000-0000-4000-8000-000000000006',gen_random_uuid(),'codex',now()+interval '1 second');
set local role authenticated;
do $$ begin
  if not exists (select from public.my_project_summaries(array['a8200000-0000-4000-8000-000000000003']::uuid[])
    where last_activity_at=now()+interval '1 second' and tools @> '[{"tool":"codex","connection":"active","recent":true}]')
  then raise exception 'AI receipt is missing from the owner summary'; end if;
end $$;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000002',true);
do $$ begin
  if exists (select from public.my_project_summaries(array['a8200000-0000-4000-8000-000000000003']::uuid[]))
  then raise exception 'another owner summary exposed'; end if;
end $$;
rollback;
select 'PASS: owner-only summaries, accurate metrics, demo isolation and token status; fixtures rolled back' as result;
