# Secure MT5-to-VELTRIX bridge

1. Apply `supabase/migrations/001_market_data.sql` in the dedicated VELTRIX Supabase project.
2. Configure server-only environment variables from `.env.example` in the hosting environment.
3. Generate a long random `VELTRIX_INGEST_TOKEN`; configure the same token on the Windows MT5 host.
4. The connector posts completed candle batches to `POST /api/market/candles` using HTTPS and a Bearer token.
5. The browser reads completed bars from `GET /api/market/candles?timeframe=M5`. The endpoint rejects stale feed state.

The server uses the Supabase service-role key only in server-side code. Never expose it to browser
bundles or commit it. Database RLS is enabled with no direct client policies. The current bridge
is a single shared-token publisher; rotate the token if the Windows host is compromised.

Before distributing a broker feed to students, verify the HFM agreement and applicable market-data
redistribution rights. This implementation does not grant those rights.
