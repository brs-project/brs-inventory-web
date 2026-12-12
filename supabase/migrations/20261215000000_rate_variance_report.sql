-- Rate Variance report (Rate Diff x Qty): the view and three functions the report page calls.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Rules (all of them live here, the page does no maths):
--   rate_diff       = actual_rate - bill_rate               (same as bill_settlements.rate_diff)
--   quantity        = kg when the rate unit is Rs/kg, MT when it is Rs/MT (1 MT = 1,000 kg)
--   variance_amount = round(rate_diff x quantity, 2)         negative = OVER-billed, positive = UNDER-billed
--   totals          = sums of the already-rounded rows, so a footer always equals the rows above it
--   contract        = MATCH / MISMATCH / NO_CONTRACT against the active slab for the firm on the bill date
--
-- Access: Admin, Manager, Accountant, Auditor. Operator, Viewer and signed-out callers are refused.
-- The view and functions run as the CALLER (security invoker), so Row Level Security on bill_settlements
-- applies as well, and every function also checks the role itself.
--
-- Needs: 20261211030000 (is_money_role), 20261213000000 (party_rate_contracts), 20261211000000 (bill_type).
--
-- Rollback:
--   drop function if exists public.get_rate_variance_by_party(jsonb), public.get_rate_variance_summary(jsonb),
--                           public.get_rate_variance_report(jsonb, int, int, text, text),
--                           public.rate_variance_filtered(jsonb), public.rate_variance_amount(numeric, numeric, numeric, numeric, text);
--   drop view if exists public.v_rate_variance_rows;

begin;

do $$
begin
  if to_regprocedure('public.is_money_role()') is null then
    raise exception 'Run 20261211030000_bill_settlements_by_role.sql first.';
  end if;
  if to_regclass('public.party_rate_contracts') is null then
    raise exception 'Run 20261213000000_party_rate_contracts.sql first.';
  end if;
end $$;

-- 1. Indexes for the filters and joins ---------------------------------------------------------------
create index if not exists idx_bill_settlements_bill_date       on public.bill_settlements (bill_date);
create index if not exists idx_bill_settlements_party_bill_date on public.bill_settlements (party_id, bill_date);
create index if not exists idx_inventory_txn_party_date         on public.inventory_transactions (party_id, transaction_date);

-- 2. The one place the maths is written ----------------------------------------------------------------
-- p_unit is 'kg' or 'MT'. Quantity is converted to the rate's unit first, then multiplied.
create or replace function public.rate_variance_amount(
  p_actual numeric, p_bill numeric, p_qty_mt numeric, p_qty_kg numeric, p_unit text
) returns numeric
language sql
immutable
as $$
  select round(
    (p_actual - p_bill) * case when p_unit = 'MT' then p_qty_mt else coalesce(p_qty_kg, p_qty_mt * 1000) end,
    2
  );
$$;

-- 3. One row per bill --------------------------------------------------------------------------------
create or replace view public.v_rate_variance_rows
with (security_invoker = true) as
with unit as (
  -- Read from settings, never hardcoded. Anything that is not Rs/MT counts as Rs/kg (the app default).
  select case when upper(coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg')) like '%/MT'
              then 'MT' else 'kg' end as u
),
base as (
  select
    b.id,
    b.bill_date                                     as txn_date,
    b.lorry_no,
    b.party_id,
    p.code                                          as party_code,
    p.name                                          as party_name,
    p.city                                          as party_city,
    b.quality_grade_id                              as grade_id,
    g.name                                          as grade_name,
    t.bill_type,
    case when lower(coalesce(b.payment_status, 'pending')) = 'paid' then 'Settled' else 'Pending' end as settlement_status,
    coalesce(b.quantity_kg, round(b.quantity_mt * 1000, 3)) as qty_kg,
    b.quantity_mt                                   as qty_mt,
    unit.u                                          as unit_code,
    b.actual_rate,
    b.bill_rate,
    c.id                                            as contract_id,
    c.actual_rate                                   as slab_actual,
    c.over_billing_rate                             as slab_bill
  from public.bill_settlements b
  cross join unit
  left join public.parties p        on p.id = b.party_id
  left join public.quality_grades g on g.id = b.quality_grade_id
  -- NC / C is saved on the inward weighment, so match it by firm + day + lorry.
  left join lateral (
    select it.bill_type
      from public.inventory_transactions it
     where it.transaction_type = 'INWARD'
       and it.bill_type is not null
       and it.party_id = b.party_id
       and it.transaction_date = b.bill_date
       and upper(regexp_replace(coalesce(it.lorry_number, ''), '\s', '', 'g'))
         = upper(regexp_replace(coalesce(b.lorry_no, ''), '\s', '', 'g'))
     order by it.created_at desc
     limit 1
  ) t on true
  -- Same rule as get_party_rate(): the active slab that covers the bill date.
  left join lateral (
    select pc.id, pc.actual_rate, pc.over_billing_rate
      from public.party_rate_contracts pc
     where pc.is_active
       and pc.party_id = b.party_id
       and b.bill_date between pc.start_date and pc.end_date
     limit 1
  ) c on true
)
select
  id, txn_date, lorry_no, party_id, party_code, party_name, party_city, grade_id, grade_name,
  bill_type, settlement_status, qty_kg, qty_mt,
  case when unit_code = 'MT' then '₹/MT' else '₹/kg' end                          as rate_unit,
  actual_rate, bill_rate,
  round(actual_rate - bill_rate, 2)                                                 as rate_diff,
  public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code)   as variance_amount,
  case
    when public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) < 0 then 'OVER'
    when public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) > 0 then 'UNDER'
    else 'MATCHED'
  end                                                                               as variance_type,
  case
    when contract_id is null then 'NO_CONTRACT'
    when abs(slab_actual - actual_rate) < 0.005 and abs(slab_bill - bill_rate) < 0.005 then 'MATCH'
    else 'MISMATCH'
  end                                                                               as contract_status
from base;

revoke all on public.v_rate_variance_rows from public, anon;
grant select on public.v_rate_variance_rows to authenticated;

-- 4. Shared filter ---------------------------------------------------------------------------------------
-- p_filters keys (all optional): date_from, date_to (YYYY-MM-DD, India dates, inclusive), party_id, grade_id,
-- bill_type (NC | C), settlement_status (Pending | Settled), contract_status (MATCH | MISMATCH | NO_CONTRACT | FLAGGED).
create or replace function public.rate_variance_filtered(p_filters jsonb)
returns setof public.v_rate_variance_rows
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  f_from   date := nullif(p_filters ->> 'date_from', '')::date;
  f_to     date := nullif(p_filters ->> 'date_to', '')::date;
  f_party  uuid := nullif(p_filters ->> 'party_id', '')::uuid;
  f_grade  uuid := nullif(p_filters ->> 'grade_id', '')::uuid;
  f_type   text := nullif(p_filters ->> 'bill_type', '');
  f_status text := nullif(p_filters ->> 'settlement_status', '');
  f_ctr    text := nullif(upper(coalesce(p_filters ->> 'contract_status', '')), '');
begin
  if not public.is_money_role() then
    raise exception 'FORBIDDEN: This report is for admin, manager, accountant and auditor only.' using errcode = '42501';
  end if;

  return query
  select v.*
    from public.v_rate_variance_rows v
   where (f_from   is null or v.txn_date >= f_from)
     and (f_to     is null or v.txn_date <= f_to)
     and (f_party  is null or v.party_id = f_party)
     and (f_grade  is null or v.grade_id = f_grade)
     and (f_type   is null or v.bill_type = f_type)
     and (f_status is null or v.settlement_status = f_status)
     and (f_ctr    is null
          or (f_ctr = 'FLAGGED' and v.contract_status <> 'MATCH')
          or v.contract_status = f_ctr);
end;
$$;

-- 5. Page of rows ---------------------------------------------------------------------------------------------
create or replace function public.get_rate_variance_report(
  p_filters   jsonb default '{}'::jsonb,
  p_page      int   default 1,
  p_page_size int   default 25,
  p_sort      text  default 'txn_date',
  p_dir       text  default 'desc'
) returns setof public.v_rate_variance_rows
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  col  text := case when p_sort in ('txn_date', 'party_name', 'variance_amount', 'rate_diff', 'qty_kg', 'lorry_no')
                    then p_sort else 'txn_date' end;
  dir  text := case when lower(p_dir) = 'asc' then 'asc' else 'desc' end;
  size int  := least(greatest(coalesce(p_page_size, 25), 1), 10000);
  skip_rows int := (greatest(coalesce(p_page, 1), 1) - 1) * size;
begin
  if not public.is_money_role() then
    raise exception 'FORBIDDEN: This report is for admin, manager, accountant and auditor only.' using errcode = '42501';
  end if;

  return query execute format(
    'select * from public.rate_variance_filtered($1) order by %I %s nulls last, id limit %s offset %s',
    col, dir, size, skip_rows
  ) using p_filters;
end;
$$;

-- 6. Totals over the whole filtered set (not just the page) ----------------------------------------------------
create or replace function public.get_rate_variance_summary(p_filters jsonb default '{}'::jsonb)
returns table (
  row_count          bigint,
  total_qty_kg       numeric,
  total_qty_mt       numeric,
  net_variance       numeric,
  over_billed_total  numeric,
  under_billed_total numeric,
  no_contract_count  bigint,
  mismatch_count     bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if not public.is_money_role() then
    raise exception 'FORBIDDEN: This report is for admin, manager, accountant and auditor only.' using errcode = '42501';
  end if;

  return query
  select count(*)::bigint,
         coalesce(sum(v.qty_kg), 0),
         coalesce(sum(v.qty_mt), 0),
         coalesce(sum(v.variance_amount), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount < 0), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount > 0), 0),
         count(*) filter (where v.contract_status = 'NO_CONTRACT')::bigint,
         count(*) filter (where v.contract_status = 'MISMATCH')::bigint
    from public.rate_variance_filtered(p_filters) v;
end;
$$;

-- 7. Per firm ---------------------------------------------------------------------------------------------------
create or replace function public.get_rate_variance_by_party(p_filters jsonb default '{}'::jsonb)
returns table (
  party_id           uuid,
  party_code         text,
  party_name         text,
  party_city         text,
  bill_count         bigint,
  total_qty_kg       numeric,
  total_qty_mt       numeric,
  over_billed_total  numeric,
  under_billed_total numeric,
  net_variance       numeric,
  flagged_count      bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if not public.is_money_role() then
    raise exception 'FORBIDDEN: This report is for admin, manager, accountant and auditor only.' using errcode = '42501';
  end if;

  return query
  select v.party_id,
         max(v.party_code)::text,
         max(v.party_name)::text,
         max(v.party_city)::text,
         count(*)::bigint,
         coalesce(sum(v.qty_kg), 0),
         coalesce(sum(v.qty_mt), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount < 0), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount > 0), 0),
         coalesce(sum(v.variance_amount), 0),
         count(*) filter (where v.contract_status <> 'MATCH')::bigint
    from public.rate_variance_filtered(p_filters) v
   group by v.party_id
   order by abs(coalesce(sum(v.variance_amount), 0)) desc, max(v.party_name);
end;
$$;

-- 8. Who may call what -----------------------------------------------------------------------------------------
revoke all on function public.rate_variance_amount(numeric, numeric, numeric, numeric, text) from public, anon;
revoke all on function public.rate_variance_filtered(jsonb)                                    from public, anon;
revoke all on function public.get_rate_variance_report(jsonb, int, int, text, text)            from public, anon;
revoke all on function public.get_rate_variance_summary(jsonb)                                 from public, anon;
revoke all on function public.get_rate_variance_by_party(jsonb)                                from public, anon;

grant execute on function public.rate_variance_amount(numeric, numeric, numeric, numeric, text) to authenticated;
grant execute on function public.rate_variance_filtered(jsonb)                                    to authenticated;
grant execute on function public.get_rate_variance_report(jsonb, int, int, text, text)            to authenticated;
grant execute on function public.get_rate_variance_summary(jsonb)                                 to authenticated;
grant execute on function public.get_rate_variance_by_party(jsonb)                                to authenticated;

commit;

notify pgrst, 'reload schema';
