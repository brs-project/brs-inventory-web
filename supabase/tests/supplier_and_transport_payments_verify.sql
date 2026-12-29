-- Read-only checks for 20261231030000 and 20261231040000. SELECT only: safe in the SQL Editor. Run each query on its own.
-- 1. Is everything in place? After both migrations every row must say YES.
with t(n) as (values ('supplier_payments'), ('supplier_payment_bills'), ('trip_freight'), ('trip_freight_log'), ('transporter_payments'), ('transporter_payment_trips')),
c as (select t.n, k.oid, k.relrowsecurity as rls from t left join pg_class k on k.oid = to_regclass('public.' || t.n)),
f as (select p.proname::text as n, p.prosecdef as d, coalesce(p.proconfig::text, '') as cfg, pg_get_functiondef(p.oid) as body, has_function_privilege('authenticated', p.oid, 'execute') as auth,
             has_function_privilege('anon', p.oid, 'execute') as anon from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'),
open_f(n) as (values ('record_supplier_payment'), ('reverse_supplier_payment'), ('get_supplier_aging'), ('get_supplier_ledger'), ('save_trip_freight'), ('remove_trip_freight'),
              ('record_transporter_payment'), ('reverse_transporter_payment'), ('get_transport_payment_summary'), ('get_transport_trip_ledger')),
shut_f(n) as (values ('require_admin'), ('supplier_difference_moves'), ('supplier_bill_scope'), ('supplier_bill_positions'), ('party_buys_only'), ('age_bucket'), ('transport_trip_positions'), ('money_records_append_only'))
select 1 as no, 'All six tables exist with row-level security on' as what, case when (select bool_and(coalesce(rls, false)) from c) then 'YES' else 'NO' end as ok
union all select 2, 'Signed-in people cannot write to them, and visitors cannot read them', case when (select bool_and(oid is not null and not has_table_privilege('authenticated', oid, 'insert, update, delete, truncate') and not has_table_privilege('anon', oid, 'select')) from c) then 'YES' else 'NO' end
union all select 3, 'Each table has one rule: Admin may read', case when (select count(*) from pg_policies p join t on t.n = p.tablename where p.schemaname = 'public') = 6 and (select count(*) from pg_policies p join t on t.n = p.tablename where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual like '%app_role()%''admin''%') = 6 then 'YES' else 'NO' end
union all select 4, 'Payment and freight history cannot be edited or deleted', case when (select count(*) from pg_trigger g join c on c.oid = g.tgrelid where g.tgname = c.n || '_append_only' and g.tgenabled = 'O') = 5 then 'YES' else 'NO' end
union all select 5, 'The ten app functions refuse anybody but Admin, and are closed to visitors', case when (select count(*) from f join open_f using (n) where f.d and f.auth and not f.anon and f.body like '%require_admin()%' and f.cfg like '%search_path=public%') = 10 then 'YES' else 'NO' end
union all select 6, 'The eight inner functions cannot be called from the app', case when (select count(*) from f join shut_f using (n) where not f.auth and not f.anon and f.cfg like '%search_path=public%') = 8 then 'YES' else 'NO' end
order by 1;

-- 2. Do the figures agree? Works out every supplier's balance a second way. "gap" must be 0. Holds agreed values: do not share the result.
with w as (select b.party_id, sum(round(b.actual_rate * b.quantity_mt * 1000, 2)) filter (where b.actual_rate > 0) as agreed, sum(b.amount_paid * sign(b.rtgs_amount)) as difference
             from public.bill_settlements b join public.supplier_bill_scope() s on s.bill_id = b.id and s.scope = 'SUPPLIER' group by 1),
p as (select party_id, sum(case kind when 'PAYMENT' then amount else -amount end) as paid from public.supplier_payments group by 1),
v as (select party_id, sum(open_balance) as open_balance, sum(coalesce(paid_chosen, 0) + coalesce(paid_oldest_first, 0)) as used, sum(coalesce(over_settled, 0)) as over_settled from public.supplier_bill_positions(date '9999-12-31') group by 1)
select t.name, coalesce(v.open_balance, 0) as open_balance, coalesce(p.paid, 0) - coalesce(v.used, 0) + coalesce(v.over_settled, 0) as advance,
       (coalesce(w.agreed, 0) - coalesce(w.difference, 0) - coalesce(p.paid, 0)) - (coalesce(v.open_balance, 0) - coalesce(p.paid, 0) + coalesce(v.used, 0) - coalesce(v.over_settled, 0)) as gap
  from w full join p using (party_id) left join v using (party_id) join public.parties t on t.id = party_id order by 1;
