-- Read-only checks for 20261231060000_director_overview.sql. SELECT only: safe in the SQL Editor. Run each query on its own.
-- 1. Is everything in place? After the migration every row must say YES.
with f as (select p.proname::text as n, p.prosecdef as d, p.provolatile as v, coalesce(p.proconfig::text, '') as cfg, p.prosrc as body,
                  has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('anon', p.oid, 'execute') as anon
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f')
select 1 as no, 'The overview function exists, is read-only, and has a fixed search path' as what, case when exists (select 1 from f where n = 'get_director_financial_overview' and d and v = 's' and cfg like '%search_path=public%') then 'YES' else 'NO' end as ok
union all select 2, 'Its first step refuses everybody but Admin', case when exists (select 1 from f where n = 'get_director_financial_overview' and body ~ '\nbegin\s+perform public\.require_admin\(\);') then 'YES' else 'NO' end
union all select 3, 'Signed-in people can call it; visitors cannot', case when exists (select 1 from f where n = 'get_director_financial_overview' and auth and not anon) then 'YES' else 'NO' end
union all select 4, 'It takes its totals from the three reports', case when exists (select 1 from f where n = 'get_director_financial_overview' and body like '%get_supplier_aging(%' and body like '%get_transport_payment_summary(%' and body like '%get_stock_reconciliation()%') then 'YES' else 'NO' end
union all select 5, 'The app still cannot call the inner sums', case when (select count(*) from f where n in ('supplier_bill_positions', 'transport_trip_positions', 'supplier_bill_scope', 'supplier_difference_moves', 'stock_ledger') and not auth and not anon) = 5 then 'YES' else 'NO' end
order by 1;

-- 2. What the first overview will be built from. Counts only, no names and no money.
select (select count(*) from public.bill_settlements) as bills, (select count(*) from public.bill_settlements where coalesce(actual_rate, 0) = 0) as bills_without_agreed_rate,
       (select count(*) from public.supplier_payments) as supplier_payments, (select count(*) from public.trip_freight) as trips_with_freight,
       (select count(*) from public.transporter_payments) as transporter_payments, (select count(*) from public.quality_grades) as grades;
