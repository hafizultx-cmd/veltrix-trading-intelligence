import type { PriceCandle } from "../indicators/moving-average";
import type { StructuralZone } from "./support-resistance";

export type ZoneLifecycleStatus =
  | "active"
  | "break_candidate"
  | "broken"
  | "flip_candidate"
  | "flipped"
  | "invalidated"
  | "expired";

export interface ZoneLifecycleConfig {
  breakBuffer: number;
  breakConfirmBars: number;
  flipRetestTolerance: number;
  maxAgeBars: number;
}

export interface ZoneLifecycle {
  status: ZoneLifecycleStatus;
  statusIndex: number;
  lastInteractionIndex: number;
  breakDirection: "up" | "down" | null;
  consecutiveBreakCloses: number;
}

const DEFAULTS: ZoneLifecycleConfig = {
  breakBuffer: 0,
  breakConfirmBars: 2,
  flipRetestTolerance: 0.5,
  maxAgeBars: 500,
};

/**
 * Evaluates a zone only through currentIndex. availableFromIndex must be the
 * first candle on which the caller knew the zone existed (after pivot
 * confirmation); pass that value from the detection pipeline to avoid
 * retrospective use of a zone before it was knowable.
 *
 * A resistance break can flip into support; a support break can flip into
 * resistance. These are price-action classifications, not evidence of resting
 * institutional orders or guaranteed future support/resistance.
 */
export function evaluateZoneLifecycle(
  zone: StructuralZone,
  candles: PriceCandle[],
  currentIndex: number,
  availableFromIndex: number,
  overrides: Partial<ZoneLifecycleConfig> = {},
): ZoneLifecycle {
  const config = { ...DEFAULTS, ...overrides };
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= candles.length) {
    throw new Error("currentIndex must reference an existing candle.");
  }
  if (!Number.isInteger(availableFromIndex) || availableFromIndex < 0 || availableFromIndex > currentIndex) {
    throw new Error("availableFromIndex must be valid and no later than currentIndex.");
  }
  if (!Number.isFinite(zone.lower) || !Number.isFinite(zone.upper) || zone.lower > zone.upper) {
    throw new Error("Zone boundaries must be finite and lower must not exceed upper.");
  }
  if (!Number.isFinite(config.breakBuffer) || config.breakBuffer < 0 ||
      !Number.isFinite(config.flipRetestTolerance) || config.flipRetestTolerance < 0 ||
      !Number.isInteger(config.breakConfirmBars) || config.breakConfirmBars < 1 ||
      !Number.isInteger(config.maxAgeBars) || config.maxAgeBars < 1) {
    throw new Error("Invalid zone lifecycle configuration.");
  }
  for (let i = 0; i <= currentIndex; i++) {
    const candle = candles[i];
    if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.high < Math.max(candle.open, candle.close) ||
        candle.low > Math.min(candle.open, candle.close) ||
        candle.high < candle.low) {
      throw new Error("Candles must contain valid OHLC values.");
    }
    if (i > 0 && candle.time <= candles[i - 1].time) {
      throw new Error("Candles must be ordered oldest-to-newest.");
    }
  }

  let status: ZoneLifecycleStatus = "active";
  let statusIndex = availableFromIndex;
  let lastInteractionIndex = zone.lastTestIndex;
  let breakDirection: "up" | "down" | null = null;
  let consecutiveBreakCloses = 0;

  for (let i = availableFromIndex; i <= currentIndex; i++) {
    const candle = candles[i];
    if (status === "active" || status === "break_candidate") {
      const beyond = zone.side === "resistance"
        ? candle.close > zone.upper + config.breakBuffer
        : candle.close < zone.lower - config.breakBuffer;
      consecutiveBreakCloses = beyond ? consecutiveBreakCloses + 1 : 0;
      if (beyond) {
        status = "break_candidate";
        statusIndex = i;
        breakDirection = zone.side === "resistance" ? "up" : "down";
      } else {
        status = "active";
      }
      if (consecutiveBreakCloses >= config.breakConfirmBars) {
        status = "broken";
        statusIndex = i;
        lastInteractionIndex = i;
      }
      if (status === "active" && i - zone.lastTestIndex > config.maxAgeBars) {
        status = "expired";
        statusIndex = i;
        break;
      }
      continue;
    }

    if (status === "broken") {
      const retestsFormerResistance = zone.side === "resistance" &&
        candle.low <= zone.upper + config.flipRetestTolerance &&
        candle.close > zone.upper;
      const retestsFormerSupport = zone.side === "support" &&
        candle.high >= zone.lower - config.flipRetestTolerance &&
        candle.close < zone.lower;
      if (retestsFormerResistance || retestsFormerSupport) {
        status = "flip_candidate";
        statusIndex = i;
        lastInteractionIndex = i;
      } else if (zone.side === "resistance" ? candle.close < zone.lower : candle.close > zone.upper) {
        status = "invalidated";
        statusIndex = i;
        break;
      }
      continue;
    }

    if (status === "flip_candidate") {
      const confirmed = zone.side === "resistance"
        ? candle.close > zone.upper + config.breakBuffer
        : candle.close < zone.lower - config.breakBuffer;
      const failed = zone.side === "resistance"
        ? candle.close < zone.lower
        : candle.close > zone.upper;
      if (confirmed) {
        status = "flipped";
        statusIndex = i;
      } else if (failed) {
        status = "invalidated";
        statusIndex = i;
        break;
      }
      continue;
    }

    if (status === "flipped") {
      const failed = zone.side === "resistance"
        ? candle.close < zone.lower
        : candle.close > zone.upper;
      if (failed) {
        status = "invalidated";
        statusIndex = i;
        break;
      }
    }
  }

  return { status, statusIndex, lastInteractionIndex, breakDirection, consecutiveBreakCloses };
}
