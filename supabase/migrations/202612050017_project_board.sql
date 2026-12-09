begin;

create table public.project_board_posts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('technical','ideas','feedback','announcement')),
  title text not null check (char_length(title) between 1 and 120 and title ~ '[^[:space:]]'),
  body text not null check (char_length(body) between 1 and 5000 and body ~ '[^[:space:]]'),
  closed boolean not null default false check (not closed or kind <> 'announcement'),
  created_at timestamptz not null default statement_timestamp()
);
create index project_board_posts_recent on public.project_board_posts(project_id, created_at desc, id desc);
create index project_board_posts_kind_recent on public.project_board_posts(project_id, kind, created_at desc, id desc);
alter table public.project_board_posts enable row level security;
revoke all on public.project_board_posts from public, anon, authenticated, service_role;

create table public.project_board_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.project_board_posts(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default statement_timestamp()
);
create index project_board_comments_recent on public.project_board_comments(post_id, created_at desc, id desc);
create index project_board_comments_actor on public.project_board_comments(actor_id);
alter table public.project_board_comments enable row level security;
revoke all on public.project_board_comments from public, anon, authenticated, service_role;

create function public.read_project_board(
  p_project uuid, p_post uuid default null, p_kind text default null,
  p_before timestamptz default null, p_before_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  is_owner boolean;
  is_public boolean;
  post jsonb;
  items jsonb;
  next_page jsonb;
begin
  if (p_before is null) <> (p_before_id is null)
     or (p_kind is not null and (p_post is not null or p_kind not in ('technical','ideas','feedback','announcement'))) then
    raise invalid_parameter_value;
  end if;

  select coalesce(p.owner_id=actor,false), p.visibility='public' and exists (
    select from private.development_overview_consents c
    where c.project_id=p.id and c.version='development-overview-v1' and c.withdrawn_at is null
  ) into is_owner, is_public from public.projects p where p.id=p_project;
  if not found or not (is_owner or is_public) then return null; end if;

  if p_post is null then
    select coalesce(jsonb_agg(to_jsonb(recent) order by created_at desc, id desc),'[]'::jsonb) into items
    from (
      select id, kind, title, closed, created_at from public.project_board_posts
      where project_id=p_project and (p_kind is null or kind=p_kind)
        and (p_before is null or (created_at,id)<(p_before,p_before_id))
      order by created_at desc, id desc limit 11
    ) recent;
  else
    select jsonb_build_object('id',id,'kind',kind,'title',title,'body',body,'closed',closed,'created_at',created_at)
      into post from public.project_board_posts where project_id=p_project and id=p_post;
    if not found then return null; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'body',body,'created_at',created_at,
      'canEdit',coalesce(actor_id=actor,false),'canRemove',is_owner or coalesce(actor_id=actor,false)
    ) order by created_at desc, id desc),'[]'::jsonb) into items
    from (
      select id, body, created_at, actor_id from public.project_board_comments where post_id=p_post
        and (p_before is null or (created_at,id)<(p_before,p_before_id))
      order by created_at desc, id desc limit 11
    ) recent;
  end if;
  if jsonb_array_length(items)>10 then
    next_page := jsonb_build_object('created_at',items#>>'{9,created_at}','id',items#>>'{9,id}');
    items := items-10;
  end if;
  return jsonb_build_object('post',post,'items',items,'next',next_page,'isOwner',is_owner,
    'isPublic',is_public,'canComment',actor is not null and (is_public or is_owner));
end;
$$;

create function public.change_project_board(
  p_project uuid, p_action text, p_post uuid default null, p_comment uuid default null,
  p_kind text default null, p_title text default null, p_body text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  owner_id uuid;
  is_public boolean;
  post_action boolean := p_action in ('create_post','edit_post','remove_post','close_post','open_post');
  post_content boolean := p_action in ('create_post','edit_post');
  bucket_time timestamptz := date_trunc('minute', statement_timestamp());
  request_count integer;
  current_kind text;
  changed uuid;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_action is null or not (post_action or p_action in ('create_comment','edit_comment','remove_comment'))
    or (p_post is null) <> (p_action='create_post')
    or (p_comment is not null) <> (p_action in ('edit_comment','remove_comment'))
    or (p_kind is not null) <> post_content or (p_title is not null) <> post_content
    or (p_body is not null) <> (post_content or p_action in ('create_comment','edit_comment'))
    or p_kind not in ('technical','ideas','feedback','announcement')
    or char_length(p_title)>120 or p_title !~ '[^[:space:]]'
    or char_length(p_body)>(case when post_content then 5000 else 1000 end) or p_body !~ '[^[:space:]]'
  then raise invalid_parameter_value; end if;

  select p.owner_id, p.visibility='public' into owner_id, is_public
    from public.projects p where p.id=p_project for share;
  if not found or (owner_id<>actor and (post_action or not is_public or not exists (
    select from private.development_overview_consents c
    where c.project_id=p_project and c.version='development-overview-v1' and c.withdrawn_at is null
  ))) then raise no_data_found; end if;
  if p_post is not null then
    if post_action then
      select kind into current_kind from public.project_board_posts where id=p_post and project_id=p_project for update;
    else
      select kind into current_kind from public.project_board_posts where id=p_post and project_id=p_project for share;
    end if;
    if not found then raise no_data_found; end if;
  end if;
  if current_kind='announcement' and p_action in ('open_post','close_post') then raise invalid_parameter_value; end if;

  insert into private.community_rate(actor_id,bucket,hits) values(actor,bucket_time,1)
  on conflict(actor_id) do update set
    hits=case when community_rate.bucket=excluded.bucket then community_rate.hits+1 else 1 end,
    bucket=excluded.bucket
  returning hits into request_count;
  if request_count>10 then raise sqlstate 'PT429'; end if;

  case p_action
    when 'create_post' then
      insert into public.project_board_posts(project_id,kind,title,body)
      values(p_project,p_kind,btrim(p_title),btrim(p_body)) returning id into changed;
    when 'edit_post' then
      update public.project_board_posts
      set kind=p_kind, title=btrim(p_title), body=btrim(p_body), closed=(closed and kind=p_kind)
      where id=p_post returning id into changed;
    when 'remove_post' then
      delete from public.project_board_posts where id=p_post returning id into changed;
    when 'close_post','open_post' then
      update public.project_board_posts set closed=(p_action='close_post') where id=p_post returning id into changed;
    when 'create_comment' then
      insert into public.project_board_comments(post_id,actor_id,body)
      values(p_post,actor,btrim(p_body)) returning id into changed;
    when 'edit_comment' then
      update public.project_board_comments set body=btrim(p_body)
      where id=p_comment and post_id=p_post and actor_id=actor returning id into changed;
    when 'remove_comment' then
      delete from public.project_board_comments
      where id=p_comment and post_id=p_post and (actor_id=actor or owner_id=actor) returning id into changed;
  end case;
  if changed is null then raise no_data_found; end if;
  return changed;
end;
$$;

revoke all on function public.read_project_board(uuid,uuid,text,timestamptz,uuid) from public, anon, authenticated, service_role;
revoke all on function public.change_project_board(uuid,text,uuid,uuid,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.read_project_board(uuid,uuid,text,timestamptz,uuid) to anon, authenticated;
grant execute on function public.change_project_board(uuid,text,uuid,uuid,text,text,text) to authenticated;
commit;
