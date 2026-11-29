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
 it("realises an opening-gap target before a later stop touch in the same candle",()=>{
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103,98,101]]);
  const result=runBacktest(data,[candidate],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1","stop-loss"]);
  expect(result.trades[0].legs.map(leg=>leg.allocation)).toEqual([0.5,0.5]);
  expect(result.trades[0].remainingAllocation).toBeCloseTo(0);
 });
 it("keeps the remainder ambiguous when a later intrabar target and stop share the candle",()=>{
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103.2,98,101]]);
  const result=runBacktest(data,[candidate],config);
  expect(result.trades[0].status).toBe("ambiguous");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1"]);
  expect(result.trades[0].remainingAllocation).toBeCloseTo(0.5);
 });
 it("realises a short opening-gap target before a later stop touch in the same candle",()=>{
  const short:BacktestCandidate={id:"short-target-gap",signalIndex:0,direction:"sell",stopLoss:103,targets:{tp1:100,tp2:99,tp3:98},setup:"breakout-retest"};
  const data=bars([[101,102,100,101],[101,102,100.5,101.5],[99,104,99.5,101]]);
  const result=runBacktest(data,[short],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1","stop-loss"]);
  expect(result.trades[0].legs.map(leg=>leg.allocation)).toEqual([0.5,0.5]);
 });
 it("fills a short stop at the worse executable opening price after an upward gap",()=>{
  const short:BacktestCandidate={id:"short-gap",signalIndex:0,direction:"sell",stopLoss:103,targets:{tp1:100,tp2:99,tp3:98},setup:"breakout-retest"};
  const result=runBacktest(bars([[101,102,100,101],[101,102,100.5,101.5],[104,105,97,103]]),[short],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs[0].exitPrice).toBeCloseTo(104.15);
  expect(result.trades[0].legs[0].grossPips).toBeCloseTo((100.85-104.1)/0.1);
 });
 it("applies mirrored short entry/exit costs and deducts commission once per closed allocation",()=>{
  const short:BacktestCandidate={id:"short-costs",signalIndex:0,direction:"sell",stopLoss:103,targets:{tp1:100,tp2:99,tp3:98},setup:"breakout-retest"};
  const data=bars([[101,102,100,101],[101,102,100.5,101.5],[100,100.2,99.8,100]]);
  const result=runBacktest(data,[short],config);
  expect(result.trades[0].entryPrice).toBeCloseTo(100.85);
  expect(result.trades[0].legs[0].exitPrice).toBeCloseTo(100.05);
  expect(result.trades[0].legs[0].netPips).toBeCloseTo(8);
  expect(result.trades[0].netPips).toBeCloseTo(3.9);
 });
 it("records weighted target exits and realised pip result",()=>{
  const result=runBacktest(bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,103.5,102,103.2],[104.5,105,104,104.8]]),[candidate],config);
  expect(result.trades[0].status).toBe("tp3");
  expect(result.trades[0].remainingAllocation).toBeCloseTo(0);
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
 it("retains earlier realised partial exits when a later candle is ambiguous",()=>{
  const data=bars([[100,101,99.5,100.5],[101,102.5,100.5,102.2],[102.2,103.5,98,101]]);
  const result=runBacktest(data,[candidate],config);
  expect(result.trades[0].status).toBe("ambiguous");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1"]);
  expect(result.trades[0].netPips).not.toBeNull();
  expect(result.trades[0].remainingAllocation).toBeCloseTo(0.5);
  expect(result.summary.netPips).toBeGreaterThan(0);
  expect(result.summary.wins).toBe(0);
  expect(result.summary.winRate).toBeNull();
 });
 it("does not count an end-of-data partial exit as a completed win",()=>{
  const data=bars([[100,101,99.5,100.5],[101,102.5,100.5,102.2]]);
  const result=runBacktest(data,[candidate],config);
  expect(result.trades[0].status).toBe("end-of-data");
  expect(result.trades[0].remainingAllocation).toBeCloseTo(0.5);
  expect(result.summary.netPips).toBeGreaterThan(0);
  expect(result.summary.wins).toBe(0);
  expect(result.summary.winRate).toBeNull();
 });
 it("activates a confirmed long swing stop only on a later candle after TP1",()=>{
  const trailed={...candidate,trailingStops:[{effectiveFromIndex:3,stopLoss:101.1}]};
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.5,102.6,102.1,102.3],[101.2,101.4,100.8,101]]);
  const result=runBacktest(data,[trailed],config);
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1","stop-loss"]);
  expect(result.trades[0].legs[1].exitPrice).toBeCloseTo(101.05);
 });
 it("rejects a swing stop that reaches or crosses entry",()=>{
  const trailed={...candidate,trailingStops:[{effectiveFromIndex:3,stopLoss:101.15}]};
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102,102.5,101.5,102],[102,102.5,101.5,102]]);
  const result=runBacktest(data,[trailed],config);
  expect(result.summary.rejectedCandidates).toBe(1);
  expect(result.trades).toHaveLength(0);
 });
 it("unlocks a new signal when TP2 is reached even with zero TP2 allocation",()=>{
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102,102.5,101.5,102.2],[102.8,103.2,102.5,103],[103,103.5,102.8,103.2],[104,104.5,103.5,104.2]]);
  const firstConfig={...config,targetAllocations:{tp1:0.5,tp2:0,tp3:0.5}};
  const second={...candidate,id:"after-zero-allocation-tp2",signalIndex:3,stopLoss:100,targets:{tp1:104,tp2:105,tp3:106}};
  const result=runBacktest(data,[candidate,second],firstConfig);
  expect(result.trades.map(trade=>trade.id)).toEqual(["s1","after-zero-allocation-tp2"]);
  expect(result.summary.rejectedCandidates).toBe(0);
 });
 it("does not reclassify a previously reached zero-allocation target as a same-bar ambiguity",()=>{
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.2,102.5,102.1,102.3],[101,102.5,98.5,99]]);
  const noTp1={...config,targetAllocations:{tp1:0,tp2:0.5,tp3:0.5}};
  const result=runBacktest(data,[candidate],noTp1);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["stop-loss"]);
 });
 it("aggregates overlapping trade exits on the same candle before measuring drawdown",()=>{
  const data=bars([
   [100,101,99.5,100.5],
   [101,101.5,100.5,101],
   [102.5,103.5,102,103.2],
   [103.2,104.5,102.5,104.2],
  ]);
  const overlappingSell:BacktestCandidate={id:"same-candle-sell",signalIndex:2,direction:"sell",stopLoss:104,targets:{tp1:102,tp2:101,tp3:100},setup:"breakout-retest"};
  const result=runBacktest(data,[candidate,overlappingSell],config);
  expect(result.trades.map(trade=>trade.status)).toEqual(["tp3","stop-loss"]);
  expect(result.trades[0].exitIndex).toBe(result.trades[1].exitIndex);
  expect(result.summary.maxDrawdownPips).toBeGreaterThan(0);
 });
 it("measures drawdown from the chronological sequence of partial exits",()=>{
  const data=bars([[100,101,99.5,100.5],[101,101.5,100.5,101],[102.2,102.5,102.1,102.3],[98,99,97.5,98.5]]);
  const result=runBacktest(data,[candidate],config);
  expect(result.trades[0].status).toBe("stop-loss");
  expect(result.trades[0].legs.map(leg=>leg.target)).toEqual(["tp1","stop-loss"]);
  expect(result.summary.maxDrawdownPips).toBeGreaterThan(0);
  expect(result.summary.maxConsecutiveLosses).toBe(1);
 });
});
