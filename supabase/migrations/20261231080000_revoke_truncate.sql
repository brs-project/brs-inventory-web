-- Signed-in users can no longer empty (TRUNCATE) any table. TRUNCATE removes every row at once and skips the access rules and row triggers.
-- 20261231070000 closed this for inventory_transactions and inventory_stocks. This closes the other 19 tables, and tables made later.
-- The app never uses TRUNCATE. Reading, adding, changing and deleting rows stay exactly as they are. No row is touched.
-- Rollback: supabase/rollback/20261231080000_revoke_truncate.sql. Check afterwards: supabase/tests/revoke_truncate_verify.sql.
begin;
set local lock_timeout = '5s';

-- 1. The tables there are now. If one is missing, nothing is changed.
revoke truncate on
  public.app_settings, public.audit_logs, public.bill_settlements, public.dispatch_records,
  public.godown_chits, public.inventory_transaction_rates, public.override_logs, public.parties,
  public.party_credit_terms, public.quality_grade_rates, public.quality_grades, public.transport_rates,
  public.transporters, public.transports, public.trips, public.user_profiles,
  public.vehicle_rates, public.vehicles, public.weighments
from authenticated, anon;

-- 2. Tables made later in the SQL Editor or by a migration
alter default privileges for role postgres in schema public revoke truncate on tables from authenticated, anon;

-- 3. Nothing may be left over
do $$
declare names text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into names from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and (has_table_privilege('authenticated', c.oid, 'truncate') or has_table_privilege('anon', c.oid, 'truncate'));
  if names is not null then raise exception 'STOP: these tables can still be emptied: %. Nothing was changed.', names; end if;
end $$;

commit;
