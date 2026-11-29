-- Separate the planned signal level from the broker-confirmed execution fill.
-- Existing rows are backfilled before actual entry_price becomes nullable.
alter table public.signal_journal
  add column if not exists planned_entry_price numeric(20,8);

do $
begin
  if exists (
    select 1 from public.signal_journal
    where (status in ('pending-entry','cancelled') and entry_time_utc is not null)
       or (status not in ('pending-entry','cancelled') and entry_time_utc is null)
  ) then
    raise exception 'Cannot migrate signal journal: legacy status and entry timestamp disagree. Reconcile these rows before applying migration 003.';
  end if;
end;
$;

update public.signal_journal
set planned_entry_price = entry_price
where planned_entry_price is null;

alter table public.signal_journal
  alter column planned_entry_price set not null,
  alter column entry_price drop not null;

alter table public.signal_journal
  drop constraint if exists signal_journal_check,
  drop constraint if exists signal_journal_check1,
  drop constraint if exists signal_journal_entry_price_check;

alter table public.signal_journal
  add constraint signal_journal_planned_entry_positive
    check (planned_entry_price > 0),
  add constraint signal_journal_actual_fill_pairing
    check ((entry_price is null) = (entry_time_utc is null)),
  add constraint signal_journal_fill_status_consistency
    check (
      (status in ('pending-entry','cancelled') and entry_price is null)
      or
      (status not in ('pending-entry','cancelled') and entry_price is not null)
    ),
  add constraint signal_journal_fill_after_signal
    check (entry_time_utc is null or entry_time_utc >= signal_time_utc),
  add constraint signal_journal_planned_target_order
    check (
      (direction = 'buy' and stop_loss_initial < planned_entry_price
        and stop_loss_current < planned_entry_price
        and tp1 > planned_entry_price and tp2 > tp1 and tp3 > tp2)
      or
      (direction = 'sell' and stop_loss_initial > planned_entry_price
        and stop_loss_current > planned_entry_price
        and tp1 < planned_entry_price and tp2 < tp1 and tp3 < tp2)
    ),
  add constraint signal_journal_actual_target_order
    check (
      entry_price is null
      or
      (direction = 'buy' and stop_loss_initial < entry_price
        and stop_loss_current < entry_price and tp1 > entry_price)
      or
      (direction = 'sell' and stop_loss_initial > entry_price
        and stop_loss_current > entry_price and tp1 < entry_price)
    );
