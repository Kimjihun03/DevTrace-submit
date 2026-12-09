begin;

alter table public.projects add column cover_path text check (
  cover_path is null or cover_path ~ ('^' || id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$')
);
create unique index projects_cover_path_idx on public.projects(cover_path) where cover_path is not null;
revoke update(cover_path), insert(cover_path) on public.projects from public, anon, authenticated;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('project-covers','project-covers',false,5242880,array['image/webp']);

create policy project_cover_current_download on storage.objects for select to anon, authenticated using (
  bucket_id='project-covers' and storage.allow_only_operation('object.get_authenticated')
  and exists (
    select from public.projects p where p.cover_path=storage.objects.name
      and (p.visibility='public' or p.owner_id=(select auth.uid()))
  )
);

create table private.project_cover_cleanup (
  path text primary key,
  ready_at timestamptz not null,
  upload_until timestamptz
);
create index project_cover_cleanup_ready_idx on private.project_cover_cleanup(ready_at);
alter table private.project_cover_cleanup enable row level security;
revoke all on private.project_cover_cleanup from public,anon,authenticated,service_role;

create function private.queue_replaced_project_cover()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.cover_path is not null and (tg_op='DELETE' or old.cover_path is distinct from new.cover_path) then
    insert into private.project_cover_cleanup(path,ready_at) values(old.cover_path,statement_timestamp())
      on conflict (path) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.queue_replaced_project_cover() from public,anon,authenticated,service_role;
create trigger project_cover_replaced after update of cover_path or delete on public.projects
for each row execute function private.queue_replaced_project_cover();

create function public.change_project_cover(p_project uuid, p_owner uuid, p_action text, p_expected text, p_path text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  current_path text;
  next_path text;
begin
  select cover_path into current_path from public.projects where id=p_project and owner_id=p_owner for update;
  if not found then raise sqlstate 'PT404'; end if;
  if current_path is distinct from p_expected then raise sqlstate 'PT409'; end if;
  case p_action
    when 'reserve' then
      if (select count(*) from private.project_cover_cleanup
          where path like p_project::text || '/%' and upload_until>statement_timestamp()) >= 5 then
        raise sqlstate 'PT429';
      end if;
      next_path := p_project::text || '/' || gen_random_uuid()::text || '.webp';
      insert into private.project_cover_cleanup(path,ready_at,upload_until)
        values(next_path,statement_timestamp()+interval '15 minutes',statement_timestamp()+interval '2 minutes');
      return next_path;
    when 'attach' then
      if p_path is null or split_part(p_path,'/',1)<>p_project::text then raise invalid_parameter_value; end if;
      delete from private.project_cover_cleanup where path=p_path and upload_until>statement_timestamp();
      if not found then raise sqlstate 'PT409'; end if;
      perform 1 from storage.objects where bucket_id='project-covers' and name=p_path;
      if not found then raise sqlstate 'PT409'; end if;
      next_path := p_path;
    when 'remove' then
      next_path := null;
    else
      raise invalid_parameter_value;
  end case;
  update public.projects set cover_path=next_path where id=p_project;
  return next_path;
end;
$$;

create function public.claim_project_cover_cleanup()
returns setof text language sql security definer set search_path = '' as $$
  update private.project_cover_cleanup q set ready_at=statement_timestamp()+interval '5 minutes', upload_until=null
  where q.path in (
    select pending.path from private.project_cover_cleanup pending
    where pending.ready_at<=statement_timestamp()
      and not exists (select from public.projects p where p.cover_path=pending.path)
    order by pending.ready_at,pending.path limit 25 for update skip locked
  )
  returning q.path;
$$;

create function public.confirm_project_cover_cleanup(p_paths text[])
returns void language sql security definer set search_path = '' as $$
  delete from private.project_cover_cleanup where path=any(p_paths) and upload_until is null;
$$;

revoke all on function public.change_project_cover(uuid,uuid,text,text,text),
  public.claim_project_cover_cleanup(), public.confirm_project_cover_cleanup(text[]) from public,anon,authenticated,service_role;
grant execute on function public.change_project_cover(uuid,uuid,text,text,text),
  public.claim_project_cover_cleanup(), public.confirm_project_cover_cleanup(text[]) to service_role;
commit;
