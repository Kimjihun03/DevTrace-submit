begin;

create function public.demo_activity_calendar(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with eligible as (
    select p.id, (statement_timestamp() at time zone 'Asia/Seoul')::date as today
    from public.projects p
    where p.id = p_project_id and p.is_demo
      and (p.owner_id = (select auth.uid()) or (p.visibility = 'public' and exists (
        select from private.development_overview_consents c
        where c.project_id = p.id and c.version = 'development-overview-v1' and c.withdrawn_at is null
      )))
  ), activity as (
    select (e.occurred_at at time zone 'Asia/Seoul')::date as day
    from eligible p join public.demo_events e on e.project_id = p.id
    where e.source = 'simulation'
      and e.occurred_at >= ((p.today - 29)::timestamp at time zone 'Asia/Seoul')
      and e.occurred_at < ((p.today + 1)::timestamp at time zone 'Asia/Seoul')
    group by 1
  )
  select (select jsonb_agg(jsonb_build_object('date', p.today - n, 'active', a.day is not null) order by n desc)
          from generate_series(0, 29) n left join activity a on a.day = p.today - n)
  from eligible p;
$$;

revoke all on function public.demo_activity_calendar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.demo_activity_calendar(uuid) to anon, authenticated;

commit;
