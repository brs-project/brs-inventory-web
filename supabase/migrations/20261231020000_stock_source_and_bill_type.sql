-- Director suite, Batch A: one source for stock, and where a bill's type comes from.
-- NOT APPLIED. Run by hand in the SQL Editor, with the address bar showing the BRS production project. Safe to run more than once.
-- Run this BEFORE the matching app version goes live. The app that is live now keeps working.
-- Changes no existing rows. Undo with supabase/rollback/20261231020000_stock_source_and_bill_type.sql.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.app_role()') is null or to_regprocedure('public.get_stock_position()') is null
     or to_regclass('public.bill_tickets') is null or to_regclass('public.stock_adjustments') is null
     or to_regclass('public.v_rate_variance_rows') is null or to_regprocedure('public.rate_variance_filtered(jsonb)') is null
     or to_regprocedure('public.trg_fn_sync_dispatch_stock()') is null then
    raise exception 'STOP: something this file changes is missing. Wrong project, or earlier files have not been run.';
  end if;
end $$;

-- 1. The one stock formula: opening + inward - out + adjustments. Never cut off at 0. Internal: nobody can call it from the app --
create or replace function public.stock_ledger(p_grade uuid default null)
returns table (grade_id uuid, opening_mt numeric, inward_mt numeric, dispatch_mt numeric, adjustments_mt numeric, closing_mt numeric)
language sql stable security definer set search_path = public as $$
  select q.id, o.mt, i.inward, i.out_mt + d.mt, a.mt, o.mt + i.inward - i.out_mt - d.mt + a.mt
    from public.quality_grades q
    cross join lateral (select coalesce(sum(s.opening_mt), 0) as mt from public.stock_opening_balances s where s.grade_id = q.id) o
    cross join lateral (select coalesce(sum(t.weight_mt) filter (where t.transaction_type = 'INWARD'), 0) as inward,
                               coalesce(sum(t.weight_mt) filter (where t.transaction_type in ('OUTWARD', 'GODOWN_TRANSFER')), 0) as out_mt
                          from public.inventory_transactions t where t.quality_grade_id = q.id and t.status = 'Completed') i
    cross join lateral (select coalesce(sum(r.bill_wt_mt), 0) as mt from public.dispatch_records r
                         where r.quality_grade_id = q.id and r.status = 'dispatched') d
    cross join lateral (select coalesce(sum(j.qty_delta_mt), 0) as mt from public.stock_adjustments j where j.grade_id = q.id) a
   where p_grade is null or q.id = p_grade;
$$;
revoke all on function public.stock_ledger(uuid) from public, anon, authenticated;
create index if not exists inventory_transactions_grade_idx on public.inventory_transactions (quality_grade_id);
create index if not exists dispatch_records_grade_idx on public.dispatch_records (quality_grade_id);

-- 2. Admin, Manager and Auditor: the full working. Same columns and same people as before ---------------------------------
create or replace function public.get_stock_position()
returns table (grade_id uuid, grade_name text, opening_mt numeric, inward_mt numeric, dispatch_mt numeric,
               adjustments_mt numeric, closing_mt numeric, stored_mt numeric, gap_mt numeric)
language sql stable security definer set search_path = public as $$
  select q.id, q.name, l.opening_mt, l.inward_mt, l.dispatch_mt, l.adjustments_mt, l.closing_mt,
         s.current_stock_kg / 1000, coalesce(s.current_stock_kg / 1000, 0) - l.closing_mt
    from public.stock_ledger() l
    join public.quality_grades q on q.id = l.grade_id
    left join public.inventory_stocks s on s.quality_grade_id = l.grade_id
   where public.app_role() in ('admin', 'manager', 'auditor')
   order by q.name;
$$;
revoke all on function public.get_stock_position() from public, anon;
grant execute on function public.get_stock_position() to authenticated;

-- 3. Every role: closing weight. Cost and value are worked out for Admin only, and are NULL for everyone else ---------------
--    avg_cost is rupees per kg: the weighted average agreed rate of rated purchases. No purchases, or stock below 0: no value.
create or replace function public.get_stock_summary()
returns table (grade_id uuid, grade_name text, closing_mt numeric, avg_cost numeric, stock_value numeric)
language plpgsql stable security definer set search_path = public as $$
declare who text := public.app_role();
begin
  if who is null or who not in ('admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer') then
    raise exception 'You cannot see stock.' using errcode = '42501';
  end if;
  if who <> 'admin' then
    return query select q.id, q.name::text, l.closing_mt, null::numeric, null::numeric
      from public.stock_ledger() l join public.quality_grades q on q.id = l.grade_id order by q.name;
    return;
  end if;
  return query
  select q.id, q.name::text, l.closing_mt, round(c.rate, 2),
         case when l.closing_mt >= 0 then round(l.closing_mt * 1000 * c.rate, 2) end
    from public.stock_ledger() l
    join public.quality_grades q on q.id = l.grade_id
    left join lateral (
      select sum(b.quantity_mt * b.actual_rate) / nullif(sum(b.quantity_mt), 0) as rate
        from public.bill_settlements b join public.parties p on p.id = b.party_id
       where b.quality_grade_id = l.grade_id and b.actual_rate > 0 and b.dispatch_id is null
         and not exists (select 1 from public.bill_tickets k where k.bill_id = b.id and k.dispatch_id is not null)
         and exists (select 1 from unnest(p.types) t where lower(t) in ('supplier', 'seller'))) c on true
   order by q.name;
end;
$$;
revoke all on function public.get_stock_summary() from public, anon;
grant execute on function public.get_stock_summary() to authenticated;

-- 4. The stored figure is now copied from the formula after every movement, so it cannot drift from it ----------------------
create or replace function public.stock_store(p_grades uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Lock first, in one order. The update below then sees everything that was saved before it.
  perform 1 from public.inventory_stocks s where s.quality_grade_id = any (p_grades) order by s.quality_grade_id for update;
  update public.inventory_stocks s
     set current_stock_kg = l.closing_mt * 1000, updated_at = clock_timestamp()
    from unnest(p_grades) g cross join lateral public.stock_ledger(g) l
   where s.quality_grade_id = l.grade_id and s.current_stock_kg is distinct from l.closing_mt * 1000;
end;
$$;
revoke all on function public.stock_store(uuid[]) from public, anon, authenticated;

create or replace function public.trg_fn_sync_dispatch_stock()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform public.stock_store(array[new.quality_grade_id]);
  elsif tg_op = 'DELETE' then perform public.stock_store(array[old.quality_grade_id]);
  else perform public.stock_store(array[old.quality_grade_id, new.quality_grade_id]); end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.trg_fn_sync_inventory_stock()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform public.stock_store(array[new.quality_grade_id]);
  elsif tg_op = 'DELETE' then perform public.stock_store(array[old.quality_grade_id]);
  else perform public.stock_store(array[old.quality_grade_id, new.quality_grade_id]); end if;
  return coalesce(new, old);
end;
$$;

-- An adjustment may not take stock below 0, but one that adds stock to a grade already below 0 is allowed.
create or replace function public.stock_adjustments_apply()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.inventory_stocks s where s.quality_grade_id = new.grade_id) then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;
  perform public.stock_store(array[new.grade_id]);
  if new.qty_delta_mt < 0 and (select l.closing_mt from public.stock_ledger(new.grade_id) l) < 0 then
    raise exception 'STOCK_NEGATIVE: This adjustment would take stock below zero.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- New: an opening balance reaches the stored figure as soon as it is entered.
create or replace function public.stock_opening_apply()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform public.stock_store(array[new.grade_id]);
  elsif tg_op = 'DELETE' then perform public.stock_store(array[old.grade_id]);
  else perform public.stock_store(array[old.grade_id, new.grade_id]); end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.stock_opening_apply() from public, anon, authenticated;
drop trigger if exists stock_opening_apply on public.stock_opening_balances;
create trigger stock_opening_apply after insert or update or delete on public.stock_opening_balances
  for each row execute function public.stock_opening_apply();

-- 5. The dispatch block checks the formula itself, not the stored figure ------------------------------------------------------
create or replace function public.dispatch_records_over_dispatch_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  avail numeric;
  same  boolean := tg_op = 'UPDATE' and old.status = 'dispatched' and old.quality_grade_id = new.quality_grade_id;
begin
  if new.status is distinct from 'dispatched' then return new; end if;
  -- An edit that sends out the same or less cannot make stock worse.
  if same and new.bill_wt_mt <= old.bill_wt_mt then return new; end if;

  -- The lock is held to the end of this transaction, so a second dispatch of the same grade waits here, then sees this one.
  perform 1 from public.inventory_stocks s where s.quality_grade_id = new.quality_grade_id for update;
  if not found then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;

  select l.closing_mt into avail from public.stock_ledger(new.quality_grade_id) l;
  -- Editing a dispatch: its own old weight is still counted as out, so give it back first.
  if same then avail := avail + old.bill_wt_mt; end if;

  if new.bill_wt_mt > avail then
    raise exception 'OVER_DISPATCH: Only % MT of this grade is in stock.', rtrim(to_char(greatest(avail, 0), 'FM999999990.999'), '.')
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- 6. Bill type: the linked entry first; party + date + lorry only for a bill linked to nothing ---------------------------------
--    New last column bill_type_reason, filled only when the type is not set: NO_ENTRY or BLANK.
create or replace view public.v_rate_variance_rows WITH (security_invoker='true') AS
 WITH unit AS (
         SELECT
                CASE
                    WHEN (upper(COALESCE(( SELECT s.rate_unit
                       FROM public.app_settings s
                     LIMIT 1), '₹/kg'::text)) ~~ '%/MT'::text) THEN 'MT'::text
                    ELSE 'kg'::text
                END AS u
        ), base AS (
         SELECT b.id,
            b.bill_date AS txn_date,
            b.lorry_no,
            b.party_id,
            p.code AS party_code,
            p.name AS party_name,
            p.city AS party_city,
            b.quality_grade_id AS grade_id,
            g.name AS grade_name,
            t.bill_type,
            t.found AS entry_found,
                CASE
                    WHEN (lower((COALESCE(b.payment_status, 'pending'::character varying))::text) = 'paid'::text) THEN 'Settled'::text
                    ELSE 'Pending'::text
                END AS settlement_status,
            COALESCE(b.quantity_kg, round((b.quantity_mt * (1000)::numeric), 3)) AS qty_kg,
            b.quantity_mt AS qty_mt,
            unit.u AS unit_code,
            b.actual_rate,
            NULLIF(b.bill_rate, (0)::numeric)::numeric(10,2) AS bill_rate,   -- 0 is an old way of storing "no invoice rate"
            c.id AS contract_id,
            c.actual_rate AS slab_actual,
            c.over_billing_rate AS slab_bill,
            l.rate_source,
            ((t.bill_type = 'NC'::text) AND (COALESCE(b.bill_rate, (0)::numeric) = (0)::numeric)) AS valued_not_billed
           FROM (((((((public.bill_settlements b
             CROSS JOIN unit)
             LEFT JOIN public.parties p ON ((p.id = b.party_id)))
             LEFT JOIN public.quality_grades g ON ((g.id = b.quality_grade_id)))
             LEFT JOIN public.inward_rate_links l ON ((l.bill_settlement_id = b.id)))
             LEFT JOIN public.bill_tickets k ON ((k.bill_id = b.id)))
             LEFT JOIN LATERAL ( SELECT it.bill_type, true AS found
                   FROM public.inventory_transactions it
                  WHERE (it.id = k.inward_id)      -- 1st: the entry this bill is linked to, and only that one
                UNION ALL
                 SELECT min(it.bill_type) AS bill_type, true AS found      -- 2nd: only for a bill linked to nothing
                   FROM public.inventory_transactions it
                  WHERE ((k.bill_id IS NULL) AND (b.dispatch_id IS NULL) AND ((it.transaction_type)::text = 'INWARD'::text)
                    AND (it.party_id = b.party_id) AND (it.transaction_date = b.bill_date)
                    AND (regexp_replace(COALESCE(b.lorry_no, ''::character varying)::text, '\s'::text, ''::text, 'g'::text) <> ''::text)
                    AND (upper(regexp_replace((COALESCE(it.lorry_number, ''::character varying))::text, '\s'::text, ''::text, 'g'::text)) = upper(regexp_replace((COALESCE(b.lorry_no, ''::character varying))::text, '\s'::text, ''::text, 'g'::text)))
                    AND (NOT (EXISTS ( SELECT 1 FROM public.bill_tickets o WHERE (o.inward_id = it.id)))))
                 HAVING (count(DISTINCT COALESCE(it.bill_type, ''::text)) = 1)      -- entries that disagree are never guessed between
                ) t ON (true))
             LEFT JOIN LATERAL ( SELECT pc.id,
                    pc.actual_rate,
                    pc.over_billing_rate
                   FROM public.party_rate_contracts pc
                  WHERE (((l.contract_id IS NOT NULL) AND (pc.id = l.contract_id)) OR ((l.contract_id IS NULL) AND pc.is_active AND (pc.party_id = b.party_id) AND ((pc.grade_id = b.quality_grade_id) OR (pc.grade_id IS NULL)) AND ((b.bill_date >= pc.start_date) AND (b.bill_date <= pc.end_date))))
                  ORDER BY (pc.grade_id IS NOT NULL) DESC, pc.start_date DESC
                 LIMIT 1) c ON (true))
        )
 SELECT id,
    txn_date,
    lorry_no,
    party_id,
    party_code,
    party_name,
    party_city,
    grade_id,
    grade_name,
    bill_type,
    settlement_status,
    qty_kg,
    qty_mt,
        CASE
            WHEN (unit_code = 'MT'::text) THEN '₹/MT'::text
            ELSE '₹/kg'::text
        END AS rate_unit,
    actual_rate,
    bill_rate,
        CASE
            WHEN (valued_not_billed OR (actual_rate IS NULL)) THEN NULL::numeric
            ELSE round((actual_rate - bill_rate), 2)
        END AS rate_diff,
        CASE
            WHEN (valued_not_billed OR (actual_rate IS NULL)) THEN NULL::numeric
            ELSE public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code)
        END AS variance_amount,
        CASE
            WHEN valued_not_billed THEN 'UNBILLED'::text
            WHEN ((actual_rate IS NULL) OR (bill_rate IS NULL)) THEN 'UNRATED'::text
            WHEN (public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) < (0)::numeric) THEN 'OVER'::text
            WHEN (public.rate_variance_amount(actual_rate, bill_rate, qty_mt, qty_kg, unit_code) > (0)::numeric) THEN 'UNDER'::text
            ELSE 'MATCHED'::text
        END AS variance_type,
        CASE
            WHEN ((contract_id IS NULL) OR (actual_rate IS NULL)) THEN 'NO_CONTRACT'::text
            WHEN ((abs((slab_actual - actual_rate)) < 0.005) AND (valued_not_billed OR (abs((slab_bill - bill_rate)) < 0.005))) THEN 'MATCH'::text
            ELSE 'MISMATCH'::text
        END AS contract_status,
    contract_id,
    rate_source,
    valued_not_billed,
        CASE
            WHEN (valued_not_billed AND (actual_rate IS NOT NULL)) THEN public.rate_variance_amount(actual_rate, (0)::numeric, qty_mt, qty_kg, unit_code)
            ELSE NULL::numeric
        END AS unbilled_value,
        CASE
            WHEN (bill_type IS NOT NULL) THEN NULL::text
            WHEN entry_found THEN 'BLANK'::text
            ELSE 'NO_ENTRY'::text
        END AS bill_type_reason
   FROM base;

-- bill_type filter: NC, C, NOT_SET (both reasons), NO_ENTRY or BLANK. Still Admin only.
CREATE OR REPLACE FUNCTION public.rate_variance_filtered(p_filters jsonb)
 RETURNS SETOF v_rate_variance_rows
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     and (f_type is null or v.bill_type = f_type or (f_type = 'NOT_SET' and v.bill_type is null) or v.bill_type_reason = f_type) and (f_status is null or v.settlement_status = f_status)
     and (f_ctr is null or (f_ctr = 'FLAGGED' and v.contract_status <> 'MATCH') or v.contract_status = f_ctr);
end;
$function$;

commit;
notify pgrst, 'reload schema';
