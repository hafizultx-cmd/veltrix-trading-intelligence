import type { PriceCandle } from "../indicators/moving-average";
import { analyzeMarketStructure, type MarketBias } from "./market-structure";

export type AnalysisTimeframe = "M5" | "M15" | "H1";
export type TradeDirection = "buy" | "sell";
export type AlignmentGrade = "A" | "B" | "countertrend" | "no-trade" | "insufficient-data";

const TIMEFRAME_SECONDS: Record<AnalysisTimeframe, number> = {
  M5: 5 * 60,
  M15: 15 * 60,
  H1: 60 * 60,
};

export interface MultiTimeframeInput {
  asOfUtc: number;
  candles: Record<AnalysisTimeframe, PriceCandle[]>;
  /** Explicit evidence flags; this classifier does not infer zone or entry confirmation. */
  countertrend?: {
    h1ZoneEstablished: boolean;
    m15ReversalConfirmed: boolean;
    m5EntryConfirmed: boolean;
    riskChecksPassed: boolean;
  };
}

export interface TimeframeStructure {
  timeframe: AnalysisTimeframe;
  closedCandleCount: number;
  latestClosedCandleUtc: number | null;
  bias: MarketBias;
}

export interface AlignmentResult {
  direction: TradeDirection | null;
  grade: AlignmentGrade;
  timeframes: Record<AnalysisTimeframe, TimeframeStructure>;
  rationale: string;
}

/** Excludes a candle until its full timeframe duration has elapsed. */
export function getClosedCandles(
  candles: PriceCandle[],
  timeframe: AnalysisTimeframe,
  asOfUtc: number,
): PriceCandle[] {
  if (!Number.isFinite(asOfUtc)) throw new Error("asOfUtc must be a finite UTC epoch timestamp.");
  const duration = TIMEFRAME_SECONDS[timeframe];
  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    if (![candle.time, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.high < Math.max(candle.open, candle.close) ||
        candle.low > Math.min(candle.open, candle.close) ||
        candle.high < candle.low) {
      throw new Error(\`Invalid OHLC candle at index \${i}.\`);
    }
    if (i > 0 && candle.time <= candles[i - 1].time) {
      throw new Error("Candles must be ordered oldest-to-newest.");
    }
  }
  return candles.filter(candle => candle.time + duration <= asOfUtc);
}

function structureFor(
  timeframe: AnalysisTimeframe,
  candles: PriceCandle[],
  asOfUtc: number,
): TimeframeStructure {
  const closed = getClosedCandles(candles, timeframe, asOfUtc);
  const result = analyzeMarketStructure(closed);
  return {
    timeframe,
    closedCandleCount: closed.length,
    latestClosedCandleUtc: closed.at(-1)?.time ?? null,
    bias: result.bias,
  };
}

export function classifyMultiTimeframeAlignment(input: MultiTimeframeInput): AlignmentResult {
  const timeframes = {
    H1: structureFor("H1", input.candles.H1, input.asOfUtc),
    M15: structureFor("M15", input.candles.M15, input.asOfUtc),
    M5: structureFor("M5", input.candles.M5, input.asOfUtc),
  };
  const { H1, M15, M5 } = timeframes;
  const available = [H1, M15, M5].every(item => item.bias !== "insufficient-data");
  if (!available) {
    return { direction: null, grade: "insufficient-data", timeframes, rationale: "One or more timeframes lack enough closed candles to establish structure." };
  }

  const directional = (bias: MarketBias): TradeDirection | null =>
    bias === "bullish" ? "buy" : bias === "bearish" ? "sell" : null;
  const h1Direction = directional(H1.bias);
  const m15Direction = directional(M15.bias);
  const m5Direction = directional(M5.bias);

  if (h1Direction && h1Direction === m15Direction && m15Direction === m5Direction) {
    return { direction: h1Direction, grade: "A", timeframes, rationale: "H1, M15 and M5 structure are aligned." };
  }

  if (m15Direction && m15Direction === m5Direction && (!h1Direction || h1Direction === m15Direction)) {
    return { direction: m15Direction, grade: "B", timeframes, rationale: "M15 and M5 structure align; H1 is ranging or aligned." };
  }

  if (h1Direction && m5Direction && h1Direction !== m5Direction) {
    const evidence = input.countertrend;
    if (evidence?.h1ZoneEstablished && evidence.m15ReversalConfirmed &&
        evidence.m5EntryConfirmed && evidence.riskChecksPassed) {
      return {
        direction: m5Direction,
        grade: "countertrend",
        timeframes,
        rationale: "Countertrend evidence flags are all confirmed at an established H1 zone.",
      };
    }
  }

  return {
    direction: null,
    grade: "no-trade",
    timeframes,
    rationale: "Timeframe structure is conflicting or lacks the required countertrend confirmations.",
  };
}
