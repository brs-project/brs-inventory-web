-- Lorry trip charges move out of the lorry tables, where every signed-in role can read them, into the private rate tables next to
-- the freight rate per MT. Operator and Viewer can no longer read them. Roles that see and save the freight rate per MT are unchanged.
--   transports.fixed_trip_charge -> transport_rates.fixed_trip_charge
--   vehicles.fixed_trip_charge   -> vehicle_rates.fixed_trip_charge
-- Values are copied exactly (empty stays empty) and compared before the open columns are removed. All or nothing.
-- Take a backup first. Run this just before the app version that reads the private column goes live: until then the old app
-- shows no trip charge and cannot save a lorry.
-- Rollback: supabase/rollback/20261231090000_lorry_charges_private.sql. Check afterwards: supabase/tests/lorry_charges_verify.sql.
begin;
set local lock_timeout = '5s';

do $$ begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('transports', 'vehicles') and column_name = 'fixed_trip_charge') <> 2 then
    raise exception 'STOP: the open trip charge columns are not both there, so this may have run already. Nothing was changed.';
  end if;
end $$;

-- Nobody can save a lorry between the copy and the removal
lock table public.transports, public.vehicles, public.transport_rates, public.vehicle_rates in access exclusive mode;

alter table public.transport_rates add column fixed_trip_charge numeric(12,2) check (fixed_trip_charge >= 0);
alter table public.vehicle_rates   add column fixed_trip_charge numeric(12,2) check (fixed_trip_charge >= 0);

insert into public.transport_rates (transport_id, fixed_trip_charge)
  select id, fixed_trip_charge from public.transports where fixed_trip_charge is not null
  on conflict (transport_id) do update set fixed_trip_charge = excluded.fixed_trip_charge;
insert into public.vehicle_rates (vehicle_id, fixed_trip_charge)
  select id, fixed_trip_charge from public.vehicles where fixed_trip_charge is not null
  on conflict (vehicle_id) do update set fixed_trip_charge = excluded.fixed_trip_charge;

do $$ begin
  if exists (select 1 from public.transports t left join public.transport_rates r on r.transport_id = t.id where r.fixed_trip_charge is distinct from t.fixed_trip_charge)
     or exists (select 1 from public.vehicles v left join public.vehicle_rates r on r.vehicle_id = v.id where r.fixed_trip_charge is distinct from v.fixed_trip_charge) then
    raise exception 'STOP: a trip charge was not copied exactly. Nothing was changed.';
  end if;
end $$;

-- Fails, changing nothing, if a view still uses one of them
alter table public.transports drop column fixed_trip_charge;
alter table public.vehicles   drop column fixed_trip_charge;

commit;
notify pgrst, 'reload schema';
