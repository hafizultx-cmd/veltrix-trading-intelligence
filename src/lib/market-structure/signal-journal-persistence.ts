import {
  summariseJournalSignal,
  type JournalEvent,
  type SignalJournalState,
} from "./signal-journal";

export interface JournalSignalMetadata {
  instrument: string;
  setup: string;
  grade: "A" | "B" | "countertrend" | "ungraded";
  spreadPoints?: number | null;
  setupEvidence?: Record<string, unknown>;
  timeframeContext?: Record<string, unknown>;
  riskSnapshot?: Record<string, unknown>;
}

export interface JournalRpcPayload {
  signal: Record<string, unknown>;
  event: Record<string, unknown>;
}

function isoUtc(epochSeconds: number): string {
  if (!Number.isFinite(epochSeconds)) throw new Error("Journal timestamp must be a finite Unix timestamp.");
  const date = new Date(epochSeconds * 1000);
  if (!Number.isFinite(date.getTime())) throw new Error("Journal timestamp is outside the supported date range.");
  return date.toISOString();
}

function snapshot(state: SignalJournalState, metadata?: JournalSignalMetadata): Record<string, unknown> {
  const summary = summariseJournalSignal(state);
  const lastExit = state.exitLegs.at(-1);
  return {
    id: state.id,
    ...(metadata ? {
      instrument: metadata.instrument,
      setup: metadata.setup,
      grade: metadata.grade,
      spread_points: metadata.spreadPoints ?? null,
      setup_evidence: metadata.setupEvidence ?? {},
      timeframe_context: metadata.timeframeContext ?? {},
      risk_snapshot: metadata.riskSnapshot ?? {},
    } : {}),
    direction: state.direction,
    status: state.status,
    signal_time_utc: isoUtc(state.signalTimeUtc),
    entry_time_utc: state.entryTimeUtc === null ? null : isoUtc(state.entryTimeUtc),
    planned_entry_price: state.plannedEntryPrice,
    entry_price: state.entryPrice,
    stop_loss_initial: state.stopLossInitial,
    stop_loss_current: state.stopLossCurrent,
    tp1: state.tp1,
    tp2: state.tp2,
    tp3: state.tp3,
    pip_size: state.pipSize,
    exit_price: lastExit?.exitPrice ?? null,
    realised_gross_pips: summary.realisedAllocation > 0 ? summary.realisedGrossPips : null,
    realised_net_pips: summary.realisedAllocation > 0 ? summary.realisedNetPips : null,
    realised_r: summary.realisedR,
    outcome: summary.outcome,
  };
}

export function buildJournalCreateRpcPayload(
  state: SignalJournalState,
  metadata: JournalSignalMetadata,
): JournalRpcPayload {
  if (state.status !== "pending-entry" || state.entryPrice !== null || state.entryTimeUtc !== null) {
    throw new Error("Only an unfilled pending-entry signal can be persisted as a new journal record.");
  }
  if (!/^XAUUSD[A-Z0-9._-]*$/i.test(metadata.instrument) || !metadata.setup.trim()) {
    throw new Error("Journal instrument or setup metadata is invalid.");
  }
  return {
    signal: snapshot(state, metadata),
    event: {
      event_type: "created",
      event_time_utc: isoUtc(state.signalTimeUtc),
      status_before: null,
      status_after: "pending-entry",
      details: { planned_entry_price: state.plannedEntryPrice },
    },
  };
}

export function buildJournalEventRpcPayload(
  previous: SignalJournalState,
  next: SignalJournalState,
  event: JournalEvent,
): { signalId: string; expectedStatus: string; nextSignal: Record<string, unknown>; event: Record<string, unknown> } {
  if (previous.id !== next.id ||
      (previous.status === next.status) !== (event.type === "stop-trail")) {
    throw new Error("Journal persistence requires one signal and a valid state transition.");
  }
  if (next.events.length !== previous.events.length + 1) {
    throw new Error("Next journal state must append exactly one lifecycle event.");
  }
  const appended = next.events.at(-1);
  if (!appended || appended.type !== event.type || appended.timeUtc !== event.timeUtc ||
      appended.price !== event.price || appended.allocation !== event.allocation ||
      appended.grossPipsPerUnit !== event.grossPipsPerUnit ||
      appended.netPipsPerUnit !== event.netPipsPerUnit ||
      appended.newStop !== event.newStop || appended.resolution !== event.resolution) {
    throw new Error("Persisted event must match the lifecycle event appended to the next state.");
  }
  const summary = summariseJournalSignal(next);
  const details: Record<string, unknown> = {};
  if (event.allocation !== undefined) details.allocation = event.allocation;
  if (event.grossPipsPerUnit !== undefined) details.gross_pips_per_unit = event.grossPipsPerUnit;
  if (event.netPipsPerUnit !== undefined) details.net_pips_per_unit = event.netPipsPerUnit;
  if (event.newStop !== undefined) details.new_stop = event.newStop;
  if (event.resolution !== undefined) details.resolution = event.resolution;
  if (event.note !== undefined) details.note = event.note;
  return {
    signalId: previous.id,
    expectedStatus: previous.status,
    nextSignal: {
      id: next.id,
      status: next.status,
      entry_time_utc: next.entryTimeUtc === null ? null : isoUtc(next.entryTimeUtc),
      planned_entry_price: next.plannedEntryPrice,
      entry_price: next.entryPrice,
      stop_loss_current: next.stopLossCurrent,
      exit_price: next.exitLegs.at(-1)?.exitPrice ?? null,
      realised_gross_pips: summary.realisedAllocation > 0 ? summary.realisedGrossPips : null,
      realised_net_pips: summary.realisedAllocation > 0 ? summary.realisedNetPips : null,
      realised_r: summary.realisedR,
      outcome: summary.outcome,
    },
    event: {
      event_type: event.type,
      event_time_utc: isoUtc(event.timeUtc),
      price: event.price ?? event.newStop ?? null,
      status_before: previous.status,
      status_after: next.status,
      details,
    },
  };
}
