begin;
set local statement_timeout = '30s';

insert into auth.users(id) values ('a7700000-0000-4000-8000-000000000001');
insert into public.projects(id, owner_id, name)
values ('a7700000-0000-4000-8000-000000000002','a7700000-0000-4000-8000-000000000001','Script fixture');
insert into public.project_connections(id, project_id, tool)
values ('a7700000-0000-4000-8000-000000000003','a7700000-0000-4000-8000-000000000002','unity');
insert into private.connection_secrets(connection_id, token_hash, expires_at)
values ('a7700000-0000-4000-8000-000000000003',repeat('7',64),now() + interval '1 day');

set local role service_role;
do $$
declare
  asset uuid := gen_random_uuid();
  change_id uuid := gen_random_uuid();
  observation_id uuid := gen_random_uuid();
  legacy_id uuid := gen_random_uuid();
  legacy jsonb := jsonb_build_object('event_id', legacy_id, 'kind', 'script.changed', 'occurred_at', now());
  observation jsonb := legacy || jsonb_build_object('event_id', observation_id, 'kind', 'script.content_revisited');
  pair jsonb := jsonb_build_array(
    legacy || jsonb_build_object('event_id', change_id, 'asset_ref', asset),
    observation || jsonb_build_object('asset_ref', asset)
  );
begin
  begin
    perform public.ingest_unity_batch(repeat('7',64), jsonb_build_array(legacy, observation));
    raise exception 'FAIL: observation without asset accepted';
  exception when sqlstate 'PT400' then null; end;
  if exists (select from public.development_events where event_id = legacy_id) then
    raise exception 'FAIL: invalid batch partially stored';
  end if;
  if public.ingest_unity_batch(repeat('7',64), jsonb_build_array(legacy))
    is distinct from jsonb_build_object('accepted', array[legacy_id], 'duplicates', '[]'::jsonb)
    or public.ingest_unity_batch(repeat('7',64), pair)
    is distinct from jsonb_build_object('accepted', array[change_id, observation_id], 'duplicates', '[]'::jsonb)
    or public.ingest_unity_batch(repeat('7',64), pair)
    is distinct from jsonb_build_object('accepted', '[]'::jsonb, 'duplicates', array[change_id, observation_id])
  then raise exception 'FAIL: legacy or pair replay'; end if;
  if (select count(*) from public.development_events where event_id in (change_id, observation_id)
    and asset_ref = asset and source = 'system_auto') <> 2 then raise exception 'FAIL: pair identity'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','a7700000-0000-4000-8000-000000000001',true);
do $$
declare p constant uuid := 'a7700000-0000-4000-8000-000000000002';
begin
  if (select sum(total) from public.development_activity(p,'Asia/Seoul')) is distinct from 2::numeric
    or (select sum(total) from public.development_activity(p,'Asia/Seoul','script.changed')) is distinct from 2::numeric
    or (select sum(total) from public.development_activity(p,'Asia/Seoul','script.content_revisited')) is distinct from 1::numeric
  then raise exception 'FAIL: observation counted as a normal change'; end if;
end $$;
rollback;
select 'PASS: script state identity, pair retry and activity counts; fixtures rolled back' as result;
