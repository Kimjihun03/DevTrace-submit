-- Run in an approved test DB after migration 202612050003. Fixtures are rolled back.
begin;
set local statement_timeout = '30s';

insert into auth.users(id) values
  ('a6100000-0000-4000-8000-000000000001'), ('b6100000-0000-4000-8000-000000000001');
-- Before 006, public projects did not require an overview consent row.
do $fixture$
begin
  if to_regclass('private.development_overview_consents') is not null then
    execute 'insert into private.development_overview_consents(project_id, version) values ($1, $2)'
      using 'a6200000-0000-4000-8000-000000000001'::uuid, 'development-overview-v1';
  end if;
end $fixture$;

insert into public.projects(id, owner_id, name, visibility) values
  ('a6200000-0000-4000-8000-000000000001', 'a6100000-0000-4000-8000-000000000001', 'Unity test', 'public');

do $$
declare signature text := 'public.manage_unity_connections(uuid,uuid,text,uuid,uuid,text)';
begin
  if has_function_privilege('anon', signature, 'EXECUTE') or has_function_privilege('authenticated', signature, 'EXECUTE')
    or not has_function_privilege('service_role', signature, 'EXECUTE')
    or has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'FAIL: connection function or schema privileges';
  end if;
end $$;

set local role service_role;
do $$
declare
  owner_id uuid := 'a6100000-0000-4000-8000-000000000001';
  other_id uuid := 'b6100000-0000-4000-8000-000000000001';
  project_id uuid := 'a6200000-0000-4000-8000-000000000001';
  first_id uuid := gen_random_uuid();
  new_id uuid := gen_random_uuid();
  listed jsonb;
  revoked timestamptz;
begin
  begin
    perform public.manage_unity_connections(other_id, project_id, 'issue', null, gen_random_uuid(), repeat('a',64));
    raise exception 'FAIL: non-owner issued a token';
  exception when sqlstate 'PT404' then null;
  end;
  perform public.manage_unity_connections(owner_id, project_id, 'issue', null, first_id, repeat('a',64));
  if not exists (select 1 from private.connection_secrets s where s.connection_id = first_id and s.token_hash = repeat('a',64)
     and s.expires_at = s.created_at + interval '90 days') then raise exception 'FAIL: hash and expiry'; end if;
  begin
    perform public.manage_unity_connections(owner_id, project_id, 'issue', null, first_id, repeat('b',64));
    raise exception 'FAIL: duplicated issuance';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.manage_unity_connections(owner_id, project_id, 'rotate', first_id, new_id, repeat('a',64));
    raise exception 'FAIL: duplicated hash accepted';
  exception when sqlstate 'PT409' then null;
  end;
  if exists (select 1 from public.project_connections where id = first_id and revoked_at is not null)
     or exists (select 1 from public.project_connections where id = new_id) then raise exception 'FAIL: partial rotation'; end if;

  perform public.manage_unity_connections(owner_id, project_id, 'rotate', first_id, new_id, repeat('b',64));
  listed := public.manage_unity_connections(owner_id, project_id, 'list', null, null, null);
  if jsonb_array_length(listed) is distinct from 2 or listed::text like '%token_hash%' or listed::text like '%"token"%'
    or listed->0->>'id' is distinct from new_id::text
    or listed->1->>'revoked_at' is null then raise exception 'FAIL: list or rotation metadata'; end if;
  perform public.manage_unity_connections(owner_id, project_id, 'revoke', new_id, null, null);
  select revoked_at into revoked from public.project_connections where id = new_id;
  perform public.manage_unity_connections(owner_id, project_id, 'revoke', new_id, null, null);
  if revoked is null or not exists (select 1 from public.project_connections where id = new_id and revoked_at = revoked)
    then raise exception 'FAIL: idempotent revocation'; end if;
  for i in 1..3 loop
    perform public.manage_unity_connections(owner_id, project_id, 'issue', null, gen_random_uuid(), repeat(i::text,64));
  end loop;
  begin
    perform public.manage_unity_connections(owner_id, project_id, 'issue', null, gen_random_uuid(), repeat('4',64));
    raise exception 'FAIL: issue rate not enforced';
  exception when sqlstate 'PT429' then null;
  end;
end $$;

reset role;
select 'PASS: Unity connection permissions and lifecycle; rolling back fixtures' as result;
rollback;
