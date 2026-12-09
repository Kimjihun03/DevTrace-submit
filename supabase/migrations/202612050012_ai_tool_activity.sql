begin;

create table private.ai_tool_events (
  project_id uuid not null,
  connection_id uuid not null,
  event_id uuid not null,
  tool text not null check (tool in ('codex','claude_code')),
  received_at timestamptz not null default clock_timestamp(),
  primary key(connection_id,event_id),
  foreign key(connection_id,project_id) references public.project_connections(id,project_id)
);
create index ai_tool_events_project_time on private.ai_tool_events(project_id,received_at desc);
alter table private.ai_tool_events enable row level security;
revoke all on private.ai_tool_events from public, anon, authenticated, service_role;
grant select, insert on private.ai_tool_events to service_role;

create function public.manage_ai_connection(p_actor uuid,p_project uuid,p_id uuid,p_tool text,p_hash text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform 1 from public.projects where id=p_project and owner_id=p_actor and not is_demo for update;
  if not found then raise sqlstate 'PT404'; end if;
  if p_hash is null then
    update public.project_connections set revoked_at=coalesce(revoked_at,clock_timestamp())
      where id=p_id and project_id=p_project and tool in ('codex','claude_code');
    if not found then raise sqlstate 'PT404'; end if;
    return;
  end if;
  if p_tool is null or p_tool not in ('codex','claude_code') or p_hash !~ '^[0-9a-f]{64}$'
  then raise sqlstate 'PT400'; end if;
  if (select count(*) from public.project_connections where project_id=p_project
    and tool in ('codex','claude_code') and created_at>clock_timestamp()-interval '1 minute')>=5
  then raise sqlstate 'PT429'; end if;
  if (select count(*) from public.project_connections c join private.connection_secrets s on s.connection_id=c.id
    where c.project_id=p_project and c.tool in ('codex','claude_code') and c.revoked_at is null
    and s.expires_at>clock_timestamp())>=10
  then raise sqlstate 'PT429'; end if;
  insert into public.project_connections(id,project_id,tool) values(p_id,p_project,p_tool);
  insert into private.connection_secrets(connection_id,token_hash,expires_at)
    values(p_id,p_hash,clock_timestamp()+interval '90 days');
exception when unique_violation then raise sqlstate 'PT409';
end;
$$;

create function public.ingest_ai_tool_event(p_hash text,p_event uuid)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare
  connection public.project_connections;
  expiry timestamptz;
  moment timestamptz;
begin
  select c.* into connection from public.project_connections c join private.connection_secrets s on s.connection_id=c.id
    where s.token_hash=p_hash and c.tool in ('codex','claude_code') for update of c;
  if not found then raise sqlstate 'PT401'; end if;
  moment := clock_timestamp();
  select expires_at into expiry from private.connection_secrets where connection_id=connection.id;
  if connection.revoked_at is not null or expiry<=moment then raise sqlstate 'PT401'; end if;
  if exists(select from private.ai_tool_events where connection_id=connection.id and event_id=p_event) then return false; end if;
  if (select count(*) from private.ai_tool_events where project_id=connection.project_id
    and connection_id=connection.id and received_at>moment-interval '1 minute')>=60
  then raise sqlstate 'PT429'; end if;
  insert into private.ai_tool_events(project_id,connection_id,event_id,tool)
    values(connection.project_id,connection.id,p_event,connection.tool);
  return true;
end;
$$;
revoke all on function public.manage_ai_connection(uuid,uuid,uuid,text,text),public.ingest_ai_tool_event(text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.manage_ai_connection(uuid,uuid,uuid,text,text),public.ingest_ai_tool_event(text,uuid) to service_role;

alter function public.public_development_overview(uuid) rename to public_development_overview_with_patterns;
alter function public.public_development_overview_with_patterns(uuid) set schema private;
revoke all on function private.public_development_overview_with_patterns(uuid) from public,anon,authenticated,service_role;
create function public.public_development_overview(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
 with existing as materialized (
  select private.public_development_overview_with_patterns(p_project_id) as overview
 )
 select overview || jsonb_build_object('ai_activity',coalesce(
   (select jsonb_agg(jsonb_build_object('tool',tool,'observed_count',total) order by tool)
    from (select tool,count(*) as total from private.ai_tool_events
      where project_id=p_project_id and received_at>=statement_timestamp()-interval '30 days' group by tool) counts),
   '"not_observed"'::jsonb))
 from existing where overview is not null;
$$;
revoke all on function public.public_development_overview(uuid) from public,anon,authenticated,service_role;
grant execute on function public.public_development_overview(uuid) to anon,authenticated;
commit;
