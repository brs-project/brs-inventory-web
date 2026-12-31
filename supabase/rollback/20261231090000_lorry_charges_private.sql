-- Undoes 20261231090000_lorry_charges_private.sql and keeps every charge, including ones saved since.
-- Lorries that had no row in a private table keep a blank one (rate 0, shown as —). It opens the trip charges to Operator and Viewer again. Put the earlier app version back at the same time.
begin;
set local lock_timeout = '5s';
lock table public.transports, public.vehicles, public.transport_rates, public.vehicle_rates in access exclusive mode;
alter table public.transports add column fixed_trip_charge numeric(10,2) default 0.00;
alter table public.vehicles   add column fixed_trip_charge numeric(10,2) default 0.00;
update public.transports t set fixed_trip_charge = (select r.fixed_trip_charge from public.transport_rates r where r.transport_id = t.id);
update public.vehicles   v set fixed_trip_charge = (select r.fixed_trip_charge from public.vehicle_rates r where r.vehicle_id = v.id);
alter table public.transport_rates drop column fixed_trip_charge;
alter table public.vehicle_rates   drop column fixed_trip_charge;
commit;
notify pgrst, 'reload schema';
