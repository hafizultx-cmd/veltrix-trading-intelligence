import { describe, expect, it } from "vitest";
import { analyzeMarketStructure } from "./market-structure";
import type { PriceCandle } from "../indicators/moving-average";

function make(highs: number[], lows: number[], closes: number[]): PriceCandle[] {
  return highs.map((high, i) => ({ time: 1000 + i, open: closes[i], high, low: lows[i], close: closes[i] }));
}

describe("analyzeMarketStructure", () => {
  it("only confirms pivots after the configured right-side candles", () => {
    const candles = make([10, 12, 16, 12, 11], [7, 6, 5, 6, 7], [9, 11, 15, 11, 10]);
    expect(analyzeMarketStructure(candles.slice(0, 4), { leftBars: 2, rightBars: 2 }).swings).toHaveLength(0);
    const result = analyzeMarketStructure(candles, { leftBars: 2, rightBars: 2 });
    expect(result.latestConfirmedHigh?.index).toBe(2);
    expect(result.latestConfirmedHigh?.confirmedAt).toBe(4);
  });

  it("identifies a close above a confirmed swing high as a bullish break", () => {
    const candles = make(
      [10, 12, 16, 12, 11, 12, 13, 18, 14, 13],
      [7, 6, 5, 6, 7, 8, 9, 10, 11, 12],
      [9, 11, 15, 11, 10, 11, 12, 17, 13, 12],
    );
    const result = analyzeMarketStructure(candles, { leftBars: 1, rightBars: 1 });
    expect(result.events.some(e => e.kind === "bullish-bos" || e.kind === "bullish-choch")).toBe(true);
    expect(result.bias).toBe("bullish");
  });

  it("classifies confirmed swing boundaries without a break as range", () => {
    const candles = make(
      [10, 12, 10, 11, 10, 11],
      [7, 6, 7, 6, 7, 6],
      [9, 10, 9, 10, 9, 10],
    );
    const result = analyzeMarketStructure(candles, { leftBars: 1, rightBars: 1 });
    expect(result.latestConfirmedHigh).not.toBeNull();
    expect(result.latestConfirmedLow).not.toBeNull();
    expect(result.bias).toBe("range");
  });

  it("rejects unordered candles and invalid pivot configuration", () => {
    const candles = make([10, 11], [8, 7], [9, 10]);
    expect(() => analyzeMarketStructure([...candles].reverse())).toThrow(/oldest-to-newest/);
    expect(() => analyzeMarketStructure(candles, { rightBars: 0 })).toThrow(/positive integers/);
  });
});
