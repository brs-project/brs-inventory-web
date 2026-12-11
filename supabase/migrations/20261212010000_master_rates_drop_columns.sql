-- PART 2 of 2. Removes the old rate columns so the private tables are the only copy.
-- DRAFT. DO NOT RUN until the app reads and writes quality_grade_rates, transport_rates and
-- vehicle_rates (the Master Hub grade and transport screens, the billing entry form and the
-- dispatch grade label). Until then, dropping these columns breaks saving a grade or a transport.
--
-- It refuses to run if part 1 has not copied the values, and it fails (changing nothing) if a
-- database view still uses one of the columns, because the whole thing is one transaction.
--
-- Rollback: add the columns back and copy values from the rates tables:
--   alter table quality_grades add column default_rate_per_kg numeric(12,2) not null default 0;
--   update quality_grades g set default_rate_per_kg = r.default_rate_per_kg
--     from quality_grade_rates r where r.grade_id = g.id;   (same pattern for the other two)

begin;

do $$
begin
  if to_regclass('public.quality_grade_rates') is null
     or to_regclass('public.transport_rates') is null
     or to_regclass('public.vehicle_rates') is null then
    raise exception 'Run 20261212000000_master_rates_private.sql first.';
  end if;

  if (select count(*) from public.quality_grades) <> (select count(*) from public.quality_grade_rates)
     or (select count(*) from public.transports)  <> (select count(*) from public.transport_rates)
     or (select count(*) from public.vehicles)    <> (select count(*) from public.vehicle_rates) then
    raise exception 'Rate tables are missing rows for some grades, transports or vehicles. Not dropping anything.';
  end if;
end $$;

alter table public.quality_grades drop column if exists default_rate_per_kg;
alter table public.transports     drop column if exists default_freight_rate_per_mt;
alter table public.vehicles       drop column if exists default_freight_rate_per_mt;

commit;

notify pgrst, 'reload schema';
