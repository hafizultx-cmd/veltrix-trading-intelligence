import type { PriceCandle } from "../indicators/moving-average";
import type { BacktestCandidate } from "./backtest";

export interface M5TrailingConfig {
  leftBars:number;
  rightBars:number;
  buffer:number;
}

/**
 * Derives post-entry protective-stop candidates from confirmed M5 pivots.
 * A pivot at p is knowable only after rightBars subsequent candles close;
 * its stop is activated at the following candle open. No future candle is
 * used before that activation point.
 */
export function deriveM5TrailingStops(
  candles:PriceCandle[],
  candidate:Pick<BacktestCandidate,"signalIndex"|"direction"|"stopLoss">,
  config:M5TrailingConfig,
):Array<{effectiveFromIndex:number;stopLoss:number}> {
  if(!Number.isInteger(config.leftBars)||config.leftBars<1||
    !Number.isInteger(config.rightBars)||config.rightBars<1||
    !Number.isFinite(config.buffer)||config.buffer<0)
    throw new Error("M5 trailing pivot bars must be positive integers and buffer must be non-negative.");
  if(!Number.isInteger(candidate.signalIndex)||candidate.signalIndex<0||
    candidate.signalIndex>=candles.length-1||!Number.isFinite(candidate.stopLoss))
    throw new Error("Trailing-stop candidate must have a valid signal index and initial stop.");
  for(let i=0;i<candles.length;i++){
    const c=candles[i];
    if(![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)||
      c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||c.high<c.low)
      throw new Error(`Invalid M5 OHLC candle at index ${i}.`);
    if(i>0&&c.time<=candles[i-1].time)throw new Error("M5 candles must be chronological and strictly increasing.");
  }
  const entryIndex=candidate.signalIndex+1,entry=candles[entryIndex].open;
  let lastStop=candidate.stopLoss;
  const events:Array<{effectiveFromIndex:number;stopLoss:number}>=[];
  for(let pivot=config.leftBars; pivot+config.rightBars<candles.length; pivot++){
    const confirmedAt=pivot+config.rightBars;
    const effectiveFromIndex=confirmedAt+1;
    if(effectiveFromIndex<=entryIndex)continue;
    const point=candles[pivot];
    const left=candles.slice(pivot-config.leftBars,pivot);
    const right=candles.slice(pivot+1,confirmedAt+1);
    const isSwing=candidate.direction==="buy"
      ?left.every(c=>point.low<c.low)&&right.every(c=>point.low<c.low)
      :left.every(c=>point.high>c.high)&&right.every(c=>point.high>c.high);
    if(!isSwing||effectiveFromIndex>=candles.length)continue;
    const proposed=candidate.direction==="buy"?point.low-config.buffer:point.high+config.buffer;
    const tightens=candidate.direction==="buy"?proposed>lastStop:proposed<lastStop;
    const protective=candidate.direction==="buy"?proposed<entry:proposed>entry;
    if(tightens&&protective){
      events.push({effectiveFromIndex,stopLoss:proposed});
      lastStop=proposed;
    }
  }
  return events;
}
