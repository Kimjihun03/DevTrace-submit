-- Unapplied baseline. Validate on a disposable Supabase database before production.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
grant usage on schema public to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users(id),
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 2000),
  created_at timestamptz not null default now()
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '' check (char_length(description) <= 5000),
  genre text not null default '' check (char_length(genre) <= 80),
  status text not null default 'planning' check (status in ('planning','developing','testing','released','paused')),
  visibility text not null default 'private' check (visibility in ('private','public')),
  created_at timestamptz not null default now()
);
create index projects_owner_idx on public.projects(owner_id);

create table public.project_connections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  tool text not null check (tool in ('unity','codex','claude_code')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (id, project_id)
);
create index connections_project_idx on public.project_connections(project_id);

create table private.connection_secrets (
  connection_id uuid primary key references public.project_connections(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create table public.development_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  connection_id uuid not null,
  event_id uuid not null,
  schema_version smallint not null default 1 check (schema_version = 1),
  kind text not null check (kind in ('script.changed','play.entered','play.exited','recording.started','recording.stopped')),
  source text not null check (source = 'system_auto'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  asset_ref uuid,
  foreign key (connection_id, project_id) references public.project_connections(id, project_id),
  unique (connection_id, event_id)
);
create index events_project_time_idx on public.development_events(project_id, received_at desc, id desc);

create table public.devlogs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 20000),
  author_kind text not null default 'developer' check (author_kind in ('developer','system','ai_summary')),
  visibility text not null default 'private' check (visibility in ('private','public')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  check (visibility <> 'public' or published_at is not null)
);
create index devlogs_project_idx on public.devlogs(project_id, published_at desc);

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_connections enable row level security;
alter table private.connection_secrets enable row level security;
alter table public.development_events enable row level security;
alter table public.devlogs enable row level security;

revoke all on public.profiles, public.projects, public.project_connections,
  public.development_events, public.devlogs from public, anon, authenticated, service_role;
revoke all on private.connection_secrets from public, anon, authenticated, service_role;

grant select on public.profiles, public.projects, public.devlogs to anon, authenticated;
grant insert (id, display_name, bio), update (display_name, bio) on public.profiles to authenticated;
grant insert (owner_id, name, description, genre, status, visibility),
  update (name, description, genre, status, visibility) on public.projects to authenticated;
grant select on public.project_connections, public.development_events to authenticated;
-- Publication is server-mediated so automated provenance cannot be forged through Data API.
grant select, insert, update on public.profiles, public.projects, public.project_connections,
  public.devlogs, private.connection_secrets to service_role;
grant select, insert on public.development_events to service_role;

create policy profiles_read on public.profiles for select to anon, authenticated using (true);
create policy profiles_create on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy profiles_edit on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy projects_read on public.projects for select to anon, authenticated
  using (visibility = 'public' or owner_id = (select auth.uid()));
create policy projects_create on public.projects for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy projects_edit on public.projects for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy connections_owner_read on public.project_connections for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy events_owner_read on public.development_events for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy devlogs_read on public.devlogs for select to anon, authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and
    (p.owner_id = (select auth.uid()) or
      (p.visibility = 'public' and devlogs.visibility = 'public' and devlogs.published_at <= now()))));

-- private.connection_secrets intentionally has no user policy: deny all user access.
-- No PUBLIC-executable RPC or Realtime publication until authorization integration tests pass.
commit;
