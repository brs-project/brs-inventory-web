-- DRAFT FOR REVIEW. NOT APPLIED. One transaction. Changes grants only: no data, no function bodies.
--
-- Why: the live proacl listing shows these SECURITY DEFINER functions with "=X/postgres", the default grant to PUBLIC,
-- which also lets the signed-out `anon` role run them through the API:
--   get_bill_settlements_billing(uuid, date, date)   <- the one that matters: it is callable without signing in
--   dispatch_records_over_dispatch_guard(), party_rate_contracts_audit(), party_rate_contracts_guard(),
--   stock_adjustments_apply(), user_profiles_guard()  <- trigger functions, cannot be called directly; tidiness only
-- The `authenticated` and `service_role` grants stay exactly as they are, so the app is unaffected.
-- Trigger functions are checked for EXECUTE only when the trigger is created, not when it fires, so triggers keep working.
-- NOT touched: ist_today() (harmless, not security definer), check_is_admin(uuid), rls_auto_enable() (need their bodies first).

begin;

do $$
begin
  if to_regprocedure('public.get_bill_settlements_billing(uuid,date,date)') is null then
    raise exception 'get_bill_settlements_billing(uuid,date,date) not found. Wrong project, or the signature changed: send the proacl listing again.';
  end if;
end $$;

revoke all on function public.get_bill_settlements_billing(uuid, date, date) from public, anon;
grant execute on function public.get_bill_settlements_billing(uuid, date, date) to authenticated, service_role;

revoke all on function public.dispatch_records_over_dispatch_guard() from public, anon;
revoke all on function public.party_rate_contracts_audit()           from public, anon;
revoke all on function public.party_rate_contracts_guard()           from public, anon;
revoke all on function public.stock_adjustments_apply()              from public, anon;
revoke all on function public.user_profiles_guard()                  from public, anon;
-- keep the existing authenticated/service_role grants on the five trigger functions
grant execute on function public.dispatch_records_over_dispatch_guard() to authenticated, service_role;
grant execute on function public.party_rate_contracts_audit()           to authenticated, service_role;
grant execute on function public.party_rate_contracts_guard()           to authenticated, service_role;
grant execute on function public.stock_adjustments_apply()              to authenticated, service_role;
grant execute on function public.user_profiles_guard()                  to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

-- CHECK (read-only): none of these should be runnable by anon any more, and authenticated should still be able to.
--   select p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_run,
--          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_run
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname in ('get_bill_settlements_billing', 'dispatch_records_over_dispatch_guard',
--          'party_rate_contracts_audit', 'party_rate_contracts_guard', 'stock_adjustments_apply', 'user_profiles_guard');
--   -- expect anon_can_run = false on every row, authenticated_can_run = true.
--   After applying, open Billing as a manager: the list must still load (it calls get_bill_settlements_billing).
--
-- ROLLBACK (puts back the default public grant)
--   begin;
--   grant execute on function public.get_bill_settlements_billing(uuid, date, date) to public;
--   grant execute on function public.dispatch_records_over_dispatch_guard() to public;
--   grant execute on function public.party_rate_contracts_audit() to public;
--   grant execute on function public.party_rate_contracts_guard() to public;
--   grant execute on function public.stock_adjustments_apply() to public;
--   grant execute on function public.user_profiles_guard() to public;
--   commit;
