-- VELTRIX immutable signal journal.
-- Apply after 001_market_data.sql. Writes must be mediated by a server-side
-- service-role API; no browser policies are intentionally granted here.

create table if not exists public.signal_journal (
  id uuid primary key,
  instrument text not null check (instrument ~ '^XAUUSD[A-Z0-9._-]*$'),
  direction text not null check (direction in ('buy','sell')),
  setup text not null,
  grade text not null check (grade in ('A','B','countertrend','ungraded')),
  status text not null check (
    status in ('pending-entry','open','tp1','tp2','tp3','stop-loss','cancelled','ambiguous','resolved','closed')
  ),
  signal_time_utc timestamptz not null,
  entry_time_utc timestamptz,
  entry_price numeric(20,8) not null check (entry_price > 0),
  stop_loss_initial numeric(20,8) not null check (stop_loss_initial > 0),
  stop_loss_current numeric(20,8) not null check (stop_loss_current > 0),
  tp1 numeric(20,8) not null check (tp1 > 0),
  tp2 numeric(20,8) not null check (tp2 > 0),
  tp3 numeric(20,8) not null check (tp3 > 0),
  pip_size numeric(20,10) not null check (pip_size > 0),
  spread_points integer,
  setup_evidence jsonb not null default '{}'::jsonb,
  timeframe_context jsonb not null default '{}'::jsonb,
  risk_snapshot jsonb not null default '{}'::jsonb,
  exit_price numeric(20,8),
  realised_gross_pips numeric(20,6),
  realised_net_pips numeric(20,6),
  realised_r numeric(20,6),
  outcome text check (outcome in ('win','loss','break-even','open','ambiguous','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (direction = 'buy' and stop_loss_initial < entry_price and tp1 > entry_price and tp2 > tp1 and tp3 > tp2)
    or
    (direction = 'sell' and stop_loss_initial > entry_price and tp1 < entry_price and tp2 < tp1 and tp3 < tp2)
  ),
  check (
    (direction = 'buy' and stop_loss_current < entry_price)
    or
    (direction = 'sell' and stop_loss_current > entry_price)
  )
);

create index if not exists signal_journal_time_idx
  on public.signal_journal (signal_time_utc desc);
create index if not exists signal_journal_status_time_idx
  on public.signal_journal (status, signal_time_utc desc);
create index if not exists signal_journal_setup_time_idx
  on public.signal_journal (setup, signal_time_utc desc);

-- Append-only audit trail: a row represents one lifecycle event or amendment.
create table if not exists public.signal_journal_events (
  event_id bigint generated always as identity primary key,
  signal_id uuid not null references public.signal_journal(id) on delete restrict,
  event_type text not null check (
    event_type in ('created','entry-confirmed','tp1','tp2','tp3','stop-loss','stop-trail','cancelled','ambiguous','manual-resolution')
  ),
  event_time_utc timestamptz not null,
  price numeric(20,8),
  status_before text,
  status_after text,
  details jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now()
);

create index if not exists signal_journal_events_signal_time_idx
  on public.signal_journal_events (signal_id, event_time_utc, event_id);

create or replace function public.prevent_signal_event_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Signal journal events are append-only; updates and deletes are prohibited.';
end;
$$;

drop trigger if exists signal_events_no_update on public.signal_journal_events;
create trigger signal_events_no_update
  before update or delete on public.signal_journal_events
  for each row execute function public.prevent_signal_event_mutation();

alter table public.signal_journal enable row level security;
alter table public.signal_journal_events enable row level security;
-- No anon/authenticated policies: only trusted server-side service-role code
-- can read or write these tables until owner/student access policies are added.
