import {describe,expect,it} from "vitest";
import {applyConfirmedSwingTrail,evaluateSignalCandle,mayCreateIndependentSignal,type ManagedSignal} from "./signal-lifecycle";
const base:ManagedSignal={id:"s1",direction:"buy",entry:2000,stopLoss:1990,tp1:2002,tp2:2003.5,tp3:2005,status:"open",lastEvaluatedUtc:null};
describe("signal lifecycle",()=>{
 it("advances targets in order and allows a new signal after TP2",()=>{
  const one=evaluateSignalCandle(base,{time:1,high:2002.1,low:1995});
  expect(one.signal.status).toBe("tp1");
  const two=evaluateSignalCandle(one.signal,{time:2,high:2003.6,low:2001});
  expect(two.signal.status).toBe("tp2");
  expect(mayCreateIndependentSignal([two.signal])).toBe(true);
 });
 it("does not assume intrabar ordering when stop and target are both hit",()=>{
  const result=evaluateSignalCandle(base,{time:1,high:2003,low:1989});
  expect(result.event).toBe("ambiguous");
  expect(mayCreateIndependentSignal([result.signal])).toBe(false);
 });
 it("does not permit a second signal before TP2",()=>{
  expect(mayCreateIndependentSignal([base])).toBe(false);
 });
 it("rejects malformed stop and target ordering",()=>{
  expect(()=>evaluateSignalCandle({...base,tp2:2001.5},{time:1,high:2002.1,low:1995})).toThrow(/ordered/);
 });
 it("tightens a confirmed swing stop without widening it",()=>{
  const afterTp1={...base,status:"tp1" as const};
  expect(applyConfirmedSwingTrail(afterTp1,1998,0.5).stopLoss).toBe(1997.5);
  expect(applyConfirmedSwingTrail(afterTp1,1980,0.5).stopLoss).toBe(1990);
 });
});
