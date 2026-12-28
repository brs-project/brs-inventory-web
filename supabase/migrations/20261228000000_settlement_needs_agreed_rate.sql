-- A bill with no agreed rate (actual_rate is NULL) cannot become paid or part paid, in settle_bill() or by any other write.
-- Applied by hand on the live project on 2026-12-28. Not applied automatically. Safe to run more than once. Changes no rows.
-- Needs drafts/20261218000000, 20261219000000 and 20261224000000 first.
--
--   * An unrated bill that is already paid or part paid can still be edited while its status stays the same, like
--     settleProblem() in src/lib/agreedRate.ts. An agreed rate of 0 counts as a rate, as it does in the app.
--   * The guard is an AFTER trigger because bill_settlements_link_rate fills the rate from the supplier's contract after
--     the insert. AFTER triggers run in name order, so a new one on this table must not sort after "settle_guard".
--   * The message does not mention a rate: managers and accountants must not learn anything about it.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.bill_settlements') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'STOP: bill_settlements or app_role() is missing. Wrong project, or earlier files have not been run.';
  end if;
  if exists (select 1 from pg_trigger t
              where t.tgrelid = 'public.bill_settlements'::regclass and not t.tgisinternal
                and (t.tgtype & 2) = 0                          -- not BEFORE
                and t.tgname > 'bill_settlements_settle_guard') then
    raise exception 'STOP: another AFTER trigger on bill_settlements would run after this guard. Review it first.';
  end if;
end $$;

-- 1. settle_bill: refuses a bill with no agreed rate, and a signed-in user with no role ----------------------------
create or replace function public.settle_bill(p_id uuid, p_utr text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  agreed numeric;
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: You cannot settle bills.' using errcode = '42501';
  end if;

  select b.actual_rate into agreed from public.bill_settlements b where b.id = p_id for update;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;
  if agreed is null then
    raise exception 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.' using errcode = '23514';
  end if;

  update public.bill_settlements b
     set payment_status = 'paid',
         bank_utr = coalesce(nullif(p_utr, ''), b.bank_utr),
         amount_paid = abs(round(b.quantity_mt * 1000 * (b.actual_rate - b.bill_rate), 2)),
         settled_at = now()
   where b.id = p_id;
  return p_id;
end;
$$;
revoke all on function public.settle_bill(uuid, text) from public, anon;
grant execute on function public.settle_bill(uuid, text) to authenticated;

-- 2. Every other write ------------------------------------------------------------------------------------------
-- security definer: signed-in users may not read actual_rate, but the check has to.
create or replace function public.bill_settlements_settle_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cur record;
begin
  -- Read the row again: the contract link may have filled the rate after NEW was made.
  select b.actual_rate, lower(btrim(b.payment_status)) as status into cur
    from public.bill_settlements b where b.id = new.id;

  if not found or cur.actual_rate is not null or cur.status is null or cur.status not in ('paid', 'partial') then
    return null;
  end if;

  -- It was already in this state before the edit: leave old records editable.
  if tg_op = 'UPDATE' and old.actual_rate is null and lower(btrim(old.payment_status)) = cur.status then
    return null;
  end if;

  raise exception 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.' using errcode = '23514';
end;
$$;
revoke all on function public.bill_settlements_settle_guard() from public, anon, authenticated;

drop trigger if exists bill_settlements_settle_guard on public.bill_settlements;
create trigger bill_settlements_settle_guard
  after insert or update on public.bill_settlements
  for each row execute function public.bill_settlements_settle_guard();

commit;
notify pgrst, 'reload schema';
