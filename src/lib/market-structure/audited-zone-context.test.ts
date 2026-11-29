import {describe,expect,it} from "vitest";
import {buildAuditedZoneContext} from "./audited-zone-context";
import type {PriceCandle} from "../indicators/moving-average";
import type {StructuralZone} from "./support-resistance";
const zone:StructuralZone={id:"s",side:"support",lower:99,upper:101,center:100,tests:9,independentRejections:9,strength:"established",firstTestIndex:0,lastTestIndex:0,maxReaction:9};
const rows=[[100,101.5,100,100.5],[101.5,102,101.2,101.8],[102,103,101.5,102.5],[100,101.5,99.8,100],[101.5,102,101.2,101.8]];
const bars:PriceCandle[]=rows.map(([open,high,low,close],i)=>({time:100+i*60,open,high,low,close}));
describe("buildAuditedZoneContext",()=>{
 it("replaces pivot-derived counts with independent post-availability visits",()=>{
  const c=buildAuditedZoneContext(zone,bars,"active",0,4,{minReactionDistance:0.5,separationBars:2});
  expect(c.zone.tests).toBe(2);
  expect(c.zone.independentRejections).toBe(2);
  expect(c.zone.strength).toBe("strong");
  expect(c.zone.lastTestIndex).toBe(3);
 });
});
