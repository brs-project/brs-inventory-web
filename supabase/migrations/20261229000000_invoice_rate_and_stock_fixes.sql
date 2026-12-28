-- Release 0: a missing invoice rate stays empty, no payment without both rates, and stock follows a changed grade.
-- NOT APPLIED. Run by hand in the SQL Editor, with the address bar showing the BRS production project. Safe to run more than once.
-- Changes no existing rows: old bills stored with invoice rate 0 stay 0 until a person corrects them.
-- Needs 20261228000000 and 20261228010000 first. Run this BEFORE the matching app version goes live.
-- The app that is live now keeps working: it sends 0 for "no rate", and step 2 stores that as empty.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.app_role()') is null
     or to_regprocedure('public.settle_bill(uuid,text)') is null
     or to_regprocedure('public.save_bill_rate(uuid,numeric)') is null
     or to_regprocedure('public.trg_fn_sync_dispatch_stock()') is null
     or to_regprocedure('public.trg_fn_sync_inventory_stock()') is null
     or to_regclass('public.v_rate_variance_rows') is null
     or not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.bill_settlements') and tgname = 'bill_settlements_settle_guard') then
    raise exception 'STOP: something this file changes is missing. Wrong project, or earlier files have not been run.';
  end if;
end $$;

-- 1. The invoice rate may be empty ---------------------------------------------------------------------------------
alter table public.bill_settlements alter column bill_rate drop not null;

-- 2. An invoice rate of 0 is never real: store it as empty. A 0 that is already saved is left alone ------------------
create or replace function public.bill_settlements_empty_invoice_rate()
returns trigger
language plpgsql set search_path = public as $$
begin
  if new.bill_rate = 0 and (tg_op = 'INSERT' or old.bill_rate is distinct from 0) then
    new.bill_rate := null;
  end if;
  return new;
end;
$$;
revoke all on function public.bill_settlements_empty_invoice_rate() from public, anon, authenticated;

drop trigger if exists bill_settlements_empty_invoice_rate on public.bill_settlements;
create trigger bill_settlements_empty_invoice_rate
  before insert or update on public.bill_settlements
  for each row execute function public.bill_settlements_empty_invoice_rate();

-- 3. No payment without both rates ---------------------------------------------------------------------------------
-- The invoice rate is visible to everyone who settles bills, so its message can name it. The other one still says nothing.
create or replace function public.settle_bill(p_id uuid, p_utr text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  cur record;
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: You cannot settle bills.' using errcode = '42501';
  end if;

  select b.actual_rate, b.bill_rate into cur from public.bill_settlements b where b.id = p_id for update;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;
  if coalesce(cur.bill_rate, 0) <= 0 then
    raise exception 'Enter the invoice rate before marking this bill paid or part paid.' using errcode = '23514';
  end if;
  if cur.actual_rate is null then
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

create or replace function public.bill_settlements_settle_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cur record;
begin
  -- Read the row again: the contract link may have filled the agreed rate after NEW was made.
  select b.actual_rate, b.bill_rate, lower(btrim(b.payment_status)) as status into cur
    from public.bill_settlements b where b.id = new.id;

  if not found or cur.status is null or cur.status not in ('paid', 'partial') then return null; end if;
  if cur.actual_rate is not null and cur.bill_rate > 0 then return null; end if;

  -- It was already in this state, with a rate already missing, before the edit: leave old records editable.
  if tg_op = 'UPDATE' and lower(btrim(old.payment_status)) = cur.status
     and (cur.actual_rate is not null or old.actual_rate is null)
     and (cur.bill_rate > 0 or coalesce(old.bill_rate, 0) <= 0) then
    return null;
  end if;

  if coalesce(cur.bill_rate, 0) <= 0 then
    raise exception 'Enter the invoice rate before marking this bill paid or part paid.' using errcode = '23514';
  end if;
  raise exception 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.' using errcode = '23514';
end;
$$;
revoke all on function public.bill_settlements_settle_guard() from public, anon, authenticated;

create or replace function public.save_bill_rate(p_bill_id uuid, p_bill_rate numeric)
returns table (id uuid, bill_rate numeric, quantity_mt numeric, invoice_amount numeric)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare per_mt boolean := upper(coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg')) like '%/MT';
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: Your role cannot change the invoice rate.' using errcode = '42501';
  end if;
  if p_bill_rate is null or round(p_bill_rate, 2) <= 0 then
    raise exception 'INVALID: Enter an invoice rate above zero.' using errcode = '22023';
  end if;
  return query
    update public.bill_settlements b set bill_rate = round(p_bill_rate, 2) where b.id = p_bill_id
    returning b.id, b.bill_rate, b.quantity_mt,
      round(b.bill_rate * case when per_mt then b.quantity_mt else b.quantity_mt * 1000 end, 2);
end;
$$;
revoke all on function public.save_bill_rate(uuid, numeric) from public, anon;
grant execute on function public.save_bill_rate(uuid, numeric) to authenticated;

-- 4. Stock: when the grade changes, take the old weight off the old grade and put the new weight on the new one -------
-- Everything else is as before, including never storing less than 0. The ledger release replaces that.
create or replace function public.trg_fn_sync_dispatch_stock()
returns trigger
language plpgsql as $$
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
$$;

create or replace function public.trg_fn_sync_inventory_stock()
returns trigger
language plpgsql as $$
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
$$;

-- 5. Rate variance report: a bill with no invoice rate is UNRATED, not MATCHED or under-billed by its full value ---------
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

commit;
notify pgrst, 'reload schema';
