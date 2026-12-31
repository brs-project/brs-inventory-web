-- Read-only. Run after 20261231070000_inward_rules.sql. Every row must say YES. (After the rollback every row says NO.)
select * from (values
  (1, 'Slip numbers: a used one is refused', exists (select 1 from pg_trigger t where t.tgrelid = 'public.inventory_transactions'::regclass and t.tgname = 'zz_inward_slip_number' and t.tgenabled = 'O')),
  (2, 'Weight: must be above 0 on Inward', exists (select 1 from pg_constraint c where c.conrelid = 'public.inventory_transactions'::regclass and c.conname = 'inventory_transactions_inward_weight_check' and c.convalidated)),
  (3, 'Stock: the below-zero guard is on', exists (select 1 from pg_trigger t where t.tgrelid = 'public.inventory_transactions'::regclass and t.tgname = 'zz_inward_stock_guard' and t.tgenabled = 'O')),
  (4, 'Signed-in users cannot empty the entries table', not has_table_privilege('authenticated', 'public.inventory_transactions', 'truncate')),
  (5, 'Signed-in users cannot empty the stock table', not has_table_privilege('authenticated', 'public.inventory_stocks', 'truncate')),
  (6, 'Used slip numbers: signed-in users can read, not change', case when to_regclass('public.inward_slip_numbers') is null then false else
      (select c.relrowsecurity and has_table_privilege('authenticated', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate') and not has_table_privilege('anon', c.oid, 'select')
         from pg_class c where c.oid = to_regclass('public.inward_slip_numbers')) end)
) v (n, rule, ok) cross join lateral (select case when ok then 'YES' else 'NO' end as answer) a order by n;
