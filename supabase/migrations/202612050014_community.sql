begin;

create table public.project_follows (
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  primary key (project_id, actor_id)
);
create index project_follows_actor_idx on public.project_follows(actor_id);
alter table public.project_follows enable row level security;
revoke all on public.project_follows from public, anon, authenticated;
grant select on public.project_follows to authenticated;
create policy project_follows_own on public.project_follows for select to authenticated using (actor_id = (select auth.uid()));

create table public.community_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  devlog_id uuid references public.devlogs(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default statement_timestamp(),
  hidden_at timestamptz
);
create index community_messages_comments_idx on public.community_messages(devlog_id, created_at desc, id desc) where hidden_at is null;
create index community_messages_feedback_idx on public.community_messages(project_id, created_at desc, id desc) where devlog_id is null;
create index community_messages_actor_idx on public.community_messages(actor_id);
create index community_messages_project_fk_idx on public.community_messages(project_id);
create index community_messages_devlog_fk_idx on public.community_messages(devlog_id);
alter table public.community_messages enable row level security;
revoke all on public.community_messages from public, anon, authenticated;

create table private.community_rate (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  bucket timestamptz not null,
  hits integer not null
);
alter table private.community_rate enable row level security;
revoke all on private.community_rate from public, anon, authenticated;

create function public.read_community(p_project uuid, p_devlog uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'signedIn', auth.uid() is not null,
    'following', exists(select from public.project_follows f where f.project_id=p.id and f.actor_id=auth.uid()),
    'messages', coalesce((
      select jsonb_agg(item order by created_at desc, id desc) from (
        select m.created_at, m.id, jsonb_build_object(
          'id', m.id, 'body', m.body, 'created_at', m.created_at,
          'canEdit', coalesce(m.actor_id=auth.uid() and p_devlog is not null, false),
          'canRemove', coalesce((m.actor_id=auth.uid() or p.owner_id=auth.uid()) and p_devlog is not null, false)
        ) item
        from public.community_messages m
        where m.project_id=p.id and m.hidden_at is null
          and (m.devlog_id=p_devlog or (p_devlog is null and m.devlog_id is null and (m.actor_id=auth.uid() or p.owner_id=auth.uid())))
        order by m.created_at desc, m.id desc limit 30
      ) recent
    ), '[]'::jsonb)
  )
  from public.projects p
  where p.id=p_project and p.visibility='public'
    and (p_devlog is null or exists (
      select from public.devlogs d where d.id=p_devlog and d.project_id=p.id and d.visibility='public' and d.published_at is not null
    ));
$$;

create function public.change_community(p_project uuid, p_action text, p_devlog uuid default null, p_message uuid default null, p_body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  owner_id uuid;
  bucket_time timestamptz := date_trunc('minute', statement_timestamp());
  request_count integer;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_action is null or p_action not in ('follow','unfollow','comment','edit','remove','feedback')
    or (p_devlog is null) <> (p_action in ('follow','unfollow','feedback'))
    or (p_message is null) <> (p_action not in ('edit','remove'))
    or (p_body is null) <> (p_action not in ('comment','feedback','edit'))
    or char_length(p_body)>1000 or char_length(btrim(p_body))=0
  then raise invalid_parameter_value; end if;

  select p.owner_id into owner_id from public.projects p where p.id=p_project and p.visibility='public' for share;
  if not found then raise no_data_found; end if;
  if p_devlog is not null then
    perform 1 from public.devlogs d where d.id=p_devlog and d.project_id=p_project and d.visibility='public' and d.published_at is not null for share;
    if not found then raise no_data_found; end if;
  end if;

  insert into private.community_rate(actor_id,bucket,hits) values(actor,bucket_time,1)
  on conflict(actor_id) do update set
    hits=case when community_rate.bucket=excluded.bucket then community_rate.hits+1 else 1 end,
    bucket=excluded.bucket
  returning hits into request_count;
  if request_count>10 then raise sqlstate 'PT429'; end if;

  case p_action
    when 'follow' then
      insert into public.project_follows values (p_project,actor) on conflict do nothing;
    when 'unfollow' then
      delete from public.project_follows where project_id=p_project and actor_id=actor;
    when 'comment','feedback' then
      insert into public.community_messages(project_id,devlog_id,actor_id,body) values(p_project,p_devlog,actor,btrim(p_body));
    when 'edit' then
      update public.community_messages set body=btrim(p_body)
      where id=p_message and project_id=p_project and devlog_id=p_devlog and actor_id=actor and hidden_at is null;
      if not found then raise no_data_found; end if;
    when 'remove' then
      update public.community_messages set hidden_at=statement_timestamp()
      where id=p_message and project_id=p_project and devlog_id=p_devlog and (actor_id=actor or owner_id=actor) and hidden_at is null;
      if not found then raise no_data_found; end if;
  end case;
end;
$$;

revoke all on function public.read_community(uuid,uuid) from public, anon, authenticated;
revoke all on function public.change_community(uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.read_community(uuid,uuid) to anon, authenticated;
grant execute on function public.change_community(uuid,text,uuid,uuid,text) to authenticated;
commit;
