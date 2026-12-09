begin;

create table private.development_pattern_settings (
  version integer primary key check (version > 0),
  active boolean not null default false,
  lookback_seconds integer not null check (lookback_seconds between 1 and 86400),
  edit_window_seconds integer not null check (edit_window_seconds between 1 and lookback_seconds),
  edit_minimum integer not null check (edit_minimum >= 2),
  concentration_minimum integer not null check (concentration_minimum >= 2),
  concentration_percent integer not null check (concentration_percent between 1 and 100),
  play_window_seconds integer not null check (play_window_seconds between 1 and lookback_seconds),
  play_minimum integer not null check (play_minimum >= 2),
  revisit_window_seconds integer not null check (revisit_window_seconds between 1 and lookback_seconds),
  revisit_minimum integer not null check (revisit_minimum >= 2),
  clock_tolerance_seconds integer not null check (clock_tolerance_seconds between 0 and 300),
  delay_seconds integer not null check (delay_seconds > 0)
);
create unique index development_pattern_settings_active_idx
  on private.development_pattern_settings(active) where active;
alter table private.development_pattern_settings enable row level security;
revoke all on private.development_pattern_settings from public, anon, authenticated, service_role;
insert into private.development_pattern_settings values (1, true, 86400, 600, 20, 20, 90, 300, 20, 600, 5, 120, 600);

create index development_events_pattern_window_idx
  on public.development_events(project_id, occurred_at desc)
  where source = 'system_auto' and kind in ('script.changed', 'play.entered', 'script.content_revisited');

create function private.development_patterns(p_project_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  with settings as (
    select s.*, statement_timestamp() as ends_at,
      statement_timestamp() - make_interval(secs => lookback_seconds) as starts_at
    from private.development_pattern_settings s where active
  ), candidates as materialized (
    select e.id, e.kind, e.asset_ref, e.occurred_at,
      e.occurred_at > s.ends_at or e.occurred_at > e.received_at + make_interval(secs => s.clock_tolerance_seconds) as excluded,
      e.received_at - e.occurred_at > make_interval(secs => s.delay_seconds) as delayed
    from settings s join public.development_events e on e.project_id = p_project_id
    where e.source = 'system_auto' and e.kind in ('script.changed', 'play.entered', 'script.content_revisited')
      and e.occurred_at >= s.starts_at
      and e.occurred_at <= s.ends_at + interval '5 minutes'
  ), coverage as (
    select count(*) filter (where not excluded and kind = 'script.changed') as edits,
      count(*) filter (where not excluded and kind = 'script.changed' and asset_ref is not null) as identifiable,
      count(*) filter (where not excluded and kind = 'play.entered') as plays,
      count(*) filter (where not excluded and kind = 'script.content_revisited' and asset_ref is not null) as revisits,
      count(*) filter (where not excluded and delayed) as delayed,
      count(*) filter (where excluded) as clock_excluded
    from candidates
  ), intervals as (
    select e.kind, e.occurred_at - lag(e.occurred_at, case e.kind
        when 'script.changed' then s.edit_minimum - 1
        when 'play.entered' then s.play_minimum - 1
        else s.revisit_minimum - 1 end)
      over (partition by e.kind, case when e.kind <> 'play.entered' then e.asset_ref end
        order by e.occurred_at, e.id) as span
    from candidates e cross join settings s
    where not e.excluded and (e.kind = 'play.entered' or e.asset_ref is not null)
  ), matches as (
    select bool_or(span <= make_interval(secs => s.edit_window_seconds)) filter (where kind = 'script.changed') as edits,
      bool_or(span <= make_interval(secs => s.play_window_seconds)) filter (where kind = 'play.entered') as plays,
      bool_or(span <= make_interval(secs => s.revisit_window_seconds)) filter (where kind = 'script.content_revisited') as revisits
    from intervals cross join settings s
  ), concentration as (
    select max(edits) as largest from (
      select count(*) as edits from candidates
      where not excluded and kind = 'script.changed' and asset_ref is not null
      group by asset_ref
    ) scripts
  )
  select jsonb_build_object(
    'version', s.version, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
    'total_changes', c.edits, 'identifiable_changes', c.identifiable,
    'identifiable_percent', round(100.0 * c.identifiable / nullif(c.edits, 0), 1),
    'delayed_events', c.delayed, 'clock_excluded_events', c.clock_excluded,
    'rules', jsonb_build_object(
      'rapid_edits', case when c.identifiable < s.edit_minimum then 'insufficient_data'
        when m.edits then 'observed' else 'not_observed' end,
      'edit_concentration', case when c.identifiable < s.concentration_minimum then 'insufficient_data'
        when 100.0 * k.largest >= s.concentration_percent * c.identifiable::numeric then 'observed' else 'not_observed' end,
      'rapid_play', case when c.plays < s.play_minimum then 'insufficient_data'
        when m.plays then 'observed' else 'not_observed' end,
      'content_revisits', case when c.revisits < s.revisit_minimum then 'insufficient_data'
        when m.revisits then 'observed' else 'not_observed' end
    )
  ) from settings s cross join coverage c cross join matches m cross join concentration k;
$$;
revoke all on function private.development_patterns(uuid) from public, anon, authenticated, service_role;

-- Retain the original public-project and consent gate for every overview field.
alter function public.public_development_overview(uuid) set schema private;
revoke all on function private.public_development_overview(uuid) from public, anon, authenticated, service_role;

create function public.public_development_overview(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with existing as materialized (select private.public_development_overview(p_project_id) as overview)
  select overview || jsonb_build_object('patterns', coalesce(private.development_patterns(p_project_id), '"not_available"'::jsonb))
  from existing where overview is not null;
$$;
revoke all on function public.public_development_overview(uuid) from public, anon, authenticated, service_role;
grant execute on function public.public_development_overview(uuid) to anon, authenticated;

commit;
