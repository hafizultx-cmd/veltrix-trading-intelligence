import { describe, expect, it } from "vitest";
import { detectEntrySetups } from "./entry-setups";
import type { PriceCandle } from "../indicators/moving-average";
import type { StructuralZone } from "./support-resistance";
const support: StructuralZone = { id:"s",side:"support",lower:99,upper:101,center:100,tests:3,independentRejections:3,strength:"established",firstTestIndex:0,lastTestIndex:2,maxReaction:2 };
const resistance: StructuralZone = { ...support,id:"r",side:"resistance" };
function bars(rows:number[][]):PriceCandle[]{return rows.map(([open,high,low,close],i)=>({time:1000+i*60,open,high,low,close}));}
describe("detectEntrySetups",()=>{
 it("detects a support sweep and reclaim",()=>{const r=detectEntrySetups(bars([[100,101,99.5,100],[100,101.2,98.5,100.8]]),1,[{zone:support,lifecycle:"active",availableFromIndex:0}]);expect(r.some(x=>x.setup==="liquidity-sweep-reclaim"&&x.direction==="buy")).toBe(true);});
 it("detects a resistance breakout retest",()=>{const r=detectEntrySetups(bars([[101,102,101,101.5],[102,103,101,102.5]]),1,[{zone:resistance,lifecycle:"active",availableFromIndex:0}]);expect(r.some(x=>x.setup==="breakout-retest")).toBe(true);});
 it("detects established support reversal",()=>{const r=detectEntrySetups(bars([[100,101,99.5,100],[100,101.5,99.8,101.2]]),1,[{zone:support,lifecycle:"active",availableFromIndex:0}]);expect(r.some(x=>x.setup==="established-zone-reversal")).toBe(true);});
 it("detects continuation after consolidation beyond a broken zone",()=>{const r=detectEntrySetups(bars([[102,103,102,102.5],[102.5,103,102,102.8],[103,104,102.8,103.8]]),2,[{zone:resistance,lifecycle:"broken",availableFromIndex:0}]);expect(r.some(x=>x.setup==="breakout-continuation")).toBe(true);});
 it("validates the index and candle sequence",()=>{const data=bars([[100,101,99,100],[100,101,99,100]]);expect(()=>detectEntrySetups(data,0,[])).toThrow(/Entry index/);});
});
