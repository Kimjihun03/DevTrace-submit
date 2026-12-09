begin;

create function public.my_project_summaries(p_ids uuid[])
returns table(id uuid, last_activity_at timestamptz, devlogs bigint, followers bigint, tools jsonb)
language sql stable security definer set search_path = '' as $$
  with owned as (
    select p.id, p.is_demo from public.projects p
    where p.id=any(p_ids) and cardinality(p_ids)<=50 and p.owner_id=(select auth.uid())
  )
  select p.id,
    case when p.is_demo then (
      select e.occurred_at from public.demo_events e where e.project_id=p.id and e.source='simulation'
      order by e.occurred_at desc limit 1
    ) else greatest((
      select e.occurred_at from public.development_events e where e.project_id=p.id
        and e.source='system_auto' and e.kind in ('script.changed','play.entered','play.exited')
      order by e.occurred_at desc limit 1
    ), (
      select e.received_at from private.ai_tool_events e where e.project_id=p.id
      order by e.received_at desc limit 1
    )) end,
    (select count(*) from public.devlogs d where d.project_id=p.id),
    (select count(*) from public.project_follows f where f.project_id=p.id),
    coalesce((
      select jsonb_agg(jsonb_build_object('tool', t.tool, 'connection', t.connection, 'recent', t.recent))
      from (
        select c.tool,
          case
            when bool_or(c.revoked_at is null and s.expires_at>statement_timestamp()) then 'active'
            when bool_or(c.revoked_at is null and s.expires_at<=statement_timestamp()) then 'expired'
            when bool_and(c.revoked_at is not null) then 'revoked'
            else 'unknown'
          end as connection,
          bool_or(case when c.tool='unity' then exists (
            select from public.development_events e where e.project_id=p.id and e.connection_id=c.id
              and e.source='system_auto' and e.received_at>=statement_timestamp()-interval '7 days'
          ) else exists (
            select from private.ai_tool_events e where e.project_id=p.id and e.connection_id=c.id
              and e.received_at>=statement_timestamp()-interval '7 days'
          ) end) as recent
        from public.project_connections c left join private.connection_secrets s on s.connection_id=c.id
        where c.project_id=p.id and not p.is_demo group by c.tool
      ) t
    ), '[]'::jsonb)
  from owned p;
$$;

revoke all on function public.my_project_summaries(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.my_project_summaries(uuid[]) to authenticated;
commit;
