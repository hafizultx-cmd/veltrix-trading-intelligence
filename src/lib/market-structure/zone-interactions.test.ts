import {describe,expect,it} from "vitest";
import {measureZoneInteractions} from "./zone-interactions";
import type {PriceCandle} from "../indicators/moving-average";
import type {StructuralZone} from "./support-resistance";
const zone:StructuralZone={id:"support",side:"support",lower:99,upper:101,center:100,tests:0,independentRejections:0,strength:"candidate",firstTestIndex:0,lastTestIndex:0,maxReaction:0};
function bars(rows:number[][]):PriceCandle[]{return rows.map(([open,high,low,close],i)=>({time:100+i*60,open,high,low,close}));}
describe("measureZoneInteractions",()=>{
 it("does not count the first touch candle as its own rejection",()=>{
  const result=measureZoneInteractions(zone,bars([[100,102,100,102]]),0,0,{minReactionDistance:0.5,separationBars:2});
  expect(result.tests).toBe(1);
  expect(result.independentRejections).toBe(0);
 });
 it("confirms rejection only on a later candle fully outside the zone",()=>{
  const result=measureZoneInteractions(zone,bars([[100,102,100,102],[102,103,102,102.5]]),0,1,{minReactionDistance:0.5,separationBars:2});
  expect(result.tests).toBe(1);
  expect(result.independentRejections).toBe(1);
  expect(result.rejectionEvents).toEqual([{touchIndex:0,confirmedIndex:1,reactionDistance:1.5}]);
 });
});
