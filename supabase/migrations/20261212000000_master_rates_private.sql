-- PART 1 of 2. Master default rates get private tables so Operators and Viewers cannot read them.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Same reason as the inward rate: row-level security cannot hide one column, so each rate moves
-- to a table whose policies check the person's app role.
--
--   quality_grades.default_rate_per_kg        -> quality_grade_rates (grade_id)
--   transports.default_freight_rate_per_mt    -> transport_rates     (transport_id)
--   vehicles.default_freight_rate_per_mt      -> vehicle_rates       (vehicle_id)
--
-- THIS PART IS NON-BREAKING. It copies the values and adds the policies, but leaves the old
-- columns in place, so the app keeps working exactly as today. Until part 2 runs, Operators can
-- still read the old columns. Part 2 (20261212010000_master_rates_drop_columns.sql) removes them
-- and must only be run AFTER the app has been changed to read and write the new tables, otherwise
-- the Master Hub grade and transport screens will fail to save.
--
-- Access, same as the inward rate and bill_settlements:
--   read   admin, manager, accountant, auditor   (public.is_money_role())
--   write  admin, manager, accountant
--
-- Needs: 20261211010000 (app_role) and 20261211030000 (is_money_role).
-- Rollback: drop table public.quality_grade_rates, public.transport_rates, public.vehicle_rates;
--           (the original columns are untouched until part 2)

begin;

do $$
begin
  if to_regprocedure('public.is_money_role()') is null then
    raise exception 'public.is_money_role() is missing. Run 20261211030000_bill_settlements_by_role.sql first.';
  end if;
end $$;

-- 1. Tables ---------------------------------------------------------------------------------
create table if not exists public.quality_grade_rates (
  grade_id            uuid primary key references public.quality_grades(id) on delete cascade,
  default_rate_per_kg numeric(12,2) not null default 0 check (default_rate_per_kg >= 0),
  updated_at          timestamptz not null default now()
);

create table if not exists public.transport_rates (
  transport_id                uuid primary key references public.transports(id) on delete cascade,
  default_freight_rate_per_mt numeric(12,2) not null default 0 check (default_freight_rate_per_mt >= 0),
  updated_at                  timestamptz not null default now()
);

create table if not exists public.vehicle_rates (
  vehicle_id                  uuid primary key references public.vehicles(id) on delete cascade,
  default_freight_rate_per_mt numeric(12,2) not null default 0 check (default_freight_rate_per_mt >= 0),
  updated_at                  timestamptz not null default now()
);

-- 2. Copy the current values (skipped if the old column is already gone) --------------------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='quality_grades' and column_name='default_rate_per_kg') then
    insert into public.quality_grade_rates (grade_id, default_rate_per_kg)
    select id, coalesce(default_rate_per_kg, 0) from public.quality_grades
    on conflict (grade_id) do nothing;
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='transports' and column_name='default_freight_rate_per_mt') then
    insert into public.transport_rates (transport_id, default_freight_rate_per_mt)
    select id, coalesce(default_freight_rate_per_mt, 0) from public.transports
    on conflict (transport_id) do nothing;
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='vehicles' and column_name='default_freight_rate_per_mt') then
    insert into public.vehicle_rates (vehicle_id, default_freight_rate_per_mt)
    select id, coalesce(default_freight_rate_per_mt, 0) from public.vehicles
    on conflict (vehicle_id) do nothing;
  end if;
end $$;

-- 3. Row-level security ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['quality_grade_rates', 'transport_rates', 'vehicle_rates']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);

    execute format('create policy %I on public.%I for select to authenticated using (public.is_money_role())',
                   t || '_read', t);
    execute format($f$create policy %I on public.%I for all to authenticated
                      using (public.app_role() in ('admin','manager','accountant'))
                      with check (public.app_role() in ('admin','manager','accountant'))$f$,
                   t || '_write', t);

    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Check (as the SQL editor, expect the row counts to match the source tables):
--   select (select count(*) from quality_grades) grades, (select count(*) from quality_grade_rates) grade_rates,
--          (select count(*) from transports)     trans,  (select count(*) from transport_rates)     trans_rates,
--          (select count(*) from vehicles)       veh,    (select count(*) from vehicle_rates)       veh_rates;
