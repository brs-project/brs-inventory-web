-- Per-role access to bill_settlements (agreed rate, bill rate, RTGS amount, payments) and the
-- report views built on it.  DRAFT: review before running. Not applied automatically.
-- Safe to run more than once.
--
-- Roles come from public.app_role() (migration 20261211010000), which reads user_profiles.
--
--   role                      read   insert                         update   delete
--   admin, manager            yes    yes                            yes      yes
--   accountant                yes    yes                            yes      yes
--   auditor                   yes    no                             no       no
--   operator                  NO     yes, only with every money     no       no
--                                    column at 0 (inward auto-sync)
--   viewer / unknown role     NO     no                             no       no
--
-- The read rule is the same as canSeeMoney() in the app. The write rule is BILLING_EDIT_ROLES.
--
-- READ THIS FIRST
--  * Existing policies on bill_settlements are DROPPED and replaced. Policies are additive, so an
--    old "allow everyone" policy would otherwise keep the table open. I could not read your current
--    policies from here; list them before running so you know what is being replaced:
--      select policyname, cmd, roles, qual, with_check from pg_policies
--      where schemaname = 'public' and tablename = 'bill_settlements';
--  * A person whose user_profiles row is missing, inactive, or has an unknown role gets no access.
--  * Not covered: quality_grades.default_rate_per_kg and vehicles.default_freight_rate_per_mt are
--    still readable by every signed-in role. Fixing them means moving those columns to private
--    tables and changing the Master Hub screens. See the notes at the end.
--
-- Rollback:
--   alter table public.bill_settlements disable row level security;   -- reopens it to signed-in roles
--   (and re-create any policy you saved from the query above)

begin;

-- 0. Needs app_role() --------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.app_role()') is null then
    raise exception 'public.app_role() is missing. Run 20261211010000_inward_rate_private.sql first.';
  end if;
end $$;

-- 1. Reusable rule: may this person see money? -------------------------------------------
create or replace function public.is_money_role()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.app_role() not in ('operator', 'viewer'), false);
$$;

revoke all on function public.is_money_role() from public;
grant execute on function public.is_money_role() to authenticated, service_role;

-- 2. Replace whatever policies exist on bill_settlements ---------------------------------
do $$
declare p text;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'bill_settlements'
  loop
    execute format('drop policy %I on public.bill_settlements', p);
  end loop;
end $$;

alter table public.bill_settlements enable row level security;

create policy bill_settlements_read on public.bill_settlements
  for select to authenticated
  using (public.is_money_role());

create policy bill_settlements_insert_billing on public.bill_settlements
  for insert to authenticated
  with check (public.app_role() in ('admin', 'manager', 'accountant'));

-- The inward form adds one settlement row per entry, whoever saves it. An operator may do that,
-- but cannot put any money on it.
create policy bill_settlements_insert_weighbridge on public.bill_settlements
  for insert to authenticated
  with check (
    public.app_role() = 'operator'
    and coalesce(actual_rate, 0)  = 0
    and coalesce(bill_rate, 0)    = 0
    and coalesce(rate_diff, 0)    = 0
    and coalesce(rtgs_amount, 0)  = 0
    and coalesce(amount_paid, 0)  = 0
  );

create policy bill_settlements_update_billing on public.bill_settlements
  for update to authenticated
  using      (public.app_role() in ('admin', 'manager', 'accountant'))
  with check (public.app_role() in ('admin', 'manager', 'accountant'));

create policy bill_settlements_delete_billing on public.bill_settlements
  for delete to authenticated
  using (public.app_role() in ('admin', 'manager', 'accountant'));

-- 3. Report views ------------------------------------------------------------------------
-- A view normally runs with its owner's rights and skips the caller's row-level security.
-- security_invoker makes it follow the caller, so an operator gets zero rows from these.
do $$
declare v text;
begin
  foreach v in array array[
    'view_rate_difference_details',
    'view_item_wise_sauda_summary',
    'view_party_payable_summary',
    'view_party_turnover_summary'
  ]
  loop
    if to_regclass('public.' || v) is not null then
      execute format('alter view public.%I set (security_invoker = true)', v);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- NOTES ------------------------------------------------------------------------------------
-- * Views that need the caller to be a money role now return nothing to operators and viewers.
--   Check the three report pages as an accountant after running: they should look the same.
-- * Rates still outside this migration (readable by every signed-in role today):
--     quality_grades.default_rate_per_kg      (shown in the Dispatch grade list)
--     vehicles.default_freight_rate_per_mt
--   Same fix as the inward rate: a private table with this read rule, then update the Master Hub
--   forms and the dispatch grade label. Say if you want that drafted.
-- * Check it with supabase/tests/bill_settlements_by_role.sql
