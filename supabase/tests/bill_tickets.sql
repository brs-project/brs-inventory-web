-- Checks 20261230000000_bill_tickets.sql: a bill is made from a weighbridge ticket and stays linked to it.
-- Run on an OFFLINE COPY only. Everything is done inside one sub-transaction and undone; it returns one results table.
-- After the migration every row must say PASS. Two people billing one ticket at once needs two sessions, so it is not here.

drop table if exists pg_temp._bt;
create temp table _bt (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}';
  u jsonb := '{}'; r text; id uuid; p uuid; p2 uuid; g uuid; g2 uuid; t uuid; t2 uuid; b uuid; b2 uuid; got text; want text; x record;
  roles text[] := array['admin', 'manager', 'accountant', 'auditor', 'viewer', 'operator', 'none'];
begin
  begin
    foreach r in array roles loop
      id := gen_random_uuid(); u := u || jsonb_build_object(r, id);
      insert into auth.users (id) values (id);
      if r <> 'none' then
        insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (id, 'T ' || r, 't-' || r || '@example.invalid', r, true);
      end if;
    end loop;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZT1', 'ZZ Test 1', '{SUPPLIER}', 'x', '0', 'x') returning parties.id into p;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZT2', 'ZZ Test 2', '{SUPPLIER}', 'x', '0', 'x') returning parties.id into p2;
    insert into public.quality_grades (name) values ('ZZ Test Grade A') returning quality_grades.id into g;
    insert into public.quality_grades (name) values ('ZZ Test Grade B') returning quality_grades.id into g2;
    insert into public.party_rate_contracts (party_id, grade_id, actual_rate, over_billing_rate, start_date, end_date, is_active) values (p, g, 45, 42, current_date - 5, current_date + 5, true);

    -- A. Who may make a bill from a ticket ---------------------------------------------------------------------
    foreach r in array roles loop
      for x in select * from (values (null::numeric), (42)) v(rate) loop
        insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p, g, 'ZZ' || r || coalesce(x.rate, 0), 4, 'Completed') returning inventory_transactions.id into t;
        perform set_config('request.jwt.claims', json_build_object('sub', u ->> r, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
        begin perform public.create_bill_from_ticket(t, x.rate); got := 'made'; exception when others then got := 'refused'; end;
        execute 'reset role'; perform set_config('request.jwt.claims', '', true);
        want := case when r in ('admin', 'manager', 'accountant') or (r = 'operator' and x.rate is null) then 'made' else 'refused' end;
        out := out || array['A ' || r || ', ' || case when x.rate is null then 'no rate' else 'with rate' end, want, got];
      end loop;
    end loop;
    out := out || array['A signed out', 'false', has_function_privilege('anon', 'public.create_bill_from_ticket(uuid,numeric)', 'execute')::text];

    -- B. What the bill holds -----------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'manager', 'role', 'authenticated')::text, true);
    insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status, transaction_date, invoice_no) values (p, g, 'ZZB', 4.125, 'Completed', current_date - 1, 'WB-ZZ') returning inventory_transactions.id into t;
    execute 'set local role authenticated';
    b := public.create_bill_from_ticket(t, 42);
    execute 'reset role';
    select (s.party_id = p and s.quality_grade_id = g and s.lorry_no = 'ZZB' and s.quantity_mt = 4.125 and s.bill_date = current_date - 1 and s.payment_status = 'pending')::text into got from public.bill_settlements s where s.id = b;
    out := out || array['B five facts are copied from the ticket', 'true', got];
    select concat_ws(' ', s.bill_rate, s.actual_rate, s.rtgs_amount, l.rate_source) into got from public.bill_settlements s left join public.inward_rate_links l on l.bill_settlement_id = s.id where s.id = b;
    out := out || array['B contract rate is linked for a manager', '42.00 45.00 12375.00 CONTRACT', got];
    select concat_ws(' ', k.link_source, (k.inward_id = t)::text, (k.linked_by::text = u ->> 'manager')::text) into got from public.bill_tickets k where k.bill_id = b;
    out := out || array['B link says what, which and who', 'CREATED_FROM_TICKET true true', got];
    for x in select * from (values (0::numeric, 'empty'), (-1, 'refused'), ('NaN', 'refused')) v(rate, want) loop
      insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p, g, 'ZZR' || x.rate, 4, 'Completed') returning inventory_transactions.id into t2;
      execute 'set local role authenticated';
      begin b2 := public.create_bill_from_ticket(t2, x.rate); select coalesce(s.bill_rate::text, 'empty') into got from public.bill_settlements s where s.id = b2;
      exception when others then got := 'refused'; end;
      execute 'reset role';
      out := out || array['B invoice rate ' || x.rate, x.want, got];
    end loop;

    -- C. When a bill is refused --------------------------------------------------------------------------------
    execute 'set local role authenticated';
    begin perform public.create_bill_from_ticket(t, 42); got := 'made'; exception when others then got := sqlerrm; end;
    out := out || array['C second bill for one ticket', 'This entry is already billed.', got];
    begin perform public.create_bill_from_ticket(gen_random_uuid(), 42); got := 'made'; exception when others then got := sqlerrm; end;
    out := out || array['C unknown ticket', 'This weighbridge entry was not found.', got];
    execute 'reset role';
    for x in select * from (values ('Draft', 'INWARD', true), ('Cancelled', 'INWARD', true), ('Completed', 'OUTWARD', true), ('Completed', 'INWARD', false)) v(st, ty, party) loop
      insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status, transaction_type) values (case when x.party then p end, g, 'ZZC', 4, x.st, x.ty) returning inventory_transactions.id into t2;
      execute 'set local role authenticated';
      begin perform public.create_bill_from_ticket(t2, 42); got := 'made'; exception when others then got := 'refused'; end;
      execute 'reset role';
      out := out || array['C ' || x.st || ' ' || x.ty || case when x.party then '' else ' without a party' end, 'refused', got];
    end loop;
    -- an old bill, entered by hand, for the same load
    insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p, g, 'ZZ OLD', 4, 'Completed') returning inventory_transactions.id into t2;
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_rate) values (p, g, 'zzold', 4, 42);
    execute 'set local role authenticated';
    begin perform public.create_bill_from_ticket(t2, 42); got := 'made'; exception when others then got := sqlerrm; end;
    out := out || array['C old unlinked bill for the same load', 'A bill for this load may already exist. Check it before making another.', got];
    select u2.may_be_billed::text into got from public.get_unbilled_tickets() u2 where u2.id = t2;
    out := out || array['C the list marks it as maybe billed', 'true', got];
    select count(*)::text into got from public.get_unbilled_tickets() u2 where u2.id = t;
    out := out || array['C a billed ticket is not in the list', '0', got];
    execute 'reset role';

    -- D. A billed ticket and its bill cannot drift apart ---------------------------------------------------------
    foreach r in array array['admin', 'manager', 'operator'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', u ->> r, 'role', 'authenticated')::text, true);
      for x in select * from (values ('party_id = ' || quote_literal(p2)), ('quality_grade_id = ' || quote_literal(g2)), ('lorry_number = ''ZZOTHER'''), ('weight_mt = 5'), ('transaction_date = current_date'), ('status = ''Cancelled'''), ('transaction_type = ''ADJUSTMENT''')) v(chg) loop
        execute 'set local role authenticated';
        begin execute format('update public.inventory_transactions set %s where id = %L', x.chg, t); got := 'changed'; exception when others then got := left(sqlerrm, 22); end;
        execute 'reset role';
        out := out || array['D ' || r || ' changes a billed ticket: ' || split_part(x.chg, ' ', 1), 'This entry has a bill.', got];
      end loop;
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'manager', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin delete from public.inventory_transactions i where i.id = t; got := 'deleted'; exception when others then got := left(sqlerrm, 22); end;
    out := out || array['D delete a billed ticket', 'This entry has a bill.', got];
    begin update public.inventory_transactions i set invoice_no = 'WB-ZZ2' where i.id = t; got := 'changed'; exception when others then got := sqlerrm; end;
    out := out || array['D other ticket details may still change', 'changed', got];
    for x in select * from (values ('party_id = ' || quote_literal(p2)), ('quality_grade_id = ' || quote_literal(g2)), ('lorry_no = ''ZZOTHER'''), ('quantity_mt = 5'), ('bill_date = current_date')) v(chg) loop
      begin execute format('update public.bill_settlements set %s where id = %L', x.chg, b); got := 'changed'; exception when others then got := left(sqlerrm, 24); end;
      out := out || array['D change on the bill: ' || split_part(x.chg, ' ', 1), 'This bill follows its we', got];
    end loop;
    begin update public.bill_settlements s set bill_rate = 43, notes = 'x', lorry_no = 'zzb' where s.id = b; got := 'changed'; exception when others then got := sqlerrm; end;
    out := out || array['D rate and note may change, and lorry letter case', 'changed', got];
    begin perform public.settle_bill(b, 'UTR'); got := 'settled'; exception when others then got := sqlerrm; end;
    out := out || array['D a linked bill can be settled', 'settled', got];

    -- E. Correcting: delete the bill, correct the ticket, bill it again --------------------------------------------
    begin delete from public.bill_settlements s where s.id = b; got := 'deleted'; exception when others then got := sqlerrm; end;
    out := out || array['E a paid bill cannot be deleted', 'This bill has a payment, so it cannot be deleted. An Admin can reverse the payment first.', got];
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'admin', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.reverse_bill_payment((select k.id from public.bill_payments k where k.bill_id = b), 'Wrong weight', gen_random_uuid());
    perform public.delete_reversed_bill(b);
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'manager', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      update public.inventory_transactions i set weight_mt = 5 where i.id = t;
      b := public.create_bill_from_ticket(t, null);
      select s.quantity_mt::text into got from public.bill_settlements s where s.id = b;
    exception when others then got := sqlerrm; end;
    out := out || array['E delete, correct, bill again', '5.000', got];

    -- F. The link table: read by money roles, written by nobody ---------------------------------------------------
    execute 'reset role';
    foreach r in array roles loop
      perform set_config('request.jwt.claims', json_build_object('sub', u ->> r, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      select (count(*) > 0)::text into got from public.bill_tickets;
      out := out || array['F ' || r || ' reads links', (r in ('admin', 'manager', 'accountant', 'auditor'))::text, got];
      select (count(*) > 0)::text into got from public.get_unbilled_tickets();
      out := out || array['F ' || r || ' sees unbilled list', (r in ('admin', 'manager', 'accountant', 'auditor'))::text, got];
      foreach got in array array['insert into public.bill_tickets (bill_id, inward_id, link_source) values (gen_random_uuid(), gen_random_uuid(), ''CONFIRMED_BY_PERSON'')', 'update public.bill_tickets set link_source = link_source', 'delete from public.bill_tickets'] loop
        want := split_part(got, ' ', 1);
        begin execute got; got := 'allowed'; exception when insufficient_privilege then got := 'refused'; when others then got := sqlerrm; end;
        out := out || array['F ' || r || ' ' || want || 's links', 'refused', got];
      end loop;
      execute 'reset role';
    end loop;

    -- G. The app that is live today -------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'operator', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p2, g2, 'ZZLIVE', 4, 'Completed') returning inventory_transactions.id into t2;
      insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_rate, payment_status) values (p2, g2, 'ZZLIVE', 4, 0, 'pending');
      got := 'saved'; exception when others then got := sqlerrm; end;
    out := out || array['G operator saves an inward entry the old way', 'saved', got];
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', u ->> 'manager', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin update public.bill_settlements s set bill_rate = 42 where s.lorry_no = 'ZZLIVE'; got := 'changed'; exception when others then got := sqlerrm; end;
    out := out || array['G its invoice rate is for Admin while no rate is agreed', 'Only an Admin can change the invoice rate on this bill. Ask an Admin to check it.', got];
    begin
      update public.bill_settlements s set quantity_mt = 5 where s.lorry_no = 'ZZLIVE';
      update public.inventory_transactions i set weight_mt = 5 where i.id = t2;
      delete from public.inventory_transactions i where i.id = t2;
      got := 'changed'; exception when others then got := sqlerrm; end;
    out := out || array['G an unlinked bill and ticket can still be changed and deleted', 'changed', got];
    execute 'reset role';
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;
  for i in 1 .. array_length(out, 1) by 3 loop
    insert into _bt (test, expected, actual, verdict) values (out[i], out[i + 1], out[i + 2], case when out[i + 1] is not distinct from out[i + 2] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select verdict, test, expected, actual from _bt order by n;
