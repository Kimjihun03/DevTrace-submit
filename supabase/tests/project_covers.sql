begin;
insert into auth.users(id) values ('a8180000-0000-4000-8000-000000000001'), ('a8180000-0000-4000-8000-000000000002');
insert into public.projects(id,owner_id,name) values
 ('a8180000-0000-4000-8000-000000000010','a8180000-0000-4000-8000-000000000001','Cover fixture'),
 ('a8180000-0000-4000-8000-000000000020','a8180000-0000-4000-8000-000000000002','Other cover fixture');

do $$ begin
  if not exists(select from storage.buckets where id='project-covers' and not public
    and file_size_limit=5242880 and allowed_mime_types=array['image/webp'])
    or has_column_privilege('authenticated','public.projects','cover_path','UPDATE,INSERT')
    or has_function_privilege('authenticated','public.change_project_cover(uuid,uuid,text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.claim_project_cover_cleanup()','EXECUTE') then
    raise exception 'Cover grants or bucket configuration invalid';
  end if;
end $$;

update public.projects set cover_path=id||'/a8180000-0000-4000-8000-000000000011.webp'
where id='a8180000-0000-4000-8000-000000000010';
set local role service_role;
do $$
declare
  project uuid := 'a8180000-0000-4000-8000-000000000010';
  owner_id uuid := 'a8180000-0000-4000-8000-000000000001';
  previous text := project||'/a8180000-0000-4000-8000-000000000011.webp';
  path text;
begin
  begin
    perform public.change_project_cover(project,'a8180000-0000-4000-8000-000000000002','remove',previous);
    raise exception 'Wrong owner changed cover';
  exception when sqlstate 'PT404' then null; end;
  begin
    perform public.change_project_cover(project,owner_id,'remove',null);
    raise exception 'Stale request changed cover';
  exception when sqlstate 'PT409' then null; end;
  path := public.change_project_cover(project,owner_id,'reserve',previous);
  if split_part(path,'/',1)<>project::text or path=previous then raise exception 'Incorrect reservation'; end if;
  begin
    perform public.change_project_cover(project,owner_id,'attach',previous,'a8180000-0000-4000-8000-000000000020/'||split_part(path,'/',2));
    raise exception 'Foreign path accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.change_project_cover(project,owner_id,'attach',previous,path);
    raise exception 'Unstored cover accepted';
  exception when sqlstate 'PT409' then null; end;
  if (select cover_path from public.projects where id=project) is distinct from previous then
    raise exception 'Failed attach removed existing cover';
  end if;
  perform public.change_project_cover(project,owner_id,'remove',previous);
  if not exists (select from public.claim_project_cover_cleanup() as jobs(path) where jobs.path=previous) then
    raise exception 'Removed cover was not queued';
  end if;
  if exists (select from public.claim_project_cover_cleanup() as jobs(path) where jobs.path=previous) then
    raise exception 'Cleanup claimed the same item during an active lease';
  end if;
  perform public.confirm_project_cover_cleanup(array[previous]);
end $$;
reset role;

insert into public.projects(id,owner_id,name) values
 ('a8180000-0000-4000-8000-000000000030','a8180000-0000-4000-8000-000000000001','Second project'),
 ('a8180000-0000-4000-8000-000000000040','a8180000-0000-4000-8000-000000000001','Third project');
update private.project_cover_cleanup set upload_until=now()-interval '1 second' where upload_until is not null;
set local role service_role;
do $$
declare
  actor constant uuid := 'a8180000-0000-4000-8000-000000000001';
  first constant uuid := 'a8180000-0000-4000-8000-000000000010';
  second constant uuid := 'a8180000-0000-4000-8000-000000000030';
  third constant uuid := 'a8180000-0000-4000-8000-000000000040';
  first_path text;
  second_path text;
  retry_path text;
begin
  first_path := public.change_project_cover(first,actor,'reserve',null);
  second_path := public.change_project_cover(second,actor,'reserve',null);
  perform public.change_project_cover(first,'a8180000-0000-4000-8000-000000000002','release',null,first_path);
  begin
    perform public.change_project_cover(third,actor,'reserve',null);
    raise exception 'owner concurrency limit bypassed across projects';
  exception when sqlstate 'PT429' then null; end;
  perform public.change_project_cover(first,actor,'release',null,first_path);
  perform public.change_project_cover(second,actor,'release',null,second_path);
  for n in 4..10 loop
    retry_path := public.change_project_cover(third,actor,'reserve',null);
    if retry_path is null then raise exception 'failed retry after release'; end if;
    perform public.change_project_cover(third,actor,'release',null,retry_path);
  end loop;
  begin
    perform public.change_project_cover(first,actor,'reserve',null);
    raise exception 'owner quota bypassed after releases';
  exception when sqlstate 'PT429' then null; end;
  if public.change_project_cover('a8180000-0000-4000-8000-000000000020','a8180000-0000-4000-8000-000000000002','reserve',null) is null
  then raise exception 'owner quota blocked another account'; end if;
end $$;
reset role;
update private.project_cover_attempts set window_started_at=now()-interval '11 minutes';
set local role service_role;
do $$ begin
  if public.change_project_cover('a8180000-0000-4000-8000-000000000030','a8180000-0000-4000-8000-000000000001','reserve',null) is null
  then raise exception 'owner quota did not reopen after the window'; end if;
end $$;
reset role;

update public.projects set cover_path=id||'/a8180000-0000-4000-8000-000000000021.webp'
where id='a8180000-0000-4000-8000-000000000020';
delete from public.projects where id='a8180000-0000-4000-8000-000000000020';
do $$ begin
  if not exists (select from private.project_cover_cleanup where path=
    'a8180000-0000-4000-8000-000000000020/a8180000-0000-4000-8000-000000000021.webp'
    and upload_until is null) then raise exception 'Deleted project cover was not queued'; end if;
end $$;
set local role service_role;
select * from public.claim_project_cover_cleanup();
reset role;
update private.project_cover_cleanup set ready_at=now()-interval '1 second'
where path='a8180000-0000-4000-8000-000000000020/a8180000-0000-4000-8000-000000000021.webp';
set local role service_role;
do $$
declare queued constant text := 'a8180000-0000-4000-8000-000000000020/a8180000-0000-4000-8000-000000000021.webp';
begin
  if not exists (select from public.claim_project_cover_cleanup() job where job=queued)
  then raise exception 'Expired cleanup claim could not be retried'; end if;
  perform public.confirm_project_cover_cleanup(array[queued]);
end $$;
rollback;
select 'PASS: cover grants, bucket, conflict recovery and deletion queue; fixtures rolled back' as result;
