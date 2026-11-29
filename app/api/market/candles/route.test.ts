import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const originalToken = process.env.VELTRIX_INGEST_TOKEN;
const validCandle = {
  timeUtc: new Date(Date.now() - 60_000).toISOString(),
  open: 4200,
  high: 4202,
  low: 4198,
  close: 4201,
  tickVolume: 125,
  spreadPoints: 25,
  isComplete: true,
};

function request(body: unknown, token?: string, contentLength?: string) {
  return new NextRequest("http://localhost/api/market/candles", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(contentLength ? { "content-length": contentLength } : {}),
    },
    body: JSON.stringify(body),
  });
}

function rawRequest(body: string, token = "test-secret") {
  return new NextRequest("http://localhost/api/market/candles", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalToken === undefined) delete process.env.VELTRIX_INGEST_TOKEN;
  else process.env.VELTRIX_INGEST_TOKEN = originalToken;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});

describe("MT5 market candle ingestion", () => {
  it("rejects requests without the publisher token", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({ symbol: "XAUUSD", timeframe: "M1", candles: [] }));
    expect(response.status).toBe(401);
  });

  it("rejects non-positive OHLC prices before contacting storage", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [{ ...validCandle, close: 0 }],
    }, "test-secret"));
    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects inconsistent OHLC high and low values", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [{ ...validCandle, high: 4199 }],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects fractional volume and spread fields", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [{ ...validCandle, tickVolume: 1.5 }],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects an unfinished candle", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [{ ...validCandle, isComplete: false }],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects duplicate or out-of-order timestamps", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const first = { ...validCandle, timeUtc: new Date(Date.now() - 120_000).toISOString() };
    const second = { ...validCandle, timeUtc: first.timeUtc };
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [first, second],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects a completed-candle timestamp that does not match the newest bar", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      lastCompletedCandleUtc: new Date(Date.now() - 30_000).toISOString(),
      candles: [validCandle],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects candle timestamps more than two minutes in the future", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      candles: [{ ...validCandle, timeUtc: new Date(Date.now() + 180_000).toISOString() }],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects malformed JSON", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(rawRequest("{invalid-json"));
    expect(response.status).toBe(400);
  });

  it("rejects oversized requests using the declared content length", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1", candles: [],
    }, "test-secret", "1000001"));
    expect(response.status).toBe(413);
  });

  it("rejects oversized streamed bodies even without a content-length header", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      candles: [],
      extra: "x".repeat(1_000_100),
    }, "test-secret"));
    expect(response.status).toBe(413);
  });

  it("stores a valid completed M1 candle and refreshes feed status", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1", candles: [validCandle],
    }, "test-secret"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      accepted: 1,
      heartbeat: false,
      healthUpdated: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("market_candles");
    expect(String(fetchMock.mock.calls[1][0])).toContain("market_feed_status");
  });

  it("accepts an empty M1 heartbeat without inserting candle rows", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      lastCompletedCandleUtc: new Date(Date.now() - 60_000).toISOString(),
      candles: [],
    }, "test-secret"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      accepted: 0,
      heartbeat: true,
      healthUpdated: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("market_feed_status");
  });

  it("stores broker precision and computes live spread using the broker point size", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      candles: [],
      symbolQuote: {
        digits: 3,
        point: 0.001,
        tradeTickSize: 0.001,
        tradeTickValue: 1,
        bid: 2650.125,
        ask: 2650.145,
        tickTimeUtc: new Date(Date.now() - 1_000).toISOString(),
      },
    }, "test-secret"));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("market_symbol_quotes");
    const stored = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(stored.live_spread_points).toBeCloseTo(20, 8);
    expect(stored.digits).toBe(3);
    expect(stored.point).toBe(0.001);
  });

  it("rejects invalid broker precision metadata before contacting storage", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const response = await POST(request({
      symbol: "XAUUSD",
      timeframe: "M1",
      candles: [],
      symbolQuote: {
        digits: 3,
        point: 0,
        tradeTickSize: 0.001,
        tradeTickValue: 1,
        bid: 2650.125,
        ask: 2650.145,
        tickTimeUtc: null,
      },
    }, "test-secret"));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});