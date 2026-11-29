import {describe,expect,it} from "vitest";
import {applyJournalEvent,createJournalSignal} from "./signal-journal";
import {buildJournalCreateRpcPayload,buildJournalEventRpcPayload} from "./signal-journal-persistence";

const base=()=>createJournalSignal({
  id:"journal-1",direction:"buy",signalTimeUtc:100,plannedEntryPrice:2000,
  stopLossInitial:1990,stopLossCurrent:1990,tp1:2002,tp2:2004,tp3:2006,pipSize:0.1,
});
const metadata={instrument:"XAUUSD",setup:"breakout-retest",grade:"A" as const};
describe("journal persistence payloads",()=>{
  it("creates a pending snapshot with no actual fill and a created audit event",()=>{
    const payload=buildJournalCreateRpcPayload(base(),metadata);
    expect(payload.signal.entry_price).toBeNull();
    expect(payload.signal.planned_entry_price).toBe(2000);
    expect(payload.event).toMatchObject({event_type:"created",status_before:null,status_after:"pending-entry"});
  });
  it("maps an entry confirmation into an atomic update payload",()=>{
    const previous=base();
    const next=applyJournalEvent(previous,{type:"entry-confirmed",timeUtc:110,price:2000});
    const payload=buildJournalEventRpcPayload(previous,next,{type:"entry-confirmed",timeUtc:110,price:2000});
    expect(payload.expectedStatus).toBe("pending-entry");
    expect(payload.nextSignal).toMatchObject({status:"open",entry_price:2000,entry_time_utc:"1970-01-01T00:01:50.000Z"});
    expect(payload.event).toMatchObject({event_type:"entry-confirmed",status_before:"pending-entry",status_after:"open",price:2000});
  });
  it("rejects non-pending initial persistence",()=>{
    const filled=applyJournalEvent(base(),{type:"entry-confirmed",timeUtc:110,price:2000});
    expect(()=>buildJournalCreateRpcPayload(filled,metadata)).toThrow(/unfilled pending-entry/);
  });
});
