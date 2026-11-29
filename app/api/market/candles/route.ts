import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const timeframes = new Set(["M1", "M5", "M15", "M30", "H1", "H4"]);
const staleAfterMs = 90_000;

function authorised(request: NextRequest): boolean {
  const expected = process.env.VELTRIX_INGEST_TOKEN;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ""), key };
}

async function db(path: string, init: RequestInit = {}) {
  const config = supabaseConfig();
  if (!config) throw new Error("Market data storage is not configured.");
  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Market data storage error (${response.status}).`);
  return response.status === 204 ? null : response.json();
}

export async function POST(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ message: "Unauthorised feed publisher." }, { status: 401 });
  try {
    const body = await request.json();
    if (typeof body.symbol !== "string" || !body.symbol.toUpperCase().startsWith("XAUUSD")) {
      return NextResponse.json({ message: "Only the configured XAUUSD instrument is accepted." }, { status: 400 });
    }
    if (!timeframes.has(body.timeframe) || !Array.isArray(body.candles) || body.candles.length > 500) {
      return NextResponse.json({ message: "Invalid timeframe or candle batch." }, { status: 400 });
    }
    const rows = body.candles.map((c: any) => {
      const values = [c.timeUtc, c.open, c.high, c.low, c.close, c.tickVolume, c.spreadPoints];
      if (!values.every((v: unknown) => v !== undefined && v !== null) ||
          !Number.isFinite(Date.parse(c.timeUtc)) ||
          ![c.open,c.high,c.low,c.close,c.tickVolume,c.spreadPoints].every(Number.isFinite) ||
          c.high < Math.max(c.open,c.close) || c.low > Math.min(c.open,c.close) || c.high < c.low) {
        throw new Error("Invalid candle record.");
      }
      return {
        symbol: body.symbol,
        timeframe: body.timeframe,
        time_utc: new Date(c.timeUtc).toISOString(),
        open: c.open, high: c.high, low: c.low, close: c.close,
        tick_volume: c.tickVolume, spread_points: c.spreadPoints,
        is_complete: c.isComplete === true,
        received_at: new Date().toISOString(),
      };
    });
    if (!rows.length) return NextResponse.json({ accepted: 0 });
    await db("market_candles?on_conflict=symbol,timeframe,time_utc", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    await db("market_feed_status?on_conflict=symbol", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        symbol: body.symbol,
        connected: true,
        last_tick_utc: body.lastTickUtc ?? null,
        last_completed_candle_utc: rows.filter((r: any) => r.is_complete).at(-1)?.time_utc ?? null,
        last_successful_sync_utc: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });
    return NextResponse.json({ accepted: rows.length });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Feed ingest failed." }, { status: 400 });
  }
}

export async function GET(request: NextRequest) {
  const timeframe = request.nextUrl.searchParams.get("timeframe") ?? "M5";
  if (!timeframes.has(timeframe)) return NextResponse.json({ connected: false, candles: [], message: "Unsupported timeframe." }, { status: 400 });
  try {
    const requestedSymbol = request.nextUrl.searchParams.get("symbol");
    const statusQuery = requestedSymbol
      ? `market_feed_status?symbol=eq.${encodeURIComponent(requestedSymbol)}&select=*&limit=1`
      : "market_feed_status?symbol=like.XAUUSD*&select=*&order=updated_at.desc&limit=1";
    const statusRows = await db(statusQuery);
    const status = statusRows?.[0];
    const symbol = requestedSymbol ?? status?.symbol ?? "XAUUSD";
    const stale = !status?.last_successful_sync_utc || Date.now() - Date.parse(status.last_successful_sync_utc) > staleAfterMs;
    if (!status?.connected || stale) {
      return NextResponse.json({ connected: false, candles: [], message: stale ? "Market feed is stale or has not connected." : "Market feed is disconnected." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const candles = await db(`market_candles?symbol=eq.${encodeURIComponent(symbol)}&timeframe=eq.${timeframe}&is_complete=eq.true&select=time_utc,open,high,low,close&order=time_utc.asc&limit=500`);
    return NextResponse.json({
      connected: true,
      candles: candles.map((c: any) => ({ time: Math.floor(Date.parse(c.time_utc) / 1000), open: c.open, high: c.high, low: c.low, close: c.close })),
      lastSyncUtc: status.last_successful_sync_utc,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ connected: false, candles: [], message: error instanceof Error ? error.message : "Market data unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
