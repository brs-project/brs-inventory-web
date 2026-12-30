-- Rollback of 20261231030000_supplier_payments.sql. Roll back 20261231040000 first. Release an app version without these screens first.
-- It stops if any supplier payment has been recorded, so no payment history can be lost.
begin;
set local lock_timeout = '5s';
do $$
declare n bigint := 0;
begin
  if to_regclass('public.trip_freight') is not null then raise exception 'STOPPED: roll back 20261231040000 first.'; end if;
  if to_regclass('public.supplier_payments') is not null then
    lock table public.supplier_payments in access exclusive mode;
    execute 'select count(*) from public.supplier_payments' into n;
  end if;
  if n > 0 then raise exception 'STOPPED, nothing changed: % supplier payment record(s) would be lost.', n; end if;
end $$;
drop function if exists public.get_supplier_ledger(uuid, date, date);
drop function if exists public.get_supplier_aging(date, uuid, uuid, text, text, boolean, text, text, boolean, int, int);
drop function if exists public.reverse_supplier_payment(uuid, text, uuid);
drop function if exists public.record_supplier_payment(uuid, numeric, date, text, text, text, uuid[], uuid);
drop function if exists public.supplier_bill_positions(date, uuid);
drop function if exists public.supplier_bill_scope(uuid);
drop function if exists public.party_buys_only(text[]);
drop function if exists public.supplier_difference_moves(uuid);
drop function if exists public.age_bucket(int);
drop function if exists public.require_admin();
drop table if exists public.supplier_payment_bills;
drop table if exists public.supplier_payments;
drop function if exists public.money_records_append_only();
commit;
notify pgrst, 'reload schema';
