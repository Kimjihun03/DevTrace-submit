begin;
insert into auth.users(id) values
 ('a8170000-0000-4000-8000-000000000001'), ('a8170000-0000-4000-8000-000000000002'),
 ('a8170000-0000-4000-8000-000000000003');
insert into public.projects(id,owner_id,name) values
 ('a8170000-0000-4000-8000-000000000010','a8170000-0000-4000-8000-000000000001','Board fixture'),
 ('a8170000-0000-4000-8000-000000000011','a8170000-0000-4000-8000-000000000003','Other board');

set local role authenticated;
do $$
declare
  project uuid := 'a8170000-0000-4000-8000-000000000010';
  other uuid := 'a8170000-0000-4000-8000-000000000011';
  owner uuid := 'a8170000-0000-4000-8000-000000000001';
  author uuid := 'a8170000-0000-4000-8000-000000000002';
  visitor uuid := 'a8170000-0000-4000-8000-000000000003';
  post uuid;
  announcement uuid;
  comment_id uuid;
  detail jsonb;
begin
  perform set_config('request.jwt.claim.sub',owner::text,true);
  post := public.change_project_board(project,'create_post',p_kind=>'technical',p_title=>'Question',p_body=>'Issue');
  announcement := public.change_project_board(project,'create_post',p_kind=>'announcement',p_title=>'News',p_body=>'Update');
  if public.read_project_board(project,p_kind=>'technical')#>'{items,0}'->>'id' is distinct from post::text then
    raise exception 'Owner filter or private visibility failed';
  end if;
  begin
    perform public.change_project_board(project,'close_post',announcement);
    raise exception 'Announcements can be closed';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub',author::text,true);
  if public.read_project_board(project) is not null or public.read_project_board(project,post) is not null then
    raise exception 'Private board visible outside owner';
  end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.set_project_publication(project,'public','development-overview-v1');
  perform public.change_project_board(project,'close_post',post);
  if public.read_project_board(project,post)#>>'{post,closed}' is distinct from 'true' then raise exception 'Close failed'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  begin
    perform public.change_project_board(project,'create_post',p_kind=>'ideas',p_title=>'No',p_body=>'No');
    raise exception 'Nonowner created a post';
  exception when no_data_found then null; end;
  comment_id := public.change_project_board(project,'create_comment',post,p_body=>'<b>Plain text</b>');
  perform public.change_project_board(project,'edit_comment',post,comment_id,p_body=>'Edited answer');
  detail := public.read_project_board(project,post);
  if detail#>>'{items,0,body}' is distinct from 'Edited answer'
     or detail#>>'{items,0,canEdit}' is distinct from 'true' or (detail#>'{items,0}') ? 'actor_id' then
    raise exception 'Comment projection or edit failed';
  end if;
  perform set_config('request.jwt.claim.sub',visitor::text,true);
  if public.read_project_board(other,post) is not null then raise exception 'Cross-project detail'; end if;
  begin
    perform public.change_project_board(project,'remove_comment',post,comment_id);
    raise exception 'Visitor removed another comment';
  exception when no_data_found then null; end;
  begin
    perform public.change_project_board(project,'open_post',post);
    raise exception 'Nonowner changed post state';
  exception when no_data_found then null; end;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  begin
    perform public.change_project_board(project,'edit_comment',post,comment_id,p_body=>'No');
    raise exception 'Owner edited another comment';
  exception when no_data_found then null; end;
  perform public.change_project_board(project,'open_post',post);
  perform public.change_project_board(project,'edit_post',post,p_kind=>'technical',p_title=>'Revised',p_body=>'Issue');
  if public.read_project_board(project,post)#>>'{post,closed}' is distinct from 'false' then raise exception 'Reopen failed'; end if;
  perform public.change_project_board(project,'remove_comment',post,comment_id);
  if public.read_project_board(project,post)->'items' is distinct from '[]'::jsonb then raise exception 'Removal failed'; end if;
  perform public.change_project_board(project,'remove_post',announcement);
  if public.read_project_board(project,announcement) is not null then raise exception 'Post deletion failed'; end if;
end $$;

reset role;
insert into public.project_board_posts(project_id,kind,title,body,created_at)
select 'a8170000-0000-4000-8000-000000000010','ideas','Page '||n,'Fixture',statement_timestamp() - interval '1 day'
from generate_series(1,12) n;

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
declare
  project uuid := 'a8170000-0000-4000-8000-000000000010';
  first_page jsonb := public.read_project_board(project,p_kind=>'ideas');
  second_page jsonb := public.read_project_board(project,p_kind=>'ideas',
    p_before=>(first_page#>>'{next,created_at}')::timestamptz, p_before_id=>(first_page#>>'{next,id}')::uuid);
begin
  if public.read_project_board(project)#>>'{items,0,title}' is distinct from 'Revised' then
    raise exception 'Anonymous public list failed';
  end if;
  if jsonb_array_length(first_page->'items') is distinct from 10 or jsonb_array_length(second_page->'items') is distinct from 2
     or exists (select from jsonb_array_elements(first_page->'items') a
                join jsonb_array_elements(second_page->'items') b on a->>'id'=b->>'id') then
    raise exception 'Cursor ordering or pagination failed';
  end if;
  begin
    perform public.change_project_board(project,'create_post',p_kind=>'technical',p_title=>'No',p_body=>'No');
    raise exception 'Anonymous write';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.project_board_comments;
    raise exception 'Anonymous raw read';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from private.community_rate where actor_id='a8170000-0000-4000-8000-000000000002';
set local role authenticated;
do $$
declare
  project uuid := 'a8170000-0000-4000-8000-000000000010';
  post uuid;
  author uuid := 'a8170000-0000-4000-8000-000000000002';
  comment_id uuid;
begin
  perform set_config('request.jwt.claim.sub','a8170000-0000-4000-8000-000000000001',true);
  post := (public.read_project_board(project,p_kind=>'ideas')#>>'{items,0,id}')::uuid;
  perform public.change_project_board(project,'close_post',post);
  perform set_config('request.jwt.claim.sub',author::text,true);
  comment_id := public.change_project_board(project,'create_comment',post,p_body=>'Interest after closure');
  perform public.change_project_board(project,'remove_comment',post,comment_id);
  for n in 1..8 loop
    perform public.change_community(project,'follow');
  end loop;
  begin
    perform public.change_project_board(project,'create_comment',post,p_body=>'Rate limited');
    raise exception 'Missing shared community limit';
  exception when sqlstate 'PT429' then null; end;
  perform set_config('request.jwt.claim.sub','a8170000-0000-4000-8000-000000000001',true);
  perform public.set_project_publication(project,'private',null);
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if public.read_project_board('a8170000-0000-4000-8000-000000000010') is not null then
    raise exception 'Board exposed after withdrawal';
  end if;
end $$;
rollback;
select 'PASS: board permissions, visibility, status, paging, moderation and shared limit; fixtures rolled back' as result;
