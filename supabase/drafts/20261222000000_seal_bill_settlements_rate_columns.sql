-- DRAFT FOR REVIEW. NOT APPLIED. One transaction. Needs a backup first.
--
-- Closes the last known Phase 2 gap: a manager or accountant could read bill_settlements.actual_rate, rate_diff,
-- rtgs_amount and billing_type straight from the table (every signed-in user shares the `authenticated` database role,
-- and row-level security cannot hide a column). After this file nobody reads those four columns from the table:
--   * Admin reads them through get_bill_settlements_admin() (new, Admin only, returns bill rows with every column).
--   * Everyone else keeps get_bill_settlements_billing() and explicit column lists, which never name them.
--   * The three report views become Admin-only functions and are closed to users (section 0); other views/functions are checked and this file STOPS if one would break.
--
-- What this does NOT change: who may INSERT or UPDATE rows. Writing actual_rate does not disclose it; it is covered by the
-- app (non-admin never sends it) and the link trigger. Locking writes needs the live insert/update policy text first.
--
-- Run PRE-FLIGHT at the bottom first. The code in this branch already calls get_bill_settlements_admin() and falls back to the
-- table until it exists, so apply this file BEFORE or AFTER deploying the code; either order works.
--
-- Side effect to know: a column added to bill_settlements later is NOT readable by the app until you grant it
-- (grant select (new_column) on public.bill_settlements to authenticated;).

begin;

-- 0. The three report views (confirmed by the pre-flight: each runs as the caller and every signed-in user can select it) -----
-- They carry agreed rates (sauda_rate, weighted_avg_sauda_rate, payable, balance), so today any money role could read them
-- directly. They become Admin-only functions, exactly like the variance report, and the views are closed to users.
-- The functions run as the owner, so the column lock below does not affect them.
create or replace function public.get_rate_difference_details()
returns setof public.view_rate_difference_details
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query select * from public.view_rate_difference_details;
end;
$$;
create or replace function public.get_party_payable_summary()
returns setof public.view_party_payable_summary
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query select * from public.view_party_payable_summary;
end;
$$;
create or replace function public.get_item_wise_sauda_summary()
returns setof public.view_item_wise_sauda_summary
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query select * from public.view_item_wise_sauda_summary;
end;
$$;
do $$
declare f text;
begin
  foreach f in array array['get_rate_difference_details()', 'get_party_payable_summary()', 'get_item_wise_sauda_summary()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on public.view_rate_difference_details, public.view_party_payable_summary, public.view_item_wise_sauda_summary
  from public, anon, authenticated;

do $$
declare bad text;
begin
  if to_regclass('public.bill_settlements') is null then raise exception 'Wrong project?'; end if;

  -- Views that read the locked columns and run with the CALLER's rights would stop working for Admin.
  select string_agg(c.relname, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'
     and pg_get_viewdef(c.oid) ~* '(actual_rate|rate_diff|rtgs_amount|billing_type)'
     and pg_get_viewdef(c.oid) ~* 'bill_settlements'
     and coalesce('security_invoker=true' = any (c.reloptions), false)
     and has_table_privilege('authenticated', c.oid, 'SELECT');   -- a view nobody can select cannot break (v_rate_variance_rows)
  if bad is not null then
    raise exception 'STOP: views run as the caller and read the locked columns: %. Send the pre-flight output.', bad;
  end if;

  -- Ordinary functions (not security definer) that read them would break the same way.
  select string_agg(p.proname, ', ') into bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and not p.prosecdef
     and p.prorettype <> 'trigger'::regtype
     and p.prosrc ~* '(actual_rate|rate_diff|rtgs_amount|billing_type)';
  if bad is not null then
    raise exception 'STOP: functions run as the caller and read the locked columns: %. Send the pre-flight output.', bad;
  end if;
end $$;

-- 1. Admin read path -------------------------------------------------------------------------------------------------
create or replace function public.get_bill_settlements_admin()
returns setof public.bill_settlements
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query select * from public.bill_settlements;
end;
$$;
revoke all on function public.get_bill_settlements_admin() from public, anon;
grant execute on function public.get_bill_settlements_admin() to authenticated;

-- 2. Column-level read lock ------------------------------------------------------------------------------------------
-- A table-wide SELECT grant covers every column, so it is removed and replaced by a list of every column except the four.
do $$
declare cols text;
begin
  select string_agg(format('%I', column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'bill_settlements'
     and column_name not in ('actual_rate', 'rate_diff', 'rtgs_amount', 'billing_type');
  execute 'revoke select on public.bill_settlements from anon, authenticated';
  execute format('grant select (%s) on public.bill_settlements to authenticated', cols);
end $$;

commit;
notify pgrst, 'reload schema';

-- CHECK (after applying, as a manager session in the app; or in the Editor with `set role authenticated;` then `reset role;`)
--   select actual_rate from public.bill_settlements limit 1;      -- expect: permission denied for column actual_rate
--   select id, bill_rate from public.bill_settlements limit 1;    -- expect: works
--   As Admin in the app: Billing list, Inventory Hub settlements, bill detail show the agreed rate as before.
--
-- ROLLBACK
--   begin;
--   grant select on public.bill_settlements to authenticated;
--   drop function if exists public.get_bill_settlements_admin(), public.get_rate_difference_details(),
--     public.get_party_payable_summary(), public.get_item_wise_sauda_summary();
--   grant select on public.view_rate_difference_details, public.view_party_payable_summary, public.view_item_wise_sauda_summary to authenticated;
--   commit;
--
-- ============================ PRE-FLIGHT (read-only, run first, paste the output) ============================
-- A. Views that mention the locked columns, who may read them, and whether they run as the caller
--   select c.relname, c.reloptions, array_agg(distinct g.grantee) filter (where g.grantee is not null) as grantees
--     from pg_class c join pg_namespace n on n.oid = c.relnamespace
--     left join information_schema.role_table_grants g on g.table_schema = n.nspname and g.table_name = c.relname and g.privilege_type = 'SELECT'
--    where n.nspname = 'public' and c.relkind = 'v' and pg_get_viewdef(c.oid) ~* '(actual_rate|rate_diff|rtgs_amount|billing_type)'
--    group by 1, 2 order by 1;
-- B. Functions that mention them: security definer or not
--   select p.proname, p.prosecdef as security_definer, pg_get_function_identity_arguments(p.oid) as args
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ~* '(actual_rate|rate_diff|rtgs_amount|billing_type)' order by 1;
-- C. Policies on bill_settlements (needed before locking WRITES in a later step)
--   select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'bill_settlements';
