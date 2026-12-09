-- Apply only to an approved Supabase project after 202612050003.
begin;

create table private.ingestion_limits (
  connection_id uuid primary key references public.project_connections(id),
  minute_start timestamptz not null,
  requests integer not null check (requests between 1 and 60),
  events integer not null check (events between 1 and 1000)
);
alter table private.ingestion_limits enable row level security;
revoke all on private.ingestion_limits from public, anon, authenticated, service_role;
grant select, insert, update on private.ingestion_limits to service_role;

create function public.ingest_unity_batch(p_token_hash text, p_events jsonb) returns jsonb
language plpgsql volatile security invoker
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  linked public.project_connections;
  checked_at timestamptz;
  batch_size integer;
  item record;
  previous public.development_events;
  accepted uuid[] := '{}';
  duplicates uuid[] := '{}';
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise sqlstate 'PT401' using message = 'Invalid Unity credential';
  end if;
  -- Revocation and rotation lock this same row before changing revoked_at.
  select pc.* into linked from public.project_connections pc
  join private.connection_secrets s on s.connection_id = pc.id
  where s.token_hash = p_token_hash and pc.tool = 'unity'
  for update of pc;
  checked_at := clock_timestamp();
  if linked.id is null or linked.revoked_at is not null or not exists (
    select 1 from private.connection_secrets s where s.connection_id = linked.id
    and s.token_hash = p_token_hash and s.expires_at > checked_at
  ) then raise sqlstate 'PT401' using message = 'Invalid Unity credential'; end if;

  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise sqlstate 'PT400' using message = 'Invalid event batch';
  end if;
  batch_size := jsonb_array_length(p_events);
  if batch_size not between 1 and 50 then raise sqlstate 'PT400' using message = 'Invalid batch size'; end if;
  if exists (select 1 from jsonb_array_elements(p_events) as e(value)
    where case when jsonb_typeof(e.value) = 'object' then
      (e.value - array['event_id', 'kind', 'occurred_at', 'asset_ref']) <> '{}'::jsonb
    else true end) then raise sqlstate 'PT400' using message = 'Unexpected event fields'; end if;

  insert into private.ingestion_limits as limits(connection_id, minute_start, requests, events)
  values (linked.id, date_trunc('minute', checked_at), 1, batch_size)
  on conflict (connection_id) do update set
    minute_start = excluded.minute_start,
    requests = case when limits.minute_start = excluded.minute_start then limits.requests + 1 else 1 end,
    events = case when limits.minute_start = excluded.minute_start then limits.events + batch_size else batch_size end
  where limits.minute_start <> excluded.minute_start or (limits.requests < 60 and limits.events + batch_size <= 1000);
  if not found then raise sqlstate 'PT429' using message = 'Unity batch limit reached'; end if;

  begin
    for item in select * from jsonb_to_recordset(p_events)
      as parsed(event_id uuid, kind text, occurred_at timestamptz, asset_ref uuid)
    loop
      if item.occurred_at is null or item.occurred_at < checked_at - interval '7 days'
        or item.occurred_at > checked_at + interval '5 minutes' then
        raise sqlstate 'PT400' using message = 'Invalid occurred_at';
      end if;
      insert into public.development_events(project_id, connection_id, event_id, kind, source, occurred_at, asset_ref)
      values (linked.project_id, linked.id, item.event_id, item.kind, 'system_auto', item.occurred_at, item.asset_ref)
      on conflict (connection_id, event_id) do nothing;
      if found then
        accepted := array_append(accepted, item.event_id);
      else
        select e.* into previous from public.development_events e where e.connection_id = linked.id and e.event_id = item.event_id;
        if (previous.kind, previous.occurred_at, previous.asset_ref) is distinct from (item.kind, item.occurred_at, item.asset_ref) then
          raise sqlstate 'PT409' using message = 'Event ID conflict';
        end if;
        if not (item.event_id = any(accepted) or item.event_id = any(duplicates)) then
          duplicates := array_append(duplicates, item.event_id);
        end if;
      end if;
    end loop;
  exception
    when sqlstate 'PT409' then
      -- The subtransaction rolls back the batch while retaining its rate-limit charge.
      return jsonb_build_object('conflict', true);
    when data_exception or check_violation or not_null_violation then
      raise sqlstate 'PT400' using message = 'Invalid event batch';
  end;
  return jsonb_build_object('accepted', accepted, 'duplicates', duplicates);
end;
$$;

revoke all on function public.ingest_unity_batch(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.ingest_unity_batch(text,jsonb) to service_role;

commit;
