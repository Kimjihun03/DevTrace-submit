begin;

create table private.development_overview_consents (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade deferrable initially deferred,
  version text not null,
  consented_at timestamptz not null default statement_timestamp(),
  withdrawn_at timestamptz
);
create unique index development_overview_current_consent_idx
on private.development_overview_consents(project_id) where withdrawn_at is null;
alter table private.development_overview_consents enable row level security;
revoke all on private.development_overview_consents from public, anon, authenticated, service_role;
revoke all on sequence private.development_overview_consents_id_seq from public, anon, authenticated, service_role;

create function private.guard_development_overview_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'private' then
    if tg_op = 'UPDATE' and old.visibility = 'public' then
      update private.development_overview_consents set withdrawn_at = statement_timestamp()
      where project_id = new.id and withdrawn_at is null;
    end if;
  elsif tg_op = 'INSERT' or old.visibility is distinct from new.visibility then
    if not exists (
      select from private.development_overview_consents
      where project_id = new.id and version = 'development-overview-v1' and withdrawn_at is null
    ) then
      raise sqlstate 'PT422' using message = 'Current development overview consent required';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_development_overview_consent() from public, anon, authenticated, service_role;
create trigger projects_overview_consent before insert or update on public.projects
for each row execute function private.guard_development_overview_consent();

create function public.set_project_publication(p_project_id uuid, p_visibility text, p_consent_version text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then raise sqlstate 'PT401'; end if;
  if p_visibility is null or p_visibility not in ('public', 'private') then raise sqlstate 'PT400'; end if;
  if p_visibility = 'public' and p_consent_version is distinct from 'development-overview-v1' then
    raise sqlstate 'PT422' using message = 'Current development overview consent required';
  end if;
  perform 1 from public.projects p where p.id = p_project_id and p.owner_id = caller for update;
  if not found then raise sqlstate 'PT404'; end if;
  if p_visibility = 'public' then
    update private.development_overview_consents set withdrawn_at = statement_timestamp()
      where project_id = p_project_id and withdrawn_at is null and version <> p_consent_version;
    insert into private.development_overview_consents(project_id, version)
      values (p_project_id, p_consent_version)
      on conflict (project_id) where withdrawn_at is null do nothing;
  end if;
  update public.projects set visibility = p_visibility where id = p_project_id and owner_id = caller;
end;
$$;
revoke all on function public.set_project_publication(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.set_project_publication(uuid,text,text) to authenticated;

create index development_events_public_activity_idx on public.development_events(project_id, occurred_at desc)
where source = 'system_auto' and kind in ('script.changed','play.entered','play.exited');

create function public.public_development_overview(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with eligible as (
    select id, (statement_timestamp() at time zone 'Asia/Seoul')::date as today
    from public.projects
    where id = p_project_id and visibility = 'public'
      and exists (select from private.development_overview_consents c
        where c.project_id = public.projects.id and c.version = 'development-overview-v1' and c.withdrawn_at is null)
  ), days as (
    select (e.occurred_at at time zone 'Asia/Seoul')::date as day
    from eligible p join public.development_events e on e.project_id = p.id
    where e.source = 'system_auto' and e.kind in ('script.changed','play.entered','play.exited')
      and e.occurred_at >= ((p.today - 29)::timestamp at time zone 'Asia/Seoul')
      and e.occurred_at < ((p.today + 1)::timestamp at time zone 'Asia/Seoul')
    group by 1
  ), tools as (
    select c.tool, case
      when bool_or(c.revoked_at is null and s.expires_at > statement_timestamp() and exists (
        select 1 from public.development_events e where e.project_id = p.id and e.connection_id = c.id
          and e.source = 'system_auto' and e.received_at >= statement_timestamp() - interval '7 days'
      )) then 'recently_seen'
      when bool_or(c.revoked_at is null and s.expires_at > statement_timestamp()) then 'not_recently_seen'
      when bool_or(c.revoked_at is null and s.expires_at <= statement_timestamp()) then 'expired'
      when bool_and(c.revoked_at is not null) then 'revoked'
      else 'unknown'
    end as status
    from eligible p join public.project_connections c on c.project_id = p.id
    left join private.connection_secrets s on s.connection_id = c.id
    group by c.tool
  )
  select jsonb_build_object(
    'last_activity_date', (
      select (e.occurred_at at time zone 'Asia/Seoul')::date
      from public.development_events e where e.project_id = p.id and e.source = 'system_auto'
        and e.kind in ('script.changed','play.entered','play.exited')
        and e.occurred_at < ((p.today + 1)::timestamp at time zone 'Asia/Seoul')
      order by e.occurred_at desc limit 1
    ),
    'activity_days', (select count(*) from days),
    'calendar', (select jsonb_agg(jsonb_build_object('date', p.today - n, 'active', d.day is not null) order by n desc)
      from generate_series(0,29) as g(n) left join days d on d.day = p.today - n),
    'tools', (select coalesce(jsonb_agg(jsonb_build_object('tool', tool, 'status', status) order by tool), '[]'::jsonb) from tools),
    'ai_activity', 'not_observed',
    'patterns', 'not_available'
  ) from eligible p;
$$;
revoke all on function public.public_development_overview(uuid) from public, anon, authenticated, service_role;
grant execute on function public.public_development_overview(uuid) to anon, authenticated;

create function public.create_project(
  p_request_id uuid,
  p_name text,
  p_description text,
  p_genre text,
  p_status text,
  p_visibility text, p_consent_version text
) returns public.projects
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  project public.projects;
  new_id uuid := gen_random_uuid();
  normalized_name text := pg_catalog.btrim(p_name);
  project_count bigint;
  recent_count bigint;
begin
  if caller_id is null then
    raise sqlstate 'PT401' using message = 'Authentication required';
  end if;
  if p_request_id is null or p_name is null or p_description is null or p_genre is null
    or p_status is null or p_visibility is null
    or pg_catalog.char_length(normalized_name) not between 1 and 100
    or normalized_name !~ '[^[:space:]]'
    or pg_catalog.char_length(p_description) > 5000 or pg_catalog.char_length(p_genre) > 80
    or p_status not in ('planning','developing','testing','released','paused')
    or p_visibility not in ('private','public') then
    raise sqlstate 'PT400' using message = 'Invalid project input';
  end if;
  if p_visibility = 'public' and p_consent_version is distinct from 'development-overview-v1' then
    raise sqlstate 'PT422' using message = 'Current development overview consent required';
  end if;
  -- A fresh snapshot after waiting is necessary for the shared creation limit.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise sqlstate 'PT409' using message = 'Retry in a READ COMMITTED transaction';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('devtrace.create_project:' || caller_id::text, 0));

  -- This is the only definer write boundary: every lookup and insert is bound to auth.uid().
  select p.* into project from public.projects p
    where p.owner_id = caller_id and p.request_id = p_request_id;
  if found then
    if (project.name, project.description, project.genre, project.status, project.visibility)
      is distinct from (normalized_name, p_description, p_genre, p_status, p_visibility) then
      raise sqlstate 'PT409' using message = 'Request ID already used for different project data';
    end if;
    return project;
  end if;

  select count(*), count(*) filter (where p.created_at > pg_catalog.clock_timestamp() - interval '1 minute')
    into project_count, recent_count from public.projects p where p.owner_id = caller_id;
  if project_count >= 100 or recent_count >= 5 then
    raise sqlstate 'PT429' using message = 'Project creation limit reached';
  end if;

  if p_visibility = 'public' then
    insert into private.development_overview_consents(project_id, version) values (new_id, p_consent_version);
  end if;
  insert into public.projects(id, owner_id, request_id, name, description, genre, status, visibility, created_at)
    values (new_id, caller_id, p_request_id, normalized_name, p_description, p_genre, p_status, p_visibility, pg_catalog.clock_timestamp())
    returning * into project;
  return project;
end;
$$;

-- Preserve private creation through the original RPC signature.
create or replace function public.create_project(p_request_id uuid, p_name text, p_description text, p_genre text, p_status text, p_visibility text)
returns public.projects language sql volatile security invoker set search_path = '' as $$
  select public.create_project($1,$2,$3,$4,$5,$6,null);
$$;

revoke all on function public.create_project(uuid,text,text,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(uuid,text,text,text,text,text,text) to authenticated;

commit;
