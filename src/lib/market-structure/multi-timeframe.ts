import type { PriceCandle } from "../indicators/moving-average";
import { analyzeMarketStructure, type MarketBias } from "./market-structure";

export type AnalysisTimeframe = "M5" | "M15" | "H1";
export type TradeDirection = "buy" | "sell";
export type AlignmentGrade = "A" | "B" | "countertrend" | "no-trade" | "insufficient-data";
const TIMEFRAME_SECONDS: Record<AnalysisTimeframe, number> = { M5:300, M15:900, H1:3600 };

export interface MultiTimeframeInput {
  asOfUtc: number;
  candles: Record<AnalysisTimeframe, PriceCandle[]>;
  countertrend?: { h1ZoneEstablished:boolean; m15ReversalConfirmed:boolean; m5EntryConfirmed:boolean; riskChecksPassed:boolean };
}
export interface TimeframeStructure { timeframe:AnalysisTimeframe; closedCandleCount:number; latestClosedCandleUtc:number|null; bias:MarketBias }
export interface AlignmentResult { direction:TradeDirection|null; grade:AlignmentGrade; timeframes:Record<AnalysisTimeframe,TimeframeStructure>; rationale:string }

/** A candle is eligible only after its full timeframe duration has elapsed. */
export function getClosedCandles(candles:PriceCandle[], timeframe:AnalysisTimeframe, asOfUtc:number):PriceCandle[] {
  if (!Number.isFinite(asOfUtc)) throw new Error("asOfUtc must be a finite UTC epoch timestamp.");
  const duration=TIMEFRAME_SECONDS[timeframe];
  for(let i=0;i<candles.length;i++){
    const c=candles[i];
    if(![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||c.high<c.low)
      throw new Error(`Invalid OHLC candle at index ${i}.`);
    if(i>0&&c.time<=candles[i-1].time) throw new Error("Candles must be ordered oldest-to-newest.");
  }
  return candles.filter(c=>c.time+duration<=asOfUtc);
}
function structureFor(timeframe:AnalysisTimeframe,candles:PriceCandle[],asOfUtc:number):TimeframeStructure {
  const closed=getClosedCandles(candles,timeframe,asOfUtc), result=analyzeMarketStructure(closed);
  return {timeframe,closedCandleCount:closed.length,latestClosedCandleUtc:closed.at(-1)?.time??null,bias:result.bias};
}
export function classifyMultiTimeframeAlignment(input:MultiTimeframeInput):AlignmentResult {
  const timeframes={
    H1:structureFor("H1",input.candles.H1,input.asOfUtc),
    M15:structureFor("M15",input.candles.M15,input.asOfUtc),
    M5:structureFor("M5",input.candles.M5,input.asOfUtc),
  };
  const {H1,M15,M5}=timeframes;
  if(![H1,M15,M5].every(x=>x.bias!=="insufficient-data"))
    return {direction:null,grade:"insufficient-data",timeframes,rationale:"One or more timeframes lack enough closed candles to establish structure."};
  const direction=(bias:MarketBias):TradeDirection|null=>bias==="bullish"?"buy":bias==="bearish"?"sell":null;
  const h1=direction(H1.bias),m15=direction(M15.bias),m5=direction(M5.bias);
  if(h1&&h1===m15&&m15===m5) return {direction:h1,grade:"A",timeframes,rationale:"H1, M15 and M5 structure are aligned."};
  if(m15&&m15===m5&&(!h1||h1===m15)) return {direction:m15,grade:"B",timeframes,rationale:"M15 and M5 structure align; H1 is ranging or aligned."};
  if(h1&&m5&&h1!==m5){
    const e=input.countertrend;
    if(e?.h1ZoneEstablished&&e.m15ReversalConfirmed&&e.m5EntryConfirmed&&e.riskChecksPassed)
      return {direction:m5,grade:"countertrend",timeframes,rationale:"Countertrend evidence flags are all confirmed at an established H1 zone."};
  }
  return {direction:null,grade:"no-trade",timeframes,rationale:"Timeframe structure is conflicting or lacks the required countertrend confirmations."};
}
