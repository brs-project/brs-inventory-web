-- Read-only checks for 20261231020000_stock_source_and_bill_type.sql. SELECT only: safe in the SQL Editor, before and after.
-- Run each query on its own. After the migration, query 1 must say YES on every row.

-- 1. Is everything in place?
with f as (select p.proname::text n, p.prosecdef d, coalesce(p.proconfig::text, '') c, pg_get_functiondef(p.oid) body,
                  has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f')
select 1 as no, 'The stock formula exists and the app cannot call it' as what, case when exists (select 1 from f where n = 'stock_ledger' and d and not auth and not anon) and exists (select 1 from f where n = 'stock_store' and d and not auth and not anon) then 'YES' else 'NO' end as ok
union all select 2, 'Signed-in people can call the stock summary; visitors cannot', case when exists (select 1 from f where n = 'get_stock_summary' and d and auth and not anon) then 'YES' else 'NO' end
union all select 3, 'The summary checks the role, and cost is empty unless Admin', case when exists (select 1 from f where n = 'get_stock_summary' and body like '%app_role()%' and body like '%42501%' and body like '%null::numeric, null::numeric%') then 'YES' else 'NO' end
union all select 4, 'The dispatch block uses the formula', case when exists (select 1 from f where n = 'dispatch_records_over_dispatch_guard' and body like '%stock_ledger%') then 'YES' else 'NO' end
union all select 5, 'Opening balances reach the stored figure', case when exists (select 1 from pg_trigger where tgname = 'stock_opening_apply' and tgrelid = 'public.stock_opening_balances'::regclass and tgenabled = 'O') then 'YES' else 'NO' end
union all select 6, 'All eight stock functions have a fixed search path', case when (select count(*) from f where n in ('stock_ledger','stock_store','get_stock_position','get_stock_summary','trg_fn_sync_dispatch_stock','trg_fn_sync_inventory_stock','stock_adjustments_apply','dispatch_records_over_dispatch_guard') and d and c like '%search_path=public%') = 8 then 'YES' else 'NO' end
union all select 7, 'The report has the "not set" reason, and nobody reads the view directly', case when exists (select 1 from pg_attribute where attrelid = 'public.v_rate_variance_rows'::regclass and attname = 'bill_type_reason') and not has_table_privilege('authenticated', 'public.v_rate_variance_rows', 'select') then 'YES' else 'NO' end
union all select 8, 'The "not set" filter works and is Admin only', case when exists (select 1 from f where n = 'rate_variance_filtered' and body like '%NOT_SET%' and body like '%app_role() is distinct from ''admin''%') then 'YES' else 'NO' end
union all select 9, 'Row-level security is on for the stock tables', case when (select bool_and(relrowsecurity) from pg_class where oid in ('public.inventory_stocks'::regclass, 'public.stock_opening_balances'::regclass, 'public.stock_adjustments'::regclass)) then 'YES' else 'NO' end
order by 1;

-- 2. Stock by grade, worked out from the records. Works before and after. "gap" should be 0 on every row.
select g.name, x.closing_mt, s.current_stock_mt as stored_mt, s.current_stock_mt - x.closing_mt as gap
  from public.quality_grades g
  left join public.inventory_stocks s on s.quality_grade_id = g.id
  cross join lateral (select
      coalesce((select sum(o.opening_mt) from public.stock_opening_balances o where o.grade_id = g.id), 0)
    + coalesce((select sum(case when t.transaction_type = 'INWARD' then t.weight_mt when t.transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then -t.weight_mt end)
                  from public.inventory_transactions t where t.quality_grade_id = g.id and t.status = 'Completed'), 0)
    - coalesce((select sum(d.bill_wt_mt) from public.dispatch_records d where d.quality_grade_id = g.id and d.status = 'dispatched'), 0)
    + coalesce((select sum(a.qty_delta_mt) from public.stock_adjustments a where a.grade_id = g.id), 0) as closing_mt) x
 order by g.name;
