import type { PriceCandle } from "../indicators/moving-average";
import { detectSupportResistance, type SupportResistanceConfig, type StructuralZone } from "./support-resistance";
import { buildAuditedZoneContext } from "./audited-zone-context";
import { evaluateZoneLifecycle, type ZoneLifecycleConfig } from "./zone-lifecycle";
import { classifyMultiTimeframeAlignment, getClosedCandles, type AnalysisTimeframe } from "./multi-timeframe";
import { detectEntrySetups, type EntrySetupConfig } from "./entry-setups";
import { evaluateTradeCandidate, type DecisionResult } from "./decision-pipeline";
import type { BacktestCandidate } from "../backtesting/backtest";
import { deriveM5TrailingStops, type M5TrailingConfig } from "../backtesting/m5-trailing";
export interface WalkForwardConfig {
 instrumentPipSize:number;zoneBuffer:number;maxStopDistancePips:number;minimumRiskRewardTp1:number;
 supportResistance:SupportResistanceConfig;zoneLifecycle:ZoneLifecycleConfig;entrySetups:EntrySetupConfig;
 minReactionDistance:number;separationBars:number;trailingStop?:M5TrailingConfig;
}
export interface WalkForwardInput {candles:{H1:PriceCandle[];M15:PriceCandle[];M5:PriceCandle[]};config:WalkForwardConfig}
export interface WalkForwardDecision {asOfUtc:number;m5Index:number;setup:string;zoneId:string;result:DecisionResult}
export interface WalkForwardResult {decisions:WalkForwardDecision[];candidates:BacktestCandidate[];skipped:{m5Index:number;reason:string}[];assumptions:string[]}
const DURATIONS:Record<AnalysisTimeframe,number>={H1:3600,M15:900,M5:300};
function validateSeries(name:string,candles:PriceCandle[]):void {
 for(let i=0;i<candles.length;i++){const c=candles[i];
  if(![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||c.high<c.low)throw new Error(`${name} contains invalid OHLC at index ${i}.`);
  if(i>0&&c.time<=candles[i-1].time)throw new Error(`${name} must be chronological.`);
 }
}
function validateConfig(c:WalkForwardConfig):void {
 if(!Number.isFinite(c.instrumentPipSize)||c.instrumentPipSize<=0||!Number.isFinite(c.zoneBuffer)||c.zoneBuffer<0||
 !Number.isFinite(c.maxStopDistancePips)||c.maxStopDistancePips<=0||!Number.isFinite(c.minimumRiskRewardTp1)||c.minimumRiskRewardTp1<0||
 !Number.isFinite(c.minReactionDistance)||c.minReactionDistance<=0||!Number.isInteger(c.separationBars)||c.separationBars<1)
 throw new Error("Walk-forward risk and zone settings must be explicit valid values.");
 if(c.trailingStop&&(!Number.isInteger(c.trailingStop.leftBars)||c.trailingStop.leftBars<1||
  !Number.isInteger(c.trailingStop.rightBars)||c.trailingStop.rightBars<1||
  !Number.isFinite(c.trailingStop.buffer)||c.trailingStop.buffer<0))
  throw new Error("Optional M5 trailing settings require positive pivot bars and a non-negative buffer.");
}
/** The first M5 candle whose OPEN is at or after zone availability. Earlier
 * candles may straddle the confirmation boundary and must not be used as
 * post-availability retest evidence. */
export function mapZoneAvailabilityToM5Index(m5:PriceCandle[],availableAtUtc:number):number {
 if(!Number.isFinite(availableAtUtc))throw new Error("Zone availability timestamp must be finite.");
 return m5.findIndex(c=>c.time>=availableAtUtc);
}
/** Only an unbroken, currently active opposing zone may be used as a structural target.
 * Broken, flip-candidate, flipped, invalidated and expired zones are not treated
 * as untouched opposing barriers by this target-selection stage. */
export function getEligibleOpposingZones(
 contexts:Array<{zone:StructuralZone;lifecycle:string}>,direction:"buy"|"sell",
):StructuralZone[] {
 const opposingSide=direction==="buy"?"resistance":"support";
 return contexts.filter(x=>x.lifecycle==="active"&&x.zone.side===opposingSide&&x.zone.strength!=="candidate")
  .map(x=>x.zone);
}
export function attachM5TrailingStops(
 candles:PriceCandle[],candidate:BacktestCandidate,config:M5TrailingConfig,
):BacktestCandidate {
 return {...candidate,trailingStops:deriveM5TrailingStops(candles,candidate,config)};
}
export function zoneAvailableAt(zone:StructuralZone,m15:PriceCandle[],rightBars:number):number|null {
 // A clustered zone's current bounds include every accepted pivot through lastTestIndex.
 // Do not replay earlier M5 candles against bounds that were only known after a later pivot.
 const confirmation=m15[zone.lastTestIndex+rightBars];
 return confirmation?confirmation.time+DURATIONS.M15:null;
}
/** Historical replay using only fully closed H1/M15/M5 data at each M5 close.
 * M15 pivots become eligible after their right-side confirmation candle closes. */
export function runWalkForwardAnalysis(input:WalkForwardInput):WalkForwardResult {
 const {candles,config}=input;
 validateSeries("H1",candles.H1);validateSeries("M15",candles.M15);validateSeries("M5",candles.M5);validateConfig(config);
 const decisions:WalkForwardDecision[]=[],candidates:BacktestCandidate[]=[],skipped:{m5Index:number;reason:string}[]=[];
 for(let i=1;i<candles.M5.length;i++){
  const asOfUtc=candles.M5[i].time+DURATIONS.M5;
  const m15=getClosedCandles(candles.M15,"M15",asOfUtc),m5=getClosedCandles(candles.M5,"M5",asOfUtc);
  if(m5.length<2){skipped.push({m5Index:i,reason:"Insufficient closed M5 candles."});continue;}
  const currentM5Index=m5.length-1;
  const alignment=classifyMultiTimeframeAlignment({asOfUtc,candles:{H1:candles.H1,M15:candles.M15,M5:candles.M5}});
  if(alignment.grade==="insufficient-data"||alignment.grade==="no-trade"){skipped.push({m5Index:i,reason:alignment.rationale});continue;}
  if(m15.length<config.supportResistance.leftBars+config.supportResistance.rightBars+1){skipped.push({m5Index:i,reason:"Insufficient closed M15 history for confirmed pivots."});continue;}
  const zones=detectSupportResistance(m15,config.supportResistance),contexts=[];
  for(const zone of zones){
   const availableAt=zoneAvailableAt(zone,m15,config.supportResistance.rightBars);
   if(availableAt===null||availableAt>asOfUtc)continue;
   const availableFromIndex=mapZoneAvailabilityToM5Index(m5,availableAt);
   if(availableFromIndex<0||availableFromIndex>currentM5Index)continue;
   const mappedZone={...zone,firstTestIndex:availableFromIndex,lastTestIndex:availableFromIndex};
   const lifecycle=evaluateZoneLifecycle(mappedZone,m5,currentM5Index,availableFromIndex,config.zoneLifecycle);
   const audited=buildAuditedZoneContext(mappedZone,m5,lifecycle.status,availableFromIndex,currentM5Index,{
    minReactionDistance:config.minReactionDistance,separationBars:config.separationBars,
   });
   contexts.push({zone:audited.zone,lifecycle:lifecycle.status,availableFromIndex});
  }
  if(!contexts.length){skipped.push({m5Index:i,reason:"No confirmed M15 zones are available to this M5 decision."});continue;}
  const setups=detectEntrySetups(m5,currentM5Index,contexts,config.entrySetups);let approved=0;
  for(const candidate of setups){
   const opposingZones=getEligibleOpposingZones(contexts,candidate.direction);
   const result=evaluateTradeCandidate({candidate,alignment,opposingZones,pipSize:config.instrumentPipSize,zoneBuffer:config.zoneBuffer,
    maxStopDistancePips:config.maxStopDistancePips,minimumRiskRewardTp1:config.minimumRiskRewardTp1});
   decisions.push({asOfUtc,m5Index:i,setup:candidate.setup,zoneId:candidate.zoneId,result});
   if(result.status!=="approved-candidate"||!result.plan)continue;
   const p=result.plan,signalIndex=candles.M5.findIndex(c=>c.time===m5[currentM5Index].time);
   if(signalIndex<0)continue;
   const backtestCandidate:BacktestCandidate={id:`wf-${signalIndex}-${candidate.setup}-${candidate.zoneId}`,signalIndex,direction:candidate.direction,
    stopLoss:p.stopLoss,targets:{tp1:p.targets.tp1.price,tp2:p.targets.tp2.price,tp3:p.targets.tp3.price},setup:candidate.setup};
   if(config.trailingStop)Object.assign(backtestCandidate,attachM5TrailingStops(candles.M5,backtestCandidate,config.trailingStop));
   candidates.push(backtestCandidate);
   approved++;
  }
  if(!setups.length)skipped.push({m5Index:i,reason:"No configured M5 entry pattern was detected."});
  else if(!approved)skipped.push({m5Index:i,reason:"Detected patterns failed technical decision gates."});
 }
 return {decisions,candidates,skipped,assumptions:[
  "Input timestamps are Unix epoch seconds and denote candle opening time.",
  "Each timeframe candle is eligible only after its full duration has elapsed.",
  "An M15 zone enters the M5 timeline only at the first M5 candle opening at or after its pivot confirmation close; a straddling candle is excluded from zone evidence.",
  "Zone strength and rejection counts are rebuilt from M5 interactions after zone availability; pivot counts are not treated as independent rejection proof.",
  "The current MTF engine approves aligned or neutral-H1 continuation grades only; evidence-based countertrend approval is not implemented.",
  "When explicitly configured, confirmed M5 pivot trailing events are attached to candidates; pivots activate only at the candle open after right-side confirmation and only after TP1 has been reached on an earlier candle.",
  "Spread, session, news, live-feed freshness and variable execution costs remain separate gates.",
  "This engine produces deterministic technical candidates, not profitability evidence or live trade instructions.",
 ]};
}
