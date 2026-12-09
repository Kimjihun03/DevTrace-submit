-- Unapplied: approve the target database before executing this migration.
begin;

alter table public.projects add column request_id uuid not null default gen_random_uuid();
alter table public.projects add constraint projects_owner_request_key unique (owner_id, request_id);

-- Table-level REVOKE alone does not remove the baseline's column-level INSERT grants.
revoke insert on public.projects from public, anon, authenticated;
revoke insert (id, owner_id, name, description, genre, status, visibility, created_at, request_id)
  on public.projects from public, anon, authenticated;

create function public.create_project(
  p_request_id uuid,
  p_name text,
  p_description text,
  p_genre text,
  p_status text,
  p_visibility text
) returns public.projects
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  project public.projects;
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

  insert into public.projects(owner_id, request_id, name, description, genre, status, visibility, created_at)
    values (caller_id, p_request_id, normalized_name, p_description, p_genre, p_status, p_visibility, pg_catalog.clock_timestamp())
    returning * into project;
  return project;
end;
$$;

revoke all on function public.create_project(uuid,text,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.create_project(uuid,text,text,text,text,text) to authenticated;

commit;
