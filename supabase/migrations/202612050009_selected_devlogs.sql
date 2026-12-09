begin;

create function public.create_devlog_draft(p_project_id uuid,p_id uuid,p_title text,p_body text,p_event_ids uuid[])
returns public.devlogs language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  title_text text := btrim(p_title);
  body_text text := btrim(p_body);
  selected_count integer;
  summary_text text;
  result public.devlogs;
begin
  if caller is null then raise sqlstate 'PT401'; end if;
  if p_project_id is null or p_id is null or title_text is null or body_text is null
    or char_length(title_text) not between 1 and 160 or char_length(body_text) not between 1 and 5000
    or title_text !~ '[^[:space:]]' or body_text !~ '[^[:space:]]'
    or p_event_ids is null or cardinality(p_event_ids) > 50
  then raise sqlstate 'PT400'; end if;

  perform 1 from public.projects where id = p_project_id and owner_id = caller for update;
  if not found then raise sqlstate 'PT404'; end if;

  select coalesce(sum(total),0),
    string_agg(case kind
      when 'script.changed' then '스크립트 변경'
      when 'script.content_revisited' then '이전 스크립트 내용 재관측'
      when 'play.entered' then '플레이 시작'
      when 'play.exited' then '플레이 종료'
      when 'recording.started' then '수집 시작'
      when 'recording.stopped' then '수집 중지'
    end || ' · ' || total || '건', chr(10) order by kind)
  into selected_count, summary_text
  from (
    select kind, count(*) as total from public.development_events
    where project_id = p_project_id and source = 'system_auto' and id = any(p_event_ids)
    group by kind
  ) selected;

  if selected_count <> cardinality(p_event_ids) then
    raise sqlstate 'PT400' using message = 'Invalid event selection';
  end if;
  if summary_text is not null then
    body_text := body_text || E'\n\n선택한 개발 기록\n' || summary_text;
  end if;

  insert into public.devlogs(id, project_id, title, body, author_kind, visibility)
    values (p_id, p_project_id, title_text, body_text, 'developer', 'private')
    on conflict (id) do nothing returning * into result;
  if found then return result; end if;

  select * into result from public.devlogs
    where id = p_id and project_id = p_project_id and author_kind = 'developer';
  if not found or result.title is distinct from title_text or result.body is distinct from body_text then
    raise sqlstate 'PT409' using message = 'Draft request already used';
  end if;
  return result;
end;
$$;

create function public.set_devlog_publication(p_id uuid,p_publish boolean)
returns public.devlogs language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  project public.projects;
  result public.devlogs;
begin
  if caller is null then raise sqlstate 'PT401'; end if;
  if p_id is null or p_publish is null then raise sqlstate 'PT400'; end if;

  select p.* into project from public.projects p join public.devlogs d on d.project_id = p.id
    where d.id = p_id and d.author_kind = 'developer' and p.owner_id = caller for update of p;
  if not found then raise sqlstate 'PT404'; end if;
  if p_publish and (project.visibility <> 'public' or not exists (
    select 1 from private.development_overview_consents
    where project_id = project.id and version = 'development-overview-v1' and withdrawn_at is null
  )) then raise sqlstate 'PT422' using message = 'Public project consent required'; end if;

  update public.devlogs set visibility = case when p_publish then 'public' else 'private' end,
    published_at = case when p_publish then coalesce(published_at,statement_timestamp()) end
    where id = p_id and project_id = project.id and author_kind = 'developer' returning * into result;
  if not found then raise sqlstate 'PT404'; end if;
  return result;
end;
$$;

revoke all on function public.create_devlog_draft(uuid,uuid,text,text,uuid[]),
  public.set_devlog_publication(uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.create_devlog_draft(uuid,uuid,text,text,uuid[]),
  public.set_devlog_publication(uuid,boolean) to authenticated;

commit;
