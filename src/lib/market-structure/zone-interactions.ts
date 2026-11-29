import type { PriceCandle } from "../indicators/moving-average";
import type { StructuralZone } from "./support-resistance";

export interface ZoneInteractionConfig {
  minReactionDistance:number;
  separationBars:number;
}
export interface ZoneRejectionEvent {
  touchIndex:number;
  confirmedIndex:number;
  reactionDistance:number;
}
export interface ZoneInteractionEvidence {
  tests:number;
  independentRejections:number;
  maxReaction:number;
  lastTouchIndex:number|null;
  rejectionEvents:ZoneRejectionEvent[];
}
const DEFAULTS:ZoneInteractionConfig={minReactionDistance:0.5,separationBars:3};

/**
 * Counts distinct post-availability visits to a known zone. Consecutive
 * candles overlapping the zone are one visit; a rejection is counted only
 * after a later, non-overlapping candle closes sufficiently away. The scan
 * is chronological and never uses candles after endIndex.
 */
export function measureZoneInteractions(
 zone:StructuralZone,candles:PriceCandle[],availableFromIndex:number,endIndex=candles.length-1,
 overrides:Partial<ZoneInteractionConfig>={}
):ZoneInteractionEvidence {
 const cfg={...DEFAULTS,...overrides};
 if(!Number.isInteger(availableFromIndex)||availableFromIndex<0||availableFromIndex>=candles.length||
   !Number.isInteger(endIndex)||endIndex<availableFromIndex||endIndex>=candles.length)
   throw new Error("Zone interaction indices must reference the available candle range.");
 if(!Number.isFinite(zone.lower)||!Number.isFinite(zone.upper)||zone.lower>=zone.upper)
   throw new Error("Zone boundaries must be finite and lower must be below upper.");
 if(!Number.isFinite(cfg.minReactionDistance)||cfg.minReactionDistance<=0||
   !Number.isInteger(cfg.separationBars)||cfg.separationBars<1)
   throw new Error("Reaction distance and separation bars must be positive.");
 for(let i=0;i<=endIndex;i++){
  const c=candles[i];
  if(![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)||
   c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||c.high<c.low)
   throw new Error(`Invalid OHLC candle at index ${i}.`);
  if(i>0&&c.time<=candles[i-1].time)throw new Error("Candles must be strictly chronological.");
 }
 let tests=0,activeTouch:number|null=null,lastTouchIndex:number|null=null;
 let awayBars=0,confirmedForTouch=false,maxReaction=0;
 const rejectionEvents:ZoneRejectionEvent[]=[];
 for(let i=availableFromIndex;i<=endIndex;i++){
  const c=candles[i],touch=c.low<=zone.upper&&c.high>=zone.lower;
  if(touch){
   if(activeTouch===null&& (lastTouchIndex===null||i-lastTouchIndex>=cfg.separationBars)){
    activeTouch=i;tests++;confirmedForTouch=false;awayBars=0;
   }
   awayBars=0;
  }else if(activeTouch!==null){
   awayBars++;
  }
  // The touch candle itself cannot prove rejection. Require a later candle
  // whose full range has left the zone and whose close meets the reaction threshold.
  if(activeTouch!==null&&!touch&&!confirmedForTouch){
   const reaction=zone.side==="support"?c.close-zone.upper:zone.lower-c.close;
   if(reaction>=cfg.minReactionDistance){
    confirmedForTouch=true;maxReaction=Math.max(maxReaction,reaction);
    rejectionEvents.push({touchIndex:activeTouch,confirmedIndex:i,reactionDistance:reaction});
   }
  }
  if(activeTouch!==null&&awayBars>=cfg.separationBars){
   lastTouchIndex=activeTouch;activeTouch=null;awayBars=0;
  }
 }
 if(activeTouch!==null)lastTouchIndex=activeTouch;
 return {tests,independentRejections:rejectionEvents.length,maxReaction,lastTouchIndex,rejectionEvents};
}
