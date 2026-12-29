-- Checks 20261231000000_bill_payments.sql: one record per payment, and the bill's total and status follow from them.
-- Run on an OFFLINE COPY only. Everything is done inside one sub-transaction and undone; it returns one results table.
-- After the migration every row must say PASS. Two people paying at once needs two sessions, so it is not here.

drop table if exists pg_temp._bp;
create temp table _bp (n serial, test text, expected text, actual text, verdict text);

create or replace function pg_temp.become(who uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', case when who is null then '' else json_build_object('sub', who, 'role', 'authenticated')::text end, true);
  if who is not null then execute 'set local role authenticated'; end if;
end $$;
-- Runs one statement as a person. Gives back its value, or the message it was refused with.
create or replace function pg_temp.try(who uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.become(who);
  begin execute q into v; v := coalesce(v, 'ok'); exception when others then v := sqlerrm; end;
  perform pg_temp.become(null);
  return v;
end $$;

do $$
declare
  out text[] := '{}';
  u jsonb := '{}'; r text; id uuid; p uuid; g uuid; b uuid; b2 uuid; t uuid; pay uuid; got text; x record; before_ text;
  adm uuid; mgr uuid; acc uuid;
  roles text[] := array['admin', 'manager', 'accountant', 'auditor', 'viewer', 'operator', 'none'];
  today date := (now() at time zone 'Asia/Kolkata')::date;
  state text := 'select concat_ws('' '', payment_status, amount_paid, coalesce(bank_utr, ''-''), (settled_at is not null)::text) from public.bill_settlements where id = %L';
  rec text := 'select ''ok'' from (select public.record_bill_payment(%L, %s, %s, %L, %L, %L)) q';
begin
  begin
    select md5(string_agg(s::text, ',' order by s.id)) into before_ from public.bill_settlements s;
    foreach r in array roles loop
      id := gen_random_uuid(); u := u || jsonb_build_object(r, id);
      insert into auth.users (id) values (id);
      if r <> 'none' then
        insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (id, 'T ' || r, 't-' || r || '@example.invalid', r, true);
      end if;
    end loop;
    adm := (u ->> 'admin')::uuid; mgr := (u ->> 'manager')::uuid; acc := (u ->> 'accountant')::uuid;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZP1', 'ZZ Pay 1', '{SUPPLIER}', 'x', '0', 'x') returning parties.id into p;
    insert into public.quality_grades (name) values ('ZZ Pay Grade') returning quality_grades.id into g;
    insert into public.party_rate_contracts (party_id, grade_id, actual_rate, over_billing_rate, start_date, end_date, is_active) values (p, g, 45, 42, current_date - 5, current_date + 5, true);

    -- A. Two parts add up: 4 MT x (45 - 42) = 12,000 --------------------------------------------------------------------
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZA', 4, current_date, 45, 42) returning bill_settlements.id into b;
    out := out || array['A first part is accepted', 'ok', pg_temp.try(mgr, format(rec, b, 7000, 'null', 'RTGS', ' U1 ', gen_random_uuid()))];
    execute format(state, b) into got; out := out || array['A then Part paid', 'partial 7000.00 U1 false', got];
    out := out || array['A one paisa too much is refused', 'Only 5000.00 is left to pay on this bill.', pg_temp.try(acc, format(rec, b, 5000.01, 'null', 'Cash', '', gen_random_uuid()))];
    out := out || array['A the rest is accepted', 'ok', pg_temp.try(acc, format(rec, b, 5000, quote_literal(today - 1), 'Bank Transfer', 'U2', gen_random_uuid()))];
    execute format(state, b) into got; out := out || array['A then Paid', 'paid 12000.00 U2 true', got];
    out := out || array['A nothing more can be paid', 'This bill is already paid in full.', pg_temp.try(adm, format(rec, b, 1, 'null', 'Cash', '', gen_random_uuid()))];
    select concat_ws(' ', s.actual_rate, s.bill_rate, (select l.rate_source from public.inward_rate_links l where l.bill_settlement_id = b)) into got from public.bill_settlements s where s.id = b;
    out := out || array['A the agreed rate did not change', '45.00 42.00', left(got, 11)];
    select string_agg(concat_ws(' ', q.amount, q.paid_on - today, q.payment_mode, q.utr, q.recorded_by_name), ' | ' order by q.recorded_at) into got from public.bill_payments q where q.bill_id = b;
    out := out || array['A what is stored', '7000.00 0 RTGS U1 T manager | 5000.00 -1 Bank Transfer U2 T accountant', got];

    -- B. What is refused -------------------------------------------------------------------------------------------------
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZB', 4, current_date, 45, 42) returning bill_settlements.id into b;
    for x in select * from (values ('0', 'Enter an amount above 0.'), ('-5', 'Enter an amount above 0.'), ('0.004', 'Enter an amount above 0.'), ('null', 'Enter an amount above 0.'), ('''NaN''::numeric', 'Enter an amount above 0.')) v(a, want) loop
      out := out || array['B amount ' || x.a, x.want, pg_temp.try(adm, format(rec, b, x.a, 'null', 'Cash', '', gen_random_uuid()))];
    end loop;
    out := out || array['B tomorrow', 'The payment date cannot be in the future.', pg_temp.try(adm, format(rec, b, 5, quote_literal(today + 1), 'Cash', '', gen_random_uuid()))];
    out := out || array['B unknown mode', 'Choose a payment mode.', pg_temp.try(adm, format(rec, b, 5, 'null', 'Gold', '', gen_random_uuid()))];
    out := out || array['B very long UTR', 'The UTR or reference is too long.', pg_temp.try(adm, format(rec, b, 5, 'null', 'Cash', repeat('9', 65), gen_random_uuid()))];
    out := out || array['B unknown bill', 'NOT_FOUND: Bill not found.', pg_temp.try(adm, format(rec, gen_random_uuid(), 5, 'null', 'Cash', '', gen_random_uuid()))];
    execute format(state, b) into got; out := out || array['B nothing was stored', 'pending 0.00 - false', got];
    for x in select * from (values ('no agreed rate', null::numeric, 42::numeric, 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.'), ('no invoice rate', 45, null, 'Enter the invoice rate before marking this bill paid or part paid.'), ('equal rates', 42, 42, 'There is nothing to pay on this bill.'),
        ('agreed rate 0', 0, 42, 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.'), ('invoice rate 0', 45, 0, 'Enter the invoice rate before marking this bill paid or part paid.')) v(what, a, i, want) loop
      insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, null, 'ZZC', 4, current_date - 60, x.a, x.i) returning bill_settlements.id into b2;
      out := out || array['B ' || x.what, x.want, pg_temp.try(mgr, format(rec, b2, 5, 'null', 'Cash', '', gen_random_uuid()))];
      out := out || array['B ' || x.what || ', reason shown', x.want, pg_temp.try(mgr, format('select public.get_bill_payments(%L) ->> ''blocked''', b2))];
      out := out || array['B ' || x.what || ', settle_bill', x.want, pg_temp.try(mgr, format('select public.settle_bill(%L)', b2))];
      got := case when x.what = 'equal rates' then '0.00 0.00' else '- -' end;
      out := out || array['B ' || x.what || ', owed and left', got, pg_temp.try(mgr, format('select concat_ws('' '', coalesce(j ->> ''owed'', ''-''), coalesce(j ->> ''left'', ''-'')) from (select public.get_bill_payments(%L) j) q', b2))];
      out := out || array['B ' || x.what || ', in the list of amounts', got, pg_temp.try(mgr, format('select concat_ws('' '', coalesce(q.owed::text, ''-''), coalesce(q.amount_left::text, ''-'')) from public.get_bill_balances() q where q.bill_id = %L', b2))];
    end loop;

    -- The worked examples in the plan: weight in kg x the difference between the rates, to 2 decimals
    for x in select * from (values (40, 45, 42, 'PAY 120000.00'), (4, 40, 42, 'RECEIVE 8000.00'), (12.345, 42.37, 42, 'PAY 4567.65'), (0.001, 42.01, 42, 'PAY 0.01')) v(mt, a, i, want) loop
      insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, null, 'ZZX', x.mt, current_date - 60, x.a, x.i) returning bill_settlements.id into b2;
      out := out || array['B owed for ' || x.mt || ' MT', x.want, pg_temp.try(mgr, format('select concat_ws('' '', j ->> ''direction'', j ->> ''owed'') from (select public.get_bill_payments(%L) j) q', b2))];
      out := out || array['B the list agrees', x.want, pg_temp.try(acc, format('select concat_ws('' '', q.direction, q.amount_left) from public.get_bill_balances() q where q.bill_id = %L', b2))];
    end loop;

    -- C. The same form twice is one payment -------------------------------------------------------------------------------
    t := gen_random_uuid();
    perform pg_temp.try(mgr, format(rec, b, 100, 'null', 'Cash', '', t));
    out := out || array['C sent again', 'ok', pg_temp.try(mgr, format(rec, b, 100, 'null', 'Cash', '', t))];
    select count(*)::text into got from public.bill_payments q where q.bill_id = b; out := out || array['C one record', '1', got];
    out := out || array['C same form, other amount', 'This form was already used for another payment. Close it and open it again.', pg_temp.try(mgr, format(rec, b, 200, 'null', 'Cash', '', t))];
    for x in select * from (values ('date', quote_literal(today - 1), 'Cash', ''), ('mode', 'null', 'RTGS', ''), ('UTR', 'null', 'Cash', 'U5')) v(what, d, m, ref) loop
      out := out || array['C same form, other ' || x.what, 'This form was already used for another payment. Close it and open it again.', pg_temp.try(mgr, format(rec, b, 100, x.d, x.m, x.ref, t))];
    end loop;
    out := out || array['C same form, other bill', 'This form was already used for another payment. Close it and open it again.', pg_temp.try(mgr, format(rec, b2, 0.01, 'null', 'Cash', '', t))];
    out := out || array['C no form ID', 'This payment form has no ID. Refresh the page and try again.', pg_temp.try(mgr, format('select public.record_bill_payment(%L, 1, null, ''Cash'', '''', null)', b))];
    out := out || array['C reversal with a payment''s ID', 'This form was already used for another payment. Close it and open it again.', pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L), ''x'', %L)', b, t))];
    select count(*)::text into got from public.bill_payments q where q.request_id = t or q.bill_id = b; out := out || array['C still one record', '1', got];
    -- D. Every role --------------------------------------------------------------------------------------------------------
    foreach r in array roles loop
      id := (u ->> r)::uuid;
      out := out || array['D ' || r || ' records', case when r in ('admin', 'manager', 'accountant') then 'ok' else 'FORBIDDEN: You cannot settle bills.' end, pg_temp.try(id, format(rec, b, 10, 'null', 'Cash', '', gen_random_uuid()))];
      out := out || array['D ' || r || ' sees', case when r in ('admin', 'manager', 'accountant', 'auditor') then '12000.00' else 'FORBIDDEN: You cannot see payments.' end, pg_temp.try(id, format('select public.get_bill_payments(%L) ->> ''owed''', b))];
      out := out || array['D ' || r || ' reads the table', case when r in ('admin', 'manager', 'accountant', 'auditor') then 'true' else 'false' end, pg_temp.try(id, 'select (count(*) > 0)::text from public.bill_payments')];
      out := out || array['D ' || r || ' writes directly', 'permission denied for table bill_payments', pg_temp.try(id, format('insert into public.bill_payments (bill_id, kind, amount, paid_on, request_id) values (%L, ''PAYMENT'', 1, current_date, gen_random_uuid())', b))];
      out := out || array['D ' || r || ' edits directly', 'permission denied for table bill_payments', pg_temp.try(id, 'update public.bill_payments set amount = 1')];
      out := out || array['D ' || r || ' deletes directly', 'permission denied for table bill_payments', pg_temp.try(id, 'delete from public.bill_payments')];
      if r <> 'admin' then
        out := out || array['D ' || r || ' reverses', 'FORBIDDEN: Only an Admin can reverse a payment.', pg_temp.try(id, format('select public.reverse_bill_payment((select q.id from public.bill_payments q limit 1), ''x'', gen_random_uuid())'))];
        out := out || array['D ' || r || ' deletes a reversed bill', 'FORBIDDEN: Only an Admin can delete this bill.', pg_temp.try(id, format('select public.delete_reversed_bill(%L)', b))];
      end if;
    end loop;
    select string_agg(f, ',') into got from unnest(array['bill_payment_actor()', 'bill_payment_apply(uuid,numeric)', 'bill_payment_add(uuid,numeric,date,text,text,uuid)']) f where has_function_privilege('authenticated', 'public.' || f, 'execute');
    out := out || array['D inner functions are closed', 'none', coalesce(got, 'none')];
    select string_agg(f, ',') into got from unnest(array['record_bill_payment(uuid,numeric,date,text,text,uuid)', 'reverse_bill_payment(uuid,text,uuid)', 'get_bill_payments(uuid)', 'delete_reversed_bill(uuid)', 'settle_bill(uuid,text)']) f where has_function_privilege('anon', 'public.' || f, 'execute');
    out := out || array['D signed out: no function', 'none', coalesce(got, 'none')];
    for x in select * from (values ('record_bill_payment', 'function', format('select public.record_bill_payment(%L, 1, null, ''Cash'', '''', gen_random_uuid())', b)), ('settle_bill', 'function', format('select public.settle_bill(%L)', b)),
        ('reverse_bill_payment', 'function', format('select public.reverse_bill_payment(%L, ''x'', gen_random_uuid())', b)), ('get_bill_payments', 'function', format('select public.get_bill_payments(%L)', b)),
        ('delete_reversed_bill', 'function', format('select public.delete_reversed_bill(%L)', b)), ('get_bill_balances', 'function', 'select count(*) from public.get_bill_balances()'),
        ('bill_payment_actor', 'function', 'select public.bill_payment_actor()'), ('bill_payment_apply', 'function', format('select public.bill_payment_apply(%L, 1)', b)),
        ('bill_payment_add', 'function', format('select public.bill_payment_add(%L, 1, null, null, null, gen_random_uuid())', b)),
        ('bill_payments', 'table', 'select count(*) from public.bill_payments'), ('bill_payments', 'table', format('insert into public.bill_payments (bill_id, kind, amount, paid_on, request_id) values (%L, ''PAYMENT'', 1, current_date, gen_random_uuid())', b)),
        ('bill_payments', 'table', 'update public.bill_payments set amount = 1'), ('bill_payments', 'table', 'delete from public.bill_payments')) v(what, kind, q) loop
      begin
        set local role anon;
        begin execute x.q into got; got := coalesce(got, 'ok'); exception when others then got := sqlerrm; end;
        reset role;
      end;
      out := out || array['D signed out: ' || x.what || ' ' || split_part(x.q, ' ', 1), 'permission denied for ' || x.kind || ' ' || x.what, got];
    end loop;
    foreach r in array roles loop
      out := out || array['D ' || r || ' list of amounts', case when r in ('admin', 'manager', 'accountant', 'auditor') then 'true' else 'FORBIDDEN: You cannot see payments.' end, pg_temp.try((u ->> r)::uuid, 'select (count(*) > 0)::text from public.get_bill_balances()')];
    end loop;
    -- Not even the owner can rewrite history
    for x in select * from (values ('update public.bill_payments set amount = 1'), ('delete from public.bill_payments'), ('truncate public.bill_payments')) v(q) loop
      begin execute x.q; got := 'done'; exception when others then got := sqlerrm; end;
      out := out || array['D the owner: ' || split_part(x.q, ' ', 1), 'Payment history cannot be changed or deleted.', got];
    end loop;

    -- E. Reversal ------------------------------------------------------------------------------------------------------------
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZE', 4, current_date, 45, 42) returning bill_settlements.id into b;
    perform pg_temp.try(mgr, format(rec, b, 4000, 'null', 'RTGS', 'E1', gen_random_uuid()));
    perform pg_temp.try(mgr, format(rec, b, 8000, 'null', 'Cash', 'E2', gen_random_uuid()));
    select q.id into pay from public.bill_payments q where q.bill_id = b and q.utr = 'E2';
    out := out || array['E no reason', 'Enter a reason for the reversal.', pg_temp.try(adm, format('select public.reverse_bill_payment(%L, ''  '', gen_random_uuid())', pay))];
    out := out || array['E paid bill cannot be deleted', 'This bill has a payment. Reverse it first, then delete the bill.', pg_temp.try(adm, format('select public.delete_reversed_bill(%L)', b))];
    t := gen_random_uuid();
    out := out || array['E Admin reverses', 'ok', pg_temp.try(adm, format('select ''ok'' from (select public.reverse_bill_payment(%L, ''Wrong bill'', %L)) q', pay, t))];
    out := out || array['E sent again', 'ok', pg_temp.try(adm, format('select ''ok'' from (select public.reverse_bill_payment(%L, ''Wrong bill'', %L)) q', pay, t))];
    execute format(state, b) into got; out := out || array['E back to Part paid, with the older UTR', 'partial 4000.00 E1 false', got];
    out := out || array['E twice', 'This payment is already reversed.', pg_temp.try(adm, format('select public.reverse_bill_payment(%L, ''x'', gen_random_uuid())', pay))];
    out := out || array['E a reversal', 'A reversal cannot be reversed. Record the payment again.', pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.reverses_id = %L), ''x'', gen_random_uuid())', pay))];
    out := out || array['E original stays visible', '3 true Wrong bill', pg_temp.try(mgr, format('select concat_ws('' '', jsonb_array_length(j -> ''entries''), j -> ''entries'' -> 1 ->> ''reversed'', j -> ''entries'' -> 2 ->> ''reason'') from (select public.get_bill_payments(%L) j) q', b))];
    foreach r in array array['admin', 'manager', 'accountant'] loop
      out := out || array['E ' || r || ' deletes a paid bill directly', 'This bill has a payment, so it cannot be deleted. An Admin can reverse the payment first.', pg_temp.try((u ->> r)::uuid, format('with q as (delete from public.bill_settlements where id = %L returning 1) select ''deleted'' from q', b))];
    end loop;
    out := out || array['E reversal ID used on another payment', 'This form was already used for another payment. Close it and open it again.', pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L and q.utr = ''E1''), ''x'', %L)', b, t))];
    perform pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L and q.utr = ''E1''), ''x'', gen_random_uuid())', b));
    execute format(state, b) into got; out := out || array['E all reversed: Pending', 'pending 0.00 - false', got];
    out := out || array['E Manager cannot delete the reversed bill directly', 'This bill has payment history. Only an Admin can delete it.', pg_temp.try(mgr, format('with q as (delete from public.bill_settlements where id = %L returning 1) select ''deleted'' from q', b))];
    out := out || array['E Admin deletes it', 'ok', pg_temp.try(adm, format('select ''ok'' from (select public.delete_reversed_bill(%L)) q', b))];
    select concat_ws(' ', (select count(*) from public.bill_settlements s where s.id = b), jsonb_array_length(a.before_json -> 'bill_payments'), a.before_json -> 'bill' ->> 'lorry_no', a.performed_by) into got from public.audit_logs a where a.entity_id = b and a.action = 'DELETE';
    out := out || array['E gone, with a copy in the audit log', '0 4 ZZE T admin', got];
    select count(*) || ' ' || sum(case when q.kind = 'PAYMENT' then q.amount else -q.amount end) into got from public.bill_payments q where q.bill_id = b;
    out := out || array['E its 4 payment entries are still there', '4 0.00', got];
    -- The copy holds the agreed rate, so only an Admin may read it
    foreach r in array roles loop
      out := out || array['E ' || r || ' looks for the copy', case when r = 'admin' then '1 45.00' else '0 -' end, pg_temp.try((u ->> r)::uuid, format('select concat_ws('' '', count(*), coalesce(max(a.before_json -> ''bill'' ->> ''actual_rate''), ''-'')) from public.audit_logs a where a.entity_id = %L', b))];
      out := out || array['E ' || r || ' finds an agreed rate in any audit row of a bill', case when r = 'admin' then 'true' else 'false' end, pg_temp.try((u ->> r)::uuid, 'select (count(*) > 0)::text from public.audit_logs a where a.entity = ''bill_settlements'' or a.before_json::text like ''%ZZE%''')];
    end loop;
    begin set local role anon; begin select count(*)::text into got from public.audit_logs; exception when others then got := sqlerrm; end; reset role; end;
    out := out || array['E signed out looks for the copy', 'permission denied for table audit_logs', got];
    select string_agg(k, ',') into got from public.bill_payments q, jsonb_object_keys(to_jsonb(q)) k where q.bill_id = b and k ~ 'rate|bill_rate|quantity';
    out := out || array['E the kept entries hold no rate', 'none', coalesce(got, 'none')];

    -- Over-billed 8,000, received as 5,000 and then 3,000
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZO', 4, current_date, 40, 42) returning bill_settlements.id into b;
    for x in select * from (values (5000, 'RECEIVE 5000.00 3000.00 partial'), (3000, 'RECEIVE 8000.00 0.00 paid')) v(amt, want) loop
      perform pg_temp.try(mgr, format(rec, b, x.amt, 'null', 'Cash', '', gen_random_uuid()));
      out := out || array['E over-billed, after ' || x.amt, x.want, pg_temp.try(mgr, format('select concat_ws('' '', j ->> ''direction'', j ->> ''paid'', j ->> ''left'', j ->> ''status'') from (select public.get_bill_payments(%L) j) q', b))];
    end loop;

    -- The plan's correction: 60,000 typed instead of 6,000 on a bill of 1,20,000
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZK', 40, current_date, 45, 42) returning bill_settlements.id into b;
    perform pg_temp.try(mgr, format(rec, b, 60000, 'null', 'RTGS', 'K1', gen_random_uuid()));
    perform pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L), ''Typed one zero too many'', gen_random_uuid())', b));
    perform pg_temp.try(mgr, format(rec, b, 6000, 'null', 'RTGS', 'K2', gen_random_uuid()));
    out := out || array['E corrected', '6000.00 114000.00 3 partial', pg_temp.try(mgr, format('select concat_ws('' '', j ->> ''paid'', j ->> ''left'', jsonb_array_length(j -> ''entries''), j ->> ''status'') from (select public.get_bill_payments(%L) j) q', b))];

    -- A deleted bill frees its weighbridge entry. A dispatch cannot take a paid bill with it
    insert into public.inventory_transactions (party_id, quality_grade_id, lorry_number, weight_mt, status) values (p, g, 'ZZW', 4, 'Completed') returning inventory_transactions.id into t;
    perform pg_temp.try(mgr, format('select ''ok'' from (select public.create_bill_from_ticket(%L, 42)) q', t));
    select k.bill_id into b from public.bill_tickets k where k.inward_id = t;
    perform pg_temp.try(mgr, format(rec, b, 5, 'null', 'Cash', '', gen_random_uuid()));
    perform pg_temp.try(adm, format('select public.reverse_bill_payment((select q.id from public.bill_payments q where q.bill_id = %L), ''x'', gen_random_uuid())', b));
    perform pg_temp.try(adm, format('select ''ok'' from (select public.delete_reversed_bill(%L)) q', b));
    perform pg_temp.try(mgr, format('select ''ok'' from (select public.create_bill_from_ticket(%L, 42)) q', t));
    select count(*) || ' ' || (min(k.bill_id::text) <> b::text) into got from public.bill_tickets k where k.inward_id = t;
    out := out || array['E the entry can be billed again', '1 true', got];

    -- F. Over-billed, money recorded the old way, and the live app's calls -----------------------------------------------------
    insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) values (p, g, 'ZZF', 4, current_date, 40, 42) returning bill_settlements.id into b;
    out := out || array['F over-billed is money to receive', 'RECEIVE 8000.00', pg_temp.try(mgr, format('select concat_ws('' '', j ->> ''direction'', j ->> ''owed'') from (select public.get_bill_payments(%L) j) q', b))];
    update public.bill_settlements s set amount_paid = 3000, payment_status = 'partial', bank_utr = 'OLD' where s.id = b;
    out := out || array['F old part payment is kept as "earlier"', '3000.00 5000.00 0', pg_temp.try(mgr, format('select concat_ws('' '', j ->> ''earlier'', j ->> ''left'', jsonb_array_length(j -> ''entries'')) from (select public.get_bill_payments(%L) j) q', b))];
    out := out || array['F the live app settles the rest', b::text, pg_temp.try(mgr, format('select public.settle_bill(%L, ''U9'')', b))];
    execute format(state, b) into got; out := out || array['F as one record of what was left', 'paid 8000.00 U9 true', got];
    select string_agg(q.amount::text, ',') into got from public.bill_payments q where q.bill_id = b; out := out || array['F record', '5000.00', got];
    out := out || array['F settling a paid bill again changes nothing', b::text, pg_temp.try(mgr, format('select public.settle_bill(%L, ''U10'')', b))];
    execute format(state, b) into got; out := out || array['F still', 'paid 8000.00 U9 true', got];
    out := out || array['F the live app still saves an Admin payment directly', 'ok', pg_temp.try(adm, format('with q as (update public.bill_settlements set notes = ''x'', amount_paid = 8000, payment_status = ''paid'' where id = %L returning 1) select ''ok'' from q', b))];

    -- G. Nothing that existed was touched ---------------------------------------------------------------------------------------
    select md5(string_agg(s::text, ',' order by s.id)) into got from public.bill_settlements s where s.party_id <> p;
    out := out || array['G the old bills are unchanged', before_, got];
    out := out || array['G an old paid bill shows as earlier, with no records', 'true 0', (select pg_temp.try(mgr, format('select concat_ws('' '', (j ->> ''earlier'' = j ->> ''paid'')::text, jsonb_array_length(j -> ''entries'')) from (select public.get_bill_payments(%L) j) q', s.id)) from public.bill_settlements s where s.payment_status = 'paid' and s.amount_paid > 0 and s.party_id <> p limit 1)];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;
  for i in 1 .. array_length(out, 1) by 3 loop
    insert into _bp (test, expected, actual, verdict) values (out[i], out[i + 1], out[i + 2], case when out[i + 1] is not distinct from out[i + 2] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select verdict, test, expected, actual from _bp order by n;
