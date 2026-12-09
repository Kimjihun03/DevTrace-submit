begin;

create or replace function public.read_community(p_project uuid, p_devlog uuid default null)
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
      select from public.devlogs d where d.id=p_devlog and d.project_id=p.id and d.visibility='public' and d.published_at <= statement_timestamp()
    ));
$$;
create or replace function public.change_community(p_project uuid, p_action text, p_devlog uuid default null, p_message uuid default null, p_body text default null)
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
    perform 1 from public.devlogs d where d.id=p_devlog and d.project_id=p_project and d.visibility='public' and d.published_at <= statement_timestamp() for share;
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

commit;
