-- Inward entry: type of bill (NC / C), bill-to (Ship to / Godown) and the basic rate.
-- Review before running. Not applied automatically. Safe to run more than once.
-- Only inventory_transactions changes. Every new column is nullable with no default,
-- so existing inward rows keep working and stay NULL until someone edits them.
-- The entry date needs no change: inventory_transactions.transaction_date already exists.

begin;

alter table public.inventory_transactions
  add column if not exists bill_type          text,
  add column if not exists bill_to            text,
  add column if not exists bill_to_target     text,
  add column if not exists basic_rate_per_kg  numeric(12, 2);

-- Constraints allow NULL, so old rows pass. Dropped first so this script can be re-run.
alter table public.inventory_transactions
  drop constraint if exists inventory_transactions_bill_type_check,
  drop constraint if exists inventory_transactions_bill_to_check,
  drop constraint if exists inventory_transactions_basic_rate_check;

alter table public.inventory_transactions
  add constraint inventory_transactions_bill_type_check
    check (bill_type is null or bill_type in ('NC', 'C')),
  add constraint inventory_transactions_bill_to_check
    check (bill_to is null or bill_to in ('Ship to', 'Godown')),
  add constraint inventory_transactions_basic_rate_check
    check (basic_rate_per_kg is null or basic_rate_per_kg >= 0);

comment on column public.inventory_transactions.bill_type is
  'Type of bill: NC or C.';
comment on column public.inventory_transactions.bill_to is
  'Bill to: ''Ship to'' or ''Godown''.';
comment on column public.inventory_transactions.bill_to_target is
  'Consignee / ship-to address when bill_to = ''Ship to''; godown bay when bill_to = ''Godown''.';
comment on column public.inventory_transactions.basic_rate_per_kg is
  'Basic rate in INR per kg (same unit as the agreed rate shown on the form). Money field: hide from operators.';

commit;
