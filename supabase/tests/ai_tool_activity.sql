begin;
insert into auth.users(id) values ('a8120000-0000-4000-8000-000000000001');
insert into public.projects(id,owner_id,name) values
 ('a8120000-0000-4000-8000-000000000002','a8120000-0000-4000-8000-000000000001','AI activity fixture');
set local role service_role;
do $$
declare
 a uuid := 'a8120000-0000-4000-8000-000000000001';
 p uuid := 'a8120000-0000-4000-8000-000000000002';
 c uuid := 'a8120000-0000-4000-8000-000000000003';
 e uuid := 'a8120000-0000-4000-8000-000000000004';
begin
 perform public.manage_ai_connection(a,p,c,'codex',repeat('1',64));
 if not public.ingest_ai_tool_event(repeat('1',64),e) then raise exception 'AI event not stored'; end if;
 if public.ingest_ai_tool_event(repeat('1',64),e) then raise exception 'duplicate event'; end if;
 if exists(select from public.development_events where project_id=p) then raise exception 'Unity contamination'; end if;
 perform public.manage_ai_connection(a,p,'a8120000-0000-4000-8000-000000000005','claude_code',repeat('2',64));
 perform public.ingest_ai_tool_event(repeat('2',64),e);
 perform public.manage_ai_connection(a,p,c,null,null);
 begin
  perform public.ingest_ai_tool_event(repeat('1',64),gen_random_uuid());
  raise exception 'revoked token accepted';
 exception when sqlstate 'PT401' then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8120000-0000-4000-8000-000000000001',true);
select public.set_project_publication('a8120000-0000-4000-8000-000000000002','public','development-overview-v1');
set local role anon;
do $$
declare v jsonb := public.public_development_overview('a8120000-0000-4000-8000-000000000002');
begin
 if v->'ai_activity' is distinct from '[{"tool":"claude_code","observed_count":1},{"tool":"codex","observed_count":1}]'::jsonb
  or v->'tools' is distinct from '[{"tool":"claude_code","status":"recently_seen"},{"tool":"codex","status":"revoked"}]'::jsonb
  or v->'activity_days' is distinct from '0'::jsonb or v::text like '%a8120000-%'
 then raise exception 'unsafe or incorrect AI overview'; end if;
end $$;
rollback;
select 'PASS: AI collection scope, deduplication, revocation and aggregates; fixtures rolled back' as result;
