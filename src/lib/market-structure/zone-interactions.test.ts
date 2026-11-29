import {describe,expect,it} from "vitest";
import {measureZoneInteractions} from "./zone-interactions";
import type {PriceCandle} from "../indicators/moving-average";
import type {StructuralZone} from "./support-resistance";
const zone:StructuralZone={id:"s",side:"support",lower:99,upper:101,center:100,tests:0,independentRejections:0,strength:"candidate",firstTestIndex:0,lastTestIndex:0,maxReaction:0};
function bars(rows:number[][]):PriceCandle[]{return rows.map(([open,high,low,close],i)=>({time:100+i*60,open,high,low,close}));}
describe("measureZoneInteractions",()=>{
 it("counts a multi-candle touch as one test and one confirmed rejection",()=>{
  const r=measureZoneInteractions(zone,bars([[100,101.5,100,100.5],[100.5,101.2,99.8,100.2],[100.2,101,99.9,100.5],[101.5,102,101.2,101.8],[102,103,101.5,102.5]]),0,4,{minReactionDistance:0.5,separationBars:2});
  expect(r.tests).toBe(1);expect(r.independentRejections).toBe(1);
  expect(r.rejectionEvents[0].touchIndex).toBe(0);
 });
 it("counts a later separated revisit as independent",()=>{
  const r=measureZoneInteractions(zone,bars([[100,101.5,100,100.5],[101.5,102,101.2,101.8],[102,103,101.5,102.5],[100,101.5,99.8,100],[101.5,102,101.2,101.8]]),0,4,{minReactionDistance:0.5,separationBars:2});
  expect(r.tests).toBe(2);expect(r.independentRejections).toBe(2);
 });
 it("does not count a touch until its rejection distance is confirmed",()=>{
  const r=measureZoneInteractions(zone,bars([[100,101.5,100,100.5],[100.5,101.2,99.8,100.2]]),0,1,{minReactionDistance:1,separationBars:2});
  expect(r.tests).toBe(1);expect(r.independentRejections).toBe(0);
 });
 it("rejects invalid ranges and unordered candles",()=>{
  expect(()=>measureZoneInteractions(zone,bars([[100,101,99,100]]),0,0,{minReactionDistance:0})).toThrow();
  expect(()=>measureZoneInteractions(zone,bars([[100,101,99,100],[100,101,99,100]]).reverse(),0,1)).toThrow(/chronological/);
 });
});
