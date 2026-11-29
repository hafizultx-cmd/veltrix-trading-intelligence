import type { PriceCandle } from "../indicators/moving-average";

export type SwingKind = "high" | "low";
export type StructureEventKind = "higher-high" | "lower-high" | "higher-low" | "lower-low" | "bullish-bos" | "bearish-bos" | "bullish-choch" | "bearish-choch";
export type MarketBias = "bullish" | "bearish" | "range" | "insufficient-data";

export interface ConfirmedSwing {
  kind: SwingKind;
  index: number;
  confirmedAt: number;
  time: number;
  price: number;
}

export interface StructureEvent {
  kind: StructureEventKind;
  index: number;
  time: number;
  level: number;
  referenceSwingIndex: number;
}

export interface MarketStructureResult {
  bias: MarketBias;
  swings: ConfirmedSwing[];
  events: StructureEvent[];
  latestConfirmedHigh: ConfirmedSwing | null;
  latestConfirmedLow: ConfirmedSwing | null;
}

export interface MarketStructureConfig {
  leftBars: number;
  rightBars: number;
}

const DEFAULTS: MarketStructureConfig = { leftBars: 2, rightBars: 2 };

/**
 * Chronological, closed-candle market structure analysis.
 * A swing is only available at confirmedAt = index + rightBars.
 * Break events are emitted only on a candle close beyond the latest
 * confirmed opposing swing. This is a structural classification, not
 * evidence of actual resting liquidity or institutional orders.
 */
export function analyzeMarketStructure(
  candles: PriceCandle[],
  overrides: Partial<MarketStructureConfig> = {},
): MarketStructureResult {
  const config = { ...DEFAULTS, ...overrides };
  if (!Number.isInteger(config.leftBars) || config.leftBars < 1 ||
      !Number.isInteger(config.rightBars) || config.rightBars < 1) {
    throw new Error("Structure pivot bars must be positive integers.");
  }
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (![c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) ||
        c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close) || c.high < c.low) {
      throw new Error(`Invalid OHLC candle at index ${i}.`);
    }
    if (i > 0 && c.time <= candles[i - 1].time) {
      throw new Error("Candles must be ordered oldest-to-newest with strictly increasing timestamps.");
    }
  }

  const swings: ConfirmedSwing[] = [];
  const events: StructureEvent[] = [];
  let previousHigh: ConfirmedSwing | null = null;
  let previousLow: ConfirmedSwing | null = null;
  let bias: MarketBias = "insufficient-data";
  let lastBullBreak = -1;
  let lastBearBreak = -1;

  for (let current = config.leftBars + config.rightBars; current < candles.length; current++) {
    const pivotIndex = current - config.rightBars;
    const pivot = candles[pivotIndex];
    const left = candles.slice(pivotIndex - config.leftBars, pivotIndex);
    const right = candles.slice(pivotIndex + 1, current + 1);

    if (left.every(c => pivot.high > c.high) && right.every(c => pivot.high > c.high)) {
      const swing: ConfirmedSwing = { kind: "high", index: pivotIndex, confirmedAt: current, time: pivot.time, price: pivot.high };
      if (previousHigh) {
        const kind = swing.price > previousHigh.price ? "higher-high" : "lower-high";
        events.push({ kind, index: current, time: candles[current].time, level: swing.price, referenceSwingIndex: pivotIndex });
      }
      previousHigh = swing;
      swings.push(swing);
    }
    if (left.every(c => pivot.low < c.low) && right.every(c => pivot.low < c.low)) {
      const swing: ConfirmedSwing = { kind: "low", index: pivotIndex, confirmedAt: current, time: pivot.time, price: pivot.low };
      if (previousLow) {
        const kind = swing.price > previousLow.price ? "higher-low" : "lower-low";
        events.push({ kind, index: current, time: candles[current].time, level: swing.price, referenceSwingIndex: pivotIndex });
      }
      previousLow = swing;
      swings.push(swing);
    }

    const close = candles[current].close;
    if (previousHigh && close > previousHigh.price && current > previousHigh.confirmedAt && lastBullBreak !== previousHigh.index) {
      const kind = bias === "bearish" ? "bullish-choch" : "bullish-bos";
      events.push({ kind, index: current, time: candles[current].time, level: previousHigh.price, referenceSwingIndex: previousHigh.index });
      bias = "bullish";
      lastBullBreak = previousHigh.index;
    } else if (previousLow && close < previousLow.price && current > previousLow.confirmedAt && lastBearBreak !== previousLow.index) {
      const kind = bias === "bullish" ? "bearish-choch" : "bearish-bos";
      events.push({ kind, index: current, time: candles[current].time, level: previousLow.price, referenceSwingIndex: previousLow.index });
      bias = "bearish";
      lastBearBreak = previousLow.index;
    }
  }

  // A confirmed high and low with no close-break establishes a neutral range;
  // without both boundaries, the available history remains insufficient.
  if (bias === "insufficient-data" && previousHigh && previousLow) bias = "range";

  return {
    bias,
    swings,
    events,
    latestConfirmedHigh: previousHigh,
    latestConfirmedLow: previousLow,
  };
}
