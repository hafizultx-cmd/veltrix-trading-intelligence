import { NextResponse } from "next/server";

/**
 * Feed gateway placeholder. Returns an explicit disconnected response until
 * the Windows MT5 host securely publishes validated candle data.
 * Never returns synthetic or hard-coded price candles.
 */
export async function GET() {
  return NextResponse.json(
    { connected: false, candles: [], message: "MT5 feed gateway is not configured. Connect the authorised Windows MT5 bridge before charting." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
