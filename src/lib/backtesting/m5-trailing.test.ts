import {describe,expect,it} from "vitest";
import {deriveM5TrailingStops} from "./m5-trailing";
import type {PriceCandle} from "../indicators/moving-average";
const make=(rows:number[][]):PriceCandle[]=>rows.map((r,i)=>({time:1_700_000_000+i*300,open:r[0],high:r[1],low:r[2],close:r[3]}));
describe("deriveM5TrailingStops",()=>{
 it("confirms a long swing low only after right-side candles and activates next candle",()=>{
  const candles=make([[10,11,9,10],[11,12,10,11],[9,10,8,9],[10,11,9,10],[11,12,10,11],[10,11,9,10]]);
  const events=deriveM5TrailingStops(candles,{signalIndex:0,direction:"buy",stopLoss:7},{leftBars:1,rightBars:2,buffer:0.1});
  expect(events[0]).toEqual({effectiveFromIndex:5,stopLoss:7.9});
 });
 it("mirrors the pivot and protective buffer for short swing highs",()=>{
  const candles=make([[20,21,19,20],[19,20,18,19],[21,22,20,21],[20,21,19,20],[19,20,18,19],[20,21,19,20]]);
  const events=deriveM5TrailingStops(candles,{signalIndex:0,direction:"sell",stopLoss:23},{leftBars:1,rightBars:2,buffer:0.1});
  expect(events[0]).toEqual({effectiveFromIndex:5,stopLoss:22.1});
 });
 it("does not use an unconfirmed pivot or a stop that reaches entry",()=>{
  const candles=make([[10,11,9,10],[11,12,10,11],[9,10,8,9],[10,11,9,10]]);
  const events=deriveM5TrailingStops(candles,{signalIndex:0,direction:"buy",stopLoss:7.9},{leftBars:1,rightBars:2,buffer:0});
  expect(events).toEqual([]);
 });
 it("keeps earlier confirmed events unchanged when future candles are appended",()=>{
  const base=make([[10,11,9,10],[11,12,10,11],[9,10,8,9],[10,11,9,10],[11,12,10,11],[10,11,9,10]]);
  const future=make([[10,11,9,10],[11,12,10,11],[9,10,8,9]]);
  const candidate={signalIndex:0,direction:"buy" as const,stopLoss:7};
  const config={leftBars:1,rightBars:2,buffer:0.1};
  const first=deriveM5TrailingStops(base,candidate,config);
  const futureAfterBase=future.map(c=>({...c,time:c.time+base.length*300}));
  const extended=deriveM5TrailingStops([...base,...futureAfterBase],candidate,config);
  expect(extended.filter(x=>x.effectiveFromIndex<base.length)).toEqual(first);
 });
 it("rejects invalid pivot configuration and unordered candles",()=>{
  const candles=make([[10,11,9,10],[11,12,10,11]]);
  expect(()=>deriveM5TrailingStops(candles,{signalIndex:0,direction:"buy",stopLoss:7},{leftBars:0,rightBars:2,buffer:0})).toThrow(/positive integers/);
  expect(()=>deriveM5TrailingStops([...candles].reverse(),{signalIndex:0,direction:"buy",stopLoss:7},{leftBars:1,rightBars:1,buffer:0})).toThrow(/chronological/);
 });
});
