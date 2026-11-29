import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const staleAfterMs = 90_000;

function isFresh(value: unknown, now: number): value is string {
  if (typeof value !== "string") return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && now - timestamp >= 0 && now - timestamp <= staleAfterMs;
}

export async function GET() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ingestConfigured = Boolean(process.env.VELTRIX_INGEST_TOKEN);
  const storageConfigured = Boolean(url && serviceRoleKey);

  if (!url || !serviceRoleKey) {
    return NextResponse.json({
      storageConfigured,
      storageReachable: false,
      marketTablesAvailable: false,
      ingestConfigured,
      publisherConnected: false,
      quoteFresh: false,
      brokerSymbol: null,
      lastTickUtc: null,
      lastSyncUtc: null,
      checkedAtUtc: new Date().toISOString(),
      message: "Server-side Supabase configuration is incomplete.",
    }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const response = await fetch(
      `${url}/rest/v1/market_feed_status?select=symbol,connected,last_tick_utc,last_successful_sync_utc&order=updated_at.desc&limit=1`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
    );

    if (!response.ok) {
      return NextResponse.json({
        storageConfigured: true,
        storageReachable: true,
        marketTablesAvailable: false,
        ingestConfigured,
        publisherConnected: false,
        quoteFresh: false,
        brokerSymbol: null,
        lastTickUtc: null,
        lastSyncUtc: null,
        checkedAtUtc: new Date().toISOString(),
        message: response.status === 404
          ? "Market data table is missing. Apply migration 001_market_data.sql."
          : "Supabase is reachable, but the market status query failed.",
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const rows = await response.json() as Array<{
      symbol?: string;
      connected?: boolean;
      last_tick_utc?: string | null;
      last_successful_sync_utc?: string | null;
    }>;
    const status = rows[0];
    const now = Date.now();
    const publisherConnected = Boolean(
      status?.connected && isFresh(status.last_successful_sync_utc, now),
    );

    return NextResponse.json({
      storageConfigured: true,
      storageReachable: true,
      marketTablesAvailable: true,
      ingestConfigured,
      publisherConnected,
      quoteFresh: isFresh(status?.last_tick_utc, now),
      brokerSymbol: status?.symbol ?? null,
      lastTickUtc: status?.last_tick_utc ?? null,
      lastSyncUtc: status?.last_successful_sync_utc ?? null,
      checkedAtUtc: new Date().toISOString(),
      message: null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({
      storageConfigured: true,
      storageReachable: false,
      marketTablesAvailable: false,
      ingestConfigured,
      publisherConnected: false,
      quoteFresh: false,
      brokerSymbol: null,
      lastTickUtc: null,
      lastSyncUtc: null,
      checkedAtUtc: new Date().toISOString(),
      message: "Supabase health check timed out or could not connect.",
    }, { headers: { "Cache-Control": "no-store" } });
  }
}
