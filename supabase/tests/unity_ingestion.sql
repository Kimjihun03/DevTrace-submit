-- Run on an approved test DB after 202612050004. All fixtures roll back.
begin;
set local statement_timeout = '30s';

insert into auth.users(id) values ('a7100000-0000-4000-8000-000000000001'), ('a7100000-0000-4000-8000-000000000002');
insert into public.projects(id, owner_id, name) values
  ('a7200000-0000-4000-8000-000000000001', 'a7100000-0000-4000-8000-000000000001', 'Unity ingestion fixture'),
  ('a7200000-0000-4000-8000-000000000002', 'a7100000-0000-4000-8000-000000000002', 'Unrelated project');
insert into public.project_connections(id, project_id, tool) values
  ('a7300000-0000-4000-8000-000000000001', 'a7200000-0000-4000-8000-000000000001', 'unity'),
  ('a7300000-0000-4000-8000-000000000002', 'a7200000-0000-4000-8000-000000000001', 'unity'),
  ('a7300000-0000-4000-8000-000000000003', 'a7200000-0000-4000-8000-000000000001', 'codex');
insert into private.connection_secrets(connection_id, token_hash, created_at, expires_at) values
  ('a7300000-0000-4000-8000-000000000001', repeat('a',64), now() - interval '1 day', now() + interval '1 day'),
  ('a7300000-0000-4000-8000-000000000002', repeat('b',64), now() - interval '2 days', now() - interval '1 day'),
  ('a7300000-0000-4000-8000-000000000003', repeat('c',64), now() - interval '1 day', now() + interval '1 day');

do $$
declare signature text := 'public.ingest_unity_batch(text,jsonb)';
begin
  if has_function_privilege('anon', signature, 'EXECUTE') or has_function_privilege('authenticated', signature, 'EXECUTE')
    or not has_function_privilege('service_role', signature, 'EXECUTE')
    or has_table_privilege('authenticated', 'private.ingestion_limits', 'SELECT') then
    raise exception 'FAIL: ingestion privileges';
  end if;
end $$;

set local role service_role;
do $$
declare
  conn uuid := 'a7300000-0000-4000-8000-000000000001';
  first_id uuid := gen_random_uuid();
  new_id uuid := gen_random_uuid();
  first_event jsonb := jsonb_build_object('event_id', first_id, 'kind', 'script.changed', 'occurred_at', now());
  response jsonb;
  invalid_hash text;
  injected jsonb;
  bucket timestamptz;
begin
  foreach invalid_hash in array array[repeat('b',64), repeat('c',64), repeat('0',64)] loop
    begin
      perform public.ingest_unity_batch(invalid_hash, jsonb_build_array(first_event));
      raise exception 'FAIL: invalid Unity credential accepted';
    exception when sqlstate 'PT401' then null;
    end;
  end loop;
  foreach injected in array array[
    '{"project_id":"a7200000-0000-4000-8000-000000000002"}'::jsonb,
    '{"connection_id":"a7300000-0000-4000-8000-000000000002"}'::jsonb,
    '{"source":"simulation"}'::jsonb,
    '{"received_at":"2026-12-05T00:00:00Z"}'::jsonb,
    '{"code":"synthetic source"}'::jsonb
  ] loop
    begin
      perform public.ingest_unity_batch(repeat('a',64), jsonb_build_array(first_event || injected));
      raise exception 'FAIL: unexpected event field accepted';
    exception when sqlstate 'PT400' then null;
    end;
  end loop;
  response := public.ingest_unity_batch(repeat('a',64), jsonb_build_array(first_event, first_event));
  if response is distinct from jsonb_build_object('accepted', array[first_id], 'duplicates', '[]'::jsonb)
    or not exists (select 1 from public.development_events where event_id = first_id and connection_id = conn
      and project_id = 'a7200000-0000-4000-8000-000000000001' and source = 'system_auto')
    then raise exception 'FAIL: initial insertion or token binding'; end if;
  response := public.ingest_unity_batch(repeat('a',64), jsonb_build_array(first_event));
  if response is distinct from jsonb_build_object('accepted', '[]'::jsonb, 'duplicates', array[first_id])
    then raise exception 'FAIL: retry classification'; end if;
  response := public.ingest_unity_batch(repeat('a',64), jsonb_build_array(
    first_event || jsonb_build_object('event_id', new_id), first_event || '{"kind":"play.entered"}'::jsonb));
  if response is distinct from '{"conflict":true}'::jsonb
    or exists (select 1 from public.development_events where event_id = new_id)
    or not exists (select 1 from public.development_events where event_id = first_id and connection_id = conn and source = 'system_auto' and kind = 'script.changed')
    then raise exception 'FAIL: conflict rollback or source'; end if;

  -- Retry the assertion if the clock crosses a minute between setup and the call.
  loop
    bucket := date_trunc('minute', clock_timestamp());
    update private.ingestion_limits set minute_start = bucket, requests = 1, events = 1000 where connection_id = conn;
    begin
      perform public.ingest_unity_batch(repeat('a',64), jsonb_build_array(first_event));
      if bucket = date_trunc('minute', clock_timestamp()) then raise exception 'FAIL: event rate exceeded'; end if;
    exception when sqlstate 'PT429' then exit;
    end;
  end loop;

  perform public.manage_unity_connections('a7100000-0000-4000-8000-000000000001',
    'a7200000-0000-4000-8000-000000000001', 'revoke', conn, null, null);
  begin
    perform public.ingest_unity_batch(repeat('a',64), jsonb_build_array(first_event));
    raise exception 'FAIL: revoked token accepted';
  exception when sqlstate 'PT401' then null;
  end;
end $$;
reset role;

select 'PASS: Unity batch permissions, deduplication, rollback, and limits; rolling back fixtures' as result;
rollback;
