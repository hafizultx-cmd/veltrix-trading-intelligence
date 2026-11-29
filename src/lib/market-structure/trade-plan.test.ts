import { describe, expect, it } from "vitest";
import { buildTradePlan } from "./trade-plan";
import type { StructuralZone } from "./support-resistance";
const zone=(id:string,side:"support"|"resistance",lower:number,upper:number):StructuralZone=>({id,side,lower,upper,center:(lower+upper)/2,tests:2,independentRejections:2,strength:"strong",firstTestIndex:1,lastTestIndex:10,maxReaction:2});
describe("buildTradePlan",()=>{
 it("uses fixed pip targets when no opposing structural zones qualify",()=>{
  const p=buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,opposingZones:[]});
  expect(p.targets.tp1.price).toBeCloseTo(2002);
  expect(p.targets.tp2.price).toBeCloseTo(2003.5);
  expect(p.targets.tp3.price).toBeCloseTo(2005);
 });
 it("uses qualified resistance zones for buy targets beyond each prior target",()=>{
  const p=buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,opposingZones:[zone("r1","resistance",2004,2005),zone("r2","resistance",2010,2011)]});
  expect(p.targets.tp2).toEqual({price:2004,source:"structural-zone"});
  expect(p.targets.tp3).toEqual({price:2010,source:"structural-zone"});
 });
 it("ignores observed and candidate zones as structural targets",()=>{
  const observed={...zone("observed","resistance",2004,2005),strength:"observed" as const};
  const candidate={...zone("candidate","resistance",2006,2007),strength:"candidate" as const};
  const p=buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,opposingZones:[observed,candidate]});
  expect(p.targets.tp2).toEqual({price:2003.5,source:"fallback"});
  expect(p.targets.tp3).toEqual({price:2005,source:"fallback"});
 });
 it("applies the zone buffer from the near edge and preserves target ordering",()=>{
  const p=buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,zoneBuffer:0.5,opposingZones:[zone("r1","resistance",2004,2005),zone("r2","resistance",2010,2011)]});
  expect(p.targets.tp2.price).toBe(2003.5);
  expect(p.targets.tp3.price).toBe(2009.5);
 });
 it("rejects malformed or duplicate structural zones",()=>{
  expect(()=>buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,opposingZones:[{...zone("bad","resistance",2004,2005),center:2010}]})).toThrow(/geometry/);
  expect(()=>buildTradePlan({direction:"buy",entry:2000,stopLoss:1990,pipSize:0.1,opposingZones:[zone("same","resistance",2004,2005),zone("same","resistance",2010,2011)]})).toThrow(/unique/);
 });
 it("rejects a stop on the wrong side of entry",()=>expect(()=>buildTradePlan({direction:"buy",entry:2000,stopLoss:2001,pipSize:0.1,opposingZones:[]})).toThrow(/protective direction/));
 it("validates pip size",()=>expect(()=>buildTradePlan({direction:"sell",entry:2000,stopLoss:2010,pipSize:0,opposingZones:[]})).toThrow(/pip size/));
 it("uses the nearest qualified support zones for sell targets in descending price order",()=>{
  const p=buildTradePlan({direction:"sell",entry:2000,stopLoss:2010,pipSize:0.1,opposingZones:[zone("s2","support",1989,1990),zone("s1","support",1995,1996)]});
  expect(p.targets.tp2).toEqual({price:1996,source:"structural-zone"});
  expect(p.targets.tp3).toEqual({price:1990,source:"structural-zone"});
  expect(p.targets.tp1.price).toBeLessThan(2000);
 });
 it("applies the sell-side zone buffer above each support near edge",()=>{
  const p=buildTradePlan({direction:"sell",entry:2000,stopLoss:2010,pipSize:0.1,zoneBuffer:0.5,opposingZones:[zone("s1","support",1995,1996),zone("s2","support",1989,1990)]});
  expect(p.targets.tp2.price).toBe(1996.5);
  expect(p.targets.tp3.price).toBe(1990.5);
  expect(p.targets.tp3.price).toBeLessThan(p.targets.tp2.price);
 });
});
