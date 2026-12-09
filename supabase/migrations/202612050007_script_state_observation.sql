begin;

alter table public.development_events
  drop constraint development_events_kind_check,
  add constraint development_events_kind_check check (
    kind in ('script.changed','play.entered','play.exited','recording.started','recording.stopped','script.content_revisited')
  ),
  add constraint development_events_revisited_asset_check check (
    kind <> 'script.content_revisited' or asset_ref is not null
  );

-- Keep diagnostic observations out of the general activity count.
create or replace function public.development_activity(p_project_id uuid, p_timezone text, p_kind text default null)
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
    and (e.kind = p_kind or (p_kind is null and e.kind <> 'script.content_revisited'))
    and e.occurred_at >= ((t.day - 6)::timestamp at time zone p_timezone)
    and e.occurred_at < ((t.day + 1)::timestamp at time zone p_timezone)
  group by 1
  order by 1 desc;
$$;

commit;
