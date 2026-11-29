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

function getSupabaseConfig(): { url: string; serviceRoleKey: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Signal journal persistence is not configured on this server.");
  }
  return { url, serviceRoleKey };
}

async function callRpc<T>(name: string, payload: Record<string, unknown>): Promise<T> {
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
    const error = body as RpcError | null;
    throw new Error(error?.message ?? `Signal journal database request failed (${response.status}).`);
  }
  return body as T;
}

/** Server-only atomic insert. The database creates the row and its audit event together. */
export async function persistNewJournalSignal(
  state: SignalJournalState,
  metadata: JournalSignalMetadata,
): Promise<string> {
  const payload = buildJournalCreateRpcPayload(state, metadata);
  return callRpc<string>("create_signal_journal", {
    p_signal: payload.signal,
    p_event: payload.event,
  });
}

/** Server-only atomic lifecycle update. A stale expected status is rejected by the database. */
export async function persistJournalEvent(
  previous: SignalJournalState,
  next: SignalJournalState,
  event: JournalEvent,
): Promise<{ signal_id: string; status: string; event_time_utc: string }> {
  const payload = buildJournalEventRpcPayload(previous, next, event);
  return callRpc("apply_signal_journal_event", {
    p_signal_id: payload.signalId,
    p_expected_status: payload.expectedStatus,
    p_next_signal: payload.nextSignal,
    p_event: payload.event,
  });
}
