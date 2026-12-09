begin;

create or replace function public.explore_public_gallery(p_query text, p_genre text, p_tool text,
  p_mode text, p_sort text, p_cursor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with eligible as (
    select p.id, p.name, p.description, p.genre, p.status, p.is_demo, p.created_at, p.cover_path,
      profile.display_name as developer_name, exists (
        select from private.development_overview_consents c
        where c.project_id=p.id and c.version='development-overview-v1' and c.withdrawn_at is null
      ) as consented
    from public.projects p
    left join public.profiles profile on profile.id=p.owner_id
    where p.visibility='public'
  ), matched as (
    select p.*, (select e.occurred_at
      from public.development_events e where e.project_id=p.id and p.consented and not p.is_demo
        and e.source='system_auto' and e.kind in ('script.changed','play.entered','play.exited')
        and e.occurred_at < (((current_timestamp at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul')
      order by e.occurred_at desc limit 1) as observed_at,
      (select e.occurred_at from public.demo_events e
        where e.project_id=p.id and p.consented and p.is_demo and e.source='simulation'
        and e.occurred_at < (((current_timestamp at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul')
        order by e.occurred_at desc limit 1) as simulated_at
    from eligible p
    where (p_mode='all' or (p_mode='real' and not p.is_demo) or (p_mode='demo' and p.is_demo))
      and (p_genre='' or lower(btrim(p.genre))=lower(left(p_genre,80)))
      and (p_query='' or strpos(lower(p.name),lower(left(p_query,100)))>0
        or strpos(lower(p.developer_name),lower(left(p_query,100)))>0
        or strpos(lower(p.description),lower(left(p_query,100)))>0)
      and (p_tool='' or (p.consented and exists(
        select from public.project_connections c where c.project_id=p.id and c.tool=p_tool
      )))
  ), keyed as (
    select p.id, p.name, p.description, p.genre, p.status, p.is_demo, p.created_at, p.cover_path, p.developer_name, p.consented,
      (coalesce(p.observed_at,p.simulated_at) at time zone 'Asia/Seoul')::date as last_activity_date,
      case when p_sort='activity' then coalesce(p.observed_at,p.simulated_at,'-infinity'::timestamptz)
        else '-infinity'::timestamptz end as activity_key,
      case when p_sort='name' then lower(p.name) else '' end as name_key
    from matched p
  ), cursor_row as (
    select activity_key, name_key, created_at, id from keyed where id=p_cursor
  ), page as (
    select p.* from keyed p left join cursor_row c on true
    where p_cursor is null or p.name_key>c.name_key or
      (p.name_key=c.name_key and (p.activity_key,p.created_at,p.id)<(c.activity_key,c.created_at,c.id))
    order by p.name_key, p.activity_key desc, p.created_at desc, p.id desc limit 25
  )
  select jsonb_build_object(
    'cursor_missing', p_cursor is not null and not exists (select from cursor_row),
    'total', (select count(*) from keyed),
    'genres', coalesce((select jsonb_agg(g.genre order by g.genre) from (
      select min(btrim(p.genre)) as genre from eligible p where btrim(p.genre)<>''
      group by lower(btrim(p.genre))
    ) g), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(
      jsonb_build_object('id', p.id, 'name', p.name, 'description', left(p.description,320),
        'genre', btrim(p.genre), 'status', p.status, 'is_demo', p.is_demo, 'cover_path', p.cover_path,
        'developer_name', p.developer_name, 'last_activity_date', p.last_activity_date,
        'followers', (select count(*) from public.project_follows f where f.project_id=p.id),
        'tools', array(select distinct c.tool from public.project_connections c where c.project_id=p.id and p.consented order by c.tool))
      order by p.name_key, p.activity_key desc, p.created_at desc, p.id desc) from page p), '[]'::jsonb)
  );
$$;

revoke all on function public.explore_public_gallery(text,text,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.explore_public_gallery(text,text,text,text,text,uuid) to anon,authenticated;
commit;

