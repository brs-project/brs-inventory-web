-- Checks 20261229000000_invoice_rate_and_stock_fixes.sql.
-- Run on an OFFLINE COPY only. Everything is done inside one sub-transaction and undone; it returns one results table.
-- Before the migration most rows say FAIL. After it every row must say PASS.

drop table if exists pg_temp._r0;
create temp table _r0 (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out  text[] := '{}';
  -- test people, a supplier and two grades, all removed again at the end
  u_admin uuid := gen_random_uuid(); u_mgr uuid := gen_random_uuid(); u_op uuid := gen_random_uuid();
  p uuid; ga uuid; gb uuid; b uuid; t uuid; d uuid;
  got text; q numeric; q2 numeric; r record; st text; who uuid;
begin
  begin
    insert into auth.users (id) values (u_admin), (u_mgr), (u_op);
    insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values
      (u_admin, 'T admin', 't-admin@example.invalid', 'admin', true),
      (u_mgr,   'T manager', 't-manager@example.invalid', 'manager', true),
      (u_op,    'T operator', 't-operator@example.invalid', 'operator', true);
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZT0', 'ZZ Test Supplier', '{SUPPLIER}', 'x', '0', 'x') returning id into p;
    insert into public.quality_grades (name) values ('ZZ Test Grade A') returning id into ga;
    insert into public.quality_grades (name) values ('ZZ Test Grade B') returning id into gb;

    -- A. The invoice rate ------------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', u_mgr, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    for r in select * from (values ('0'), (null), ('42')) v(x) loop
      begin
        insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate)
          values (p, ga, 4, 'ZZT', r.x::numeric) returning id into b;
        select coalesce(bill_rate::text, 'empty') into got from public.bill_settlements where id = b;
      exception when others then got := 'refused: ' || sqlerrm; end;
      out := out || array['A manager saves invoice rate ' || coalesce(r.x, 'empty'), case when r.x = '42' then '42.00' else 'empty' end, got];
    end loop;
    -- With no agreed rate only Admin may change the invoice rate. With one, a manager may, as before.
    begin update public.bill_settlements set bill_rate = 0 where id = b; got := 'changed'; exception when others then got := sqlerrm; end;
    out := out || array['A manager cannot change it while no rate is agreed', 'Only an Admin can change the invoice rate on this bill. Ask an Admin to check it.', got];
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    update public.bill_settlements set actual_rate = 45 where id = b;
    perform set_config('request.jwt.claims', json_build_object('sub', u_mgr, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update public.bill_settlements set bill_rate = 0 where id = b;
    select coalesce(bill_rate::text, 'empty') into got from public.bill_settlements where id = b;
    out := out || array['A changing 42 to 0 means "no rate"', 'empty', got];

    foreach got in array array['0', '-1'] loop
      begin perform public.save_bill_rate(b, got::numeric); st := 'accepted';
      exception when others then st := 'refused'; end;
      out := out || array['A save_bill_rate(' || got || ')', 'refused', st];
    end loop;
    begin perform public.save_bill_rate(b, 41.5); select bill_rate::text into got from public.bill_settlements where id = b;
    exception when others then got := sqlerrm; end;
    out := out || array['A save_bill_rate(41.5)', '41.50', got];

    perform set_config('request.jwt.claims', json_build_object('sub', u_op, 'role', 'authenticated')::text, true);
    begin
      insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate) values (p, ga, 4, 'ZZOP', 0);
      execute 'reset role';
      select coalesce(bill_rate::text, 'empty') into got from public.bill_settlements where lorry_no = 'ZZOP';
    exception when others then got := 'refused: ' || sqlerrm; end;
    out := out || array['A operator (old app sends 0)', 'empty', got];
    execute 'set local role authenticated';
    begin
      insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate) values (p, ga, 4, 'ZZOP2', 42);
      got := 'accepted';
    exception when others then got := 'refused'; end;
    out := out || array['A operator sends a real rate', 'refused', got];
    execute 'reset role';

    -- An old zero stays as it is when something else on the bill is edited.
    perform set_config('request.jwt.claims', '', true);
    set local session_replication_role = replica;
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate, payment_status)
      values (p, ga, 4, 'ZZOLD', 0, 45, 'paid') returning id into b;
    set local session_replication_role = origin;
    perform set_config('request.jwt.claims', json_build_object('sub', u_mgr, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      update public.bill_settlements set notes = 'x', bill_rate = 0 where id = b;
      select bill_rate::text || ' ' || payment_status into got from public.bill_settlements where id = b;
    exception when others then got := sqlerrm; end;
    out := out || array['A old paid bill with 0: a note can still be edited, 0 untouched', '0.00 paid', got];
    execute 'reset role';

    -- B. No payment without both rates, by any route ---------------------------------------------------------
    foreach who in array array[u_admin, u_mgr] loop
      for r in select * from (values (null::numeric, 45::numeric, 'no invoice rate', 'refused'),
                                     (42, null, 'no agreed rate', 'refused'), (42, 40, 'both rates', 'ok')) v(inv, agr, label, want) loop
        -- 'paid' and 'partial' are saved straight on the bill. Since 20261231010000 that is refused for every bill.
        foreach st in array array['settle_bill', 'paid', 'partial', 'part payment'] loop
          perform set_config('request.jwt.claims', '', true);
          begin
            insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate)
              values (p, ga, 4, 'ZZPAY', r.inv, r.agr) returning id into b;
            perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
            execute 'set local role authenticated';
            if st = 'settle_bill' then perform public.settle_bill(b, 'UTR1');
            elsif st = 'part payment' then perform public.record_bill_payment(b, 1, null, 'Cash', null, gen_random_uuid());
            else update public.bill_settlements set payment_status = st, amount_paid = 1 where id = b; end if;
            got := 'ok';
          exception when others then got := 'refused'; if sqlstate = '23502' then got := 'cannot store an empty rate'; end if; end;
          execute 'reset role';
          out := out || array['B ' || case who when u_admin then 'admin' else 'manager' end || ', ' || r.label || ', ' || st, case when st in ('paid', 'partial') then 'refused' else r.want end, got];
          if r.want = 'ok' and st = 'settle_bill' then
            select amount_paid::text into got from public.bill_settlements where id = b;
            out := out || array['B   amount paid for 42 against 40 on 4 MT', '8000.00', got];
          end if;
        end loop;
      end loop;
    end loop;
    perform set_config('request.jwt.claims', '', true);   -- so the agreed rate below is really stored
    begin
      insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, actual_rate, bill_rate, payment_status)
        values (p, ga, 4, 'ZZINS', 45, 0, 'paid'); got := 'ok';
    exception when others then got := 'refused'; end;
    out := out || array['B new bill entered as paid with invoice rate 0', 'refused', got];
    -- b is the last one above: both rates, part paid
    begin update public.bill_settlements set bill_rate = 0 where id = b; got := 'ok';
    exception when others then got := 'refused'; end;
    out := out || array['B removing the invoice rate from a part paid bill', 'refused', got];

    -- C. Stock follows the grade -----------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', u_op, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number)
      values (current_date, p, ga, 10, 'INWARD', 'Completed', 'ZZT') returning id into t;
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number)
      values (current_date, p, gb, 20, 'INWARD', 'Completed', 'ZZT');
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C start A / B', '10.000 / 20.000', round(q,3) || ' / ' || round(q2,3)];

    update public.inventory_transactions set quality_grade_id = gb, weight_mt = 8 where id = t;
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C inward 10 A becomes 8 B', '0.000 / 28.000', round(q,3) || ' / ' || round(q2,3)];

    update public.inventory_transactions set quality_grade_id = ga where id = t;
    update public.inventory_transactions set weight_mt = 9 where id = t;
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C back to A, then weight 8 to 9', '9.000 / 20.000', round(q,3) || ' / ' || round(q2,3)];

    insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
      values (current_date, p, ga, 5, 'ZZT', 'ZZT-DB-1', '', 'dispatched') returning id into d;
    update public.dispatch_records set quality_grade_id = gb where id = d;
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C dispatch of 5 moved from A to B', '9.000 / 15.000', round(q,3) || ' / ' || round(q2,3)];

    update public.dispatch_records set status = 'cancelled' where id = d;
    update public.inventory_transactions set status = 'Cancelled' where id = t;
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C both cancelled', '0.000 / 20.000', round(q,3) || ' / ' || round(q2,3)];
    execute 'reset role';
    update public.inventory_transactions set status = 'Completed' where id = t;
    update public.dispatch_records set status = 'dispatched' where id = d;
    delete from public.inventory_transactions where id = t;
    delete from public.dispatch_records where id = d;
    select max(current_stock_mt) filter (where quality_grade_id = ga), max(current_stock_mt) filter (where quality_grade_id = gb) into q, q2 from public.inventory_stocks;
    out := out || array['C both completed again, then deleted', '0.000 / 20.000', round(q,3) || ' / ' || round(q2,3)];
    execute 'set local role authenticated';
    begin
      insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
        values (current_date, p, ga, 1, 'ZZT', 'ZZT-DB-2', '', 'dispatched'); got := 'ok';
    exception when others then got := 'refused'; end;
    out := out || array['C dispatch above stock is still refused', 'refused', got];
    execute 'reset role';

    -- D. The rate variance report ----------------------------------------------------------------------------
    perform set_config('request.jwt.claims', '', true);
    for r in select * from (values ('ZZV1', 42::numeric, 40::numeric, 'OVER -8000.00'), ('ZZV2', 40, 42, 'UNDER 8000.00'),
                                   ('ZZV3', 42, 42, 'MATCHED 0.00'), ('ZZV4', 42, null, 'UNRATED empty'), ('ZZV5', 0, 45, 'UNRATED empty')) v(l, inv, agr, want) loop
      begin
        insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate) values (p, ga, 4, r.l, r.inv, r.agr);
        select variance_type || ' ' || coalesce(variance_amount::text, 'empty') into got from public.v_rate_variance_rows where lorry_no = r.l;
      exception when others then got := sqlerrm; end;
      out := out || array['D invoice ' || r.inv || ', agreed ' || coalesce(r.agr::text, 'empty'), r.want, got];
    end loop;

    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _r0 (test, expected, actual, verdict)
      values (out[i*3-2], out[i*3-1], out[i*3], case when out[i*3-1] = out[i*3] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select verdict, test, expected, actual from _r0 order by n;
