-- save_bill_rate() refuses a signed-in user who has no role.
-- Applied by hand on the live project on 2026-12-28. Not applied automatically. Safe to run more than once. Changes no rows.
-- Replaces the version in drafts/20261218000000. Only the role check differs.
--
-- app_role() is NULL for a signed-in user with no active profile, and NULL not in (...) is not true, so the role check has
-- to test for NULL itself.

begin;

set local lock_timeout = '5s';

do $check$
begin
  if to_regclass('public.bill_settlements') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'STOP: bill_settlements or app_role() is missing. Wrong project, or earlier files have not been run.';
  end if;
end $check$;

create or replace function public.save_bill_rate(p_bill_id uuid, p_bill_rate numeric)
returns table (id uuid, bill_rate numeric, quantity_mt numeric, invoice_amount numeric)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare per_mt boolean := upper(coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg')) like '%/MT';
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: Your role cannot change the invoice rate.' using errcode = '42501';
  end if;
  if p_bill_rate is null or p_bill_rate < 0 then
    raise exception 'INVALID: Enter an invoice rate of zero or more.' using errcode = '22023';
  end if;
  return query
    update public.bill_settlements b set bill_rate = round(p_bill_rate, 2) where b.id = p_bill_id
    returning b.id, b.bill_rate, b.quantity_mt,
      round(b.bill_rate * case when per_mt then b.quantity_mt else b.quantity_mt * 1000 end, 2);
end;
$$;
revoke all on function public.save_bill_rate(uuid, numeric) from public, anon;
grant execute on function public.save_bill_rate(uuid, numeric) to authenticated;

commit;
notify pgrst, 'reload schema';
