-- Rollback of 20261231040000_transport_payments.sql. Release an app version without these screens first.
-- It stops if any freight or transporter payment has been recorded, so nothing entered can be lost.
begin;
set local lock_timeout = '5s';
do $$
declare t text; n bigint;
begin
  foreach t in array array['trip_freight', 'trip_freight_log', 'transporter_payments'] loop
    if to_regclass('public.' || t) is not null then
      execute format('lock table public.%I in access exclusive mode', t);
      execute format('select count(*) from public.%I', t) into n;
      if n > 0 then raise exception 'STOPPED, nothing changed: % record(s) in % would be lost.', n, t; end if;
    end if;
  end loop;
end $$;
drop function if exists public.get_transport_trip_ledger(uuid, date, date);
drop function if exists public.get_transport_payment_summary(date, date, uuid, text, text, text);
drop function if exists public.reverse_transporter_payment(uuid, text, uuid);
drop function if exists public.record_transporter_payment(uuid, numeric, date, text, text, text, uuid[], uuid);
drop function if exists public.remove_trip_freight(uuid, text);
drop function if exists public.save_trip_freight(uuid, text, text, numeric, numeric, numeric, numeric, text);
drop function if exists public.transport_trip_positions(date);
drop table if exists public.transporter_payment_trips;
drop table if exists public.transporter_payments;
drop table if exists public.trip_freight_log;
drop table if exists public.trip_freight;
commit;
notify pgrst, 'reload schema';
