import type { StructuralZone } from "./support-resistance";
import type { TradeDirection } from "./entry-setups";

export interface TradePlanInput {
  direction: TradeDirection;
  entry: number;
  stopLoss: number;
  pipSize: number;
  opposingZones: StructuralZone[];
  zoneBuffer?: number;
}
export interface TradePlan {
  direction: TradeDirection;
  entry: number;
  stopLoss: number;
  stopDistancePips: number;
  targets: {
    tp1: { price: number; source: "fixed" };
    tp2: { price: number; source: "structural-zone" | "fallback" };
    tp3: { price: number; source: "structural-zone" | "fallback" };
  };
  riskReward: { tp1: number; tp2: number; tp3: number };
  rationale: string[];
}

/**
 * Calculates price targets from the broker/instrument pip convention supplied
 * by the caller. It intentionally does not infer a universal XAUUSD pip size.
 * Structural zone inputs must already be lifecycle-qualified by the caller; this function validates geometry, filters strength and side, then orders zones by proximity.
 */
export function buildTradePlan(input: TradePlanInput): TradePlan {
  const { direction, entry, stopLoss, pipSize } = input;
  const buffer = input.zoneBuffer ?? 0;
  if (![entry, stopLoss, pipSize, buffer].every(Number.isFinite) ||
      entry <= 0 || stopLoss <= 0 || pipSize <= 0 || buffer < 0) {
    throw new Error("Entry, stop, pip size and zone buffer must be valid positive price values.");
  }
  const risk = direction === "buy" ? entry - stopLoss : stopLoss - entry;
  if (risk <= 0) throw new Error("Stop-loss must be beyond entry in the protective direction.");
  const sign = direction === "buy" ? 1 : -1;
  const tp1 = entry + sign * 20 * pipSize;
  const tp2Fallback = entry + sign * 35 * pipSize;
  const tp3Fallback = entry + sign * 50 * pipSize;

  const zoneIds = new Set<string>();
  for (const zone of input.opposingZones) {
    if (!zone.id || zoneIds.has(zone.id)) {
      throw new Error("Opposing zones must have unique, non-empty identifiers.");
    }
    zoneIds.add(zone.id);
    if ((zone.side !== "support" && zone.side !== "resistance") ||
        !["candidate", "observed", "strong", "established"].includes(zone.strength) ||
        ![zone.lower, zone.upper, zone.center].every(Number.isFinite) ||
        zone.lower <= 0 || zone.lower >= zone.upper ||
        zone.center < zone.lower || zone.center > zone.upper) {
      throw new Error("Opposing zone geometry and classification must be valid.");
    }
  }
  const zones = input.opposingZones
    .filter(z => z.strength === "strong" || z.strength === "established")
    .filter(z => direction === "buy" ? z.side === "resistance" && z.lower > tp1 : z.side === "support" && z.upper < tp1)
    .sort((a,b) => direction === "buy" ? a.lower-b.lower : b.upper-a.upper);

  const beyond = (zone: StructuralZone, threshold: number) =>
    direction === "buy" ? zone.lower > threshold : zone.upper < threshold;
  const firstStructural = zones.find(z => beyond(z, tp1));
  const tp2Price = firstStructural
    ? (direction === "buy" ? firstStructural.lower - buffer : firstStructural.upper + buffer)
    : tp2Fallback;
  if (direction === "buy" ? tp2Price <= tp1 : tp2Price >= tp1) {
    throw new Error("TP2 cannot be placed beyond TP1 with the supplied structural zone and buffer.");
  }

  const secondStructural = firstStructural
    ? zones.find(z => z.id !== firstStructural.id && beyond(z, direction === "buy" ? firstStructural.upper : firstStructural.lower))
    : undefined;
  const tp3Price = secondStructural
    ? (direction === "buy" ? secondStructural.lower - buffer : secondStructural.upper + buffer)
    : tp3Fallback;
  if (direction === "buy" ? tp3Price <= tp2Price : tp3Price >= tp2Price) {
    throw new Error("TP3 cannot be placed beyond TP2.");
  }

  const reward = (target:number) => Math.abs(target-entry)/risk;
  return {
    direction, entry, stopLoss, stopDistancePips: risk/pipSize,
    targets: {
      tp1: { price: tp1, source: "fixed" },
      tp2: { price: tp2Price, source: firstStructural ? "structural-zone" : "fallback" },
      tp3: { price: tp3Price, source: secondStructural ? "structural-zone" : "fallback" },
    },
    riskReward: { tp1: reward(tp1), tp2: reward(tp2Price), tp3: reward(tp3Price) },
    rationale: [
      "TP1 is fixed at 20 instrument pips.",
      firstStructural ? "TP2 uses the nearest qualified opposing zone beyond TP1." : "TP2 uses the configured +35-pip fallback because no qualified opposing zone was found beyond TP1.",
      secondStructural ? "TP3 uses the next qualified opposing zone beyond TP2." : "TP3 uses the configured +50-pip fallback because no second qualified opposing zone was found beyond TP2.",
      "Pip size is supplied by the instrument metadata/configuration; no universal XAUUSD pip convention is assumed.",
    ],
  };
}
