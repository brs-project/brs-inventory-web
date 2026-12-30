-- Rollback of 20261231060000_director_overview.sql. Release an app version without the Director Overview first.
-- Removes one read-only function. No data is touched.
begin;
set local lock_timeout = '5s';
drop function if exists public.get_director_financial_overview(date, date);
commit;
notify pgrst, 'reload schema';
