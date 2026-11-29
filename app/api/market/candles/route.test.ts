import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const originalToken = process.env.VELTRIX_INGEST_TOKEN;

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

const validCandle = {
  timeUtc: "2026-11-29T00:00:00.000Z",
  open: 4200,
  high: 4202,
  low: 4198,
  close: 4201,
  tickVolume: 125,
  spreadPoints: 25,
  isComplete: true,
};

afterEach(() => {
  vi.restoreAllMocks();
  if (originalToken === undefined) delete process.env.VELTRIX_INGEST_TOKEN;
  else process.env.VELTRIX_INGEST_TOKEN = originalToken;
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
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1",
      candles: [validCandle, validCandle],
    }, "test-secret"));
    expect(response.status).toBe(400);
  });

  it("rejects oversized requests", async () => {
    process.env.VELTRIX_INGEST_TOKEN = "test-secret";
    const response = await POST(request({
      symbol: "XAUUSD", timeframe: "M1", candles: [],
    }, "test-secret", "1000001"));
    expect(response.status).toBe(413);
  });
});
