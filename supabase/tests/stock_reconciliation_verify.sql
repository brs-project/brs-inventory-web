-- Read-only checks for 20261231050000_stock_reconciliation.sql. SELECT only: safe in the SQL Editor. Run each query on its own.
-- 1. Is everything in place? After the migration every row must say YES.
with f as (select p.proname::text as n, p.prosecdef as d, p.provolatile as v, coalesce(p.proconfig::text, '') as cfg, pg_get_functiondef(p.oid) as body,
                  has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('anon', p.oid, 'execute') as anon
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f')
select 1 as no, 'The report function exists, is read-only, and has a fixed search path' as what, case when exists (select 1 from f where n = 'get_stock_reconciliation' and d and v = 's' and cfg like '%search_path=public%') then 'YES' else 'NO' end as ok
union all select 2, 'Signed-in people can call it; visitors cannot', case when exists (select 1 from f where n = 'get_stock_reconciliation' and auth and not anon) then 'YES' else 'NO' end
union all select 3, 'It refuses everybody but Admin, Manager and Auditor', case when exists (select 1 from f where n = 'get_stock_reconciliation' and body like '%not in (''admin'', ''manager'', ''auditor'')%' and body like '%42501%') then 'YES' else 'NO' end
union all select 4, 'Cost is read for Admin only', case when exists (select 1 from f where n = 'get_stock_reconciliation' and body like '%get_stock_summary() c where who = ''admin''%') then 'YES' else 'NO' end
union all select 5, 'The app still cannot call the inner formula', case when exists (select 1 from f where n = 'stock_ledger' and not auth and not anon) then 'YES' else 'NO' end
order by 1;

-- 2. The working by grade, weights only. "difference" should be 0, and "early_entries" should be 0, on every row.
select g.name, l.opening_mt, o.as_of as opening_date, l.inward_mt, l.dispatch_mt as out_mt, l.adjustments_mt, l.closing_mt as computed_mt, s.current_stock_kg / 1000 as system_mt,
       s.current_stock_kg / 1000 - l.closing_mt as difference,
       (select count(*) from public.inventory_transactions t where t.quality_grade_id = g.id and t.status = 'Completed' and t.transaction_date < o.as_of)
     + (select count(*) from public.dispatch_records d where d.quality_grade_id = g.id and d.status = 'dispatched' and d.dispatch_date < o.as_of) as early_entries
  from public.stock_ledger() l join public.quality_grades g on g.id = l.grade_id
  left join public.stock_opening_balances o on o.grade_id = g.id left join public.inventory_stocks s on s.quality_grade_id = g.id
 order by g.name;
