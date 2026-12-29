-- Undoes supabase/migrations/20261231020000_stock_source_and_bill_type.sql
-- Puts back the exact earlier functions and view. Changes no rows. Roll the app back first if the new version is live.
-- A grade below 0 keeps its true stored figure until its next movement, when the old rule sets it to 0 or more again.

begin;

set local lock_timeout = '5s';

drop trigger if exists stock_opening_apply on public.stock_opening_balances;
drop function if exists public.stock_opening_apply();

CREATE OR REPLACE FUNCTION public.get_stock_position()
 RETURNS TABLE(grade_id uuid, grade_name text, opening_mt numeric, inward_mt numeric, dispatch_mt numeric, adjustments_mt numeric, closing_mt numeric, stored_mt numeric, gap_mt numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with i as (select quality_grade_id g,
                    sum(case when transaction_type = 'INWARD' then weight_kg else 0 end) / 1000.0 as inward,
                    sum(case when transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then weight_kg else 0 end) / 1000.0 as out_mt
               from public.inventory_transactions where status = 'Completed' group by 1),
       d as (select quality_grade_id g, sum(bill_wt_mt) mt from public.dispatch_records
              where lower(status) = 'dispatched' group by 1),
       a as (select grade_id g, sum(qty_delta_mt) mt from public.stock_adjustments group by 1),
       o as (select grade_id g, opening_mt mt from public.stock_opening_balances),
       f as (select q.id, q.name,
                    coalesce(o.mt, 0) as op, coalesce(i.inward, 0) as inw,
                    coalesce(i.out_mt, 0) + coalesce(d.mt, 0) as outw, coalesce(a.mt, 0) as adj
               from public.quality_grades q
               left join i on i.g = q.id left join d on d.g = q.id left join a on a.g = q.id left join o on o.g = q.id)
  select f.id, f.name, f.op, f.inw, f.outw, f.adj,
         f.op + f.inw - f.outw + f.adj,
         s.current_stock_kg / 1000,
         coalesce(s.current_stock_kg / 1000, 0) - (f.op + f.inw - f.outw + f.adj)
    from f left join public.inventory_stocks s on s.quality_grade_id = f.id
   where public.app_role() in ('admin', 'manager', 'auditor')
   order by f.name;
$function$;

CREATE OR REPLACE FUNCTION public.trg_fn_sync_dispatch_stock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  old_kg numeric(14,3) := 0;   -- what the old row had taken out
  new_kg numeric(14,3) := 0;   -- what the new row takes out
begin
  if tg_op <> 'INSERT' then
    if old.status = 'dispatched' then old_kg := old.bill_wt_mt * 1000.0; end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.status = 'dispatched' then new_kg := new.bill_wt_mt * 1000.0; end if;
  end if;

  if tg_op = 'UPDATE' and new.quality_grade_id is distinct from old.quality_grade_id then
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg + old_kg), updated_at = clock_timestamp()
     where quality_grade_id = old.quality_grade_id and old_kg <> 0;
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg - new_kg), updated_at = clock_timestamp()
     where quality_grade_id = new.quality_grade_id and new_kg <> 0;
  elsif old_kg <> new_kg then
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg + old_kg - new_kg), updated_at = clock_timestamp()
     where quality_grade_id = coalesce(new.quality_grade_id, old.quality_grade_id);
  end if;
  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_fn_sync_inventory_stock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  old_kg numeric(14,3) := 0;   -- what the old row had added (+) or taken out (-)
  new_kg numeric(14,3) := 0;   -- what the new row adds or takes out
begin
  if tg_op <> 'INSERT' then
    if old.status = 'Completed' then
      old_kg := case when old.transaction_type = 'INWARD' then old.weight_kg
                     when old.transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then -old.weight_kg else 0 end;
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.status = 'Completed' then
      new_kg := case when new.transaction_type = 'INWARD' then new.weight_kg
                     when new.transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then -new.weight_kg else 0 end;
    end if;
  end if;

  if tg_op = 'UPDATE' and new.quality_grade_id is distinct from old.quality_grade_id then
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg - old_kg), updated_at = clock_timestamp()
     where quality_grade_id = old.quality_grade_id and old_kg <> 0;
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg + new_kg), updated_at = clock_timestamp()
     where quality_grade_id = new.quality_grade_id and new_kg <> 0;
  elsif old_kg <> new_kg then
    update public.inventory_stocks set current_stock_kg = greatest(0, current_stock_kg - old_kg + new_kg), updated_at = clock_timestamp()
     where quality_grade_id = coalesce(new.quality_grade_id, old.quality_grade_id);
  end if;
  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public.stock_adjustments_apply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare new_kg numeric;
begin
  update public.inventory_stocks
     set current_stock_kg = current_stock_kg + round(new.qty_delta_mt * 1000, 3)
   where quality_grade_id = new.grade_id
   returning current_stock_kg into new_kg;
  if not found then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;
  if new_kg < 0 then
    raise exception 'STOCK_NEGATIVE: This adjustment would take stock below zero.' using errcode = '23514';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dispatch_records_over_dispatch_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  avail_kg numeric;
  want_kg  numeric;
begin
  if new.status is distinct from 'dispatched' then return new; end if;

  -- An edit that changes neither grade nor weight nor status cannot add to what is already counted.
  if tg_op = 'UPDATE' and old.status = 'dispatched'
     and old.quality_grade_id = new.quality_grade_id and old.bill_wt_mt = new.bill_wt_mt then
    return new;
  end if;

  want_kg := round(new.bill_wt_mt * 1000.0, 3);

  -- The lock is held to the end of this transaction, so a second dispatch of the same grade waits here, then sees the new figure.
  select s.current_stock_kg into avail_kg
    from public.inventory_stocks s where s.quality_grade_id = new.quality_grade_id for update;
  if not found then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;

  -- Editing a dispatch of the same grade: its own old quantity is still counted as out, so give it back first.
  if tg_op = 'UPDATE' and old.status = 'dispatched' and old.quality_grade_id = new.quality_grade_id then
    avail_kg := avail_kg + round(old.bill_wt_mt * 1000.0, 3);
  end if;

  if want_kg > avail_kg then
    raise exception 'OVER_DISPATCH: Only % MT of this grade is in stock.', trim(to_char(round(avail_kg / 1000.0, 3), 'FM999999990.999'))
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop function if exists public.get_stock_summary();
drop function if exists public.stock_store(uuid[]);
drop function if exists public.stock_ledger(uuid);
drop index if exists public.inventory_transactions_grade_idx;
drop index if exists public.dispatch_records_grade_idx;

-- A view column cannot be removed in place, so the view and the two functions that return its rows are made again.
drop function public.get_rate_variance_report(jsonb, integer, integer, text, text);
drop function public.rate_variance_filtered(jsonb);
drop view public.v_rate_variance_rows;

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
           FROM ((((((public.bill_settlements b
             CROSS JOIN unit)
             LEFT JOIN public.parties p ON ((p.id = b.party_id)))
             LEFT JOIN public.quality_grades g ON ((g.id = b.quality_grade_id)))
             LEFT JOIN public.inward_rate_links l ON ((l.bill_settlement_id = b.id)))
             LEFT JOIN LATERAL ( SELECT it.bill_type
                   FROM public.inventory_transactions it
                  WHERE (((it.transaction_type)::text = 'INWARD'::text) AND (it.bill_type IS NOT NULL) AND (it.party_id = b.party_id) AND (it.transaction_date = b.bill_date) AND (upper(regexp_replace((COALESCE(it.lorry_number, ''::character varying))::text, '\s'::text, ''::text, 'g'::text)) = upper(regexp_replace((COALESCE(b.lorry_no, ''::character varying))::text, '\s'::text, ''::text, 'g'::text))))
                  ORDER BY it.created_at DESC
                 LIMIT 1) t ON (true))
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
        END AS unbilled_value
   FROM base;
revoke all on public.v_rate_variance_rows from public, anon, authenticated;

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
     and (f_type is null or v.bill_type = f_type) and (f_status is null or v.settlement_status = f_status)
     and (f_ctr is null or (f_ctr = 'FLAGGED' and v.contract_status <> 'MATCH') or v.contract_status = f_ctr);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_rate_variance_report(p_filters jsonb DEFAULT '{}'::jsonb, p_page integer DEFAULT 1, p_page_size integer DEFAULT 25, p_sort text DEFAULT 'txn_date'::text, p_dir text DEFAULT 'desc'::text)
 RETURNS SETOF v_rate_variance_rows
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

revoke all on function public.rate_variance_filtered(jsonb) from public, anon;
revoke all on function public.get_rate_variance_report(jsonb, integer, integer, text, text) from public, anon;
grant execute on function public.rate_variance_filtered(jsonb) to authenticated;
grant execute on function public.get_rate_variance_report(jsonb, integer, integer, text, text) to authenticated;

commit;
notify pgrst, 'reload schema';
