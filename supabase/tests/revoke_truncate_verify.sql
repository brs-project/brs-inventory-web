-- Read-only. Run after 20261231080000_revoke_truncate.sql. Every row must say YES. (After the rollback rows 1 and 3 say NO.)
with t as (select c.oid from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p'))
select n, rule, case when ok then 'YES' else 'NO' end as answer from (values
  (1, 'Signed-in users cannot empty any table', not exists (select 1 from t where has_table_privilege('authenticated', t.oid, 'truncate'))),
  (2, 'Visitors who are not signed in cannot either', not exists (select 1 from t where has_table_privilege('anon', t.oid, 'truncate'))),
  (3, 'New tables will not allow it', not exists (
      select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
       where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace and d.defaclobjtype = 'r'
         and a.privilege_type = 'TRUNCATE' and a.grantee in (0, 'authenticated'::regrole, 'anon'::regrole))),
  (4, 'Signed-in users can still save entries, dispatches and bills', has_table_privilege('authenticated', 'public.inventory_transactions', 'insert')
      and has_table_privilege('authenticated', 'public.dispatch_records', 'insert') and has_table_privilege('authenticated', 'public.bill_settlements', 'insert'))
) v (n, rule, ok) order by n;
