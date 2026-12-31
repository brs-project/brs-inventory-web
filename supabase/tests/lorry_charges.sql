-- Offline copies only. Who can read and save a lorry's trip charge, by role. Everything is undone at the end.
begin;
do $$
declare who text; uid uuid; t uuid := gen_random_uuid(); v uuid := gen_random_uuid(); n int; m int; money boolean; writes boolean; ok boolean;
begin
  if current_setting('brs.offline_copy', true) is distinct from 'yes' then raise exception 'STOP: offline copies only.'; end if;
  insert into public.transports (id, vehicle_number) values (t, 'ZZ TEST 1');
  insert into public.vehicles (id, plate_number) values (v, 'ZZ TEST 1');
  insert into public.transport_rates (transport_id, fixed_trip_charge) values (t, 1234.50);
  insert into public.vehicle_rates (vehicle_id, fixed_trip_charge) values (v, 1234.50);
  foreach who in array array['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'] loop
    select auth_user_id into uid from public.user_profiles where email = 'scratch-' || who || '@example.test';
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'email', 'scratch-' || who || '@example.test')::text, true);
    set local role authenticated;
    money := who not in ('operator', 'viewer'); writes := who in ('admin', 'manager', 'accountant');
    select count(*) into n from public.transport_rates where fixed_trip_charge = 1234.50;
    select count(*) into m from public.vehicle_rates where fixed_trip_charge = 1234.50;
    raise notice '% | % reads trip charges: % and %', case when (n = 1) = money and (m = 1) = money then 'PASS' else 'FAIL' end, who, n, m;
    select count(*) into n from public.transports x where x.id = t and to_jsonb(x)::text !~* 'charge|1234';
    raise notice '% | % still sees the lorry, without a charge', case when n = 1 then 'PASS' else 'FAIL' end, who;
    begin
      insert into public.transport_rates (transport_id, fixed_trip_charge) values (t, 1234.50) on conflict (transport_id) do update set fixed_trip_charge = excluded.fixed_trip_charge;
      ok := true;
    exception when insufficient_privilege then ok := false;
    end;
    raise notice '% | % saves a trip charge: %', case when ok = writes then 'PASS' else 'FAIL' end, who, ok;
    reset role;
  end loop;
  select default_freight_rate_per_mt into n from public.transport_rates where transport_id = t;
  raise notice '% | saving the trip charge leaves the per-MT rate alone', case when n = 0 then 'PASS' else 'FAIL' end;
  begin
    update public.transport_rates set fixed_trip_charge = -1 where transport_id = t;
    raise notice 'FAIL | a charge below 0 was accepted';
  exception when check_violation then raise notice 'PASS | a charge below 0 is refused';
  end;
end $$;
rollback;
