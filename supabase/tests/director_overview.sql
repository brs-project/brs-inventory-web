-- Checks 20261231060000_director_overview.sql.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- The Supabase SQL Editor has neither. Never set the marker on a live database.
-- Made-up bills and trips in February and March 2001, long before any real one, so the expected figures are worked out by hand.
-- Everything is done inside one sub-transaction and undone; it returns one results table. Every row must say PASS.

drop table if exists pg_temp._do;
create temp table _do (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}'; ids jsonb := '{}'; e uuid; s1 uuid; s2 uuid; buyer uuid; g uuid; t1 uuid; b1 uuid; b2 uuid; b3 uuid; b4 uuid; b5 uuid; i3 uuid; i5 uuid; i6 uuid; f uuid; pay uuid;
  got text; want text; x text; j jsonb; feb jsonb; now_ jsonb; k jsonb; i int;
begin
  -- Hard stop, before anything is written. It is outside the block below, so nothing can swallow it.
  if current_setting('brs.offline_copy', true) is distinct from 'yes'
     or not coalesce(inet_client_addr() <<= inet '127.0.0.0/8' or inet_client_addr() = inet '::1', true) then
    raise exception 'STOP: this test is for an offline copy only. Nothing was changed.';
  end if;

  begin
    foreach x in array array['admin','manager','accountant','auditor','operator','viewer','off'] loop
      e := gen_random_uuid(); ids := ids || jsonb_build_object(x, e);
      insert into auth.users (id) values (e);
      insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (e, 'T ' || x, 't-' || x || '@example.invalid', case x when 'off' then 'admin' else x end, x <> 'off');
    end loop;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZO1', 'ZZ Overview One', '{SELLER}', 'x', '0', 'x') returning id into s1;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZO2', 'ZZ Overview Two', '{SELLER}', 'x', '0', 'x') returning id into s2;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZO3', 'ZZ Overview Buyer', '{BUYER}', 'x', '0', 'x') returning id into buyer;
    insert into public.quality_grades (name) values ('ZZ Overview Grade') returning id into g;
    insert into public.transporters (name) values ('ZZ Overview Roadways') returning id into t1;
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);

    -- As on 31 Mar 2001. b1: 49 days old, we owe 20,000 more than the invoice. b2: exactly 30 days, over-billed by 20,000. b3: exactly 15 days, equal rates.
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (s1, g, '2001-02-10', 10, 'ZO1', 40, 42) returning id into b1;
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (s1, g, '2001-03-01', 10, 'ZO2', 40, 38) returning id into b2;
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (s1, g, '2001-03-16', 5, 'ZO3', 40, 40) returning id into b3;
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (s1, g, '2001-03-20', 2, 'ZO4', 40, null) returning id into b4;   -- no agreed rate: owed at the invoice rate, 80,000
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (s2, g, '2001-03-10', 4, 'ZO5', null, 30) returning id into b5;   -- no invoice
    insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values (buyer, g, '2001-03-05', 1, 'ZO6', 40, 50);                       -- a customer: not a purchase
    insert into public.party_rate_contracts (party_id, grade_id, start_date, end_date, actual_rate, over_billing_rate) values (s1, g, '2001-03-01', '2001-03-31', 38, 40);                              -- b2 matches, b3 does not

    insert into public.supplier_payments (party_id, kind, amount, paid_on, payment_mode, request_id) values
      (s1, 'PAYMENT', 100000, '2001-02-15', 'RTGS', gen_random_uuid()), (s1, 'PAYMENT', 50000, '2001-03-05', 'RTGS', gen_random_uuid()), (s2, 'PAYMENT', 150000, '2001-03-12', 'RTGS', gen_random_uuid());
    insert into public.supplier_payments (party_id, kind, amount, paid_on, payment_mode, request_id) values (s1, 'PAYMENT', 7000, '2001-02-20', 'Cash', gen_random_uuid()) returning id into pay;
    insert into public.supplier_payments (party_id, kind, amount, paid_on, payment_mode, request_id, reverses_id, reason) values (s1, 'REVERSAL', 7000, '2001-03-08', 'Cash', gen_random_uuid(), pay, 'typed twice');
    perform public.record_bill_payment(b1, 5000, '2001-03-07', 'RTGS', null, gen_random_uuid());
    perform public.record_bill_payment(b2, 8000, '2001-03-08', 'RTGS', null, gen_random_uuid());

    -- Trips. i3 has a transporter and freight. i5 has neither. i6 has freight but no transporter.
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type, transporter_id) values ('2001-03-16', s1, g, 5, 'INWARD', 'Completed', 'ZO3', 'C', t1) returning id into i3;
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type) values ('2001-03-10', s2, g, 4, 'INWARD', 'Completed', 'ZO5', 'NC') returning id into i5;
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type) values ('2001-03-18', s1, g, 7, 'INWARD', 'Completed', 'ZO7', 'C') returning id into i6;
    perform public.save_trip_freight(i3, 'US', 'PER_MT', 1000, 200, 100, 300);
    perform public.save_trip_freight(i6, 'US', 'PER_TRIP', 2000);
    insert into public.transporter_payments (transporter_id, kind, amount, paid_on, payment_mode, request_id) values (t1, 'PAYMENT', 1500, '2001-03-20', 'Cash', gen_random_uuid());

    execute 'set local role authenticated';
    execute $q$select public.get_director_financial_overview('2001-03-01', '2001-03-31')$q$ into j;
    execute $q$select public.get_director_financial_overview('2001-02-01', '2001-02-28')$q$ into feb;
    execute 'select public.get_director_financial_overview()' into now_;
    execute 'reset role';

    for x, want, got in
      select v.test, v.want, v.got from (values
        (1, 'Period', '2001-03-01 2001-03-31', concat(j->>'from', ' ', j->>'to')),
        (2, 'Purchases in March: bills and MT', '4 21.000', concat(j->'purchases'->>'bills', ' ', j->'purchases'->>'mt')),
        (3, 'Invoice value, and bills without an invoice rate', '680000.00 1', concat(j->'purchases'->>'invoice_value', ' ', j->'purchases'->>'no_invoice_rate')),
        (4, 'Agreed value, and bills without an agreed rate', '700000.00 1', concat(j->'purchases'->>'agreed_value', ' ', j->'purchases'->>'no_agreed_rate')),
        (5, 'Rate difference: pay and recover, never netted', '0.00 20000.00', concat((j->'variance'->>'to_pay')::numeric(14,2), ' ', j->'variance'->>'to_recover')),
        (6, 'Agreed = invoice + pay - recover + bills without an invoice - bills without an agreed rate', '700000.00 = 680000.00 + 0 - 20000.00 + 120000.00 - 80000.00',
            concat(j->'purchases'->>'agreed_value', ' = ', j->'purchases'->>'invoice_value', ' + ', (j->'variance'->>'to_pay')::numeric::float, ' - ', j->'variance'->>'to_recover', ' + ', j->'purchases'->>'agreed_without_invoice', ' - ', j->'purchases'->>'invoice_without_agreed')),
        (7, 'The customer''s bill is counted apart, not as a purchase', '1 10000.00 0', concat(j->'not_purchases'->>'bills', ' ', j->'not_purchases'->>'to_pay', ' ', (j->'not_purchases'->>'to_recover')::numeric::float)),
        (8, 'Paid in March: 2,00,000 less the 7,000 reversed in March; rate difference paid and received apart', '193000.00 5000.00 8000.00', concat(j->'paid'->>'suppliers', ' ', j->'paid'->>'diff_paid', ' ', j->'paid'->>'diff_received')),
        (9, 'Paid in February includes the 7,000 that was reversed later', '107000.00', feb->'paid'->>'suppliers'),
        (10, 'Net payable at 31 Mar: open bills, and the advance apart', '933000.00 4 30000.00', concat(j->'payable'->>'open_balance', ' ', j->'payable'->>'open_bills', ' ', j->'payable'->>'advance')),
        (11, 'Net payable at 28 Feb', '313000.00', feb->'payable'->>'open_balance'),
        (12, 'Aging: day 15, day 30 and day 49 fall in the right group', '0-15 280000.00 2 | 16-30 388000.00 1 | 30+ 265000.00 1',
            (select string_agg(concat(a->>'bucket', ' ', a->>'amount', ' ', a->>'bills'), ' | ' order by n) from jsonb_array_elements(j->'aging') with ordinality q(a, n))),
        (13, 'Top suppliers: only those we owe, with the age of the oldest bill', 'ZZ Overview One 933000.00 49',
            (select string_agg(concat(a->>'name', ' ', a->>'amount', ' ', a->>'oldest_days'), ' | ') from jsonb_array_elements(j->'top_suppliers') a)),
        (14, 'Top transporters', 'ZZ Overview Roadways 3500.00 15', (select string_agg(concat(a->>'name', ' ', a->>'amount', ' ', a->>'oldest_days'), ' | ') from jsonb_array_elements(j->'top_transporters') a)),
        (15, 'Freight: trips with a transporter, pending, no transporter, nothing entered', '1 3500.00 1 2000.00 1 4.000',
            concat(j->'freight'->>'trips', ' ', j->'freight'->>'pending', ' ', j->'freight'->>'no_transporter_trips', ' ', j->'freight'->>'no_transporter_amount', ' ', j->'freight'->>'no_freight_trips', ' ', j->'freight'->>'no_freight_mt')),
        (16, 'C, NC and Not set: bills, MT, invoice, agreed', 'C 1 5.000 200000.00 200000.00 | NC 1 4.000 null 120000.00 | NOT_SET 2 12.000 480000.00 380000.00',
            (select string_agg(concat(a->>'type', ' ', a->>'bills', ' ', a->>'mt', ' ', coalesce(a->>'invoice_value', 'null'), ' ', coalesce(a->>'agreed_value', 'null')), ' | ' order by n) from jsonb_array_elements(j->'types') with ordinality q(a, n))),
        (17, 'Six months, oldest first', '2000-10-01 2000-11-01 2000-12-01 2001-01-01 2001-02-01 2001-03-01', (select string_agg(a->>'month', ' ' order by n) from jsonb_array_elements(j->'trend') with ordinality q(a, n))),
        (18, 'January: nothing yet', '0 0 0', (select concat((a->>'invoice_value')::numeric::float, ' ', (a->>'paid')::numeric::float, ' ', (a->>'payable')::numeric::float) from jsonb_array_elements(j->'trend') a where a->>'month' = '2001-01-01')),
        (19, 'February: purchase, paid, owed at the end of the month', '400000.00 107000.00 313000.00', (select concat(a->>'invoice_value', ' ', a->>'paid', ' ', a->>'payable') from jsonb_array_elements(j->'trend') a where a->>'month' = '2001-02-01')),
        (20, 'March: purchase, paid, owed; the same as the cards', '680000.00 193000.00 933000.00 1', (select concat(a->>'invoice_value', ' ', a->>'paid', ' ', a->>'payable', ' ', a->>'no_agreed_rate') from jsonb_array_elements(j->'trend') a where a->>'month' = '2001-03-01')),
        (21, 'Attention: older than 30 days', '1 265000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'OVERDUE')),
        (22, 'Attention: rate differs from the contract', '1 200000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'MISMATCH')),
        (23, 'Attention: no contract (b1, b4, b5)', '3 620000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'NO_CONTRACT')),
        (24, 'Attention: type not set (b1, b2, b4)', '3 880000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'TYPE_NOT_SET')),
        (25, 'Attention: rate difference still to pay (20,000 - 5,000)', '1 15000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'DIFF_TO_PAY')),
        (26, 'Attention: over-billed, still to recover (20,000 - 8,000)', '1 12000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'DIFF_TO_RECOVER')),
        (27, 'Attention: no agreed rate, at its invoice value', '1 80000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'NO_AGREED_RATE')),
        (28, 'Attention: freight not entered has no amount, never 0', '1 null 4.000', (select concat(a->>'count', ' ', coalesce(a->>'amount', 'null'), ' ', a->>'mt') from jsonb_array_elements(j->'attention') a where a->>'key' = 'TRIP_NO_FREIGHT')),
        (29, 'Attention: trip without a transporter', '1 2000.00', (select concat(a->>'count', ' ', a->>'amount') from jsonb_array_elements(j->'attention') a where a->>'key' = 'TRIP_NO_TRANSPORTER')),
        (30, 'All ten kinds are listed, also when the count is 0', '10', jsonb_array_length(j->'attention')::text),
        (31, 'Books: the four checks agree', 'STOCK true | PAYABLE_AGING true | SUPPLIER_LEDGER true | TRANSPORT_LEDGER true', (select string_agg(concat(a->>'key', ' ', a->>'ok'), ' | ' order by n) from jsonb_array_elements(j->'checks') with ordinality q(a, n))),
        (32, 'Books: supplier ledger, both sides (933,000 owed - 30,000 advance)', '903000.00 903000.00', (select concat(a->>'left', ' ', a->>'right') from jsonb_array_elements(j->'checks') a where a->>'key' = 'SUPPLIER_LEDGER')),
        (33, 'Books: transport ledger, both sides (5,000 + 2,000 - 1,500)', '5500.00 5500.00', (select concat(a->>'left', ' ', a->>'right') from jsonb_array_elements(j->'checks') a where a->>'key' = 'TRANSPORT_LEDGER')),
        (34, 'No dates given: this month up to today', concat(date_trunc('month', public.ist_today())::date, ' ', public.ist_today()), concat(now_->>'from', ' ', now_->>'to')),
        (35, 'A period with no bills: no bills, and no invented values', '0 0 0', (select concat(q.o->'purchases'->>'bills', ' ', (q.o->'purchases'->>'invoice_value')::numeric::float, ' ', (q.o->'payable'->>'open_balance')::numeric::float) from (select public.get_director_financial_overview('2000-01-01', '2000-01-31') as o) q))
      ) v(o, test, want, got) order by v.o
    loop out := out || array[x, want, got]; end loop;

    -- The cards must equal the reports they open, on every bill in this copy up to today.
    k := public.get_supplier_aging();
    out := out || array['Today: net payable and advance = Supplier Ledger', concat(k->'totals'->>'open_balance', ' ', k->'totals'->>'advance'), concat(now_->'payable'->>'open_balance', ' ', now_->'payable'->>'advance')];
    k := public.get_transport_payment_summary();
    out := out || array['Today: freight pending = Transport Payments', k->'totals'->>'open_balance', now_->'freight'->>'pending'];
    out := out || array['Today: the difference left on each bill = the Billing page', (select concat(coalesce(sum(b.amount_left) filter (where b.direction = 'PAY'), 0)::float, ' ', coalesce(sum(b.amount_left) filter (where b.direction = 'RECEIVE'), 0)::float)
        from public.get_bill_balances() b join public.supplier_bill_scope() c on c.bill_id = b.bill_id and c.scope = 'SUPPLIER'),
      (select concat((max(a->>'amount') filter (where a->>'key' = 'DIFF_TO_PAY'))::numeric::float, ' ', (max(a->>'amount') filter (where a->>'key' = 'DIFF_TO_RECOVER'))::numeric::float) from jsonb_array_elements(now_->'attention') a)];
    out := out || array['March: variance with the customer''s bill = Rate Variance', (select concat(r.under_billed_total::float, ' ', r.over_billed_total::float) from public.get_rate_variance_summary('{"date_from":"2001-03-01","date_to":"2001-03-31"}') r),
      concat(((j->'variance'->>'to_pay')::numeric + (j->'not_purchases'->>'to_pay')::numeric)::float, ' ', (-(j->'variance'->>'to_recover')::numeric - (j->'not_purchases'->>'to_recover')::numeric)::float)];

    -- A rate difference payment reversed today: today's figures change, March stays as it was.
    perform public.reverse_bill_payment((select p.id from public.bill_payments p where p.bill_id = b2), 'wrong bill', gen_random_uuid());
    k := public.get_director_financial_overview();
    out := out || array['Reversing the 8,000 we got back: received falls by 8,000 today, and the books still agree', '-8000 0 4',
      concat(((k->'paid'->>'diff_received')::numeric - (now_->'paid'->>'diff_received')::numeric)::float, ' ', ((k->'paid'->>'diff_paid')::numeric - (now_->'paid'->>'diff_paid')::numeric)::float, ' ',
             (select count(*) from jsonb_array_elements(k->'checks') a where (a->>'ok')::boolean))];
    k := public.get_director_financial_overview('2001-03-01', '2001-03-31');
    out := out || array['... and March is unchanged', 'true', (k - 'as_at' = j - 'as_at')::text];

    -- Bad dates
    begin perform public.get_director_financial_overview('2001-03-31', '2001-03-01'); got := 'allowed'; exception when others then got := sqlstate; end;
    out := out || array['First date after the last date is refused', '22023', got];
    begin perform public.get_director_financial_overview('2001-03-31', public.ist_today() + 1); got := 'allowed'; exception when others then got := sqlstate; end;
    out := out || array['A date in the future is refused', '22023', got];

    -- Each check must be able to go red. The breakage is undone with everything else.
    update public.inventory_stocks set current_stock_kg = current_stock_kg + 5000 where quality_grade_id = g;
    j := public.get_director_financial_overview('2001-03-01', '2001-03-31');
    out := out || array['A wrong stored stock turns only STOCK red', 'STOCK', (select string_agg(a->>'key', ' ') from jsonb_array_elements(j->'checks') a where not (a->>'ok')::boolean)];
    out := out || array['... and is listed under attention with its MT', '1 5.000 null', (select concat(a->>'count', ' ', a->>'mt', ' ', coalesce(a->>'amount', 'null')) from jsonb_array_elements(j->'attention') a where a->>'key' = 'STOCK')];
    update public.inventory_stocks set current_stock_kg = current_stock_kg - 5000 where quality_grade_id = g;

    execute $q$create or replace function public.age_bucket(p_days int) returns text language sql immutable set search_path = public as 'select case when p_days <= 15 then ''0-15'' when p_days <= 30 then ''16-30'' else ''lost'' end'$q$;
    j := public.get_director_financial_overview('2001-03-01', '2001-03-31');
    out := out || array['Bills that fall out of the age groups turn only PAYABLE_AGING red', 'PAYABLE_AGING', (select string_agg(a->>'key', ' ') from jsonb_array_elements(j->'checks') a where not (a->>'ok')::boolean)];
    execute $q$create or replace function public.age_bucket(p_days int) returns text language sql immutable set search_path = public as 'select case when p_days <= 15 then ''0-15'' when p_days <= 30 then ''16-30'' else ''30+'' end'$q$;

    execute 'alter function public.supplier_bill_positions(date, uuid) rename to zz_real_positions';
    execute $q$create function public.supplier_bill_positions(p_as_on date, p_party uuid default null) returns table (bill_id uuid, party_id uuid, grade_id uuid, bill_date date, lorry_no text, qty_mt numeric, bill_rate numeric, agreed_rate numeric,
      invoice_value numeric, agreed_value numeric, diff_value numeric, diff_settled numeric, paid_chosen numeric, paid_oldest_first numeric, open_balance numeric, over_settled numeric, age_days int)
      language sql stable security definer set search_path = public as 'select * from public.zz_real_positions(p_as_on, p_party) z where z.lorry_no <> ''ZO3'''$q$;
    j := public.get_director_financial_overview('2001-03-01', '2001-03-31');
    out := out || array['A bill missing from the ledger turns only SUPPLIER_LEDGER red', 'SUPPLIER_LEDGER', (select string_agg(a->>'key', ' ') from jsonb_array_elements(j->'checks') a where not (a->>'ok')::boolean)];
    execute 'drop function public.supplier_bill_positions(date, uuid)';
    execute 'alter function public.zz_real_positions(date, uuid) rename to supplier_bill_positions';

    execute 'alter function public.transport_trip_positions(date) rename to zz_real_trips';
    execute $q$create function public.transport_trip_positions(p_as_on date) returns table (trip_id uuid, direction text, trip_date date, lorry_no text, party_id uuid, grade_id uuid, qty_mt numeric, transporter_id uuid, freight_id uuid, payer text,
      basis text, rate numeric, freight numeric, hamali numeric, weighment numeric, advance numeric, owed numeric, paid_chosen numeric, paid_oldest_first numeric, open_balance numeric, over_settled numeric, state text, age_days int)
      language sql stable security definer set search_path = public as 'select * from public.zz_real_trips(p_as_on) z where z.lorry_no <> ''ZO7'''$q$;
    j := public.get_director_financial_overview('2001-03-01', '2001-03-31');
    out := out || array['A trip missing from the ledger turns only TRANSPORT_LEDGER red', 'TRANSPORT_LEDGER', (select string_agg(a->>'key', ' ') from jsonb_array_elements(j->'checks') a where not (a->>'ok')::boolean)];

    -- Who may call it
    foreach x in array array['manager','accountant','auditor','operator','viewer','off','nobody'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', coalesce(ids->>x, gen_random_uuid()::text), 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin execute 'select public.get_director_financial_overview()' into j; got := 'allowed'; exception when others then got := sqlstate; end;
      execute 'reset role';
      out := out || array[case x when 'off' then 'an Admin whose login is switched off' when 'nobody' then 'someone with no profile' else x end || ' is refused', '42501', got];
    end loop;
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
    begin execute 'select public.get_director_financial_overview()' into j; got := 'allowed'; exception when others then got := sqlstate; end;
    execute 'reset role';
    out := out || array['a visitor who is not signed in is refused', '42501', got];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;

  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _do (test, expected, actual, verdict) values (out[i*3-2], out[i*3-1], out[i*3], case when out[i*3-1] is not distinct from out[i*3] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select n, test, expected, actual, verdict from _do order by n;
