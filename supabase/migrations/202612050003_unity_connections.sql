-- Apply only to an approved Supabase project after 202612050002.
begin;

create function public.manage_unity_connections(
  p_actor_id uuid, p_project_id uuid, p_operation text,
  p_connection_id uuid, p_request_id uuid, p_token_hash text
) returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  existing public.project_connections;
  issued public.project_connections;
  checked_at timestamptz;
  expires timestamptz;
  result jsonb;
begin
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = p_actor_id) then
    raise sqlstate 'PT404' using message = 'Project not found';
  end if;
  if p_operation = 'list' then
    select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into result
    from (
      select pc.id, pc.tool, pc.created_at, pc.revoked_at, s.expires_at
      from public.project_connections pc
      join private.connection_secrets s on s.connection_id = pc.id
      where pc.project_id = p_project_id and pc.tool = 'unity'
      order by (pc.revoked_at is null and s.expires_at > statement_timestamp()) desc, pc.created_at desc, pc.id desc
      limit 50
    ) c;
    return result;
  end if;

  if p_operation is null or p_operation not in ('issue', 'rotate', 'revoke') then
    raise sqlstate 'PT400' using message = 'Invalid operation';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise sqlstate 'PT409' using message = 'Retry in a READ COMMITTED transaction';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('devtrace.unity_connections:' || p_project_id::text, 0));
  checked_at := clock_timestamp();

  if p_operation in ('rotate', 'revoke') then
    select pc.* into existing from public.project_connections pc
    where pc.id = p_connection_id and pc.project_id = p_project_id and pc.tool = 'unity'
    for update;
    if not found then raise sqlstate 'PT404' using message = 'Connection not found'; end if;
    if p_operation = 'revoke' then
      update public.project_connections set revoked_at = checked_at
      where id = existing.id and revoked_at is null;
      return '{}'::jsonb;
    end if;
  end if;

  if (p_operation = 'issue' and p_connection_id is not null) or p_request_id is null
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise sqlstate 'PT400' using message = 'Invalid credentials input';
  end if;
  if exists (select 1 from public.project_connections where id = p_request_id) or existing.revoked_at is not null then
    raise sqlstate 'PT409' using message = 'Request already used or connection revoked';
  end if;
  if (select count(*) from public.project_connections pc where pc.project_id = p_project_id
        and pc.tool = 'unity' and pc.created_at > checked_at - interval '1 minute') >= 5 then
    raise sqlstate 'PT429' using message = 'Issue rate exceeded';
  end if;
  if (select count(*) from public.project_connections pc join private.connection_secrets s on s.connection_id = pc.id
      where pc.project_id = p_project_id and pc.tool = 'unity' and pc.revoked_at is null
        and s.expires_at > checked_at and pc.id is distinct from p_connection_id) >= 10 then
    raise sqlstate 'PT422' using message = 'Active connection limit reached';
  end if;

  expires := checked_at + interval '90 days';
  if p_operation = 'rotate' then
    update public.project_connections set revoked_at = checked_at where id = existing.id;
  end if;
  insert into public.project_connections(id, project_id, tool, created_at)
    values (p_request_id, p_project_id, 'unity', checked_at) returning * into issued;
  insert into private.connection_secrets(connection_id, token_hash, created_at, expires_at)
    values (issued.id, p_token_hash, checked_at, expires);
  return jsonb_build_object('id', issued.id, 'tool', issued.tool, 'created_at', issued.created_at,
    'revoked_at', issued.revoked_at, 'expires_at', expires);
exception when unique_violation then
  -- Hide hash and row details from the caller. The transaction rolls back the old revocation too.
  raise sqlstate 'PT409' using message = 'Credential creation conflict';
end;
$$;

revoke all on function public.manage_unity_connections(uuid,uuid,text,uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.manage_unity_connections(uuid,uuid,text,uuid,uuid,text) to service_role;

commit;
