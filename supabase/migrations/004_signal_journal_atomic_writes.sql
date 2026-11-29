-- Atomic server-side signal journal writes.
-- Functions run as the caller; only service_role receives EXECUTE.
-- The API layer must validate lifecycle transitions with signal-journal.ts before RPC.

create or replace function public.create_signal_journal(
  p_signal jsonb,
  p_event jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_event_time timestamptz;
begin
  if p_signal is null or p_event is null then
    raise exception 'Signal and creation event payloads are required.';
  end if;

  if p_signal->>'status' <> 'pending-entry'
     or p_signal->>'entry_price' is not null
     or p_signal->>'entry_time_utc' is not null then
    raise exception 'A new journal record must begin pending-entry without an actual fill.';
  end if;

  if p_event->>'event_type' <> 'created'
     or p_event->>'status_after' <> 'pending-entry'
     or p_event->>'status_before' is not null then
    raise exception 'Creation audit event is invalid.';
  end if;

  v_event_time := (p_event->>'event_time_utc')::timestamptz;
  if v_event_time is distinct from (p_signal->>'signal_time_utc')::timestamptz then
    raise exception 'Creation event time must equal the signal timestamp.';
  end if;

  insert into public.signal_journal (
    id, instrument, direction, setup, grade, status,
    signal_time_utc, entry_time_utc, planned_entry_price, entry_price,
    stop_loss_initial, stop_loss_current, tp1, tp2, tp3, pip_size,
    spread_points, setup_evidence, timeframe_context, risk_snapshot,
    outcome
  ) values (
    (p_signal->>'id')::uuid,
    p_signal->>'instrument',
    p_signal->>'direction',
    p_signal->>'setup',
    p_signal->>'grade',
    'pending-entry',
    (p_signal->>'signal_time_utc')::timestamptz,
    null,
    (p_signal->>'planned_entry_price')::numeric,
    null,
    (p_signal->>'stop_loss_initial')::numeric,
    (p_signal->>'stop_loss_current')::numeric,
    (p_signal->>'tp1')::numeric,
    (p_signal->>'tp2')::numeric,
    (p_signal->>'tp3')::numeric,
    (p_signal->>'pip_size')::numeric,
    nullif(p_signal->>'spread_points','')::integer,
    coalesce(p_signal->'setup_evidence','{}'::jsonb),
    coalesce(p_signal->'timeframe_context','{}'::jsonb),
    coalesce(p_signal->'risk_snapshot','{}'::jsonb),
    'open'
  )
  returning id into v_id;

  insert into public.signal_journal_events (
    signal_id, event_type, event_time_utc, price,
    status_before, status_after, details
  ) values (
    v_id, 'created', v_event_time, null, null, 'pending-entry',
    coalesce(p_event->'details','{}'::jsonb)
  );

  return v_id;
end;
$$;

create or replace function public.apply_signal_journal_event(
  p_signal_id uuid,
  p_expected_status text,
  p_next_signal jsonb,
  p_event jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current_status text;
  v_signal_time timestamptz;
  v_last_event_time timestamptz;
  v_event_time timestamptz;
  v_next_status text;
  v_event_type text;
begin
  if p_signal_id is null or p_next_signal is null or p_event is null then
    raise exception 'Signal ID, next state and event payload are required.';
  end if;

  select status, signal_time_utc
    into v_current_status, v_signal_time
  from public.signal_journal
  where id = p_signal_id
  for update;

  if not found then
    raise exception 'Signal journal record not found.';
  end if;

  if v_current_status is distinct from p_expected_status then
    raise exception 'Signal status changed concurrently; reload before applying this event.';
  end if;

  v_event_type := p_event->>'event_type';
  v_event_time := (p_event->>'event_time_utc')::timestamptz;
  v_next_status := p_next_signal->>'status';

  if v_event_type is null or v_event_type not in (
    'entry-confirmed','tp1','tp2','tp3','stop-loss','stop-trail',
    'cancelled','ambiguous','manual-resolution'
  ) then
    raise exception 'Unsupported journal lifecycle event type.';
  end if;

  if p_event->>'status_before' is distinct from v_current_status
     or p_event->>'status_after' is distinct from v_next_status then
    raise exception 'Audit event status transition does not match the locked journal state.';
  end if;

  if v_event_time < v_signal_time then
    raise exception 'Journal event cannot precede the signal timestamp.';
  end if;

  select max(event_time_utc) into v_last_event_time
  from public.signal_journal_events
  where signal_id = p_signal_id;

  if v_last_event_time is not null and v_event_time < v_last_event_time then
    raise exception 'Journal events must be chronological.';
  end if;

  if (p_next_signal->>'id')::uuid is distinct from p_signal_id then
    raise exception 'Signal identity cannot be changed.';
  end if;

  update public.signal_journal
  set
    status = v_next_status,
    entry_time_utc = nullif(p_next_signal->>'entry_time_utc','')::timestamptz,
    planned_entry_price = (p_next_signal->>'planned_entry_price')::numeric,
    entry_price = nullif(p_next_signal->>'entry_price','')::numeric,
    stop_loss_current = (p_next_signal->>'stop_loss_current')::numeric,
    exit_price = nullif(p_next_signal->>'exit_price','')::numeric,
    realised_gross_pips = nullif(p_next_signal->>'realised_gross_pips','')::numeric,
    realised_net_pips = nullif(p_next_signal->>'realised_net_pips','')::numeric,
    realised_r = nullif(p_next_signal->>'realised_r','')::numeric,
    outcome = p_next_signal->>'outcome',
    updated_at = pg_catalog.now()
  where id = p_signal_id;

  insert into public.signal_journal_events (
    signal_id, event_type, event_time_utc, price,
    status_before, status_after, details
  ) values (
    p_signal_id,
    v_event_type,
    v_event_time,
    nullif(p_event->>'price','')::numeric,
    v_current_status,
    v_next_status,
    coalesce(p_event->'details','{}'::jsonb)
  );

  return pg_catalog.jsonb_build_object(
    'signal_id', p_signal_id,
    'status', v_next_status,
    'event_time_utc', v_event_time
  );
end;
$$;

revoke all on function public.create_signal_journal(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.apply_signal_journal_event(uuid,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.create_signal_journal(jsonb,jsonb) to service_role;
grant execute on function public.apply_signal_journal_event(uuid,text,jsonb,jsonb) to service_role;
