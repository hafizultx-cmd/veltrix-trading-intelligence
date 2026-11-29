-- VELTRIX market data storage. Apply in Supabase SQL Editor.
create table if not exists public.market_candles (
  symbol text not null,
  timeframe text not null check (timeframe in ('M1','M5','M15','M30','H1','H4')),
  time_utc timestamptz not null,
  open double precision not null,
  high double precision not null,
  low double precision not null,
  close double precision not null,
  tick_volume bigint not null default 0,
  spread_points integer not null default 0,
  is_complete boolean not null default false,
  received_at timestamptz not null default now(),
  primary key (symbol, timeframe, time_utc),
  check (high >= low and high >= greatest(open, close) and low <= least(open, close))
);
create index if not exists market_candles_lookup on public.market_candles (symbol, timeframe, time_utc desc);

create table if not exists public.market_feed_status (
  symbol text primary key,
  connected boolean not null default false,
  last_tick_utc timestamptz,
  last_completed_candle_utc timestamptz,
  last_successful_sync_utc timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.market_candles enable row level security;
alter table public.market_feed_status enable row level security;
-- No client policies are created. Browser access must be mediated by the server API.
-- Keep SUPABASE_SERVICE_ROLE_KEY and VELTRIX_INGEST_TOKEN server-side only.
