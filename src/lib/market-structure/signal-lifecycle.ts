import type { TradeDirection } from "./entry-setups";

export type SignalStatus = "open" | "tp1" | "tp2" | "tp3" | "stop-loss" | "ambiguous";
export interface ManagedSignal {
  id: string;
  direction: TradeDirection;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  status: SignalStatus;
  lastEvaluatedUtc: number | null;
}
export interface SignalUpdate {
  signal: ManagedSignal;
  event: "none" | "tp1" | "tp2" | "tp3" | "stop-loss" | "ambiguous";
  reason: string;
}
export interface ClosedSignalCandle { time:number; high:number; low:number }

function validateSignal(signal:ManagedSignal):void {
  if(!signal.id || !["buy","sell"].includes(signal.direction) ||
    ![signal.entry,signal.stopLoss,signal.tp1,signal.tp2,signal.tp3].every(Number.isFinite) ||
    signal.entry<=0 || signal.stopLoss<=0 || signal.tp1<=0 || signal.tp2<=0 || signal.tp3<=0 ||
    !["open","tp1","tp2","tp3","stop-loss","ambiguous"].includes(signal.status) ||
    (signal.lastEvaluatedUtc!==null&&!Number.isFinite(signal.lastEvaluatedUtc)))
    throw new Error("Signal contains invalid identity, direction, prices, status or timestamp.");
  const ordered=signal.direction==="buy"
    ? signal.stopLoss<signal.entry && signal.tp1>signal.entry && signal.tp2>signal.tp1 && signal.tp3>signal.tp2
    : signal.stopLoss>signal.entry && signal.tp1<signal.entry && signal.tp2<signal.tp1 && signal.tp3<signal.tp2;
  if(!ordered) throw new Error("Signal stop and targets must be correctly ordered around entry.");
}

/** Conservative bar evaluation: if a stop and target are both inside one candle,
 * ordering cannot be known from OHLC, so the result is explicitly ambiguous. */
export function evaluateSignalCandle(signal:ManagedSignal,candle:ClosedSignalCandle):SignalUpdate {
  validateSignal(signal);
  if(![candle.time,candle.high,candle.low].every(Number.isFinite)||candle.high<candle.low)
    throw new Error("Signal evaluation requires a valid closed candle.");
  if(signal.lastEvaluatedUtc!==null&&candle.time<=signal.lastEvaluatedUtc)
    throw new Error("Signal candles must be evaluated once in chronological order.");
  if(signal.status==="tp3"||signal.status==="stop-loss"||signal.status==="ambiguous")
    return {signal,event:"none",reason:"Signal is already terminal and cannot be advanced."};

  const buy=signal.direction==="buy";
  const stopHit=buy?candle.low<=signal.stopLoss:candle.high>=signal.stopLoss;
  const targetHit=(price:number)=>buy?candle.high>=price:candle.low<=price;
  const reached=[signal.tp1,signal.tp2,signal.tp3].map(targetHit);
  const newTargets=reached.map((hit,i)=>hit&&
    (signal.status==="open"|| (signal.status==="tp1"&&i>0) || (signal.status==="tp2"&&i>1)));
  const anyTarget=newTargets.some(Boolean);
  const stamp={...signal,lastEvaluatedUtc:candle.time};

  if(stopHit&&anyTarget) return {signal:{...stamp,status:"ambiguous"},event:"ambiguous",reason:"Stop-loss and a new target were both inside this candle; OHLC cannot establish which occurred first."};
  if(stopHit) return {signal:{...stamp,status:"stop-loss"},event:"stop-loss",reason:"Protective stop-loss was reached."};
  if(newTargets[2]) return {signal:{...stamp,status:"tp3"},event:"tp3",reason:"TP3 was reached."};
  if(newTargets[1]) return {signal:{...stamp,status:"tp2"},event:"tp2",reason:"TP2 was reached; a new independent signal may now be considered while this runner remains open to TP3."};
  if(newTargets[0]) return {signal:{...stamp,status:"tp1"},event:"tp1",reason:"TP1 was reached; confirmed M5 swing trailing may now be applied."};
  return {signal:stamp,event:"none",reason:"No new target or stop level was reached."};
}

/** Applies a confirmed M5 swing stop only after TP1; stop can tighten, never widen. */
export function applyConfirmedSwingTrail(signal:ManagedSignal,confirmedSwingPrice:number,buffer:number):ManagedSignal {
  validateSignal(signal);
  if(signal.status!=="tp1"&&signal.status!=="tp2") throw new Error("Swing trailing is available only after TP1 and before TP3.");
  if(!Number.isFinite(confirmedSwingPrice)||!Number.isFinite(buffer)||buffer<0)
    throw new Error("Swing price and non-negative buffer must be finite.");
  const proposed=signal.direction==="buy"?confirmedSwingPrice-buffer:confirmedSwingPrice+buffer;
  const tighter=signal.direction==="buy"?proposed>signal.stopLoss:proposed<signal.stopLoss;
  if(!tighter) return signal;
  if(signal.direction==="buy"&&proposed>=signal.entry) throw new Error("Buy trailing stop must remain below entry unless a separately approved break-even rule is configured.");
  if(signal.direction==="sell"&&proposed<=signal.entry) throw new Error("Sell trailing stop must remain above entry unless a separately approved break-even rule is configured.");
  return {...signal,stopLoss:proposed};
}

/** An ambiguous signal blocks new entries until manually resolved; terminal exits do not. */
export function mayCreateIndependentSignal(existing:ManagedSignal[]):boolean {
  return !existing.some(s=>s.status==="open"||s.status==="tp1"||s.status==="ambiguous");
}
