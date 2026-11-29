import {describe,expect,it} from "vitest";
import {evaluateTradeCandidate} from "./decision-pipeline";
import type {AlignmentResult} from "./multi-timeframe";
import type {EntrySetupCandidate} from "./entry-setups";
const candidate:EntrySetupCandidate={setup:"breakout-retest",direction:"buy",index:20,zoneId:"r1",zoneLower:1999,zoneUpper:2001,triggerPrice:2000,invalidationPrice:1990,evidence:["close above zone"]};
const alignment:AlignmentResult={direction:"buy",grade:"A",rationale:"All structures bullish.",timeframes:{
 H1:{timeframe:"H1",closedCandleCount:100,latestClosedCandleUtc:1,bias:"bullish"},
 M15:{timeframe:"M15",closedCandleCount:100,latestClosedCandleUtc:1,bias:"bullish"},
 M5:{timeframe:"M5",closedCandleCount:100,latestClosedCandleUtc:1,bias:"bullish"},
}};
describe("evaluateTradeCandidate",()=>{
 it("approves a candidate only when alignment and plan gates pass",()=>{
  const r=evaluateTradeCandidate({candidate,alignment,opposingZones:[],pipSize:0.1,maxStopDistancePips:150,minimumRiskRewardTp1:0.1});
  expect(r.status).toBe("approved-candidate");
  expect(r.plan?.targets.tp1.price).toBeCloseTo(2002);
 });
 it("rejects a conflicting direction",()=>{
  const r=evaluateTradeCandidate({candidate,alignment:{...alignment,direction:"sell"},opposingZones:[],pipSize:0.1});
  expect(r.status).toBe("rejected");
  expect(r.reasons[0]).toMatch(/conflicts/);
 });
 it("rejects excessive stop distance",()=>{
  const r=evaluateTradeCandidate({candidate,alignment,opposingZones:[],pipSize:0.1,maxStopDistancePips:50});
  expect(r.status).toBe("rejected");
  expect(r.reasons[0]).toMatch(/exceeds/);
 });
 it("rejects invalid pip metadata instead of guessing",()=>{
  const r=evaluateTradeCandidate({candidate,alignment,opposingZones:[],pipSize:0});
  expect(r.status).toBe("rejected");
 });
});
