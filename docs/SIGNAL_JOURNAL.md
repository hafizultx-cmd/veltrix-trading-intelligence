# VELTRIX Signal Journal

## Data model

Migrations `002_signal_journal.sql` through `004_signal_journal_atomic_writes.sql` create and evolve:

- `signal_journal`: current signal snapshot, including planned entry price, nullable broker-confirmed fill price/time, original/current stop, targets, strategy grade, evidence snapshots, timeframe context, risk snapshot and realised outcome fields.
- `signal_journal_events`: append-only lifecycle and audit events linked to the signal.

## Integrity and access

- Signal identity is a UUID; instrument, direction, status, grade, prices and directional target ordering are constrained by the database. Migration 003 separates `planned_entry_price` from the actual `entry_price`; pending/cancelled signals must not have a fill timestamp or actual fill price.
- Migration 003 performs a preflight check and stops rather than inventing execution timestamps if legacy status and entry-time values disagree.
- Event rows cannot be updated or deleted by a database trigger. Corrections must be recorded as a new event, not by rewriting history.
- Row-level security is enabled with no browser-facing policies. Until owner/student authentication and explicit role policies are implemented, access must remain server-side using the service-role key.
- Never expose the Supabase service-role key to a browser or MT5 connector.
- Migration 004 adds `create_signal_journal` and `apply_signal_journal_event` database functions. Each function writes the signal snapshot and corresponding append-only audit event in one PostgreSQL transaction. The update function locks the signal row, checks the expected prior status and event chronology, then updates the snapshot and inserts the event atomically.
- Both RPC functions use `SECURITY INVOKER`, a pinned empty `search_path`, and explicit execute grants only to `service_role`. The application must call them only from a trusted server using the service-role key; never call them from browser code.
- The migrations and RPC contracts are committed, but have not been applied to a live Supabase project or tested against a live database. API routes, owner/student authentication and a live journal UI remain separate implementation steps.

## Outcome accounting

- `realised_gross_pips` and `realised_net_pips` are nullable until supported by realised exit legs.
- `outcome` distinguishes win, loss, break-even, open, ambiguous and cancelled.
- An open signal is not a win or loss. Ambiguous outcomes require a recorded manual-resolution event.
- Store the original stop and current protective stop separately so stop-trailing history can be audited.
- Keep evidence, H1/M15 context and risk assumptions as immutable snapshots in the event details when creating lifecycle events.

## Lifecycle vocabulary

Pending-entry, open, TP1, TP2, TP3, stop-loss, cancelled-before-entry and ambiguous are distinct states. A cancellation before entry must not be counted as a trade loss. A partially realised signal must retain its realised exit legs and outstanding runner state in event details.


## Persistence RPC contract

- `create_signal_journal(p_signal, p_event)` accepts a snake_case pending-entry snapshot and its `created` event. It rejects a creation payload that already contains an actual fill.
- `apply_signal_journal_event(p_signal_id, p_expected_status, p_next_signal, p_event)` accepts the validated next snapshot and a lifecycle event. The event carries `event_type`, `event_time_utc`, `status_before`, `status_after`, optional `price`, and `details`.
- `src/lib/server/signal-journal-store.ts` is the server-only RPC client. It uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, maps validated TypeScript state into database RPC payloads, and never exposes the service-role key to browser code. The payload mapper lives in `signal-journal-persistence.ts` and has unit tests.
- The server-side caller must validate lifecycle transitions before invoking the store and pass the previous status as the optimistic concurrency guard.
- PostgreSQL transaction rollback ensures a failed audit insert also rolls back the associated snapshot mutation.
- These functions are not a substitute for the TypeScript lifecycle validator. The service-role-only API layer remains responsible for validating allowed transitions and all exit-leg accounting before invoking the RPC.
