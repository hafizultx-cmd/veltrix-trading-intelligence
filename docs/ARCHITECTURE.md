# Architecture and Security

## Proposed architecture

1. HFM MT5 terminal provides the authorised market feed.
2. A Python connector on a Windows PC or Windows VPS reads symbol metadata, ticks and completed OHLC bars.
3. A secure ingestion API validates, timestamps and stores market data.
4. Analysis services calculate confirmed structure, zones and setup evidence.
5. Signal services create and update auditable signal events.
6. Next.js web application presents one shared chart and signal stream.
7. Supabase PostgreSQL stores users, roles, market data references, zones, signals, events and analytics.

The iPhone accesses the web application; it does not host the MT5 Python connector.

## Suggested application boundaries

- apps/web — Next.js frontend and server routes.
- services/mt5-connector — MT5 read-only integration.
- services/analysis-engine — chronological structure and setup calculations.
- services/signal-engine — validation, lifecycle and event generation.
- packages/shared-types — shared schemas and contracts.
- supabase/migrations — version-controlled database schema and policies.
- docs — product, strategy, security and operational documentation.

## Data integrity

- Store timestamps in UTC; convert for display.
- Persist the actual broker symbol discovered in Market Watch; do not assume XAUUSD suffix.
- Read digits, point, tick size, tick value and contract specifications from MT5 symbol metadata.
- Track connection state, last tick, last completed M5 candle, spread and ingestion delay.
- If the feed is stale or disconnected, stop creating new signals and show an explicit stale-data state.
- Do not fabricate candles, prices or signals.
- Preserve signal event history for auditability.

## Security controls

- No secrets or credentials in source control.
- Keep service credentials server-side.
- Apply least-privilege access and server-side role checks.
- Students must not modify strategy configuration, signals, accounts or system settings.
- Validate and rate-limit ingestion endpoints.
- Log administrative changes and signal state transitions.
- Use database row-level security for user-scoped records and carefully designed shared read-only policies.

## Public repository policy

This repository is public. Commit only source code, non-sensitive specifications, sample configuration and synthetic test fixtures. Never commit live broker data, credentials, personal student data, production database dumps or proprietary material without permission.

## Broker data licensing

Before distributing HFM-derived data or signals to students, verify the broker's current terms and any applicable data redistribution restrictions. If the intended shared feed is not permitted, use a properly licensed market-data source or an approved per-user connection model.

## Not in initial scope

- Automatic order placement or account trading.
- Claims of guaranteed returns or signal accuracy.
- Access to private TradingView account layouts.
- Redistribution of broker data without permission.
