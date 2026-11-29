import { describe, expect, it } from "vitest";
import { calculateMovingAverage, type PriceCandle } from "./moving-average";

const candles: PriceCandle[] = [10, 20, 30, 40].map((close, index) => ({
  time: 1000 + index * 60,
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
}));

describe("calculateMovingAverage", () => {
  it("calculates SMA and leaves warm-up values empty", () => {
    const result = calculateMovingAverage(candles, { period: 2, method: "simple" });
    expect(result.map(p => p.value)).toEqual([null, 15, 25, 35]);
  });

  it("calculates EMA with SMA seed and recursive smoothing", () => {
    const result = calculateMovingAverage(candles, { period: 2, method: "exponential" });
    expect(result[1].value).toBe(15);
    expect(result[2].value).toBeCloseTo(25);
    expect(result[3].value).toBeCloseTo(35);
  });

  it("calculates SMMA and LWMA", () => {
    const smma = calculateMovingAverage(candles, { period: 2, method: "smoothed" });
    const lwma = calculateMovingAverage(candles, { period: 2, method: "linear-weighted" });
    expect(smma[2].value).toBe(22.5);
    expect(lwma[1].value).toBeCloseTo(16.6666667);
  });

  it("supports applied price and positive shift", () => {
    const result = calculateMovingAverage(candles, {
      period: 1, method: "simple", appliedPrice: "high", shift: 1,
    });
    expect(result[0].value).toBeNull();
    expect(result[1].value).toBe(12);
    expect(result[3].value).toBe(32);
  });

  it("rejects non-chronological candles and invalid periods", () => {
    expect(() => calculateMovingAverage([...candles].reverse(), { period: 2, method: "simple" })).toThrow(/oldest-to-newest/);
    expect(() => calculateMovingAverage(candles, { period: 0, method: "simple" })).toThrow(/positive integer/);
  });

  it("rejects invalid OHLC ranges", () => {
    const invalid = [...candles];
    invalid[1] = { ...invalid[1], high: 1 };
    expect(() => calculateMovingAverage(invalid, { period: 2, method: "simple" })).toThrow(/OHLC/);
  });
});
