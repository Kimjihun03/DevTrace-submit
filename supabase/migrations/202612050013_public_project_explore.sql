begin;
alter table public.projects add column game_url text check (
 game_url is null or char_length(game_url)<=2000 and game_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:]]*)?$'
);
grant update(game_url) on public.projects to authenticated;

create function public.explore_public_projects(p_query text,p_genre text,p_tool text,p_mode text,p_cursor uuid)
returns table (id uuid,name text,description text,genre text,status text,is_demo boolean,tools text[])
language sql stable security definer set search_path = '' as $$
  with selected as (
    select p.id,p.name,p.description,p.genre,p.status,p.is_demo,
      array(select distinct pc.tool from public.project_connections pc
        where pc.project_id=p.id and exists(select from private.development_overview_consents c
          where c.project_id=p.id and c.version='development-overview-v1' and c.withdrawn_at is null)
        order by pc.tool) as tools
    from public.projects p
    where p.visibility='public'
      and (p_cursor is null or p.id<p_cursor)
      and (p_mode='all' or (p_mode='demo' and p.is_demo) or (p_mode='real' and not p.is_demo))
      and (p_genre='' or lower(p.genre)=lower(left(p_genre,80)))
      and (p_query='' or strpos(lower(p.name),lower(left(p_query,100)))>0
        or strpos(lower(p.description),lower(left(p_query,100)))>0)
  )
  select * from selected s where p_tool='' or p_tool=any(s.tools) order by s.id desc limit 25;
$$;
revoke all on function public.explore_public_projects(text,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.explore_public_projects(text,text,text,text,uuid) to anon,authenticated;
commit;
