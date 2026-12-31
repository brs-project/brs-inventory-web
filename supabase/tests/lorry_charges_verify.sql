-- Read-only. Run after 20261231090000_lorry_charges_private.sql. Every row should say YES.
select 'No trip charge left in the lorry tables' as check, case when count(*) = 0 then 'YES' else 'NO' end as ok
  from information_schema.columns where table_schema = 'public' and table_name in ('transports', 'vehicles') and column_name ~ 'charge|rate|freight'
union all
select 'Trip charge is in both private tables', case when count(*) = 2 then 'YES' else 'NO' end
  from information_schema.columns where table_schema = 'public' and table_name in ('transport_rates', 'vehicle_rates') and column_name = 'fixed_trip_charge'
union all
select 'Private tables have access rules switched on', case when bool_and(c.relrowsecurity) and count(*) = 2 then 'YES' else 'NO' end
  from pg_class c where c.oid in ('public.transport_rates'::regclass, 'public.vehicle_rates'::regclass)
union all
select 'No rule on them lets Operator, Viewer or visitors in', case when count(*) = 0 then 'YES' else 'NO' end
  from pg_policies where schemaname = 'public' and tablename in ('transport_rates', 'vehicle_rates')
   and (coalesce(qual, '') || coalesce(with_check, '') ~* 'operator|viewer|is not null' or coalesce(qual, with_check) = 'true' or roles && array['anon', 'public']::name[]);
