-- Rollback of 20261231050000_stock_reconciliation.sql. Release an app version without the Stock Reconciliation page first.
-- Removes one read-only function. No data is touched.
begin;
set local lock_timeout = '5s';
drop function if exists public.get_stock_reconciliation();
commit;
notify pgrst, 'reload schema';
