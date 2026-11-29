/**
 * VELTRIX Moving Average calculation engine.
 * Input candles must be chronological (oldest first) and completed/validated by the feed.
 * No future candle values are used in any calculation.
 */
export type MovingAverageMethod = "simple" | "exponential" | "smoothed" | "linear-weighted";
export type AppliedPrice = "close" | "open" | "high" | "low" | "median" | "typical" | "weighted";

export interface PriceCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MovingAveragePoint {
  time: number;
  value: number | null;
}

export interface MovingAverageOptions {
  period: number;
  method: MovingAverageMethod;
  appliedPrice?: AppliedPrice;
  shift?: number;
}

function sourcePrice(candle: PriceCandle, source: AppliedPrice): number {
  switch (source) {
    case "open": return candle.open;
    case "high": return candle.high;
    case "low": return candle.low;
    case "median": return (candle.high + candle.low) / 2;
    case "typical": return (candle.high + candle.low + candle.close) / 3;
    case "weighted": return (candle.high + candle.low + 2 * candle.close) / 4;
    default: return candle.close;
  }
}

function assertCandle(candle: PriceCandle, index: number): void {
  const values = [candle.time, candle.open, candle.high, candle.low, candle.close];
  if (!values.every(Number.isFinite)) throw new Error(`Invalid candle at index ${index}: values must be finite.`);
  if (candle.high < candle.low || candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close)) {
    throw new Error(`Invalid OHLC range at index ${index}.`);
  }
}

/**
 * Returns one point per input candle. Positive shift moves values toward later
 * chart indices; negative shift moves them earlier. Values shifted outside the
 * available chart window are discarded rather than wrapped.
 */
export function calculateMovingAverage(
  candles: PriceCandle[],
  options: MovingAverageOptions,
): MovingAveragePoint[] {
  const { period, method, shift = 0, appliedPrice = "close" } = options;
  if (!Number.isInteger(period) || period < 1) throw new Error("Moving Average period must be a positive integer.");
  if (!Number.isInteger(shift)) throw new Error("Moving Average shift must be an integer.");
  if (!["simple", "exponential", "smoothed", "linear-weighted"].includes(method)) throw new Error("Unsupported Moving Average method.");

  candles.forEach(assertCandle);
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) throw new Error("Candles must be ordered oldest-to-newest with strictly increasing timestamps.");
  }

  const prices = candles.map(c => sourcePrice(c, appliedPrice));
  const raw: Array<number | null> = Array(candles.length).fill(null);

  if (method === "simple") {
    let sum = 0;
    prices.forEach((price, i) => {
      sum += price;
      if (i >= period) sum -= prices[i - period];
      if (i >= period - 1) raw[i] = sum / period;
    });
  } else if (method === "linear-weighted") {
    const denominator = (period * (period + 1)) / 2;
    for (let i = period - 1; i < prices.length; i++) {
      let weightedSum = 0;
      for (let j = 0; j < period; j++) weightedSum += prices[i - period + 1 + j] * (j + 1);
      raw[i] = weightedSum / denominator;
    }
  } else if (prices.length >= period) {
    const seed = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
    raw[period - 1] = seed;
    const alpha = 2 / (period + 1);
    for (let i = period; i < prices.length; i++) {
      const previous = raw[i - 1] as number;
      raw[i] = method === "exponential"
        ? previous + alpha * (prices[i] - previous)
        : (previous * (period - 1) + prices[i]) / period;
    }
  }

  const shifted: Array<number | null> = Array(candles.length).fill(null);
  raw.forEach((value, index) => {
    const target = index + shift;
    if (value !== null && target >= 0 && target < shifted.length) shifted[target] = value;
  });
  return candles.map((candle, index) => ({ time: candle.time, value: shifted[index] }));
}
