import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const timeframes = new Set(["M1", "M5", "M15", "M30", "H1", "H4"]);
const staleAfterMs = 90_000;
const maxPayloadBytes = 1_000_000;

class PayloadTooLargeError extends Error {}

async function readLimitedBody(request: NextRequest): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxPayloadBytes) {
        await reader.cancel();
        throw new PayloadTooLargeError("Feed payload exceeds the 1 MB limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

interface IncomingCandle {
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  tickVolume: number;
  spreadPoints: number;
  isComplete?: boolean;
}

interface IncomingSymbolQuote {
  digits: number;
  point: number;
  tradeTickSize: number;
  tradeTickValue: number;
  bid: number | null;
  ask: number | null;
  tickTimeUtc: string | null;
}

interface IngestBody {
  symbol: string;
  timeframe: string;
  candles: IncomingCandle[];
  lastTickUtc?: string | null;
  lastCompletedCandleUtc?: string | null;
  symbolQuote?: IncomingSymbolQuote;
}

interface FeedStatus {
  symbol: string;
  connected: boolean;
  last_tick_utc: string | null;
  last_completed_candle_utc: string | null;
  last_successful_sync_utc: string | null;
}

interface StoredCandle {
  time_utc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  spread_points: number;
}

interface StoredSymbolQuote {
  digits: number;
  point: number;
  trade_tick_size: number;
  trade_tick_value: number;
  bid: number | null;
  ask: number | null;
  live_spread_points: number | null;
  tick_time_utc: string | null;
  updated_at: string;
}

function isFreshTimestamp(value: string | null, nowMs: number): boolean {
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) &&
    nowMs - timestamp >= 0 &&
    nowMs - timestamp <= staleAfterMs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIncomingCandle(value: unknown): value is IncomingCandle {
  if (!isRecord(value)) return false;
  const numeric = [value.open, value.high, value.low, value.close, value.tickVolume, value.spreadPoints];
  return typeof value.timeUtc === "string" &&
    Number.isFinite(Date.parse(value.timeUtc)) &&
    numeric.every(v => typeof v === "number" && Number.isFinite(v)) &&
    [value.open, value.high, value.low, value.close].every(v => (v as number) > 0) &&
    Number.isSafeInteger(value.tickVolume as number) &&
    Number.isSafeInteger(value.spreadPoints as number) &&
    (value.tickVolume as number) >= 0 &&
    (value.spreadPoints as number) >= 0 &&
    (value.high as number) >= Math.max(value.open as number, value.close as number) &&
    (value.low as number) <= Math.min(value.open as number, value.close as number) &&
    (value.high as number) >= (value.low as number) &&
    value.isComplete === true;
}

function isIncomingSymbolQuote(value: unknown): value is IncomingSymbolQuote {
  if (!isRecord(value)) return false;
  const { digits, point, tradeTickSize, tradeTickValue, bid, ask, tickTimeUtc } = value;
  const validBidAsk = bid === null && ask === null
    ? true
    : typeof bid === "number" && Number.isFinite(bid) && bid > 0 &&
      typeof ask === "number" && Number.isFinite(ask) && ask >= bid;
  return Number.isSafeInteger(digits) && (digits as number) >= 0 && (digits as number) <= 12 &&
    typeof point === "number" && Number.isFinite(point) && point > 0 &&
    typeof tradeTickSize === "number" && Number.isFinite(tradeTickSize) && tradeTickSize > 0 &&
    typeof tradeTickValue === "number" && Number.isFinite(tradeTickValue) && tradeTickValue >= 0 &&
    validBidAsk &&
    (tickTimeUtc === null || (typeof tickTimeUtc === "string" && Number.isFinite(Date.parse(tickTimeUtc))));
}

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

async function db<T>(path: string, init: RequestInit = {}): Promise<T> {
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
  return (response.status === 204 ? null : response.json()) as Promise<T>;
}

export async function POST(request: NextRequest) {
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader && /^\d+$/.test(contentLengthHeader)
    ? Number(contentLengthHeader)
    : 0;
  if (contentLength > maxPayloadBytes) {
    return NextResponse.json({ message: "Feed payload exceeds the 1 MB limit." }, { status: 413 });
  }
  if (!authorised(request)) return NextResponse.json({ message: "Unauthorised feed publisher." }, { status: 401 });
  try {
    const rawText = await readLimitedBody(request);
    const raw: unknown = JSON.parse(rawText);
    if (!isRecord(raw)) return NextResponse.json({ message: "Invalid feed payload." }, { status: 400 });
    const body = raw as unknown as IngestBody;
    if (typeof body.symbol !== "string" || !/^XAUUSD[A-Z0-9._-]*$/i.test(body.symbol)) {
      return NextResponse.json({ message: "Only the configured XAUUSD instrument is accepted." }, { status: 400 });
    }
    if (typeof body.timeframe !== "string" || !timeframes.has(body.timeframe) ||
        !Array.isArray(body.candles) || body.candles.length > 500 ||
        !body.candles.every(isIncomingCandle)) {
      return NextResponse.json({ message: "Invalid timeframe or candle batch." }, { status: 400 });
    }
    if (body.lastTickUtc !== undefined && body.lastTickUtc !== null &&
        (typeof body.lastTickUtc !== "string" || !Number.isFinite(Date.parse(body.lastTickUtc)))) {
      return NextResponse.json({ message: "Invalid last tick timestamp." }, { status: 400 });
    }
    if (body.lastCompletedCandleUtc !== undefined && body.lastCompletedCandleUtc !== null &&
        (typeof body.lastCompletedCandleUtc !== "string" ||
         !Number.isFinite(Date.parse(body.lastCompletedCandleUtc)))) {
      return NextResponse.json({ message: "Invalid last completed candle timestamp." }, { status: 400 });
    }
    const nowMs = Date.now();
    const timestamps = body.candles.map(c => Date.parse(c.timeUtc));
    const lastCompletedMs = body.lastCompletedCandleUtc
      ? Date.parse(body.lastCompletedCandleUtc)
      : null;
    if (lastCompletedMs !== null && lastCompletedMs > nowMs + 120_000) {
      return NextResponse.json({ message: "Last completed candle timestamp is unexpectedly in the future." }, { status: 400 });
    }
    if (timestamps.length > 0 && lastCompletedMs !== null &&
        lastCompletedMs !== timestamps[timestamps.length - 1]) {
      return NextResponse.json({
        message: "Last completed candle timestamp must match the newest candle in the batch.",
      }, { status: 400 });
    }
    if (timestamps.some((time, index) =>
      time > nowMs + 120_000 || (index > 0 && time <= timestamps[index - 1])
    )) {
      return NextResponse.json({
        message: "Completed candle timestamps must be strictly chronological and cannot be in the future.",
      }, { status: 400 });
    }
    if (body.lastTickUtc && Date.parse(body.lastTickUtc) > nowMs + 120_000) {
      return NextResponse.json({ message: "Last tick timestamp is unexpectedly in the future." }, { status: 400 });
    }
    if (body.symbolQuote !== undefined &&
        (body.timeframe !== "M1" || !isIncomingSymbolQuote(body.symbolQuote))) {
      return NextResponse.json({ message: "Invalid broker symbol quote metadata." }, { status: 400 });
    }
    if (body.symbolQuote?.tickTimeUtc &&
        Date.parse(body.symbolQuote.tickTimeUtc) > nowMs + 120_000) {
      return NextResponse.json({ message: "Broker quote timestamp is unexpectedly in the future." }, { status: 400 });
    }

    const rows = body.candles.map(c => ({
      symbol: body.symbol,
      timeframe: body.timeframe,
      time_utc: new Date(c.timeUtc).toISOString(),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      tick_volume: c.tickVolume,
      spread_points: c.spreadPoints,
      is_complete: c.isComplete === true,
      received_at: new Date().toISOString(),
    }));

    if (rows.length) {
      await db<null>("market_candles?on_conflict=symbol,timeframe,time_utc", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows),
      });
    }
    // Broker metadata and live spread are separate from historical candle spread_points.
    // Only the M1 publisher heartbeat writes the latest symbol quote snapshot.
    if (body.symbolQuote) {
      const quote = body.symbolQuote;
      await db<null>("market_symbol_quotes?on_conflict=symbol", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          symbol: body.symbol,
          digits: quote.digits,
          point: quote.point,
          trade_tick_size: quote.tradeTickSize,
          trade_tick_value: quote.tradeTickValue,
          bid: quote.bid,
          ask: quote.ask,
          live_spread_points: quote.bid !== null && quote.ask !== null
            ? (quote.ask - quote.bid) / quote.point
            : null,
          tick_time_utc: quote.tickTimeUtc
            ? new Date(quote.tickTimeUtc).toISOString()
            : null,
          updated_at: new Date().toISOString(),
        }),
      });
    }
    // M1 is the publisher heartbeat. Higher-timeframe batches may arrive even when
    // the M1 stream is stalled, so they must never refresh terminal/feed health.
    if (body.timeframe === "M1") {
      const completedRows = rows.filter(row => row.is_complete);
      await db<null>("market_feed_status?on_conflict=symbol", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          symbol: body.symbol,
          connected: true,
          last_tick_utc: body.lastTickUtc ?? null,
          last_completed_candle_utc: body.lastCompletedCandleUtc
            ? new Date(body.lastCompletedCandleUtc).toISOString()
            : completedRows.at(-1)?.time_utc ?? undefined,
          last_successful_sync_utc: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
    }
    return NextResponse.json({
      accepted: rows.length,
      heartbeat: rows.length === 0,
      healthUpdated: body.timeframe === "M1",
    });
  } catch (error) {
    const status = error instanceof PayloadTooLargeError ? 413 : 400;
    return NextResponse.json({ message: error instanceof Error ? error.message : "Feed ingest failed." }, { status });
  }
}

export async function GET(request: NextRequest) {
  const timeframe = request.nextUrl.searchParams.get("timeframe") ?? "M5";
  if (!timeframes.has(timeframe)) {
    return NextResponse.json({ connected: false, candles: [], message: "Unsupported timeframe." }, { status: 400 });
  }
  try {
    const requestedSymbol = request.nextUrl.searchParams.get("symbol");
    if (requestedSymbol && !/^XAUUSD[A-Z0-9._-]*$/i.test(requestedSymbol)) {
      return NextResponse.json({ connected: false, candles: [], message: "Invalid XAUUSD symbol." }, { status: 400 });
    }
    const statusQuery = requestedSymbol
      ? `market_feed_status?symbol=eq.${encodeURIComponent(requestedSymbol)}&select=*&limit=1`
      : "market_feed_status?symbol=like.XAUUSD*&select=*&order=updated_at.desc&limit=1";
    const statusRows = await db<FeedStatus[]>(statusQuery);
    const status = statusRows[0];
    const symbol = requestedSymbol ?? status?.symbol ?? "XAUUSD";
    const now = Date.now();
    const lastSyncMs = status?.last_successful_sync_utc
      ? Date.parse(status.last_successful_sync_utc)
      : Number.NaN;
    const stale = !Number.isFinite(lastSyncMs) ||
      now - lastSyncMs > staleAfterMs ||
      lastSyncMs - now > staleAfterMs;
    if (!status?.connected || stale) {
      return NextResponse.json({
        connected: false,
        candles: [],
        message: stale ? "Market feed is stale or has not connected." : "Market feed is disconnected.",
      }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const candles = await db<StoredCandle[]>(
      `market_candles?symbol=eq.${encodeURIComponent(symbol)}&timeframe=eq.${timeframe}&is_complete=eq.true&select=time_utc,open,high,low,close,spread_points&order=time_utc.desc&limit=500`,
    );
    // Keep candle viewing operational if the optional metadata migration has not
    // yet been applied to the connected Supabase project.
    let symbolQuote: StoredSymbolQuote | null = null;
    try {
      const quoteRows = await db<StoredSymbolQuote[]>(
        `market_symbol_quotes?symbol=eq.${encodeURIComponent(symbol)}&select=digits,point,trade_tick_size,trade_tick_value,bid,ask,live_spread_points,tick_time_utc,updated_at&limit=1`,
      );
      symbolQuote = quoteRows[0] ?? null;
    } catch {
      symbolQuote = null;
    }
    return NextResponse.json({
      connected: true,
      // Fetch newest closed bars, then restore chronological order for charting.
      candles: candles.reverse().map(c => ({
        time: Math.floor(Date.parse(c.time_utc) / 1000),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
      // Publisher connectivity and quote freshness are deliberately separate:
      // a healthy terminal can be connected while the broker market is closed.
      publisherConnected: true,
      brokerSymbol: symbol,
      latestSpreadPoints: candles.at(-1)?.spread_points ?? null,
      symbolQuote: symbolQuote ? {
        digits: symbolQuote.digits,
        point: symbolQuote.point,
        tradeTickSize: symbolQuote.trade_tick_size,
        tradeTickValue: symbolQuote.trade_tick_value,
        bid: symbolQuote.bid,
        ask: symbolQuote.ask,
        liveSpreadPoints: symbolQuote.live_spread_points,
        tickTimeUtc: symbolQuote.tick_time_utc,
        updatedAt: symbolQuote.updated_at,
      } : null,
      quoteFresh: isFreshTimestamp(status.last_tick_utc, now),
      lastTickUtc: status.last_tick_utc,
      lastCompletedCandleUtc: status.last_completed_candle_utc,
      lastSyncUtc: status.last_successful_sync_utc,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({
      connected: false,
      candles: [],
      message: error instanceof Error ? error.message : "Market data unavailable.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
