begin;

create index devlogs_published_page_idx on public.devlogs (project_id, published_at desc, id desc) where visibility = 'public';
create index devlogs_draft_page_idx on public.devlogs (project_id, created_at desc, id desc) where visibility = 'private';

create or replace function public.set_devlog_publication(p_id uuid,p_publish boolean)
returns public.devlogs language plpgsql volatile security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  project public.projects;
  result public.devlogs;
begin
  if caller is null then raise sqlstate 'PT401'; end if;
  if p_id is null or p_publish is null then raise sqlstate 'PT400'; end if;

  select p.* into project from public.projects p join public.devlogs d on d.project_id = p.id
    where d.id = p_id and (not p_publish or d.author_kind = 'developer') and p.owner_id = caller for update of p;
  if not found then raise sqlstate 'PT404'; end if;
  if p_publish and (project.visibility <> 'public' or not exists (
    select 1 from private.development_overview_consents
    where project_id = project.id and version = 'development-overview-v1' and withdrawn_at is null
  )) then raise sqlstate 'PT422' using message = 'Public project consent required'; end if;

  update public.devlogs set visibility = case when p_publish then 'public' else 'private' end,
    published_at = case when p_publish then coalesce(published_at,statement_timestamp()) end
    where id = p_id and project_id = project.id and (not p_publish or author_kind = 'developer') returning * into result;
  if not found then raise sqlstate 'PT404'; end if;
  return result;
end;
$$;

commit;
