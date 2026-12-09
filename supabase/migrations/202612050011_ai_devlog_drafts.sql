begin;
create table private.ai_devlog_quota (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  calls integer not null check (calls between 1 and 3)
);
alter table private.ai_devlog_quota enable row level security;
revoke all on private.ai_devlog_quota from public, anon, authenticated, service_role;

create function public.reserve_ai_devlog_request(p_actor uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into private.ai_devlog_quota as quota(actor_id,day,calls)
    values(p_actor,(clock_timestamp() at time zone 'UTC')::date,1)
  on conflict(actor_id) do update set day=excluded.day,
    calls=case when quota.day=excluded.day then quota.calls+1 else 1 end
  where quota.day<>excluded.day or quota.calls<3;
  if not found then raise sqlstate 'PT429'; end if;
end;
$$;
revoke all on function public.reserve_ai_devlog_request(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reserve_ai_devlog_request(uuid) to service_role;

create function public.review_ai_devlog(p_id uuid,p_title text,p_body text,p_publish boolean)
returns public.devlogs language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  project public.projects;
  result public.devlogs;
begin
  if caller is null then raise sqlstate 'PT401'; end if;
  if p_publish is null or p_title is null or p_body is null or btrim(p_title) !~ '[^[:space:]]'
    or btrim(p_body) !~ '[^[:space:]]' or char_length(p_title)>160 or char_length(p_body)>5000
  then raise sqlstate 'PT400'; end if;
  select p.* into project from public.projects p join public.devlogs d on d.project_id=p.id
    where d.id=p_id and d.author_kind='ai_summary' and p.owner_id=caller for update of p;
  if not found then raise sqlstate 'PT404'; end if;
  if p_publish and (project.visibility<>'public' or not exists (
    select from private.development_overview_consents where project_id=project.id
      and version='development-overview-v1' and withdrawn_at is null
  )) then raise sqlstate 'PT422'; end if;
  update public.devlogs set title=btrim(p_title),body=btrim(p_body),
    visibility=case when p_publish then 'public' else 'private' end,
    published_at=case when p_publish then coalesce(published_at,statement_timestamp()) end
    where id=p_id and project_id=project.id and author_kind='ai_summary' returning * into result;
  return result;
end;
$$;
revoke all on function public.review_ai_devlog(uuid,text,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.review_ai_devlog(uuid,text,text,boolean) to authenticated;
commit;
