import "server-only";

import {
  buildJournalCreateRpcPayload,
  buildJournalEventRpcPayload,
  type JournalSignalMetadata,
} from "../market-structure/signal-journal-persistence";
import type {
  JournalEvent,
  SignalJournalState,
} from "../market-structure/signal-journal";

interface RpcError {
  message?: string;
  details?: string;
  hint?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSupabaseConfig(): { url: string; serviceRoleKey: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Signal journal persistence is not configured on this server.");
  }
  return { url, serviceRoleKey };
}

async function callRpc(name: string, payload: Record<string, unknown>): Promise<unknown> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(body) ? body as RpcError : null;
    throw new Error(error?.message ?? `Signal journal database request failed (${response.status}).`);
  }
  return body;
}

/** Server-only atomic insert. The database creates the row and its audit event together. */
export async function persistNewJournalSignal(
  state: SignalJournalState,
  metadata: JournalSignalMetadata,
): Promise<string> {
  const payload = buildJournalCreateRpcPayload(state, metadata);
  const result = await callRpc("create_signal_journal", {
    p_signal: payload.signal,
    p_event: payload.event,
  });
  if (typeof result !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) {
    throw new Error("Signal journal database returned an invalid created record ID.");
  }
  if (result.toLowerCase() !== state.id.toLowerCase()) {
    throw new Error("Signal journal database returned an unexpected record ID.");
  }
  return result;
}

/** Server-only atomic lifecycle update. A stale expected status is rejected by the database. */
export async function persistJournalEvent(
  previous: SignalJournalState,
  next: SignalJournalState,
  event: JournalEvent,
): Promise<{ signal_id: string; status: string; event_time_utc: string }> {
  const payload = buildJournalEventRpcPayload(previous, next, event);
  const result = await callRpc("apply_signal_journal_event", {
    p_signal_id: payload.signalId,
    p_expected_status: payload.expectedStatus,
    p_next_signal: payload.nextSignal,
    p_event: payload.event,
  });
  if (!isRecord(result) ||
      typeof result.signal_id !== "string" ||
      result.signal_id.toLowerCase() !== previous.id.toLowerCase() ||
      typeof result.status !== "string" ||
      result.status !== next.status ||
      typeof result.event_time_utc !== "string" ||
      !Number.isFinite(Date.parse(result.event_time_utc))) {
    throw new Error("Signal journal database returned an invalid lifecycle confirmation.");
  }
  return {
    signal_id: result.signal_id,
    status: result.status,
    event_time_utc: result.event_time_utc,
  };
}
