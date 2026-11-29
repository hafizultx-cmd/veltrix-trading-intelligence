import { describe, expect, it } from "vitest";
import { detectSupportResistance } from "./support-resistance";
import type { PriceCandle } from "../indicators/moving-average";

function candlesFrom(highs: number[], lows: number[], closes: number[] = highs.map((h, i) => (h + lows[i]) / 2)): PriceCandle[] {
  return highs.map((high, i) => ({
    time: 1_700_000_000 + i * 60,
    open: closes[i],
    high,
    low: lows[i],
    close: closes[i],
  }));
}

describe("detectSupportResistance", () => {
  it("does not expose a pivot before right-side confirmation candles exist", () => {
    const candles = candlesFrom([10, 11, 15, 12, 11, 10], [8, 7, 6, 7, 8, 9]);
    const early = detectSupportResistance(candles.slice(0, 4), {
      leftBars: 2, rightBars: 2, tolerance: 0.5, minRejectionDistance: 0.1,
    });
    const confirmed = detectSupportResistance(candles.slice(0, 5), {
      leftBars: 2, rightBars: 2, tolerance: 0.5, minRejectionDistance: 0.1,
    });
    expect(early.some(z => z.side === "resistance")).toBe(false);
    expect(confirmed.some(z => z.side === "resistance")).toBe(true);
  });

  it("classifies one, two and three independent rejection events", () => {
    const highs = [10, 12, 15, 12, 10, 11, 15, 12, 10, 11, 15, 12, 10];
    const lows = highs.map(() => 5);
    const closes = highs.map((h, i) => i === 3 || i === 7 || i === 11 ? 10 : h - 0.2);
    const zones = detectSupportResistance(candlesFrom(highs, lows, closes), {
      leftBars: 1, rightBars: 1, tolerance: 0.25, minBarsBetweenTests: 3,
      minRejectionDistance: 1,
    });
    const resistance = zones.find(z => z.side === "resistance");
    expect(resistance?.tests).toBe(3);
    expect(resistance?.independentRejections).toBe(3);
    expect(resistance?.strength).toBe("established");
  });

  it("rejects invalid price-distance settings and unordered candles", () => {
    const candles = candlesFrom([10, 11, 12], [8, 7, 6]);
    expect(() => detectSupportResistance(candles, { tolerance: 0 })).toThrow(/positive price distance/);
    const reversed = [...candles].reverse();
    expect(() => detectSupportResistance(reversed)).toThrow(/oldest-to-newest/);
  });
});
