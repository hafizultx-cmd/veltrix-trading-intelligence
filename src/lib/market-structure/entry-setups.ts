import type { PriceCandle } from "../indicators/moving-average";
import type { StructuralZone } from "./support-resistance";
import type { ZoneLifecycleStatus } from "./zone-lifecycle";

export type EntrySetupKind = "breakout-retest" | "liquidity-sweep-reclaim" | "established-zone-reversal" | "breakout-continuation";
export type TradeDirection = "buy" | "sell";
export interface ZoneContext { zone: StructuralZone; lifecycle: ZoneLifecycleStatus; availableFromIndex: number }
export interface EntrySetupConfig { retestTolerance: number; sweepPenetration: number; rejectionCloseFraction: number; continuationLookback: number }
export interface EntrySetupCandidate {
  setup: EntrySetupKind; direction: TradeDirection; index: number; zoneId: string;
  zoneLower: number; zoneUpper: number; triggerPrice: number; invalidationPrice: number; evidence: string[];
}
const DEFAULTS: EntrySetupConfig = { retestTolerance: 0.5, sweepPenetration: 0.1, rejectionCloseFraction: 0.65, continuationLookback: 3 };

function validate(candles: PriceCandle[], index: number, cfg: EntrySetupConfig): void {
  if (!Number.isInteger(index) || index < 1 || index >= candles.length) throw new Error("Entry index must reference a candle with at least one prior candle.");
  if (![cfg.retestTolerance, cfg.sweepPenetration].every(v => Number.isFinite(v) && v >= 0) ||
      !Number.isFinite(cfg.rejectionCloseFraction) || cfg.rejectionCloseFraction <= 0 || cfg.rejectionCloseFraction >= 1 ||
      !Number.isInteger(cfg.continuationLookback) || cfg.continuationLookback < 2) throw new Error("Invalid entry setup configuration.");
  for (let i = 0; i <= index; i++) {
    const c = candles[i];
    if (![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite) || c.high < Math.max(c.open,c.close) || c.low > Math.min(c.open,c.close) || c.high < c.low) throw new Error(`Invalid OHLC candle at index ${i}.`);
    if (i > 0 && c.time <= candles[i-1].time) throw new Error("Candles must be chronological and strictly increasing.");
  }
}
function bullishReject(c: PriceCandle, z: StructuralZone, f: number): boolean {
  const range=c.high-c.low; return range>0 && c.close>c.open && c.close>=c.low+range*f && c.low<=z.upper;
}
function bearishReject(c: PriceCandle, z: StructuralZone, f: number): boolean {
  const range=c.high-c.low; return range>0 && c.close<c.open && c.close<=c.high-range*f && c.high>=z.lower;
}

/** Closed-candle pattern candidates only. MTF, spread, risk and target gates must approve separately. */
export function detectEntrySetups(candles: PriceCandle[], index: number, contexts: ZoneContext[], overrides: Partial<EntrySetupConfig> = {}): EntrySetupCandidate[] {
  const cfg={...DEFAULTS,...overrides}; validate(candles,index,cfg);
  const c=candles[index], p=candles[index-1], out: EntrySetupCandidate[]=[];
  for (const context of contexts) {
    const z=context.zone;
    if (context.availableFromIndex>index || !Number.isFinite(z.lower) || !Number.isFinite(z.upper) || z.lower>=z.upper) continue;
    const add=(setup:EntrySetupKind,direction:TradeDirection,stop:number,evidence:string[])=>out.push({
      setup,direction,index,zoneId:z.id,zoneLower:z.lower,zoneUpper:z.upper,triggerPrice:c.close,invalidationPrice:stop,evidence
    });
    if (context.lifecycle==="active" || context.lifecycle==="break_candidate") {
      if (z.side==="resistance" && p.close>z.upper && c.low<=z.upper+cfg.retestTolerance && c.close>z.upper && c.close>c.open)
        add("breakout-retest","buy",Math.min(c.low,z.lower),["Previous close above resistance","Retest held and current candle closed bullish above zone"]);
      if (z.side==="support" && p.close<z.lower && c.high>=z.lower-cfg.retestTolerance && c.close<z.lower && c.close<c.open)
        add("breakout-retest","sell",Math.max(c.high,z.upper),["Previous close below support","Retest failed and current candle closed bearish below zone"]);
      if (z.side==="support" && c.low<z.lower-cfg.sweepPenetration && c.close>z.lower && bullishReject(c,z,cfg.rejectionCloseFraction))
        add("liquidity-sweep-reclaim","buy",c.low,["Price penetrated below support","Candle reclaimed support with bullish rejection"]);
      if (z.side==="resistance" && c.high>z.upper+cfg.sweepPenetration && c.close<z.upper && bearishReject(c,z,cfg.rejectionCloseFraction))
        add("liquidity-sweep-reclaim","sell",c.high,["Price penetrated above resistance","Candle reclaimed below resistance with bearish rejection"]);
      if (z.independentRejections>=2 && z.strength!=="candidate") {
        if (z.side==="support" && c.low<=z.upper && c.close>z.upper && bullishReject(c,z,cfg.rejectionCloseFraction))
          add("established-zone-reversal","buy",c.low,[`Zone has ${z.independentRejections} recorded independent rejections`,"Fresh support revisit rejected"]);
        if (z.side==="resistance" && c.high>=z.lower && c.close<z.lower && bearishReject(c,z,cfg.rejectionCloseFraction))
          add("established-zone-reversal","sell",c.high,[`Zone has ${z.independentRejections} recorded independent rejections`,"Fresh resistance revisit rejected"]);
      }
    }
    if (context.lifecycle==="broken" || context.lifecycle==="flipped") {
      const prior=candles.slice(Math.max(0,index-cfg.continuationLookback),index);
      if (z.side==="resistance" && prior.length>=2 && prior.every(x=>x.close>z.upper) && c.close>Math.max(...prior.map(x=>x.high)) && c.close>c.open)
        add("breakout-continuation","buy",z.upper,["Price held above former resistance","Bullish close broke consolidation high"]);
      if (z.side==="support" && prior.length>=2 && prior.every(x=>x.close<z.lower) && c.close<Math.min(...prior.map(x=>x.low)) && c.close<c.open)
        add("breakout-continuation","sell",z.lower,["Price held below former support","Bearish close broke consolidation low"]);
    }
  }
  return out;
}
