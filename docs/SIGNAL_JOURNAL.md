# VELTRIX Signal Journal

## Data model

Migration `002_signal_journal.sql` creates:

- `signal_journal`: current signal snapshot, including original/current stop, targets, strategy grade, evidence snapshots, timeframe context, risk snapshot and realised outcome fields.
- `signal_journal_events`: append-only lifecycle and audit events linked to the signal.

## Integrity and access

- Signal identity is a UUID; instrument, direction, status, grade, prices and directional target ordering are constrained by the database.
- Event rows cannot be updated or deleted by a database trigger. Corrections must be recorded as a new event, not by rewriting history.
- Row-level security is enabled with no browser-facing policies. Until owner/student authentication and explicit role policies are implemented, access must remain server-side using the service-role key.
- Never expose the Supabase service-role key to a browser or MT5 connector.
- The migration does not create API endpoints, authentication, or a live journal UI. Those remain separate implementation steps.

## Outcome accounting

- `realised_gross_pips` and `realised_net_pips` are nullable until supported by realised exit legs.
- `outcome` distinguishes win, loss, break-even, open, ambiguous and cancelled.
- An open signal is not a win or loss. Ambiguous outcomes require a recorded manual-resolution event.
- Store the original stop and current protective stop separately so stop-trailing history can be audited.
- Keep evidence, H1/M15 context and risk assumptions as immutable snapshots in the event details when creating lifecycle events.

## Lifecycle vocabulary

Pending-entry, open, TP1, TP2, TP3, stop-loss, cancelled-before-entry and ambiguous are distinct states. A cancellation before entry must not be counted as a trade loss. A partially realised signal must retain its realised exit legs and outstanding runner state in event details.
