begin;

create table private.project_cover_attempts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 10)
);
alter table private.project_cover_attempts enable row level security;
revoke all on private.project_cover_attempts from public, anon, authenticated, service_role;
alter table private.project_cover_cleanup add column upload_owner uuid;
create index project_cover_active_owner_idx on private.project_cover_cleanup(upload_owner,upload_until)
  where upload_owner is not null and upload_until is not null;

alter function public.change_project_cover(uuid,uuid,text,text,text) set schema private;
revoke all on function private.change_project_cover(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;

create function public.change_project_cover(p_project uuid, p_owner uuid, p_action text, p_expected text, p_path text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  reserved text;
  admitted_at timestamptz;
begin
  if p_action = 'release' then
    update private.project_cover_cleanup set upload_until=null
    where path=p_path and upload_owner=p_owner and split_part(path,'/',1)=p_project::text;
    return null;
  end if;
  if p_action is distinct from 'reserve' then
    return private.change_project_cover(p_project,p_owner,p_action,p_expected,p_path);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('devtrace.cover:' || p_owner::text,0));
  admitted_at := clock_timestamp();
  if (select count(*) from private.project_cover_cleanup
      where upload_owner=p_owner and upload_until>admitted_at) >= 2 then
    raise sqlstate 'PT429';
  end if;
  insert into private.project_cover_attempts as quota(owner_id,window_started_at,attempts)
    values(p_owner,admitted_at,1)
  on conflict (owner_id) do update
    set attempts=case when quota.window_started_at <= admitted_at-interval '10 minutes' then 1 else quota.attempts+1 end,
      window_started_at=case when quota.window_started_at <= admitted_at-interval '10 minutes' then admitted_at else quota.window_started_at end
    where quota.window_started_at <= admitted_at-interval '10 minutes' or quota.attempts<10;
  if not found then raise sqlstate 'PT429'; end if;

  reserved := private.change_project_cover(p_project,p_owner,'reserve',p_expected,p_path);
  update private.project_cover_cleanup set upload_owner=p_owner where path=reserved;
  return reserved;
end;
$$;
revoke all on function public.change_project_cover(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.change_project_cover(uuid,uuid,text,text,text) to service_role;
commit;
