-- Rollback of 20261231070000_inward_rules.sql. Puts the earlier structure back exactly. No entry, bill or stock
-- figure is touched, and the app can stay as it is. The list of used slip numbers goes, and with it the memory of deleted entries' numbers:
-- running the migration again starts the list from the entries that exist then.
begin;
set local lock_timeout = '5s';
drop trigger if exists zz_inward_stock_guard on public.inventory_transactions;
drop function if exists public.inward_stock_guard();
alter table public.inventory_transactions drop constraint if exists inventory_transactions_inward_weight_check;
drop trigger if exists zz_inward_slip_number on public.inventory_transactions;
drop function if exists public.inward_slip_number();
drop table if exists public.inward_slip_numbers;
grant truncate on public.inventory_transactions, public.inventory_stocks to authenticated;
commit;
notify pgrst, 'reload schema';
