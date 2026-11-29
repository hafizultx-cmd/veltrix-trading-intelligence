import {describe,expect,it} from "vitest";
import {getEligibleOpposingZones,mapZoneAvailabilityToM5Index,runWalkForwardAnalysis,zoneAvailableAt} from "./walk-forward";
import {detectSupportResistance} from "./support-resistance";
import type {PriceCandle} from "../indicators/moving-average";
const flat=(start:number,count:number,step:number):PriceCandle[]=>Array.from({length:count},(_,i)=>({time:start+i*step,open:2000,high:2002,low:1998,close:2000}));
const wave=(start:number,count:number,step:number,scale:number,period:number,offset=0):PriceCandle[]=>Array.from({length:count},(_,i)=>{
 const close=2000+offset+i*scale*0.012+Math.sin(i*2*Math.PI/period)*scale;
 const open=i===0?close:2000+offset+(i-1)*scale*0.012+Math.sin((i-1)*2*Math.PI/period)*scale;
 return {time:start+i*step,open,high:Math.max(open,close)+scale*0.12,low:Math.min(open,close)-scale*0.12,close};
});
const config={
 instrumentPipSize:0.1,zoneBuffer:0.1,maxStopDistancePips:100,minimumRiskRewardTp1:0.5,
 supportResistance:{leftBars:2,rightBars:2,tolerance:1,minBarsBetweenTests:3,minRejectionDistance:0.5},
 zoneLifecycle:{breakBuffer:0.1,breakConfirmBars:2,flipRetestTolerance:0.5,maxAgeBars:500},
 entrySetups:{retestTolerance:0.5,sweepPenetration:0.1,rejectionCloseFraction:0.65,continuationLookback:3},
 minReactionDistance:0.5,separationBars:3,
};
describe("eligible opposing target zones",()=>{
 const makeZone=(id:string,side:"support"|"resistance",strength:"candidate"|"observed"|"strong"|"established"="strong")=>({id,side,lower:2000,upper:2001,center:2000.5,tests:2,independentRejections:2,strength,firstTestIndex:1,lastTestIndex:5,maxReaction:2});
 it("uses only active qualified opposing zones",()=>{
  const contexts=[
   {zone:makeZone("active","resistance"),lifecycle:"active"},
   {zone:makeZone("broken","resistance"),lifecycle:"broken"},
   {zone:makeZone("flipped","resistance"),lifecycle:"flipped"},
   {zone:makeZone("candidate","resistance","candidate"),lifecycle:"active"},
   {zone:makeZone("support","support"),lifecycle:"active"},
  ];
  expect(getEligibleOpposingZones(contexts,"buy").map(z=>z.id)).toEqual(["active"]);
  expect(getEligibleOpposingZones(contexts,"sell").map(z=>z.id)).toEqual(["support"]);
 });
});

describe("runWalkForwardAnalysis",()=>{
 it("excludes an M5 candle that opened before a zone became knowable",()=>{
  const bars=flat(0,5,300);
  expect(mapZoneAvailabilityToM5Index(bars,600)).toBe(2);
  expect(mapZoneAvailabilityToM5Index(bars,601)).toBe(3);
 });
 it("delays a clustered zone until its latest contributing pivot is confirmed",()=>{
  const highs=[10,12,15,12,10,11,15,12,10,11,15,12,10];
  const lows=highs.map(()=>5);
  const closes=highs.map((h,i)=>i===3||i===7||i===11?10:h-0.2);
  const m15=highs.map((high,i)=>({time:i*900,open:closes[i],high,low:lows[i],close:closes[i]}));
  const [zone]=detectSupportResistance(m15,{leftBars:1,rightBars:1,tolerance:0.25,minBarsBetweenTests:3,minRejectionDistance:1});
  expect(zone.lastTestIndex).toBe(10);
  expect(zoneAvailableAt(zone,m15,1)).toBe(12*900);
 });
 it("fails closed on flat data with insufficient structure",()=>{
  const result=runWalkForwardAnalysis({candles:{H1:flat(0,30,3600),M15:flat(0,120,900),M5:flat(0,360,300)},config});
  expect(result.candidates).toHaveLength(0);expect(result.skipped.length).toBeGreaterThan(0);
 });
 it("keeps historical replay decisions invariant when future non-flat candles are appended",()=>{
  const base={H1:wave(0,60,3600,3,9),M15:wave(0,240,900,2,11),M5:wave(0,720,300,1.5,13)};
  expect(new Set(base.M5.map(c=>c.close)).size).toBeGreaterThan(10);
  expect(new Set(base.M15.map(c=>c.close)).size).toBeGreaterThan(10);
  expect(new Set(base.H1.map(c=>c.close)).size).toBeGreaterThan(10);
  const first=runWalkForwardAnalysis({candles:base,config});
  const future={
   H1:wave(60*3600,8,3600,40,4,100),
   M15:wave(240*900,32,900,35,5,-100),
   M5:wave(720*300,80,300,50,6,150),
  };
  const second=runWalkForwardAnalysis({candles:{H1:[...base.H1,...future.H1],M15:[...base.M15,...future.M15],M5:[...base.M5,...future.M5]},config});
  expect(second.decisions.filter(x=>x.m5Index<base.M5.length)).toEqual(first.decisions);
  expect(second.candidates.filter(x=>x.signalIndex<base.M5.length)).toEqual(first.candidates);
  expect(second.skipped.filter(x=>x.m5Index<base.M5.length)).toEqual(first.skipped);
 });
 it("attaches chronological M5 trailing events when explicitly configured",()=>{
  const source={H1:wave(0,60,3600,3,9),M15:wave(0,240,900,2,11),M5:wave(0,720,300,1.5,13)};
  const result=runWalkForwardAnalysis({candles:source,config:{...config,trailingStop:{leftBars:2,rightBars:2,buffer:0.1}}});
  expect(result.candidates.length).toBeGreaterThan(0);
  expect(result.candidates.every(candidate=>Array.isArray(candidate.trailingStops))).toBe(true);
  for(const candidate of result.candidates){
   let previous=candidate.stopLoss;
   for(const event of candidate.trailingStops??[]){
    expect(event.effectiveFromIndex).toBeGreaterThan(candidate.signalIndex+1);
    expect(candidate.direction==="buy"?event.stopLoss>previous&&event.stopLoss<source.M5[candidate.signalIndex+1].open:event.stopLoss<previous&&event.stopLoss>source.M5[candidate.signalIndex+1].open).toBe(true);
    previous=event.stopLoss;
   }
  }
 });
 it("validates optional trailing-stop settings even when no candidates are found",()=>{
  expect(()=>runWalkForwardAnalysis({candles:{H1:flat(0,30,3600),M15:flat(0,120,900),M5:flat(0,360,300)},config:{...config,trailingStop:{leftBars:0,rightBars:2,buffer:0}}})).toThrow(/trailing settings/);
 });
 it("rejects non-chronological source candles",()=>{
  expect(()=>runWalkForwardAnalysis({candles:{H1:flat(0,4,3600),M15:flat(0,12,900),M5:flat(0,12,300).reverse()},config})).toThrow(/M5 must be chronological/);
 });
});
