-- Rollback of 20261231070000_inward_rules.sql. Puts the earlier state back exactly. No data is touched, and the app can stay as it is.
begin;
set local lock_timeout = '5s';
drop trigger if exists zz_inward_stock_guard on public.inventory_transactions;
drop function if exists public.inward_stock_guard();
alter table public.inventory_transactions drop constraint if exists inventory_transactions_inward_weight_check;
drop index if exists public.inventory_transactions_inward_slip_key;
grant truncate on public.inventory_transactions, public.inventory_stocks to authenticated;
commit;
notify pgrst, 'reload schema';
