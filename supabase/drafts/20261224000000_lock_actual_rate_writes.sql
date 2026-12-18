-- DRAFT FOR REVIEW. NOT APPLIED. One transaction. Needs a backup first.
--
-- Closes the last rate-isolation gap: only Admin may set or change bill_settlements.actual_rate.
-- Today a manager or accountant can write it through the API (policies bill_settlements_insert_billing and
-- bill_settlements_update_billing allow them to write the row, and they cannot be limited to a column by policy).
-- The old frontend still live also sends actual_rate = bill_rate for non-admin saves, which overwrites a linked contract rate.
--
-- How: attach a BEFORE trigger (the function already exists, unattached). For a signed-in user who is not Admin it
--   * INSERT: leaves actual_rate empty (NULL), so the contract link trigger fills it from the contract;
--   * UPDATE: keeps the stored actual_rate whatever the request says.
-- Why it is safe now (it was not before):
--   * actual_rate is nullable (20261219);
--   * the operator insert policy compares coalesce(actual_rate, 0) = 0, so NULL passes it;
--   * the link trigger writes the contract rate in a nested trigger (pg_trigger_depth() > 1), which the guard skips;
--   * settle_bill() and save_bill_rate() do not change actual_rate.
-- Not affected: Admin; the SQL Editor, migrations and service_role (no auth.uid(), so not an app user).
-- The function is REPLACED here so its behaviour for those callers is exactly what is written below, whatever the old body was.

begin;

do $$
begin
  if to_regclass('public.bill_settlements') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'Wrong project?';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'bill_settlements'
                and column_name = 'actual_rate' and is_nullable = 'NO') then
    raise exception 'STOP: actual_rate is still NOT NULL. Run 20261219000000 first.';
  end if;
end $$;

create or replace function public.bill_settlements_rate_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;          -- nested: the contract link trigger writing the contract rate
  if auth.uid() is null then return new; end if;              -- SQL Editor, migrations, service_role: not an app user
  if public.app_role() = 'admin' then return new; end if;     -- Admin may state or change the agreed rate
  if tg_op = 'INSERT' then
    new.actual_rate := null;                                  -- the database links the contract rate itself
  else
    new.actual_rate := old.actual_rate;                       -- a non-admin cannot change it
  end if;
  return new;
end;
$$;
revoke all on function public.bill_settlements_rate_guard() from public, anon;

drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;
create trigger bill_settlements_rate_guard
  before insert or update on public.bill_settlements
  for each row execute function public.bill_settlements_rate_guard();

commit;
notify pgrst, 'reload schema';

-- Trigger order: Postgres fires BEFORE triggers by name, and AFTER triggers only after all BEFORE ones, so the guard always runs
-- before the row is written and bill_settlements_link_rate always runs after it.
--
-- CHECKS (use ZZSEED- rows, as a manager then as Admin, in the app)
--   1. Manager creates a bill for a firm that has a contract: the saved row has the contract's actual_rate, not the bill rate.
--   2. Manager edits bill rate or quantity on that row: actual_rate does not change.
--   3. Operator saves an inward entry: the bill row is created, actual_rate comes from the contract (or stays NULL without one).
--   4. Admin enters or changes an agreed rate by hand: it is kept, source MANUAL.
--   5. In the browser console as a manager: PATCH the row with {"actual_rate": 1}: the request succeeds but the value is unchanged.
--
-- ROLLBACK
--   begin;
--   drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;
--   commit;
