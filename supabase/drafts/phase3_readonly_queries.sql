-- READ-ONLY. Run in the SQL Editor (production is fine: SELECT only). Send me the results of A, B and C.
-- Phase 3 needs these because the stock figure is a stored counter kept by two triggers whose code is not in the repo.

-- A. The two trigger functions that maintain inventory_stocks (their exact code)
select p.proname, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('trg_fn_sync_inventory_stock', 'trg_fn_sync_dispatch_stock', 'trg_fn_auto_init_grade_stock');

-- B. Columns of the stock table and the two movement tables (unit and status columns)
select table_name, column_name, data_type, is_generated, generation_expression
from information_schema.columns
where table_schema = 'public' and table_name in ('inventory_stocks', 'stock_adjustments')
order by table_name, ordinal_position;

-- C. Today's stored stock next to what the movements add up to, per grade (no changes, just a comparison).
--    Assumes weights in MT on inventory_transactions.weight_mt and dispatch_records.bill_wt_mt; if B or A shows
--    other columns I will correct this before it is used for anything.
select g.name as grade,
       s.current_stock_kg as stored_kg,
       coalesce(i.mt, 0) * 1000 as inward_kg_completed,
       coalesce(d.mt, 0) * 1000 as dispatch_kg_dispatched
from public.quality_grades g
left join public.inventory_stocks s on s.quality_grade_id = g.id
left join (select quality_grade_id, sum(weight_mt) mt from public.inventory_transactions
           where transaction_type = 'INWARD' and status = 'Completed' group by 1) i on i.quality_grade_id = g.id
left join (select quality_grade_id, sum(bill_wt_mt) mt from public.dispatch_records
           where lower(status) = 'dispatched' group by 1) d on d.quality_grade_id = g.id
order by g.name;

-- A2. Every function in public that touches inventory_stocks (ordinary functions only, so aggregates cannot error)
select p.proname, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
  and p.prosrc ilike '%inventory_stocks%';
