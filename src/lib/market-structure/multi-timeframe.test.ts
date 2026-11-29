import { describe, expect, it } from "vitest";
import { classifyMultiTimeframeAlignment, getClosedCandles } from "./multi-timeframe";
import type { PriceCandle } from "../indicators/moving-average";
function flatBars(count:number,start:number,step:number):PriceCandle[]{return Array.from({length:count},(_,i)=>({time:start+i*step,open:100,high:101,low:99,close:100}));}
describe("multi-timeframe closed candle handling",()=>{
 it("excludes a candle until its full timeframe duration has elapsed",()=>{
  const candles=flatBars(3,1_700_000_000,300);
  expect(getClosedCandles(candles,"M5",1_700_000_900)).toHaveLength(3);
  expect(getClosedCandles(candles,"M5",1_700_000_899)).toHaveLength(2);
 });
 it.each([
  ["M5",300],["M15",900],["H1",3600],
 ] as const)("applies the completed-candle boundary for %s", (timeframe,duration)=>{
  const start=1_700_000_000;
  const candles=flatBars(2,start,duration);
  expect(getClosedCandles(candles,timeframe,start+duration)).toHaveLength(1);
  expect(getClosedCandles(candles,timeframe,start+duration-1)).toHaveLength(0);
  expect(getClosedCandles(candles,timeframe,start+duration*2)).toHaveLength(2);
 });
 it("rejects unordered candles",()=>{
  const candles=flatBars(3,1_700_000_000,300).reverse();
  expect(()=>getClosedCandles(candles,"M5",1_700_010_000)).toThrow(/ordered/);
 });
});
describe("classifyMultiTimeframeAlignment",()=>{
 it("does not issue a grade when any timeframe lacks sufficient structure",()=>{
  const result=classifyMultiTimeframeAlignment({asOfUtc:1_800_000_000,candles:{
   H1:flatBars(3,1_700_000_000,3600),M15:flatBars(3,1_700_000_000,900),M5:flatBars(3,1_700_000_000,300),
  }});
  expect(result.grade).toBe("insufficient-data");expect(result.direction).toBeNull();
 });
 it("never accepts caller-supplied booleans as countertrend evidence",()=>{
  const base={asOfUtc:1_800_000_000,candles:{
   H1:flatBars(20,1_700_000_000,3600),M15:flatBars(20,1_700_000_000,900),M5:flatBars(20,1_700_000_000,300),
  }};
  const result=classifyMultiTimeframeAlignment({...base,countertrend:{
   h1ZoneEstablished:true,m15ReversalConfirmed:true,m5EntryConfirmed:true,riskChecksPassed:true,
  }} as Parameters<typeof classifyMultiTimeframeAlignment>[0]);
  expect(result.grade).not.toBe("countertrend");
 });
});
