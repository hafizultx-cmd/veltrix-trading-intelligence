import {describe,expect,it} from "vitest";
import {
  applyJournalEvent,createJournalSignal,summariseJournalSignal,
  type SignalJournalState,
} from "./signal-journal";

const base = (): SignalJournalState => createJournalSignal({
  id:"journal-1",direction:"buy",signalTimeUtc:100,plannedEntryPrice:2000,
  stopLossInitial:1990,stopLossCurrent:1990,tp1:2002,tp2:2004,tp3:2006,pipSize:0.1,
});
const entry = (s:SignalJournalState) => applyJournalEvent(s,{type:"entry-confirmed",timeUtc:110,price:2000});
describe("signal journal lifecycle",()=>{
  it("starts pending and permits cancellation only before entry",()=>{
    const cancelled=applyJournalEvent(base(),{type:"cancelled",timeUtc:105});
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.entryPrice).toBeNull();
    expect(summariseJournalSignal(cancelled).outcome).toBe("cancelled");
    expect(()=>applyJournalEvent(entry(base()),{type:"cancelled",timeUtc:120})).toThrow(/pending-entry/);
    expect(base().entryPrice).toBeNull();
    expect(summariseJournalSignal(base()).realisedR).toBeNull();
  });
  it("rejects a fill that invalidates the planned stop or TP1 geometry",()=>{
    expect(()=>applyJournalEvent(base(),{type:"entry-confirmed",timeUtc:110,price:2003})).toThrow(/invalidates/);
  });
  it("rejects entry confirmation earlier than the signal timestamp",()=>{
    expect(()=>applyJournalEvent(base(),{type:"entry-confirmed",timeUtc:99,price:2000}))
      .toThrow(/cannot precede the signal time/);
    const invalid={...base(),status:"open" as const,entryPrice:2000,entryTimeUtc:99};
    expect(()=>summariseJournalSignal(invalid)).toThrow(/cannot precede the signal time/);
  });
  it("records explicit partial exits and calculates realised net outcome",()=>{
    let s=entry(base());
    s=applyJournalEvent(s,{type:"tp1",timeUtc:120,price:2002,allocation:0.4,grossPipsPerUnit:20,netPipsPerUnit:19});
    expect(summariseJournalSignal(s).remainingAllocation).toBeCloseTo(0.6);
    expect(summariseJournalSignal(s).outcome).toBe("open");
    s=applyJournalEvent(s,{type:"tp2",timeUtc:130,price:2004,allocation:0.3,grossPipsPerUnit:40,netPipsPerUnit:39});
    s=applyJournalEvent(s,{type:"stop-loss",timeUtc:140,price:2001,allocation:0.3,grossPipsPerUnit:10,netPipsPerUnit:9});
    const summary=summariseJournalSignal(s);
    expect(summary.realisedAllocation).toBeCloseTo(1);
    expect(summary.realisedNetPips).toBeCloseTo(22);
    expect(summary.outcome).toBe("win");
  });
  it("rejects out-of-order targets and over-allocation",()=>{
    const s=entry(base());
    expect(()=>applyJournalEvent(s,{type:"tp2",timeUtc:120,price:2004,allocation:1,grossPipsPerUnit:40,netPipsPerUnit:40})).toThrow(/TP2/);
    const one=applyJournalEvent(s,{type:"tp1",timeUtc:120,price:2002,allocation:0.7,grossPipsPerUnit:20,netPipsPerUnit:20});
    expect(()=>applyJournalEvent(one,{type:"tp2",timeUtc:130,price:2004,allocation:0.4,grossPipsPerUnit:40,netPipsPerUnit:40})).toThrow(/exceeds/);
  });
  it("requires the final exit to account for the remaining allocation",()=>{
    let s=entry(base());
    s=applyJournalEvent(s,{type:"tp1",timeUtc:120,price:2002,allocation:0.5,grossPipsPerUnit:20,netPipsPerUnit:20});
    expect(()=>applyJournalEvent(s,{type:"stop-loss",timeUtc:130,price:1990,allocation:0.4,grossPipsPerUnit:-100,netPipsPerUnit:-101})).toThrow(/entire remaining/);
  });
  it("trailing stop only tightens after TP1 and cannot cross break-even",()=>{
    let s=entry(base());
    s=applyJournalEvent(s,{type:"tp1",timeUtc:120,price:2002,allocation:0.2,grossPipsPerUnit:20,netPipsPerUnit:20});
    expect(applyJournalEvent(s,{type:"stop-trail",timeUtc:121,newStop:1998}).stopLossCurrent).toBe(1998);
    expect(()=>applyJournalEvent(s,{type:"stop-trail",timeUtc:122,newStop:2000})).toThrow(/below entry/);
  });
  it("closes a fully realised position at TP1 and classifies its net result",()=>{
    let s=entry(base());
    s=applyJournalEvent(s,{type:"tp1",timeUtc:120,price:2002,allocation:1,grossPipsPerUnit:20,netPipsPerUnit:20});
    expect(s.status).toBe("closed");
    expect(summariseJournalSignal(s).outcome).toBe("win");
    expect(()=>applyJournalEvent(s,{type:"stop-trail",timeUtc:130,newStop:1995})).toThrow(/Terminal/);
  });
  it("requires an ambiguous outcome to be manually resolved with full realised accounting",()=>{
    let s=entry(base());
    s=applyJournalEvent(s,{type:"ambiguous",timeUtc:120});
    expect(()=>applyJournalEvent(s,{type:"manual-resolution",timeUtc:130,resolution:"win"})).toThrow(/explicit allocation/);
    s=applyJournalEvent(s,{type:"manual-resolution",timeUtc:130,resolution:"break-even",price:2000,allocation:1,grossPipsPerUnit:0,netPipsPerUnit:0});
    expect(s.status).toBe("resolved");
    expect(summariseJournalSignal(s).outcome).toBe("break-even");
  });
});
