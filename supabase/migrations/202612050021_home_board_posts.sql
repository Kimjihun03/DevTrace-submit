begin;

create function public.home_board_posts()
returns table(id uuid, project_id uuid, project_name text, is_demo boolean, kind text, title text, comment_count bigint)
language sql stable security definer set search_path = '' as $$
  select post.id, post.project_id, p.name, p.is_demo, post.kind, post.title,
    (select count(*) from public.project_board_comments c where c.post_id=post.id)
  from public.project_board_posts post join public.projects p on p.id=post.project_id
  where p.visibility='public' and post.kind in ('technical','ideas','feedback')
    and exists (
      select from private.development_overview_consents c where c.project_id=p.id
        and c.version='development-overview-v1' and c.withdrawn_at is null
    )
  order by post.created_at desc, post.id desc limit 3;
$$;

revoke all on function public.home_board_posts() from public, anon, authenticated, service_role;
grant execute on function public.home_board_posts() to anon, authenticated;
commit;
