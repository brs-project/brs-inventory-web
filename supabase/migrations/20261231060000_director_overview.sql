-- Batch C, part 2: the figures for the Director Overview on the Admin dashboard. One new read-only function. ADMIN ONLY.
-- Draft approved by the owner on 2026-12-30; not yet run on any live project. Run by hand in the SQL Editor. Safe to run more than once.
-- Needs 20261231050000. Adds no table, and changes no existing table, function, rule or row.
-- Rollback: supabase/rollback/20261231060000_director_overview.sql
--
-- What counts for the chosen dates (p_from to p_to): purchases, rate difference, payments made, and the C / NC / Not set split.
-- What is shown as it stood at the end of p_to, whatever its age: net payable, aging, top five, freight pending, needs attention, and the checks.
--   So an old unpaid bill never drops out of sight when a new month starts. Contract and bill type are read as they are now.
--   Stock has no history here: the stock check and the stock row are always today's.
-- One source: supplier totals come from get_supplier_aging(), freight from get_transport_payment_summary(), stock from get_stock_reconciliation().
--   The cards therefore equal the reports they open. Yard stock, today's movement and grade values stay with the functions the dashboard already uses.
-- Purchases = supplier bills only. Bills of a dispatch or of a customer are counted in "not_purchases"; the Rate Variance report includes them.
-- Net payable = agreed value - supplier payments - rate difference paid + received back. An advance is shown beside it, never taken off.
-- "Paid" = supplier payments less reversals, each on its own date. Rate difference payments are apart, because the two may not be added up by mistake.
-- A missing rate leaves the value out and is counted (no_invoice_rate, no_agreed_rate). A sum with nothing known is NULL, never 0.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.get_stock_reconciliation()') is null or to_regprocedure('public.supplier_bill_positions(date, uuid)') is null
     or to_regprocedure('public.transport_trip_positions(date)') is null or to_regprocedure('public.require_admin()') is null then
    raise exception 'STOP: 20261231050000 or an earlier file has not been run, or this is the wrong project.';
  end if;
end $$;

create or replace function public.get_director_financial_overview(p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public set jit = off as $$   -- compiling this query takes longer than running it
declare
  last_day  date := coalesce(p_to, public.ist_today());
  first_day date := coalesce(p_from, date_trunc('month', coalesce(p_to, public.ist_today()))::date);
  sup       jsonb;
  frt       jsonb;
  stk       jsonb;
  result    jsonb;
begin
  perform public.require_admin();
  if first_day > last_day then raise exception 'The first date is after the last date.' using errcode = '22023'; end if;
  if last_day > public.ist_today() then raise exception 'The last date cannot be in the future.' using errcode = '22023'; end if;

  sup := public.get_supplier_aging(last_day, p_limit => 5);          -- the five we owe most, and the totals of all
  frt := public.get_transport_payment_summary(null, last_day);
  stk := public.get_stock_reconciliation();

  with pos as materialized (
    select v.*, t.bill_type, t.contract_status, v.bill_date >= first_day as in_period, coalesce(v.agreed_value, v.invoice_value) as worth,
           v.diff_value - v.diff_settled as diff_left, case when v.open_balance > 0 then public.age_bucket(v.age_days) end as bucket
      from public.supplier_bill_positions(last_day) v left join public.v_rate_variance_rows t on t.id = v.bill_id
  ), buy as (
    select count(*) as bills, coalesce(sum(qty_mt), 0) as mt,
           case when count(*) = 0 then 0 else sum(invoice_value) end as invoice_value, count(*) filter (where invoice_value is null) as no_invoice_rate,
           case when count(*) = 0 then 0 else sum(agreed_value) end as agreed_value, count(*) filter (where agreed_value is null) as no_agreed_rate,
           coalesce(sum(agreed_value) filter (where invoice_value is null), 0) as agreed_without_invoice, coalesce(sum(invoice_value) filter (where agreed_value is null), 0) as invoice_without_agreed,
           coalesce(sum(diff_value) filter (where diff_value > 0), 0) as to_pay, coalesce(-sum(diff_value) filter (where diff_value < 0), 0) as to_recover, count(diff_value) as compared
      from pos where in_period
  ), other as (   -- bills that are not purchases
    select count(*) as bills, coalesce(sum(t.variance_amount) filter (where t.variance_amount > 0), 0) as to_pay, coalesce(-sum(t.variance_amount) filter (where t.variance_amount < 0), 0) as to_recover
      from public.supplier_bill_scope() c join public.v_rate_variance_rows t on t.id = c.bill_id where c.scope <> 'SUPPLIER' and t.txn_date between first_day and last_day
  ), pays as (
    select p.paid_on, case p.kind when 'PAYMENT' then p.amount else -p.amount end as amount from public.supplier_payments p where p.paid_on <= last_day
  ), diffs as (
    select coalesce(sum(m.change) filter (where m.kind in ('DIFF_PAID') or (m.kind in ('DIFF_EARLIER', 'DIFF_REVERSAL') and b.rtgs_amount > 0)), 0) as paid,
           coalesce(-sum(m.change) filter (where m.kind in ('DIFF_RECEIVED') or (m.kind in ('DIFF_EARLIER', 'DIFF_REVERSAL') and b.rtgs_amount < 0)), 0) as received
      from public.supplier_difference_moves() m join public.bill_settlements b on b.id = m.bill_id join pos on pos.bill_id = m.bill_id where m.moved_on between first_day and last_day
  ), months as (   -- six months, ending with the month of the last day
    select n, (date_trunc('month', last_day) - make_interval(months => 5 - n))::date as month from generate_series(0, 5) n
  ), ends as (
    select m.n, m.month, least((m.month + interval '1 month' - interval '1 day')::date, last_day) as until from months m
  ), trend as (
    select e.n, e.month, e.until, (select sum(invoice_value) from pos where bill_date between e.month and e.until) as invoice_value,
           (select sum(agreed_value) from pos where bill_date between e.month and e.until) as agreed_value,
           (select count(*) from pos where bill_date between e.month and e.until) as bills,
           (select coalesce(sum(amount), 0) from pays where paid_on between e.month and e.until) as paid,
           case when e.until = last_day then (sup->'totals'->>'open_balance')::numeric
                else (select coalesce(sum(v.open_balance), 0) from public.supplier_bill_positions(e.until) v) end as payable,
           (select count(*) from pos where agreed_value is null and bill_date <= e.until) as no_agreed_rate
      from ends e
  ), attention(n, key, count, amount, mt, no_value) as (   -- amount is NULL when it is not known. no_value: bills in the count with no rate at all
              select 1, 'OVERDUE', count(*), coalesce(sum(open_balance), 0), sum(qty_mt), 0 from pos where bucket = '30+'
    union all select 2, 'DIFF_TO_PAY', count(*), coalesce(sum(diff_left), 0), sum(qty_mt), 0 from pos where diff_value > 0 and diff_left > 0
    union all select 3, 'DIFF_TO_RECOVER', count(*), coalesce(-sum(diff_left), 0), sum(qty_mt), 0 from pos where diff_value < 0 and diff_left < 0
    union all select 4, 'NO_AGREED_RATE', count(*), case when count(*) = 0 then 0 else sum(worth) end, sum(qty_mt), count(*) filter (where worth is null) from pos where agreed_value is null
    union all select 5, 'MISMATCH', count(*), case when count(*) = 0 then 0 else sum(worth) end, sum(qty_mt), count(*) filter (where worth is null) from pos where contract_status = 'MISMATCH'
    union all select 6, 'NO_CONTRACT', count(*), case when count(*) = 0 then 0 else sum(worth) end, sum(qty_mt), count(*) filter (where worth is null) from pos where contract_status = 'NO_CONTRACT'
    union all select 7, 'TYPE_NOT_SET', count(*), case when count(*) = 0 then 0 else sum(worth) end, sum(qty_mt), count(*) filter (where worth is null) from pos where bill_type is null
    union all select 8, 'TRIP_NO_FREIGHT', (frt->'missing'->>'trips')::bigint, case when (frt->'missing'->>'trips')::bigint = 0 then 0 end, (frt->'missing'->>'mt')::numeric, 0
    union all select 9, 'TRIP_NO_TRANSPORTER', (frt->'unassigned'->>'trips')::bigint, (frt->'unassigned'->>'open_balance')::numeric, (frt->'unassigned'->>'mt')::numeric, 0
    union all select 10, 'STOCK', count(*), case when count(*) = 0 then 0 end, sum(abs((r->>'difference_mt')::numeric)), 0
                from jsonb_array_elements(stk->'rows') r where r->>'status' <> 'MATCH' or (r->>'computed_mt')::numeric < 0
  ), books(n, key, left_, right_, ok) as (
    -- The right side is added up again from the saved records, so a fault in the ledgers shows here.
    select 1, 'STOCK', (stk->'totals'->>'computed_mt')::numeric, (stk->'totals'->>'system_mt')::numeric, (stk->'totals'->>'not_matching')::int = 0   -- per grade: +5 and -5 do not cancel
    union all
    select b.n, b.key, b.l, b.r, b.l = b.r from (
      select 2 as n, 'PAYABLE_AGING' as key, (select coalesce(sum(open_balance) filter (where bucket in ('0-15', '16-30', '30+')), 0) from pos) as l, (sup->'totals'->>'open_balance')::numeric as r
      union all
      select 3, 'SUPPLIER_LEDGER', (sup->'totals'->>'open_balance')::numeric - (sup->'totals'->>'advance')::numeric,
             (select coalesce(sum(round(b.actual_rate * b.quantity_mt * 1000, 2)), 0) from public.bill_settlements b join public.supplier_bill_scope() c on c.bill_id = b.id and c.scope = 'SUPPLIER'
               where b.bill_date <= last_day and b.actual_rate <> 0)
           - (select coalesce(sum(m.change), 0) from public.supplier_difference_moves() m join public.bill_settlements b on b.id = m.bill_id join public.supplier_bill_scope() c on c.bill_id = b.id and c.scope = 'SUPPLIER'
               where m.moved_on <= last_day and b.bill_date <= last_day and b.actual_rate <> 0)
           - (select coalesce(sum(amount), 0) from pays)
      union all
      select 4, 'TRANSPORT_LEDGER', (frt->'totals'->>'open_balance')::numeric + (frt->'unassigned'->>'open_balance')::numeric - (frt->'totals'->>'extra_paid')::numeric,
             (select coalesce(sum(case when d.transporter_id is null then greatest(d.net, 0) else d.net end), 0) from (
                select t.transporter_id, case f.basis when 'PER_MT' then round(f.rate * t.weight_mt, 2) else f.rate end + f.hamali + f.weighment - f.advance as net
                  from public.trip_freight f join public.inventory_transactions t on t.id = f.inward_id
                 where f.payer = 'US' and t.status = 'Completed' and t.transaction_type in ('INWARD', 'OUTWARD', 'GODOWN_TRANSFER') and t.transaction_date <= last_day
                union all
                select r.transporter_id, case f.basis when 'PER_MT' then round(f.rate * r.bill_wt_mt, 2) else f.rate end + f.hamali + f.weighment - f.advance
                  from public.trip_freight f join public.dispatch_records r on r.id = f.dispatch_id where f.payer = 'US' and r.status = 'dispatched' and r.dispatch_date <= last_day) d)
           - (select coalesce(sum(case p.kind when 'PAYMENT' then p.amount else -p.amount end), 0) from public.transporter_payments p where p.paid_on <= last_day)
    ) b
  )
  select jsonb_build_object(
    'as_at', now(), 'from', first_day, 'to', last_day,
    'purchases', (select jsonb_build_object('bills', bills, 'mt', mt, 'invoice_value', invoice_value, 'no_invoice_rate', no_invoice_rate, 'agreed_value', agreed_value, 'no_agreed_rate', no_agreed_rate,
                    'agreed_without_invoice', agreed_without_invoice, 'invoice_without_agreed', invoice_without_agreed) from buy),
    'variance', (select jsonb_build_object('to_pay', to_pay, 'to_recover', to_recover, 'bills_compared', compared) from buy),
    'not_purchases', (select to_jsonb(other) from other),
    'paid', jsonb_build_object('suppliers', (select coalesce(sum(amount), 0) from pays where paid_on >= first_day), 'diff_paid', (select paid from diffs), 'diff_received', (select received from diffs)),
    'payable', jsonb_build_object('open_balance', sup->'totals'->'open_balance', 'open_bills', sup->'totals'->'open_bills', 'advance', sup->'totals'->'advance',
                 'bills', sup->'totals'->'bills', 'no_agreed_rate', sup->'totals'->'no_agreed_rate'),
    'freight', jsonb_build_object('trips', frt->'totals'->'trips', 'pending', frt->'totals'->'open_balance', 'extra_paid', frt->'totals'->'extra_paid',
                 'no_transporter_trips', frt->'unassigned'->'trips', 'no_transporter_amount', frt->'unassigned'->'open_balance', 'no_freight_trips', frt->'missing'->'trips', 'no_freight_mt', frt->'missing'->'mt'),
    'aging', (select jsonb_agg(jsonb_build_object('bucket', k.bucket, 'amount', coalesce(p.amount, 0), 'bills', coalesce(p.bills, 0)) order by k.n)
                from (values (1, '0-15'), (2, '16-30'), (3, '30+')) k(n, bucket) left join (select bucket, sum(open_balance) as amount, count(*) as bills from pos group by 1) p on p.bucket = k.bucket),
    'top_suppliers', (select coalesce(jsonb_agg(jsonb_build_object('id', r->'party_id', 'name', r->'party_name', 'amount', r->'open_balance', 'oldest_days', r->'oldest_days') order by n), '[]'::jsonb)
                        from jsonb_array_elements(sup->'rows') with ordinality q(r, n) where (r->>'open_balance')::numeric > 0),
    'top_transporters', (select coalesce(jsonb_agg(jsonb_build_object('id', r->'transporter_id', 'name', r->'transporter', 'amount', r->'open_balance', 'oldest_days', r->'oldest_days') order by n), '[]'::jsonb)
                           from jsonb_array_elements(frt->'rows') with ordinality q(r, n) where n <= 5 and (r->>'open_balance')::numeric > 0),
    'types', (select jsonb_agg(jsonb_build_object('type', k.type, 'bills', coalesce(p.bills, 0), 'mt', coalesce(p.mt, 0), 'invoice_value', case when p.bills is null then 0 else p.invoice_value end,
                       'agreed_value', case when p.bills is null then 0 else p.agreed_value end, 'no_invoice_rate', coalesce(p.no_invoice_rate, 0), 'no_agreed_rate', coalesce(p.no_agreed_rate, 0)) order by k.n)
                from (values (1, 'C'), (2, 'NC'), (3, 'NOT_SET')) k(n, type)
                left join (select coalesce(bill_type, 'NOT_SET') as type, count(*) as bills, sum(qty_mt) as mt, sum(invoice_value) as invoice_value, sum(agreed_value) as agreed_value,
                                  count(*) filter (where invoice_value is null) as no_invoice_rate, count(*) filter (where agreed_value is null) as no_agreed_rate from pos where in_period group by 1) p on p.type = k.type),
    'trend', (select jsonb_agg(jsonb_build_object('month', month, 'until', until, 'bills', bills, 'invoice_value', case when bills = 0 then 0 else invoice_value end,
                       'agreed_value', case when bills = 0 then 0 else agreed_value end, 'paid', paid, 'payable', payable, 'no_agreed_rate', no_agreed_rate) order by n) from trend),
    'attention', (select jsonb_agg(jsonb_build_object('key', key, 'count', count, 'amount', amount, 'mt', round(coalesce(mt, 0), 3), 'no_value', no_value) order by n) from attention),
    'checks', (select jsonb_agg(jsonb_build_object('key', key, 'ok', ok, 'left', left_, 'right', right_) order by n) from books)
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_director_financial_overview(date, date) from public, anon;
grant execute on function public.get_director_financial_overview(date, date) to authenticated;   -- it refuses anybody who is not an Admin

commit;
notify pgrst, 'reload schema';
