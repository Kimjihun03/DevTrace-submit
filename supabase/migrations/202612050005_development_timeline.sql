begin;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'development_events'
  ) then
    alter publication supabase_realtime add table public.development_events;
  end if;
end $$;

create function public.development_activity(p_project_id uuid, p_timezone text, p_kind text default null)
returns table(day date, total bigint)
language sql stable security invoker
set search_path = ''
as $$
  with today as (
    select (statement_timestamp() at time zone p_timezone)::date as day
  )
  select (e.occurred_at at time zone p_timezone)::date, count(*)
  from public.development_events e cross join today t
  where e.project_id = p_project_id and e.source = 'system_auto'
    and (p_kind is null or e.kind = p_kind)
    and e.occurred_at >= ((t.day - 6)::timestamp at time zone p_timezone)
    and e.occurred_at < ((t.day + 1)::timestamp at time zone p_timezone)
  group by 1
  order by 1 desc;
$$;

revoke all on function public.development_activity(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.development_activity(uuid,text,text) to authenticated;

commit;
