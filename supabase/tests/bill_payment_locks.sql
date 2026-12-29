-- Checks 20261231010000_payments_only_as_records.sql: direct payment saves are refused, and a bill with a payment is locked.
-- Run on an OFFLINE COPY only. Everything is done inside one sub-transaction and undone; it returns one results table.

drop table if exists pg_temp._bl;
create temp table _bl (n serial, test text, expected text, actual text, verdict text);

create or replace function pg_temp.try(who uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into v; v := coalesce(v, 'no row'); exception when others then v := sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

do $$
declare
  out text[] := '{}';
  u jsonb := '{}'; r text; id uuid; p uuid; p2 uuid; g uuid; b uuid; c uuid; t uuid; got text; x record; old_msg text;
  adm uuid; mgr uuid; opr uuid;
  refresh text := 'Payments are now recorded one by one. Refresh the page, then use "Record payment" on the bill.';
  locked text := 'This bill has a payment, so its rates, weight, supplier, grade and date are locked. An Admin can reverse the payment first.';
  kept text := 'This bill has a payment, so it cannot be deleted. An Admin can reverse the payment first.';
  upd text := 'with q as (update public.bill_settlements set %s where id = %L returning 1) select ''saved'' from q';
  del text := 'with q as (delete from public.bill_settlements where id = %L returning 1) select ''deleted'' from q';
  rec text := 'select ''ok'' from (select public.record_bill_payment(%L, %s, null, ''Cash'', %L, gen_random_uuid())) q';
begin
  begin
    foreach r in array array['admin', 'manager', 'operator', 'accountant'] loop
      id := gen_random_uuid(); u := u || jsonb_build_object(r, id);
      insert into auth.users (id) values (id);
      insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (id, 'T ' || r, 't-' || r || '@example.invalid', r, true);
    end loop;
    adm := (u ->> 'admin')::uuid; mgr := (u ->> 'manager')::uuid; opr := (u ->> 'operator')::uuid;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZL1', 'ZZ Lock 1', '{SUPPLIER}', 'x', '0', 'x') returning parties.id into p;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZL2', 'ZZ Lock 2', '{SUPPLIER}', 'x', '0', 'x') returning parties.id into p2;
    insert into public.quality_grades (name) values ('ZZ Lock Grade') returning quality_grades.id into g;
    insert into public.party_rate_contracts (party_id, grade_id, actual_rate, over_billing_rate, start_date, end_date, is_active) values (p, g, 45, 42, current_date - 5, current_date + 5, true);

    -- A. Saving a payment straight on the bill -----------------------------------------------------------------------------
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZA', 4, current_date, 45, 42) returning bill_settlements.id into b;
    foreach r in array array['admin', 'manager', 'accountant'] loop
      id := (u ->> r)::uuid;
      for x in select * from (values ('payment_status = ''paid'''), ('payment_status = ''partial'', amount_paid = 5'), ('amount_paid = 5'), ('bank_utr = ''X'''), ('payment_mode = ''Cash'''), ('payment_reference = ''X'''), ('settled_at = now()'), ('settled_by = ''X''')) v(s) loop
        out := out || array['A ' || r || ' sets ' || x.s, refresh, pg_temp.try(id, format(upd, x.s, b))];
      end loop;
      out := out || array['A ' || r || ' sends the unchanged status with a note', 'saved', pg_temp.try(id, format(upd, 'notes = ''n'', payment_status = ''pending''', b))];
      out := out || array['A ' || r || ' changes the invoice rate of an unpaid bill', 'saved', pg_temp.try(id, format(upd, 'bill_rate = 41.5', b))];
      out := out || array['A ' || r || ' puts it back', 'saved', pg_temp.try(id, format(upd, 'bill_rate = 42', b))];
      for x in select * from (values ('paid', 0, refresh), ('partial', 5, refresh), ('pending', 5, refresh), ('pending', 0, 'saved')) v(s, a, want) loop
        out := out || array['A ' || r || ' adds a bill, ' || x.s || ' ' || x.a, x.want, pg_temp.try(id, format('with q as (insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, bill_rate, payment_status, amount_paid, payment_mode) values (%L, %L, ''ZZN'', 4, current_date, 42, %L, %s, ''RTGS'') returning 1) select ''saved'' from q', p, g, x.s, x.a))];
      end loop;
    end loop;

    -- B. The proper ways still work ------------------------------------------------------------------------------------------
    out := out || array['B record a part', 'ok', pg_temp.try(mgr, format(rec, b, 5000, 'L1'))];
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZS', 4, current_date, 45, 42) returning bill_settlements.id into c;
    out := out || array['B settle_bill', c::text, pg_temp.try(mgr, format('select public.settle_bill(%L, ''S'')', c))];
    insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p, g, 'ZZT', 4, 'Completed') returning inventory_transactions.id into t;
    out := out || array['B an Operator''s entry still makes its bill', 'ok', pg_temp.try(opr, format('select ''ok'' from (select public.create_bill_from_ticket(%L, null)) q', t))];
    select concat_ws(' ', s.payment_status, s.actual_rate) into got from public.bill_settlements s join public.bill_tickets k on k.bill_id = s.id where k.inward_id = t;
    out := out || array['B pending, with the contract rate', 'pending 45.00', got];

    -- C. Locks on a part-paid bill, for Admin too -------------------------------------------------------------------------------
    for x in select * from (values ('admin', 'actual_rate = 46', locked), ('admin', 'bill_rate = 41', locked), ('manager', 'bill_rate = 41', locked), ('admin', 'quantity_mt = 5', locked), ('admin', format('party_id = %L', p2), locked),
        ('admin', 'quality_grade_id = null', locked), ('admin', 'bill_date = current_date - 1', locked), ('manager', 'notes = ''later note''', 'saved'), ('manager', 'lorry_no = ''ZZ9''', 'saved'), ('manager', 'actual_rate = 99', 'saved')) v(who, s, want) loop
      out := out || array['C ' || x.who || ' sets ' || split_part(x.s, ' ', 1), x.want, pg_temp.try((u ->> x.who)::uuid, format(upd, x.s, b))];
    end loop;
    select s.actual_rate::text into got from public.bill_settlements s where s.id = b; out := out || array['C a Manager''s agreed rate is ignored, as before', '45.00', got];
    out := out || array['C save_bill_rate', locked, pg_temp.try(mgr, format('select ''saved'' from public.save_bill_rate(%L, 41)', b))];
    out := out || array['C delete, Admin', kept, pg_temp.try(adm, format(del, b))];
    out := out || array['C delete, Manager', kept, pg_temp.try(mgr, format(del, b))];
    out := out || array['C deleting its supplier', 'refused', case when pg_temp.try(adm, format('with q as (delete from public.parties where id = %L returning 1) select ''deleted'' from q', p)) = 'deleted' then 'deleted' else 'refused' end];

    -- D. After the payment is reversed --------------------------------------------------------------------------------------------
    perform pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L), ''x'', gen_random_uuid())', b));
    out := out || array['D rates open again', 'saved', pg_temp.try(mgr, format(upd, 'bill_rate = 41', b))];
    out := out || array['D Manager cannot delete the history', 'This bill has payment history. Only an Admin can delete it.', pg_temp.try(mgr, format(del, b))];
    out := out || array['D Admin can', 'ok', pg_temp.try(adm, format('select ''ok'' from (select public.delete_reversed_bill(%L)) q', b))];
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZD', 4, current_date, 45, 42) returning bill_settlements.id into c;
    out := out || array['D a never-paid bill: Manager deletes', 'deleted', pg_temp.try(mgr, format(del, c))];

    -- E. Bills paid before payment records existed -----------------------------------------------------------------------------------
    select s.id into c from public.bill_settlements s where s.payment_status = 'paid' and s.amount_paid > 0 and s.party_id <> p limit 1;
    out := out || array['E rate is locked', locked, pg_temp.try(adm, format(upd, 'bill_rate = bill_rate + 1', c))];
    out := out || array['E note can change', 'saved', pg_temp.try(mgr, format(upd, 'notes = ''n''', c))];
    out := out || array['E cannot be deleted', kept, pg_temp.try(mgr, format(del, c))];
    begin delete from public.inward_rate_links l where l.bill_settlement_id = c; delete from public.bill_settlements s where s.id = c; got := 'deleted'; exception when others then got := sqlerrm; end;
    out := out || array['E the owner can still clear it in the SQL Editor', 'deleted', got];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;
  for i in 1 .. array_length(out, 1) by 3 loop
    insert into _bl (test, expected, actual, verdict) values (out[i], out[i + 1], out[i + 2], case when out[i + 1] is not distinct from out[i + 2] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select verdict, test, expected, actual from _bl order by n;
