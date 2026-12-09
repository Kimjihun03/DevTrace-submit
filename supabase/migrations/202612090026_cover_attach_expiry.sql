begin;

create or replace function private.change_project_cover(p_project uuid, p_owner uuid, p_action text, p_expected text, p_path text default null)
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
      -- Acquire the reservation lock before comparing its deadline to the database clock.
      perform 1 from private.project_cover_cleanup where path=p_path for update;
      delete from private.project_cover_cleanup where path=p_path and upload_until>clock_timestamp();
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

commit;
