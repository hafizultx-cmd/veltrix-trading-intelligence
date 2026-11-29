import {describe,expect,it} from "vitest";
import {runBacktest,type BacktestCandidate,type BacktestConfig} from "./backtest";
import type {PriceCandle} from "../indicators/moving-average";
const config:BacktestConfig={pipSize:0.1,spreadPrice:0.2,slippagePricePerSide:0.05,commissionPipsRoundTurn:0.2,targetAllocations:{tp1:0.5,tp2:0.3,tp3:0.2}};
const candidate:BacktestCandidate={id:"s1",signalIndex:0,direction:"buy",stopLoss:99,targets:{tp1:102,tp2:103,tp3:104},setup:"breakout-retest"};
function bars(rows:number[][]):PriceCandle[]{return rows.map((r,i)=>({time:1_700_000_000+i*300,open:r[0],high:r[1],low:r[2],close:r[3]}));}
describe("runBacktest",()=>{
 it("enters on the next candle open and applies spread/slippage costs",()=>{
  const result=runBacktest(bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103,102,102.8]]),[candidate],config);
  expect(result.trades[0].entryIndex).toBe(1);
  expect(result.trades[0].entryPrice).toBeCloseTo(101.15);
 });
 it("marks same-candle stop and target as ambiguous",()=>{
  const result=runBacktest(bars([[100,101,99.5,100.5],[101,103,98,101]]),[candidate],config);
  expect(result.trades[0].status).toBe("ambiguous");
  expect(result.trades[0].netPips).toBeNull();
  expect(result.summary.ambiguous).toBe(1);
 });
 it("fills a long stop at the worse executable opening price after a downward gap",()=>{
  const result=runBacktest(bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[98,103,97.5,99]]),[candidate],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs[0].exitPrice).toBeCloseTo(97.85);
  expect(result.trades[0].legs[0].grossPips).toBeCloseTo((97.9-101.15)/0.1);
 });
 it("fills a short stop at the worse executable opening price after an upward gap",()=>{
  const short:BacktestCandidate={id:"short-gap",signalIndex:0,direction:"sell",stopLoss:103,targets:{tp1:100,tp2:99,tp3:98},setup:"breakout-retest"};
  const result=runBacktest(bars([[101,102,100,101],[101,102,100.5,101.5],[104,105,97,103]]),[short],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs[0].exitPrice).toBeCloseTo(104.15);
  expect(result.trades[0].legs[0].grossPips).toBeCloseTo((100.85-104.1)/0.1);
 });
 it("records weighted target exits and realised pip result",()=>{
  const result=runBacktest(bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103.5,102,103.2],[104.5,105,104,104.8]]),[candidate],config);
  expect(result.trades[0].status).toBe("tp3");
  expect(result.trades[0].legs.map(x=>x.target)).toEqual(["tp1","tp2","tp3"]);
  expect(result.trades[0].netPips).not.toBeNull();
 });
 it("enforces one active entry until TP2 and then permits a runner-overlap entry",()=>{
  const data=bars([
   [100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103.5,102,103.2],
   [103.2,103.5,102.5,103],[103.5,104.5,103,104.2],[105,106,104.5,105.5],
  ]);
  const early={...candidate,id:"early",signalIndex:1};
  const afterTp2={...candidate,id:"after-tp2",signalIndex:2,stopLoss:100,targets:{tp1:104,tp2:105,tp3:106}};
  const result=runBacktest(data,[candidate,early,afterTp2],config);
  expect(result.trades.map(t=>t.id)).toEqual(["s1","after-tp2"]);
  expect(result.summary.rejectedCandidates).toBe(1);
 });
 it("requires explicit target allocations totalling 100%",()=>{
  expect(()=>runBacktest(bars([[100,101,99,100],[101,102,100,101]]),[candidate],{...config,targetAllocations:{tp1:1,tp2:0,tp3:0.1}})).toThrow(/sum to exactly 1/);
 });
 it("rejects invalid OHLC and duplicate candidate IDs",()=>{
  expect(()=>runBacktest(bars([[100,99,98,100],[101,102,100,101]]),[candidate],config)).toThrow(/Invalid OHLC/);
  expect(()=>runBacktest(bars([[100,101,99,100],[101,102,100,101]]),[candidate,{...candidate,signalIndex:0}],config)).toThrow(/Duplicate/);
 });
});
