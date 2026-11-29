import type { TradeDirection } from "./entry-setups";

export type JournalStatus =
  | "pending-entry" | "open" | "tp1" | "tp2" | "tp3"
  | "stop-loss" | "cancelled" | "ambiguous" | "resolved" | "closed";
export type JournalEventType =
  | "created" | "entry-confirmed" | "tp1" | "tp2" | "tp3"
  | "stop-loss" | "stop-trail" | "cancelled" | "ambiguous"
  | "manual-resolution";

export interface JournalExitLeg {
  eventType: "tp1" | "tp2" | "tp3" | "stop-loss" | "manual-resolution";
  allocation: number;
  exitPrice: number;
  grossPipsPerUnit: number;
  netPipsPerUnit: number;
  timeUtc: number;
}
export interface SignalJournalState {
  id: string;
  direction: TradeDirection;
  status: JournalStatus;
  signalTimeUtc: number;
  entryTimeUtc: number | null;
  plannedEntryPrice: number;
  entryPrice: number | null;
  stopLossInitial: number;
  stopLossCurrent: number;
  tp1: number;
  tp2: number;
  tp3: number;
  pipSize: number;
  exitLegs: JournalExitLeg[];
  events: JournalEvent[];
}
export interface JournalEvent {
  type: JournalEventType;
  timeUtc: number;
  price?: number;
  allocation?: number;
  grossPipsPerUnit?: number;
  netPipsPerUnit?: number;
  newStop?: number;
  resolution?: "win" | "loss" | "break-even";
  note?: string;
}
export interface JournalSummary {
  realisedAllocation: number;
  remainingAllocation: number;
  realisedGrossPips: number;
  realisedNetPips: number;
  realisedR: number | null;
  outcome: "win" | "loss" | "break-even" | "open" | "ambiguous" | "cancelled";
}

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}
function validateState(s: SignalJournalState): void {
  if (!s.id || !["buy", "sell"].includes(s.direction) ||
    !["pending-entry", "open", "tp1", "tp2", "tp3", "stop-loss", "cancelled", "ambiguous", "resolved", "closed"].includes(s.status) ||
    !Number.isFinite(s.signalTimeUtc) ||
    (s.entryTimeUtc !== null && !Number.isFinite(s.entryTimeUtc)) ||
    ![s.plannedEntryPrice, s.stopLossInitial, s.stopLossCurrent, s.tp1, s.tp2, s.tp3, s.pipSize].every(finitePositive) ||
    (s.entryPrice !== null && !finitePositive(s.entryPrice))) {
    throw new Error("Signal journal state contains invalid identity, status, timestamps or prices.");
  }
  const referenceEntry = s.entryPrice ?? s.plannedEntryPrice;
  const ordered = s.direction === "buy"
    ? s.stopLossInitial < referenceEntry && s.stopLossCurrent < referenceEntry &&
      s.tp1 > referenceEntry && s.tp2 > s.tp1 && s.tp3 > s.tp2
    : s.stopLossInitial > referenceEntry && s.stopLossCurrent > referenceEntry &&
      s.tp1 < referenceEntry && s.tp2 < s.tp1 && s.tp3 < s.tp2;
  const requiresFill = !["pending-entry", "cancelled"].includes(s.status);
  if ((s.entryPrice === null) !== (s.entryTimeUtc === null) || (requiresFill && s.entryPrice === null) ||
      (!requiresFill && s.entryPrice !== null)) {
    throw new Error("Actual entry price and entry time must be recorded together and only after fill confirmation.");
  }
  if (s.entryTimeUtc !== null && s.entryTimeUtc < s.signalTimeUtc) {
    throw new Error("Entry confirmation time cannot precede the signal time.");
  }
  if (!ordered) throw new Error("Signal journal prices are not correctly ordered.");
  if (!Array.isArray(s.exitLegs) || !Array.isArray(s.events)) throw new Error("Journal exits and events must be arrays.");
  let allocation = 0;
  let previousExitTime = -Infinity;
  for (const leg of s.exitLegs) {
    if (!["tp1", "tp2", "tp3", "stop-loss", "manual-resolution"].includes(leg.eventType) ||
        !Number.isFinite(leg.allocation) || leg.allocation <= 0 ||
        !finitePositive(leg.exitPrice) || !Number.isFinite(leg.grossPipsPerUnit) ||
        !Number.isFinite(leg.netPipsPerUnit) || !Number.isFinite(leg.timeUtc) ||
        leg.timeUtc < previousExitTime) {
      throw new Error("Signal journal contains an invalid or non-chronological exit leg.");
    }
    allocation += leg.allocation;
    previousExitTime = leg.timeUtc;
  }
  if (allocation > 1 + 1e-8) throw new Error("Realised exit allocations cannot exceed 100%.");
}

/** Creates a pending signal snapshot. Entry is not assumed until explicitly confirmed. */
export function createJournalSignal(input: Omit<SignalJournalState, "status" | "entryTimeUtc" | "entryPrice" | "exitLegs" | "events">): SignalJournalState {
  const state: SignalJournalState = {
    ...input, status: "pending-entry", entryTimeUtc: null, entryPrice: null, exitLegs: [], events: [],
  };
  validateState(state);
  return state;
}

/**
 * Applies one auditable lifecycle event. Exit-leg allocations and per-unit
 * realised pips are explicit inputs; no partial-close percentages are assumed.
 */
export function applyJournalEvent(state: SignalJournalState, event: JournalEvent): SignalJournalState {
  validateState(state);
  if (!Number.isFinite(event.timeUtc) ||
    (event.price !== undefined && !finitePositive(event.price)) ||
    (event.allocation !== undefined && (!Number.isFinite(event.allocation) || event.allocation <= 0 || event.allocation > 1)) ||
    (event.grossPipsPerUnit !== undefined && !Number.isFinite(event.grossPipsPerUnit)) ||
    (event.netPipsPerUnit !== undefined && !Number.isFinite(event.netPipsPerUnit))) {
    throw new Error("Journal event contains invalid timestamp, price, allocation or realised pips.");
  }
  const previous = state.events.at(-1);
  if (previous && event.timeUtc < previous.timeUtc) throw new Error("Journal events must be chronological.");
  if (["tp3", "stop-loss", "cancelled", "resolved", "closed"].includes(state.status) || (state.status === "ambiguous" && event.type !== "manual-resolution")) {
    throw new Error("Terminal signal state cannot accept further lifecycle events.");
  }

  let next: SignalJournalState = { ...state, events: [...state.events, { ...event }] };
  const addExit = (type: JournalExitLeg["eventType"]) => {
    if (event.allocation === undefined || event.price === undefined ||
      event.grossPipsPerUnit === undefined || event.netPipsPerUnit === undefined) {
      throw new Error("Realised exit events require explicit allocation, exit price, gross pips and net pips.");
    }
    const used = state.exitLegs.reduce((sum, leg) => sum + leg.allocation, 0);
    if (used + event.allocation > 1 + 1e-8) throw new Error("Exit allocation exceeds the remaining open position.");
    next.exitLegs = [...state.exitLegs, {
      eventType: type, allocation: event.allocation, exitPrice: event.price,
      grossPipsPerUnit: event.grossPipsPerUnit, netPipsPerUnit: event.netPipsPerUnit,
      timeUtc: event.timeUtc,
    }];
  };

  switch (event.type) {
    case "created":
      throw new Error("Signal creation is represented by createJournalSignal; duplicate creation events are not accepted.");
    case "entry-confirmed":
      if (state.status !== "pending-entry" || event.price === undefined)
        throw new Error("Entry confirmation requires a pending signal and an explicit fill price.");
      if (event.timeUtc < state.signalTimeUtc) {
        throw new Error("Entry confirmation time cannot precede the signal time.");
      }
      {
        const orderedFill = state.direction === "buy"
          ? state.stopLossInitial < event.price && state.stopLossCurrent < event.price && event.price < state.tp1
          : state.stopLossInitial > event.price && state.stopLossCurrent > event.price && event.price > state.tp1;
        if (!orderedFill) throw new Error("Actual fill price invalidates the planned stop or TP1 ordering.");
        next = { ...next, status: "open", entryPrice: event.price, entryTimeUtc: event.timeUtc };
      }
      break;
    case "cancelled":
      if (state.status !== "pending-entry") throw new Error("Only a pending-entry signal can be cancelled before entry.");
      next.status = "cancelled";
      break;
    case "tp1":
    case "tp2":
    case "tp3":
    case "stop-loss":
      if (state.status === "pending-entry") throw new Error("A pending signal must be entry-confirmed before exit events.");
      if (event.type === "tp1" && state.status !== "open") throw new Error("TP1 must follow the open state.");
      if (event.type === "tp2" && state.status !== "tp1") throw new Error("TP2 must follow TP1.");
      if (event.type === "tp3" && state.status !== "tp2") throw new Error("TP3 must follow TP2.");
      if (event.type === "stop-loss" && !["open", "tp1", "tp2"].includes(state.status))
        throw new Error("Stop-loss can only close a signal before TP3.");
      addExit(event.type);
      next.status = event.type;
      if ((event.type === "tp1" || event.type === "tp2") &&
          next.exitLegs.reduce((sum, leg) => sum + leg.allocation, 0) >= 1 - 1e-8) {
        next.status = "closed";
      }
      if (event.type === "tp3" || event.type === "stop-loss") {
        const total = next.exitLegs.reduce((sum, leg) => sum + leg.allocation, 0);
        if (Math.abs(total - 1) > 1e-8) throw new Error("Final TP3/stop-loss event must account for the entire remaining allocation.");
      }
      break;
    case "stop-trail": {
      const confirmedEntryPrice = state.entryPrice;
      if (!["tp1", "tp2"].includes(state.status) || confirmedEntryPrice === null || event.newStop === undefined || !finitePositive(event.newStop))
        throw new Error("Stop trailing requires a filled TP1/TP2 position and an explicit valid stop price.");
      if (state.direction === "buy") {
        if (event.newStop <= state.stopLossCurrent || event.newStop >= confirmedEntryPrice)
          throw new Error("Buy trailing stop must tighten while remaining below entry.");
      } else if (event.newStop >= state.stopLossCurrent || event.newStop <= confirmedEntryPrice) {
        throw new Error("Sell trailing stop must tighten while remaining above entry.");
      }
      next.stopLossCurrent = event.newStop;
      break;
    }
    case "ambiguous":
      next.status = "ambiguous";
      break;
    case "manual-resolution": {
      if (state.status !== "ambiguous" || !event.resolution)
        throw new Error("Manual resolution requires an ambiguous signal and a declared outcome.");
      addExit("manual-resolution");
      const total = next.exitLegs.reduce((sum, leg) => sum + leg.allocation, 0);
      if (Math.abs(total - 1) > 1e-8)
        throw new Error("Manual resolution must account for the entire remaining allocation.");
      const net = next.exitLegs.reduce((sum, leg) => sum + leg.netPipsPerUnit * leg.allocation, 0);
      const calculated = net > 1e-8 ? "win" : net < -1e-8 ? "loss" : "break-even";
      if (calculated !== event.resolution)
        throw new Error("Declared manual outcome does not match the realised net result.");
      next.status = "resolved";
      break;
    }
  }
  validateState(next);
  return next;
}

export function summariseJournalSignal(state: SignalJournalState): JournalSummary {
  validateState(state);
  const realisedAllocation = state.exitLegs.reduce((sum, leg) => sum + leg.allocation, 0);
  const realisedGrossPips = state.exitLegs.reduce((sum, leg) => sum + leg.grossPipsPerUnit * leg.allocation, 0);
  const realisedNetPips = state.exitLegs.reduce((sum, leg) => sum + leg.netPipsPerUnit * leg.allocation, 0);
  const riskPips = state.entryPrice === null ? null : Math.abs(state.entryPrice - state.stopLossInitial) / state.pipSize;
  const isClosed = ["tp3", "stop-loss", "resolved", "closed"].includes(state.status) && realisedAllocation >= 1 - 1e-8;
  const outcome = state.status === "cancelled" ? "cancelled"
    : state.status === "ambiguous" ? "ambiguous"
    : !isClosed ? "open"
    : realisedNetPips > 1e-8 ? "win" : realisedNetPips < -1e-8 ? "loss" : "break-even";
  return {
    realisedAllocation, remainingAllocation: Math.max(0, 1 - realisedAllocation),
    realisedGrossPips, realisedNetPips,
    realisedR: riskPips !== null && riskPips > 0 ? realisedNetPips / riskPips : null,
    outcome,
  };
}
