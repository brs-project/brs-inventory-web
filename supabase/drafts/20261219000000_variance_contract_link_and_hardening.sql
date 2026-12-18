-- DRAFT FOR REVIEW. NOT APPLIED. One transaction: any error changes nothing.
-- Follows 20261218000000_contract_autolink_stock_adjustments.sql (assumed already applied; verified by the schema dump).
--
-- RECONCILED against the live listing (Dec 2026): get_party_rate has 2 overloads, each variance function has a legacy
-- date-range overload; all are dropped below by exact signature. bill_settlements_rate_guard() exists but has no
-- trigger and is left alone on purpose: attaching it would fail operator inserts, whose RLS needs actual_rate = 0.
--
-- Parts
--   H1  party_rate_contracts: Admin only to read AND write (old is_money_role read policy and the
--       manager/accountant write policies are removed; policies add up, so the old ones kept contracts open).
--   N1  bill_settlements.actual_rate may be NULL ("no agreed rate yet"). Needed for NO_CONTRACT and for the
--       guard trigger of the previous draft, which sets NULL for non-admin saves.
--   V1  v_rate_variance_rows reads the contract through the stored contract_id, falls back to a grade-aware date
--       match for legacy rows, and splits out NC bills with no bill_rate as "Valued, not billed" (D1, D5).
--   F1  The three report functions + filter become Admin-only SECURITY DEFINER (empty result for everyone else),
--       and the view is no longer selectable by users, so rates cannot be read from it directly.
--   H3  get_party_rate and expire_party_rate_contract become Admin-only; H4 legacy overloads dropped; S1 settle_bill().
--   F2  get_rate_variance_unbilled(): the separate "Valued, not billed" bucket for Admin.
--
-- Totals that must NOT change: every row that has a bill_rate keeps exactly the same rate_diff / variance_amount.

begin;

do $$
begin
  if to_regclass('public.inward_rate_links') is null or not exists (
    select 1 from information_schema.columns where table_schema='public' and table_name='party_rate_contracts' and column_name='grade_id') then
    raise exception 'Run 20261218000000_contract_autolink_stock_adjustments.sql first.';
  end if;
end $$;

-- H1 ----------------------------------------------------------------------------------------------------------
drop policy if exists party_rate_contracts_read   on public.party_rate_contracts;
drop policy if exists party_rate_contracts_insert on public.party_rate_contracts;
drop policy if exists party_rate_contracts_update on public.party_rate_contracts;
create policy party_rate_contracts_insert on public.party_rate_contracts
  for insert to authenticated with check (public.app_role() = 'admin');
create policy party_rate_contracts_update on public.party_rate_contracts
  for update to authenticated using (public.app_role() = 'admin') with check (public.app_role() = 'admin');
-- party_rate_contracts_select (admin only) stays.

-- H3: Admin-only rate lookup and expiry (reconciled with the live listing) ----------------------------------------
-- Live state: get_party_rate has two overloads. (uuid,date) lets every money role read the rates; (uuid,uuid,date) uses
-- old column names and cannot run. Both go; one grade-aware Admin-only function replaces them. The grade is optional,
-- so the two-argument call the app already makes keeps working.
drop function if exists public.get_party_rate(uuid, date);
drop function if exists public.get_party_rate(uuid, uuid, date);
create or replace function public.get_party_rate(p_party_id uuid, p_txn_date date, p_grade_id uuid default null)
returns table (contract_id uuid, actual_rate numeric, over_billing_rate numeric)
language sql stable security definer set search_path = public, extensions as $$
  select c.id, c.actual_rate, c.over_billing_rate
    from public.party_rate_contracts c
   where public.app_role() = 'admin'
     and c.party_id = p_party_id and c.is_active
     and p_txn_date between c.start_date and c.end_date
     and (c.grade_id is null or p_grade_id is null or c.grade_id = p_grade_id)
   order by (c.grade_id is not null and c.grade_id = p_grade_id) desc, c.start_date desc
   limit 1;
$$;
revoke all on function public.get_party_rate(uuid, date, uuid) from public, anon;
grant execute on function public.get_party_rate(uuid, date, uuid) to authenticated, service_role;

create or replace function public.expire_party_rate_contract(p_id uuid)
returns setof public.party_rate_contracts
language plpgsql security definer set search_path = public, extensions as $$
declare
  c public.party_rate_contracts;
  today date := public.ist_today();
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'RATE_FORBIDDEN: Only an admin can expire a slab.' using errcode = '42501';
  end if;
  select * into c from public.party_rate_contracts where id = p_id for update;
  if not found then raise exception 'RATE_NOT_FOUND: Slab not found.' using errcode = 'P0002'; end if;
  if not c.is_active or c.end_date < today or (c.start_date <= today and c.end_date = today) then
    raise exception 'RATE_EXPIRED: This slab has already ended, ends today, or is switched off.' using errcode = 'P0001';
  end if;
  if c.start_date > today then
    perform set_config('app.audit_action', 'DEACTIVATE', true);
    return query update public.party_rate_contracts set is_active = false where id = p_id returning *;
  else
    perform set_config('app.audit_action', 'EXPIRE', true);
    return query update public.party_rate_contracts set end_date = today where id = p_id returning *;
  end if;
end;
$$;
revoke all on function public.expire_party_rate_contract(uuid) from public, anon;
grant execute on function public.expire_party_rate_contract(uuid) to authenticated, service_role;

-- H4: old date-range variance overloads. They join columns that no longer exist (quality_id, effective_from), so
-- they cannot work; the app calls only the jsonb versions. Dropping them removes any chance of an ambiguous call.
drop function if exists public.get_rate_variance_by_party(date, date, uuid);
drop function if exists public.get_rate_variance_report(date, date, uuid, uuid);
drop function if exists public.get_rate_variance_summary(date, date, uuid, uuid);

-- S1: settle a bill without exposing the agreed rate -------------------------------------------------------------
-- Billing roles mark a bill paid through this function. The amount paid is worked out here, where actual_rate is
-- visible, and only a yes/no comes back. Same maths as the app's Admin path: MT x 1,000 x |agreed - bill|.
-- If no agreed rate is linked yet the difference is 0 (nothing to recover or pay), never a guess.
create or replace function public.settle_bill(p_id uuid, p_utr text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: You cannot settle bills.' using errcode = '42501';
  end if;
  update public.bill_settlements b
     set payment_status = 'paid',
         bank_utr = coalesce(nullif(p_utr, ''), b.bank_utr),
         amount_paid = abs(round(b.quantity_mt * 1000 * (coalesce(b.actual_rate, b.bill_rate) - b.bill_rate), 2)),
         settled_at = now()
   where b.id = p_id;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;
  return p_id;
end;
$$;
revoke all on function public.settle_bill(uuid, text) from public, anon;
grant execute on function public.settle_bill(uuid, text) to authenticated;

-- N1 ----------------------------------------------------------------------------------------------------------
-- rate_diff, rtgs_amount and billing_type are generated from actual_rate; they become NULL / their ELSE branch
-- while it is NULL. Nothing is backfilled.
alter table public.bill_settlements alter column actual_rate drop not null;

-- V1 / F1: drop what depends on the view, replace the view, recreate -----------------------------------------
drop function if exists public.get_rate_variance_by_party(jsonb);
drop function if exists public.get_rate_variance_summary(jsonb);
drop function if exists public.get_rate_variance_report(jsonb, int, int, text, text);
drop function if exists public.rate_variance_filtered(jsonb);

create or replace view public.v_rate_variance_rows
with (security_invoker = true) as
with unit as (
  select case when upper(coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg')) like '%/MT'
              then 'MT' else 'kg' end as u
),
base as (
  select
    b.id, b.bill_date as txn_date, b.lorry_no, b.party_id,
    p.code as party_code, p.name as party_name, p.city as party_city,
    b.quality_grade_id as grade_id, g.name as grade_name,
    t.bill_type,
    case when lower(coalesce(b.payment_status, 'pending')) = 'paid' then 'Settled' else 'Pending' end as settlement_status,
    coalesce(b.quantity_kg, round(b.quantity_mt * 1000, 3)) as qty_kg,
    b.quantity_mt as qty_mt,
    unit.u as unit_code,
    b.actual_rate, b.bill_rate,
    c.id as contract_id, c.actual_rate as slab_actual, c.over_billing_rate as slab_bill,
    l.rate_source,
    (t.bill_type = 'NC' and coalesce(b.bill_rate, 0) = 0) as valued_not_billed
  from public.bill_settlements b
  cross join unit
  left join public.parties p        on p.id = b.party_id
  left join public.quality_grades g on g.id = b.quality_grade_id
  left join public.inward_rate_links l on l.bill_settlement_id = b.id
  left join lateral (
    select it.bill_type from public.inventory_transactions it
     where it.transaction_type = 'INWARD' and it.bill_type is not null
       and it.party_id = b.party_id and it.transaction_date = b.bill_date
       and upper(regexp_replace(coalesce(it.lorry_number, ''), '\s', '', 'g'))
         = upper(regexp_replace(coalesce(b.lorry_no, ''), '\s', '', 'g'))
     order by it.created_at desc limit 1
  ) t on true
  -- Stored contract first. Rows with no stored contract (legacy, or an Admin override) use the date match,
  -- grade-specific slab before an all-grades slab, newest start first, so the pick is never random.
  left join lateral (
    select pc.id, pc.actual_rate, pc.over_billing_rate from public.party_rate_contracts pc
     where (l.contract_id is not null and pc.id = l.contract_id)
        or (l.contract_id is null and pc.is_active and pc.party_id = b.party_id
            and (pc.grade_id = b.quality_grade_id or pc.grade_id is null)
            and b.bill_date between pc.start_date and pc.end_date)
     order by (pc.grade_id is not null) desc, pc.start_date desc
     limit 1
  ) c on true
)
select
  id, txn_date, lorry_no, party_id, party_code, party_name, party_city, grade_id, grade_name,
  bill_type, settlement_status, qty_kg, qty_mt,
  case when unit_code = 'MT' then '₹/MT' else '₹/kg' end as rate_unit,
  actual_rate, bill_rate,
  case when valued_not_billed or actual_rate is null then null else round(actual_rate - bill_rate, 2) end as rate_diff,
  case when valued_not_billed or actual_rate is null then null
       else public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) end as variance_amount,
  case
    when valued_not_billed then 'UNBILLED'
    when actual_rate is null then 'UNRATED'
    when public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) < 0 then 'OVER'
    when public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) > 0 then 'UNDER'
    else 'MATCHED'
  end as variance_type,
  case
    when contract_id is null or actual_rate is null then 'NO_CONTRACT'
    when abs(slab_actual - actual_rate) < 0.005
         and (valued_not_billed or abs(slab_bill - bill_rate) < 0.005) then 'MATCH'
    else 'MISMATCH'
  end as contract_status,
  contract_id,
  rate_source,
  valued_not_billed,
  case when valued_not_billed and actual_rate is not null
       then public.rate_variance_amount(actual_rate, 0, qty_mt, qty_kg, unit_code) end as unbilled_value
from base;

-- Nobody reads the view directly: the functions below run as their owner.
revoke all on public.v_rate_variance_rows from public, anon, authenticated;

-- Shared filter (Admin only; empty for everyone else, as the hand-applied guard did) --------------------------
create or replace function public.rate_variance_filtered(p_filters jsonb)
returns setof public.v_rate_variance_rows
language plpgsql stable security definer set search_path = public as $$
declare
  f_from   date := nullif(p_filters ->> 'date_from', '')::date;
  f_to     date := nullif(p_filters ->> 'date_to', '')::date;
  f_party  uuid := nullif(p_filters ->> 'party_id', '')::uuid;
  f_grade  uuid := nullif(p_filters ->> 'grade_id', '')::uuid;
  f_type   text := nullif(p_filters ->> 'bill_type', '');
  f_status text := nullif(p_filters ->> 'settlement_status', '');
  f_ctr    text := nullif(upper(coalesce(p_filters ->> 'contract_status', '')), '');
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query
  select v.* from public.v_rate_variance_rows v
   where (f_from is null or v.txn_date >= f_from) and (f_to is null or v.txn_date <= f_to)
     and (f_party is null or v.party_id = f_party) and (f_grade is null or v.grade_id = f_grade)
     and (f_type is null or v.bill_type = f_type) and (f_status is null or v.settlement_status = f_status)
     and (f_ctr is null or (f_ctr = 'FLAGGED' and v.contract_status <> 'MATCH') or v.contract_status = f_ctr);
end;
$$;

create or replace function public.get_rate_variance_report(
  p_filters jsonb default '{}'::jsonb, p_page int default 1, p_page_size int default 25,
  p_sort text default 'txn_date', p_dir text default 'desc'
) returns setof public.v_rate_variance_rows
language plpgsql stable security definer set search_path = public as $$
declare
  col  text := case when p_sort in ('txn_date', 'party_name', 'variance_amount', 'rate_diff', 'qty_kg', 'lorry_no') then p_sort else 'txn_date' end;
  dir  text := case when lower(p_dir) = 'asc' then 'asc' else 'desc' end;
  size int  := least(greatest(coalesce(p_page_size, 25), 1), 10000);
  skip_rows int := (greatest(coalesce(p_page, 1), 1) - 1) * size;
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query execute format(
    'select * from public.rate_variance_filtered($1) order by %I %s nulls last, id limit %s offset %s', col, dir, size, skip_rows
  ) using p_filters;
end;
$$;

-- Totals: rows with no variance (valued-not-billed, unrated) are NULL and drop out of every sum automatically.
create or replace function public.get_rate_variance_summary(p_filters jsonb default '{}'::jsonb)
returns table (row_count bigint, total_qty_kg numeric, total_qty_mt numeric, net_variance numeric,
               over_billed_total numeric, under_billed_total numeric, no_contract_count bigint, mismatch_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query
  select count(*)::bigint, coalesce(sum(v.qty_kg), 0), coalesce(sum(v.qty_mt), 0),
         coalesce(sum(v.variance_amount), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount < 0), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount > 0), 0),
         count(*) filter (where v.contract_status = 'NO_CONTRACT')::bigint,
         count(*) filter (where v.contract_status = 'MISMATCH')::bigint
    from public.rate_variance_filtered(p_filters) v;
end;
$$;

create or replace function public.get_rate_variance_by_party(p_filters jsonb default '{}'::jsonb)
returns table (party_id uuid, party_code text, party_name text, party_city text, bill_count bigint,
               total_qty_kg numeric, total_qty_mt numeric, over_billed_total numeric, under_billed_total numeric,
               net_variance numeric, flagged_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query
  select v.party_id, max(v.party_code)::text, max(v.party_name)::text, max(v.party_city)::text, count(*)::bigint,
         coalesce(sum(v.qty_kg), 0), coalesce(sum(v.qty_mt), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount < 0), 0),
         coalesce(sum(v.variance_amount) filter (where v.variance_amount > 0), 0),
         coalesce(sum(v.variance_amount), 0),
         count(*) filter (where v.contract_status <> 'MATCH')::bigint
    from public.rate_variance_filtered(p_filters) v
   group by v.party_id
   order by abs(coalesce(sum(v.variance_amount), 0)) desc, max(v.party_name);
end;
$$;

-- F2: the separate bucket ---------------------------------------------------------------------------------------
create or replace function public.get_rate_variance_unbilled(p_filters jsonb default '{}'::jsonb)
returns table (row_count bigint, total_qty_mt numeric, unbilled_value numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then return; end if;
  return query
  select count(*)::bigint, coalesce(sum(v.qty_mt), 0), coalesce(sum(v.unbilled_value), 0)
    from public.rate_variance_filtered(p_filters) v where v.valued_not_billed;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'rate_variance_filtered(jsonb)',
    'get_rate_variance_report(jsonb,int,int,text,text)',
    'get_rate_variance_summary(jsonb)',
    'get_rate_variance_by_party(jsonb)',
    'get_rate_variance_unbilled(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';

-- Proof to run before and after (Admin session, same filters): totals for rows that have a bill_rate must match.
--   select * from public.get_rate_variance_summary('{}'::jsonb);
-- Expect over_billed_total / under_billed_total / net_variance equal before and after, because only
-- NC rows with bill_rate = 0 and rows with a NULL actual_rate leave the sums, and none exist in rows that have both rates.
--
-- ROLLBACK
--   The previous functions' bodies are in your live database: save them before running (query 2 of the listing).
--   begin;
--   drop function if exists public.settle_bill(uuid, text);
--   -- restore get_party_rate(uuid,date) and expire_party_rate_contract from supabase/migrations/20261213000000_party_rate_contracts.sql
--   drop function if exists public.get_rate_variance_unbilled(jsonb);
--   drop function if exists public.get_rate_variance_by_party(jsonb), public.get_rate_variance_summary(jsonb),
--                           public.get_rate_variance_report(jsonb, int, int, text, text), public.rate_variance_filtered(jsonb);
--   -- re-create the view from supabase/migrations/20261215000000_rate_variance_report.sql (section 3), then
--   -- re-create the four functions from the saved bodies, then: grant select on public.v_rate_variance_rows to authenticated;
--   -- (only if no row has a NULL actual_rate) alter table public.bill_settlements alter column actual_rate set not null;
--   -- policies: create policy party_rate_contracts_read ... using (public.is_money_role()); and the old insert/update
--   --           policies with app_role() in ('admin','manager','accountant').
--   commit;
