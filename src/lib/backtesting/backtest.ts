import type { PriceCandle } from "../indicators/moving-average";
import type { TradeDirection } from "../market-structure/entry-setups";

export type BacktestExitReason = "tp1" | "tp2" | "tp3" | "stop-loss" | "ambiguous" | "end-of-data";
export interface BacktestCandidate {
  id:string;
  signalIndex:number;
  direction:TradeDirection;
  stopLoss:number;
  targets:{tp1:number;tp2:number;tp3:number};
  setup:string;
  /** Confirmed M5 swing stops; each becomes active at the named candle open. */
  trailingStops?:Array<{effectiveFromIndex:number;stopLoss:number}>;
}
export interface BacktestConfig {
  pipSize:number;
  spreadPrice:number;
  slippagePricePerSide:number;
  commissionPipsRoundTurn:number;
  targetAllocations:{tp1:number;tp2:number;tp3:number};
}
export interface BacktestExitLeg { target:"tp1"|"tp2"|"tp3"|"stop-loss"; allocation:number; exitPrice:number; grossPips:number; netPips:number; exitIndex:number }
export interface BacktestTrade {
  id:string; setup:string; direction:TradeDirection; signalIndex:number; entryIndex:number;
  signalClose:number; entryPrice:number; initialStop:number;
  status:BacktestExitReason; exitIndex:number|null; legs:BacktestExitLeg[];
  remainingAllocation:number; grossPips:number|null; netPips:number|null; barsHeld:number|null; notes:string[];
}
export interface BacktestSummary {
  totalCandidates:number; enteredTrades:number; rejectedCandidates:number; wins:number; losses:number;
  ambiguous:number; endOfData:number; winRate:number|null; grossPips:number; netPips:number;
  profitFactor:number|null; expectancyPips:number|null; averageBarsHeld:number|null;
  maxDrawdownPips:number; maxConsecutiveLosses:number;
}
export interface BacktestResult { trades:BacktestTrade[]; summary:BacktestSummary; assumptions:string[] }

function validateCandles(candles:PriceCandle[]):void {
  for(let i=0;i<candles.length;i++){
    const c=candles[i];
    if(![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close)||c.high<c.low)
      throw new Error(`Invalid OHLC candle at index ${i}.`);
    if(i>0&&c.time<=candles[i-1].time) throw new Error("Candles must be chronological and strictly increasing.");
  }
}
function validateConfig(c:BacktestConfig):void {
  if(!Number.isFinite(c.pipSize)||c.pipSize<=0||!Number.isFinite(c.spreadPrice)||c.spreadPrice<0||
    !Number.isFinite(c.slippagePricePerSide)||c.slippagePricePerSide<0||
    !Number.isFinite(c.commissionPipsRoundTurn)||c.commissionPipsRoundTurn<0)
    throw new Error("Backtest costs and pip size must be finite non-negative values; pip size must be positive.");
  const a=c.targetAllocations;
  if(![a.tp1,a.tp2,a.tp3].every(x=>Number.isFinite(x)&&x>=0)||Math.abs(a.tp1+a.tp2+a.tp3-1)>1e-8)
    throw new Error("Target allocations must be non-negative and sum to exactly 1. Configure them explicitly; no default allocation is assumed.");
}
function adverseEntry(mid:number,d:TradeDirection,halfSpread:number,slip:number):number {
  return d==="buy"?mid+halfSpread+slip:mid-halfSpread-slip;
}
function executableRange(c:PriceCandle,d:TradeDirection,halfSpread:number):{high:number;low:number}{
  return d==="buy"?{high:c.high-halfSpread,low:c.low-halfSpread}:{high:c.high+halfSpread,low:c.low+halfSpread};
}
function adverseExit(price:number,d:TradeDirection,slippage:number):number {
  return d==="buy"?price-slippage:price+slippage;
}
function validateCandidate(x:BacktestCandidate,candles:PriceCandle[],pipSize:number):string|null {
  if(!x.id||!x.setup||!Number.isInteger(x.signalIndex)||x.signalIndex<0||x.signalIndex>=candles.length-1) return "Candidate requires an id, setup and a signal candle with a following entry candle.";
  if(![x.stopLoss,x.targets.tp1,x.targets.tp2,x.targets.tp3].every(Number.isFinite)) return "Candidate stop and target prices must be finite.";
  const entry=candles[x.signalIndex+1].open;
  const fill=adverseEntry(entry,x.direction,0,0);
  const ordered=x.direction==="buy"?x.stopLoss<fill&&x.targets.tp1>fill&&x.targets.tp2>x.targets.tp1&&x.targets.tp3>x.targets.tp2:
   x.stopLoss>fill&&x.targets.tp1<fill&&x.targets.tp2<x.targets.tp1&&x.targets.tp3<x.targets.tp2;
  if(!ordered) return "Next-candle open invalidates the candidate's stop/target ordering.";
  if(!Number.isFinite(pipSize)||pipSize<=0)return "Pip size is invalid.";
  let previousIndex=x.signalIndex+1,previousStop=x.stopLoss;
  for(const trail of x.trailingStops??[]){
    if(!Number.isInteger(trail.effectiveFromIndex)||trail.effectiveFromIndex<=previousIndex||
      trail.effectiveFromIndex>=candles.length||!Number.isFinite(trail.stopLoss))
      return "Trailing stops must have strictly increasing valid activation candle indexes and finite prices.";
    const tightens=x.direction==="buy"?trail.stopLoss>previousStop:trail.stopLoss<previousStop;
    const remainsProtective=x.direction==="buy"?trail.stopLoss<entry:trail.stopLoss>entry;
    if(!tightens||!remainsProtective)return "Trailing stops must tighten the protective stop without reaching or crossing entry.";
    previousIndex=trail.effectiveFromIndex;previousStop=trail.stopLoss;
  }
  return null;
}

/**
 * Candle-based, chronological backtest. Candle OHLC is treated as mid-price.
 * Entry is the next candle open; exits are evaluated on executable bid/ask
 * approximations using half-spread plus adverse slippage. If stop and any
 * target occur in one candle, the unresolved remainder is marked ambiguous;
 * earlier realised allocations remain in portfolio P&L.
 */
export function runBacktest(candles:PriceCandle[],candidates:BacktestCandidate[],config:BacktestConfig):BacktestResult {
  validateCandles(candles);validateConfig(config);
  const seen=new Set<string>(),trades:BacktestTrade[]=[];let rejectedCandidates=0;
  const half=config.spreadPrice/2;
  let nextEligibleSignalIndex=0;let blockedByAmbiguous=false;
  for(const candidate of [...candidates].sort((a,b)=>a.signalIndex-b.signalIndex)){
    if(seen.has(candidate.id))throw new Error(`Duplicate candidate id: ${candidate.id}`);seen.add(candidate.id);
    if(blockedByAmbiguous||candidate.signalIndex<nextEligibleSignalIndex){rejectedCandidates++;continue;}
    const invalid=validateCandidate(candidate,candles,config.pipSize);
    if(invalid){rejectedCandidates++;continue;}
    const entryIndex=candidate.signalIndex+1,signalClose=candles[candidate.signalIndex].close;
    const entryPrice=adverseEntry(candles[entryIndex].open,candidate.direction,half,config.slippagePricePerSide);
    const ordered=candidate.direction==="buy"?candidate.stopLoss<entryPrice&&candidate.targets.tp1>entryPrice&&candidate.targets.tp2>candidate.targets.tp1&&candidate.targets.tp3>candidate.targets.tp2:
      candidate.stopLoss>entryPrice&&candidate.targets.tp1<entryPrice&&candidate.targets.tp2<candidate.targets.tp1&&candidate.targets.tp3<candidate.targets.tp2;
    if(!ordered){rejectedCandidates++;continue;}
    const legs:BacktestExitLeg[]=[];let status:BacktestExitReason="end-of-data",exitIndex:number|null=null;
    let remaining=1;let tp2ReachedAt:number|null=null;let tp1ReachedAt:number|null=null;
    let activeStop=candidate.stopLoss;let trailCursor=0;
    const reachedTargets=new Set<"tp1"|"tp2"|"tp3">();
    const notes:string[]=["Entry filled at the next candle open with adverse spread and slippage."];
    for(let i=entryIndex;i<candles.length&&remaining>1e-10;i++){
      // A confirmed swing stop becomes active only on its declared candle
      // open and only after TP1 was reached on an earlier completed candle.
      while((candidate.trailingStops?.[trailCursor]?.effectiveFromIndex??Infinity)<=i){
        const trail=candidate.trailingStops![trailCursor];
        if(tp1ReachedAt!==null&&tp1ReachedAt<i)activeStop=trail.stopLoss;
        trailCursor++;
      }
      const range=executableRange(candles[i],candidate.direction,half);
      const stopHit=candidate.direction==="buy"?range.low<=activeStop:range.high>=activeStop;
      const executableOpen=candidate.direction==="buy"?candles[i].open-half:candles[i].open+half;
      const gapThroughStop=stopHit&&(candidate.direction==="buy"?executableOpen<=activeStop:executableOpen>=activeStop);
      const targets=(["tp1","tp2","tp3"] as const).map(t=>({target:t,price:candidate.targets[t],hit:candidate.direction==="buy"?range.high>=candidate.targets[t]:range.low<=candidate.targets[t]}));
      const hitTargets=targets.filter(t=>t.hit&&!reachedTargets.has(t.target));
      const gapTargets=targets.filter(t=>!reachedTargets.has(t.target)&&
        (candidate.direction==="buy"?executableOpen>=t.price:executableOpen<=t.price));
      for(const target of hitTargets)reachedTargets.add(target.target);
      if(hitTargets.some(t=>t.target==="tp1")&&tp1ReachedAt===null)tp1ReachedAt=i;
      if(hitTargets.some(t=>t.target==="tp2")&&tp2ReachedAt===null)tp2ReachedAt=i;
      const pending=hitTargets.filter(t=>config.targetAllocations[t.target]>0);
      // A target crossed at the executable candle open is known to precede
      // later intrabar movement. Other target touches remain unordered.
      const certainTargets=stopHit?gapTargets:[];
      for(const t of certainTargets){
        const allocation=Math.min(remaining,config.targetAllocations[t.target]);
        if(allocation<=0)continue;
        const exitPrice=adverseExit(t.price,candidate.direction,config.slippagePricePerSide);
        const gross=(candidate.direction==="buy"?t.price-entryPrice:entryPrice-t.price)/config.pipSize;
        const netGross=(candidate.direction==="buy"?exitPrice-entryPrice:entryPrice-exitPrice)/config.pipSize;
        legs.push({target:t.target,allocation,exitPrice,grossPips:gross,netPips:netGross,exitIndex:i});
        remaining-=allocation;
      }
      if(remaining<=1e-10){status=legs.at(-1)?.target??"tp3";exitIndex=i;break;}
      const uncertainTargets=hitTargets.filter(t=>!gapTargets.some(g=>g.target===t.target));
      if(stopHit&&uncertainTargets.length&&!gapThroughStop){
        status="ambiguous";exitIndex=i;notes.push("A stop and an intrabar target touch shared one OHLC candle; their order is unknowable after any opening-gap target fills.");break;
      }
      if(stopHit){
        // A gap through a stop is known to occur at the candle open, before its later high/low.
        // Use the worse executable opening price rather than granting a fill at the stop level.
        const stopFill=gapThroughStop?executableOpen:activeStop;
        const gross=(candidate.direction==="buy"?stopFill-entryPrice:entryPrice-stopFill)/config.pipSize;
        const exitPrice=adverseExit(stopFill,candidate.direction,config.slippagePricePerSide);
        const netGross=(candidate.direction==="buy"?exitPrice-entryPrice:entryPrice-exitPrice)/config.pipSize;
        legs.push({target:"stop-loss",allocation:remaining,exitPrice,grossPips:gross,netPips:netGross,exitIndex:i});
        status="stop-loss";exitIndex=i;remaining=0;break;
      }
      for(const t of pending.filter(t=>!stopHit||!gapTargets.some(g=>g.target===t.target))){
        const allocation=Math.min(remaining,config.targetAllocations[t.target]);
        if(allocation<=0)continue;
        const exitPrice=adverseExit(t.price,candidate.direction,config.slippagePricePerSide);
        const gross=(candidate.direction==="buy"?t.price-entryPrice:entryPrice-t.price)/config.pipSize;
        const netGross=(candidate.direction==="buy"?exitPrice-entryPrice:entryPrice-exitPrice)/config.pipSize;
        legs.push({target:t.target,allocation,exitPrice,grossPips:gross,netPips:netGross,exitIndex:i});
        remaining-=allocation;
      }
      if(remaining<=1e-10){status=legs.at(-1)?.target??"tp3";exitIndex=i;break;}
    }
    if(status==="end-of-data"&&remaining>1e-10)notes.push("Open remainder was not force-closed because no end-of-data liquidation rule was configured.");
    if(status==="ambiguous")blockedByAmbiguous=true;
    else if(tp2ReachedAt!==null)nextEligibleSignalIndex=tp2ReachedAt;
    else if(exitIndex!==null)nextEligibleSignalIndex=exitIndex;
    else blockedByAmbiguous=true;
    const closedAllocation=legs.reduce((sum,leg)=>sum+leg.allocation,0);
    const gross=legs.reduce((sum,leg)=>sum+leg.grossPips*leg.allocation,0);
    const costs=config.commissionPipsRoundTurn*closedAllocation;
    const net=legs.reduce((sum,leg)=>sum+leg.netPips*leg.allocation,0)-costs;
    trades.push({id:candidate.id,setup:candidate.setup,direction:candidate.direction,signalIndex:candidate.signalIndex,entryIndex,signalClose,entryPrice,initialStop:candidate.stopLoss,status,exitIndex,legs,remainingAllocation:Math.max(0,remaining),grossPips:closedAllocation>0?gross:null,netPips:closedAllocation>0?net:null,barsHeld:exitIndex===null?null:exitIndex-entryIndex,notes});
  }
  // Portfolio P&L includes every realised allocation, even if the remaining
  // position later becomes ambiguous or is still open at the end of the data.
  // Decisive trade statistics include only positions fully closed by TP or SL.
  const realised=trades.filter(t=>t.netPips!==null);
  const completed=realised.filter(t=>["tp1","tp2","tp3","stop-loss"].includes(t.status));
  const wins=completed.filter(t=>(t.netPips??0)>0).length,losses=completed.filter(t=>(t.netPips??0)<0).length;
  const grossPips=realised.reduce((sum,t)=>sum+(t.grossPips??0),0),netPips=realised.reduce((sum,t)=>sum+(t.netPips??0),0);
  const positive=completed.filter(t=>(t.netPips??0)>0).reduce((sum,t)=>sum+(t.netPips??0),0);
  const negativeAbs=Math.abs(completed.filter(t=>(t.netPips??0)<0).reduce((sum,t)=>sum+(t.netPips??0),0));

  const decisive=wins+losses;
  // Realised drawdown follows the actual exit chronology, including partial
  // exits from overlapping runners. Signal order is not necessarily exit order.
  const realisedByCandle=new Map<number,number>();
  for(const trade of trades){
    for(const leg of trade.legs){
      const contribution=leg.netPips*leg.allocation-config.commissionPipsRoundTurn*leg.allocation;
      realisedByCandle.set(leg.exitIndex,(realisedByCandle.get(leg.exitIndex)??0)+contribution);
    }
  }
  // OHLC data cannot establish the intrabar order of exits from different
  // trades on the same candle. Aggregate those realised cashflows at candle
  // granularity instead of inventing a favourable or adverse sequence.
  let equity=0,peak=0,maxDrawdownPips=0;
  for(const [,contribution] of [...realisedByCandle].sort((a,b)=>a[0]-b[0])){
    equity+=contribution;
    peak=Math.max(peak,equity);
    maxDrawdownPips=Math.max(maxDrawdownPips,peak-equity);
  }
  const closedInExitOrder=[...completed].sort((a,b)=>
    (Math.max(...a.legs.map(l=>l.exitIndex),a.entryIndex))-
    (Math.max(...b.legs.map(l=>l.exitIndex),b.entryIndex)) ||
    a.signalIndex-b.signalIndex
  );
  let lossStreak=0,maxConsecutiveLosses=0;
  for(const trade of closedInExitOrder){
    if((trade.netPips??0)<0){lossStreak++;maxConsecutiveLosses=Math.max(maxConsecutiveLosses,lossStreak);}
    else if((trade.netPips??0)>0)lossStreak=0;
  }
  return {trades,summary:{
    totalCandidates:candidates.length,enteredTrades:trades.length,rejectedCandidates,wins,losses,
    ambiguous:trades.filter(t=>t.status==="ambiguous").length,endOfData:trades.filter(t=>t.status==="end-of-data").length,
    winRate:decisive?wins/decisive:null,grossPips,netPips,profitFactor:negativeAbs?positive/negativeAbs:null,
    expectancyPips:decisive?completed.reduce((s,t)=>s+(t.netPips??0),0)/decisive:null,
    maxDrawdownPips,maxConsecutiveLosses,
    averageBarsHeld:completed.length?completed.reduce((s,t)=>s+(t.barsHeld??0),0)/completed.length:null,
  },assumptions:[
    "Input OHLC candles are treated as mid-price; spread is applied symmetrically as half-spread at entry and exit trigger checks.",
    "Entry occurs at the next candle open, with adverse half-spread and configured per-side slippage; exit fills also include configured adverse slippage.",
    "Stop/target levels are evaluated using executable bid/ask approximations; when a candle opens through a target before later reaching the stop, the opening gap establishes target-first chronology for that allocation. Remaining intrabar target/stop ordering is ambiguous; a candle opening through the stop establishes stop-first chronology.",
    "A stop gapped through at the candle open is filled from the worse executable opening price plus adverse slippage, not optimistically at the stop level.",
    "Target allocations are explicitly configured and must sum to 100%; no partial-exit allocation is assumed.",
    "Commission is supplied as round-turn pips per fully allocated trade; swap, financing, latency and market impact are not modeled.",
    "Confirmed M5 swing-stop events may be derived from right-bar-confirmed pivots; each event activates at the following candle open and only after TP1 was reached on an earlier candle. Stops must tighten and remain on the protective side of entry. The walk-forward layer may attach these events when explicitly configured.",
    "Only one pre-TP2 entry is allowed at a time; a new candidate may be considered from the candle where TP2 is reached while the TP3 runner remains open. Ambiguous outcomes halt subsequent candidates pending manual review.",
    "Unclosed or ambiguous remainder is not liquidated; previously realised partial exits remain in portfolio P&L and drawdown, but unresolved trades are excluded from decisive performance statistics.",
    "Reaching TP2 unlocks the next signal opportunity even when its configured allocation is zero; same-candle stop/target ambiguity still blocks later candidates.",
    "This engine is a deterministic research harness, not evidence of a profitable strategy or a live execution simulator.",
  ]};
}
