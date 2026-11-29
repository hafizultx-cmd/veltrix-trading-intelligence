-- Broker-specific price precision and live quote snapshot.
-- This is separate from completed candle spread_points, which is historical bar data.
create table if not exists public.market_symbol_quotes (
  symbol text primary key,
  digits smallint not null check (digits between 0 and 12),
  point double precision not null check (point > 0 and point < 'Infinity'::double precision),
  trade_tick_size double precision not null check (trade_tick_size > 0 and trade_tick_size < 'Infinity'::double precision),
  trade_tick_value double precision not null check (trade_tick_value >= 0 and trade_tick_value < 'Infinity'::double precision),
  bid double precision,
  ask double precision,
  live_spread_points double precision,
  tick_time_utc timestamptz,
  updated_at timestamptz not null default now(),
  check ((bid is null and ask is null and live_spread_points is null) or
         (bid is not null and ask is not null and bid > 0 and ask >= bid and
          live_spread_points is not null and live_spread_points >= 0))
);

create index if not exists market_symbol_quotes_updated
  on public.market_symbol_quotes (updated_at desc);

alter table public.market_symbol_quotes enable row level security;
-- No client policies: browser access remains mediated by the server API.
