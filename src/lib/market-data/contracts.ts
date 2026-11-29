/** Canonical read-only market-data contracts shared by the connector and web app. */
export interface Mt5SymbolMetadata {
  broker: string;
  symbol: string;
  digits: number;
  point: number;
  tradeTickSize: number;
  tradeTickValue: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  serverTimeUtcOffsetMinutes: number | null;
}

export interface MarketCandle {
  symbol: string;
  timeframe: "M1" | "M5" | "M15" | "M30" | "H1" | "H4";
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  tickVolume: number;
  spreadPoints: number | null;
  isComplete: boolean;
}

export interface MarketFeedHealth {
  connected: boolean;
  terminalConnected: boolean;
  symbolResolved: boolean;
  resolvedSymbol: string | null;
  lastTickUtc: string | null;
  lastCompletedCandleUtc: string | null;
  observedSpreadPoints: number | null;
  lastSuccessfulSyncUtc: string | null;
  stale: boolean;
  message: string;
}
