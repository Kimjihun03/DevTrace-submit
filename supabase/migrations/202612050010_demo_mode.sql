begin;

alter table public.projects add column is_demo boolean not null default false;

create function private.guard_demo_project_type()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.is_demo is distinct from new.is_demo then raise sqlstate 'PT409'; end if;
  return new;
end;
$$;
revoke all on function private.guard_demo_project_type() from public, anon, authenticated, service_role;
create trigger immutable_demo_project_type before update of is_demo on public.projects
  for each row execute function private.guard_demo_project_type();

create function private.guard_real_connection_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists(select from public.projects where id = new.project_id and is_demo)
  then raise sqlstate 'PT422' using message = 'Demo projects cannot use real connections'; end if;
  return new;
end;
$$;
revoke all on function private.guard_real_connection_project() from public, anon, authenticated, service_role;
create trigger real_connections_only before insert or update of project_id on public.project_connections
  for each row execute function private.guard_real_connection_project();

create table public.demo_events (
  project_id uuid not null references public.projects(id),
  id uuid not null,
  kind text not null check (kind in ('script.changed','play.entered','play.exited')),
  source text not null default 'simulation' check (source = 'simulation'),
  occurred_at timestamptz not null default clock_timestamp(),
  primary key (project_id,id)
);
create index demo_events_recent_idx on public.demo_events(project_id, occurred_at desc);
alter table public.demo_events enable row level security;
revoke all on public.demo_events from public, anon, authenticated, service_role;
grant select on public.demo_events to authenticated;
grant select, insert on public.demo_events to service_role;
create policy demo_events_owner_read on public.demo_events for select to authenticated
  using (exists(select from public.projects p where p.id = project_id and p.is_demo and p.owner_id = (select auth.uid())));

create function public.create_demo_project(p_actor uuid,p_request uuid)
returns public.projects language plpgsql volatile security invoker set search_path = '' as $$
declare result public.projects;
begin
  if p_actor is null or p_request is null then raise sqlstate 'PT400'; end if;
  perform pg_advisory_xact_lock(hashtextextended('devtrace.create_project:' || p_actor::text,0));
  select * into result from public.projects where owner_id = p_actor and request_id = p_request;
  if found then
    if not result.is_demo then raise sqlstate 'PT409'; end if;
    return result;
  end if;
  if (select count(*) from public.projects where owner_id = p_actor) >= 100
    or (select count(*) from public.projects where owner_id = p_actor and created_at > clock_timestamp() - interval '1 minute') >= 5
  then raise sqlstate 'PT429'; end if;
  insert into public.projects(owner_id,request_id,name,is_demo) values(p_actor,p_request,'DevTrace 데모',true) returning * into result;
  return result;
end;
$$;

create function public.simulate_demo_event(p_actor uuid,p_project uuid,p_event uuid,p_kind text)
returns public.demo_events language plpgsql volatile security invoker set search_path = '' as $$
declare result public.demo_events;
begin
  if p_event is null or p_kind is null or p_kind not in ('script.changed','play.entered','play.exited')
  then raise sqlstate 'PT400'; end if;
  perform 1 from public.projects where id = p_project and owner_id = p_actor and is_demo for update;
  if not found then raise sqlstate 'PT404'; end if;
  select * into result from public.demo_events where project_id = p_project and id = p_event;
  if found then
    if result.kind <> p_kind then raise sqlstate 'PT409'; end if;
    return result;
  end if;
  if (select count(*) from public.demo_events where project_id = p_project and occurred_at > clock_timestamp() - interval '1 minute') >= 20
  then raise sqlstate 'PT429'; end if;
  insert into public.demo_events(project_id,id,kind) values(p_project,p_event,p_kind) returning * into result;
  return result;
end;
$$;
revoke all on function public.create_demo_project(uuid,uuid), public.simulate_demo_event(uuid,uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_demo_project(uuid,uuid), public.simulate_demo_event(uuid,uuid,uuid,text) to service_role;

create or replace function public.create_devlog_draft(p_project_id uuid,p_id uuid,p_title text,p_body text,p_event_ids uuid[])
returns public.devlogs language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  title_text text := btrim(p_title);
  body_text text := btrim(p_body);
  demo boolean;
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

  select is_demo into demo from public.projects where id = p_project_id and owner_id = caller for update;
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
    select kind, count(*) as total from (
      select kind from public.development_events
      where not demo and project_id = p_project_id and source = 'system_auto' and id = any(p_event_ids)
      union all
      select kind from public.demo_events
      where demo and project_id = p_project_id and id = any(p_event_ids)
    ) events group by kind
  ) selected;

  if selected_count <> cardinality(p_event_ids) then
    raise sqlstate 'PT400' using message = 'Invalid event selection';
  end if;
  if summary_text is not null then
    body_text := body_text || case when demo then E'\n\n선택한 시뮬레이션 기록\n' else E'\n\n선택한 개발 기록\n' end || summary_text;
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

commit;
