import type { PriceCandle } from "../indicators/moving-average";

export type ZoneSide = "support" | "resistance";
export type ZoneStrength = "candidate" | "observed" | "strong" | "established";

export interface SupportResistanceConfig {
  leftBars: number;
  rightBars: number;
  tolerance: number;
  minBarsBetweenTests: number;
  minRejectionDistance: number;
}

export interface StructuralZone {
  id: string;
  side: ZoneSide;
  lower: number;
  upper: number;
  center: number;
  tests: number;
  independentRejections: number;
  strength: ZoneStrength;
  firstTestIndex: number;
  lastTestIndex: number;
  maxReaction: number;
}

const DEFAULTS: SupportResistanceConfig = {
  leftBars: 3,
  rightBars: 3,
  tolerance: 1,
  minBarsBetweenTests: 5,
  minRejectionDistance: 0.5,
};

function validate(candles: PriceCandle[], config: SupportResistanceConfig): void {
  if (!Number.isInteger(config.leftBars) || config.leftBars < 1 ||
      !Number.isInteger(config.rightBars) || config.rightBars < 1) {
    throw new Error("Pivot leftBars and rightBars must be positive integers.");
  }
  if (!Number.isFinite(config.tolerance) || config.tolerance <= 0) {
    throw new Error("Zone tolerance must be a positive price distance.");
  }
  if (!Number.isInteger(config.minBarsBetweenTests) || config.minBarsBetweenTests < 1) {
    throw new Error("minBarsBetweenTests must be a positive integer.");
  }
  if (!Number.isFinite(config.minRejectionDistance) || config.minRejectionDistance < 0) {
    throw new Error("minRejectionDistance must be a non-negative price distance.");
  }
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      throw new Error("Candles must be ordered oldest-to-newest with strictly increasing timestamps.");
    }
  }
}

function strengthFor(rejections: number): ZoneStrength {
  if (rejections >= 3) return "established";
  if (rejections === 2) return "strong";
  if (rejections === 1) return "observed";
  return "candidate";
}

/**
 * Finds confirmed swing-pivot zones in chronological order.
 * A pivot at index p is not visible until p + rightBars has closed.
 * This function never reads candles beyond the current confirmation index.
 *
 * tolerance and minRejectionDistance are raw XAUUSD price distances. They
 * must be configured from the instrument/feed context; no pip convention is
 * assumed here.
 */
export function detectSupportResistance(
  candles: PriceCandle[],
  overrides: Partial<SupportResistanceConfig> = {},
): StructuralZone[] {
  const config = { ...DEFAULTS, ...overrides };
  validate(candles, config);

  const zones: StructuralZone[] = [];
  const firstConfirmation = config.leftBars + config.rightBars;

  for (let current = firstConfirmation; current < candles.length; current++) {
    const pivotIndex = current - config.rightBars;
    const pivot = candles[pivotIndex];
    const left = candles.slice(pivotIndex - config.leftBars, pivotIndex);
    const right = candles.slice(pivotIndex + 1, current + 1);

    const isHigh = left.every(c => pivot.high > c.high) &&
      right.every(c => pivot.high > c.high);
    const isLow = left.every(c => pivot.low < c.low) &&
      right.every(c => pivot.low < c.low);

    const candidates: Array<{ side: ZoneSide; price: number; reaction: number }> = [];
    if (isHigh) {
      candidates.push({
        side: "resistance",
        price: pivot.high,
        reaction: Math.max(0, pivot.high - candles[current].close),
      });
    }
    if (isLow) {
      candidates.push({
        side: "support",
        price: pivot.low,
        reaction: Math.max(0, candles[current].close - pivot.low),
      });
    }

    for (const candidate of candidates) {
      let zone = zones
        .filter(z => z.side === candidate.side && Math.abs(z.center - candidate.price) <= config.tolerance)
        .sort((a, b) => Math.abs(a.center - candidate.price) - Math.abs(b.center - candidate.price))[0];

      if (!zone) {
        zone = {
          id: `${candidate.side}-${pivot.time}`,
          side: candidate.side,
          lower: candidate.price - config.tolerance / 2,
          upper: candidate.price + config.tolerance / 2,
          center: candidate.price,
          tests: 0,
          independentRejections: 0,
          strength: "candidate",
          firstTestIndex: pivotIndex,
          lastTestIndex: pivotIndex,
          maxReaction: 0,
        };
        zones.push(zone);
      }

      // Nearby pivots from one consolidation are one test, not repeated evidence.
      if (zone.tests > 0 && pivotIndex - zone.lastTestIndex < config.minBarsBetweenTests) {
        continue;
      }

      zone.tests += 1;
      zone.center += (candidate.price - zone.center) / zone.tests;
      zone.lower = zone.center - config.tolerance / 2;
      zone.upper = zone.center + config.tolerance / 2;
      zone.lastTestIndex = pivotIndex;

      if (candidate.reaction >= config.minRejectionDistance) {
        zone.independentRejections += 1;
        zone.maxReaction = Math.max(zone.maxReaction, candidate.reaction);
      }
      zone.strength = strengthFor(zone.independentRejections);
    }
  }

  return zones.sort((a, b) => a.center - b.center);
}
