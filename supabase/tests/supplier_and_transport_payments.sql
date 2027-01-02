-- Checks 20261231030000_supplier_payments.sql and 20261231040000_transport_payments.sql, with the ledger change after them:
-- a bill with no agreed rate is owed at its invoice rate. Without that change the rows about b4 and its 40,000 fail.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- Never set the marker on a live database. Everything is undone at the end. Every row must say PASS.
begin;
do $$ begin
  if current_setting('brs.offline_copy', true) is distinct from 'yes' or not coalesce(inet_client_addr() <<= inet '127.0.0.0/8' or inet_client_addr() = inet '::1', true) then
    raise exception 'STOP: this test is for an offline copy only. Nothing was changed.';
  end if;
end $$;

create temp table _r (n serial, test text, expected text, actual text) on commit drop;
create temp table _u (role text, uid uuid default gen_random_uuid()) on commit drop;
insert into _u (role) values ('admin'), ('manager'), ('accountant'), ('auditor'), ('operator'), ('viewer');
insert into auth.users (id) select uid from _u;
insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) select uid, 'T ' || role, 't-' || role || '@example.invalid', role, true from _u;
create function pg_temp.run(p_role text, p_sql text) returns text language plpgsql as $$
declare got text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select uid from _u where role = p_role), 'role', 'authenticated')::text, true);
  begin
    set local role authenticated; execute p_sql into got; reset role;
  exception when others then got := 'refused: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims', '', true);
  return got;
end $$;
create function pg_temp.t(p_test text, p_expected text, p_actual text) returns void language sql as $$ insert into _r (test, expected, actual) values (p_test, p_expected, p_actual) $$;
create function pg_temp.day(p int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date - p $$;
create function pg_temp.q(p uuid) returns text language sql as $$ select quote_literal(p) || '::uuid' $$;

-- Made-up records. b1 over-billed, b2 under-billed, b3 no invoice rate, b4 no agreed rate (owed at the invoice rate: 40 x 1,000 kg = 40,000), b7 neither rate, b5 belongs to a dispatch, b6 is a buyer's.
create temp table _i (k text primary key, id uuid default gen_random_uuid()) on commit drop;
insert into _i (k) values ('s'), ('c'), ('g'), ('b1'), ('b2'), ('b3'), ('b4'), ('b5'), ('b6'), ('b7'), ('x'), ('i1'), ('i2'), ('i3'), ('i4'), ('d1'), ('i5');
create function pg_temp.i(p text) returns uuid language sql as $$ select id from _i where k = p $$;
insert into public.parties (id, code, name, types, contact_person, phone, city) values (pg_temp.i('s'), 'ZZS', 'ZZ Seller', '{SELLER}', 'x', '0', 'x'), (pg_temp.i('c'), 'ZZB', 'ZZ Buyer', '{BUYER}', 'x', '0', 'x');
insert into public.quality_grades (id, name) values (pg_temp.i('g'), 'ZZ Pay Grade');
insert into public.transporters (id, name) values (pg_temp.i('x'), 'ZZ Carrier');
insert into public.inventory_transactions (id, transaction_date, party_id, quality_grade_id, lorry_number, weight_mt, transporter_id) values
  (pg_temp.i('i1'), pg_temp.day(40), pg_temp.i('s'), pg_temp.i('g'), 'QXI1', 10, pg_temp.i('x')), (pg_temp.i('i2'), pg_temp.day(5), pg_temp.i('s'), pg_temp.i('g'), 'QXI2', 20, pg_temp.i('x')),
  (pg_temp.i('i3'), pg_temp.day(5), pg_temp.i('s'), pg_temp.i('g'), 'QXI3', 8, null), (pg_temp.i('i4'), pg_temp.day(5), pg_temp.i('s'), pg_temp.i('g'), 'QXI4', 9, pg_temp.i('x')),
  (pg_temp.i('i5'), pg_temp.day(5), pg_temp.i('s'), pg_temp.i('g'), 'QXI5', 1, pg_temp.i('x'));
insert into public.dispatch_records (id, dispatch_date, quality_grade_id, lorry_no, bill_wt_mt, party_id, purchase_bill_no, outward_bill_no, transporter_id)
  values (pg_temp.i('d1'), pg_temp.day(20), pg_temp.i('g'), 'QXD1', 5, pg_temp.i('c'), '', 'ZZ-D1', pg_temp.i('x'));
select set_config('request.jwt.claims', json_build_object('sub', (select uid from _u where role = 'admin'), 'role', 'authenticated')::text, true) \g /dev/null
insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, quantity_mt, actual_rate, bill_rate, dispatch_id) values
  (pg_temp.i('b1'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(40), 10, 40, 42, null), (pg_temp.i('b2'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(20), 10, 42, 40, null),
  (pg_temp.i('b3'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(5), 5, 30, null, null), (pg_temp.i('b4'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(5), 1, null, 40, null),
  (pg_temp.i('b5'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(20), 5, 40, 40, pg_temp.i('d1')), (pg_temp.i('b6'), pg_temp.i('c'), pg_temp.i('g'), pg_temp.day(5), 5, 40, 40, null);
select set_config('request.jwt.claims', '', true) \g /dev/null

create function pg_temp.age(p_key text, p_more text default '') returns text language sql as $$
  select pg_temp.run('admin', 'select public.get_supplier_aging(p_party_id => ' || pg_temp.q(pg_temp.i('s')) || p_more || ')->''totals''->>' || quote_literal(p_key)) $$;
create function pg_temp.pay(p_amount text, p_bills text default '{}', p_req uuid default gen_random_uuid(), p_day int default 0, p_party text default 's') returns text language sql as $$
  select pg_temp.run('admin', format('select public.record_supplier_payment(%s, %s, %L, ''RTGS'', null, null, %L, %L)', pg_temp.q(pg_temp.i(p_party)), p_amount, pg_temp.day(p_day), p_bills, p_req)) $$;
create function pg_temp.open(p_bill text) returns text language sql as $$ select open_balance::text from public.supplier_bill_positions(pg_temp.day(0), pg_temp.i('s')) where bill_id = pg_temp.i(p_bill) $$;

-- A. Supplier: starting figures ---------------------------------------------------------------------------------------------
select pg_temp.t('A agreed value = agreed rate x kg', '970000.00', pg_temp.age('agreed_value')) \g /dev/null
select pg_temp.t('A invoice value', '860000.00', pg_temp.age('invoice_value')) \g /dev/null
select pg_temp.t('A bill with no agreed rate is counted, not taken as 0', '1', pg_temp.age('no_agreed_rate')) \g /dev/null
select pg_temp.t('A bill with no invoice rate is counted', '1', pg_temp.age('no_invoice_rate')) \g /dev/null
select pg_temp.t('A difference to pay', '20000.00', pg_temp.age('diff_to_pay')) \g /dev/null
select pg_temp.t('A difference to recover, apart', '20000.00', pg_temp.age('diff_to_recover')) \g /dev/null
select pg_temp.t('A 0-15 / 16-30 / 30+', '190000.00 / 420000.00 / 400000.00', pg_temp.age('to_15') || ' / ' || pg_temp.age('to_30') || ' / ' || pg_temp.age('over_30')) \g /dev/null
select pg_temp.t('A bucket edges 0 15 16 30 31', '0-15 0-15 16-30 16-30 30+', concat_ws(' ', public.age_bucket(0), public.age_bucket(15), public.age_bucket(16), public.age_bucket(30), public.age_bucket(31))) \g /dev/null
select pg_temp.t('A dispatch bill left out and counted', '1', pg_temp.run('admin', 'select public.get_supplier_aging(p_party_id => ' || pg_temp.q(pg_temp.i('s')) || ')->''checks''->>''dispatch_bills''')) \g /dev/null
select pg_temp.t('A buyer bill left out and named', '["ZZ Buyer"]', pg_temp.run('admin', 'select public.get_supplier_aging(p_party_id => ' || pg_temp.q(pg_temp.i('c')) || ')->''checks''->>''customers''')) \g /dev/null

-- B. Spreading payments --------------------------------------------------------------------------------------------------------
select pg_temp.t('B pay 1,00,000 for b3', 'saved', case when pg_temp.pay('100000', '{' || pg_temp.i('b3') || '}') !~ 'refused' then 'saved' end) \g /dev/null
select pg_temp.t('B the chosen bill goes first, not the oldest', '50000.00 / 400000.00', pg_temp.open('b3') || ' / ' || pg_temp.open('b1')) \g /dev/null
select pg_temp.t('B pay 4,50,000 with no bill chosen', 'saved', case when pg_temp.pay('450000') !~ 'refused' then 'saved' end) \g /dev/null
select pg_temp.t('B it fills the oldest first, then the next', '0.00 / 370000.00 / 50000.00', pg_temp.open('b1') || ' / ' || pg_temp.open('b2') || ' / ' || pg_temp.open('b3')) \g /dev/null
select pg_temp.t('B paying the difference on b2 lowers what is owed', '440000.00', case when pg_temp.run('accountant', format('select public.record_bill_payment(%s, 20000, %L, ''RTGS'', null, gen_random_uuid())', pg_temp.q(pg_temp.i('b2')), pg_temp.day(0))) !~ 'refused' then pg_temp.age('open_balance') end) \g /dev/null
select pg_temp.t('B getting the difference back on b1 raises it', '460000.00', case when pg_temp.run('accountant', format('select public.record_bill_payment(%s, 20000, %L, ''RTGS'', null, gen_random_uuid())', pg_temp.q(pg_temp.i('b1')), pg_temp.day(0))) !~ 'refused' then pg_temp.age('open_balance') end) \g /dev/null
select pg_temp.t('B an overpayment is an advance, not a minus balance', '0.00 / 40000.00', case when pg_temp.pay('500000', '{}', '00000000-0000-4000-8000-0000000000aa') !~ 'refused' then pg_temp.age('open_balance') || ' / ' || pg_temp.age('advance') end) \g /dev/null
select pg_temp.t('B ledger closing = open - advance', '-40000.00', pg_temp.run('admin', 'select public.get_supplier_ledger(' || pg_temp.q(pg_temp.i('s')) || ')->>''closing''')) \g /dev/null
select pg_temp.t('B last running balance = closing', '-40000.00', pg_temp.run('admin', 'select public.get_supplier_ledger(' || pg_temp.q(pg_temp.i('s')) || ')->''entries''->-1->>''balance''')) \g /dev/null
select pg_temp.t('B reversal puts it back', '460000.00 / 0.00', case when pg_temp.run('admin', format('select public.reverse_supplier_payment(%L, ''typed twice'', gen_random_uuid())', (select id from public.supplier_payments where request_id = '00000000-0000-4000-8000-0000000000aa'))) !~ 'refused' then pg_temp.age('open_balance') || ' / ' || pg_temp.age('advance') end) \g /dev/null
select pg_temp.t('B buckets add up to the open balance', pg_temp.age('open_balance'), (pg_temp.age('to_15')::numeric + pg_temp.age('to_30')::numeric + pg_temp.age('over_30')::numeric)::text) \g /dev/null
select pg_temp.t('B as on 10 days ago: only what was known then', '820000.00', pg_temp.age('open_balance', ', p_as_on => pg_temp.day(10)')) \g /dev/null
select pg_temp.t('B the bucket filter does not move money', '90000.00', pg_temp.age('open_balance', ', p_bucket => ''0-15''')) \g /dev/null
select pg_temp.t('B the advance is empty under a bill filter', null, pg_temp.age('advance', ', p_bucket => ''0-15''')) \g /dev/null
select pg_temp.t('B "Not set" filter finds all four bills', '4', pg_temp.age('bills', ', p_bill_type => ''NOT_SET''')) \g /dev/null
select pg_temp.t('B ledger from 10 days ago opens with the older bills', '820000.00', pg_temp.run('admin', format('select public.get_supplier_ledger(%s, pg_temp.day(10))->>''opening''', pg_temp.q(pg_temp.i('s'))))) \g /dev/null

-- C. Refusals ---------------------------------------------------------------------------------------------------------------------
select pg_temp.t('C bill with no agreed rate: paid at its invoice rate', 'saved 39990.00', case when pg_temp.pay('10', '{' || pg_temp.i('b4') || '}', '00000000-0000-4000-8000-0000000000cc') !~ 'refused' then 'saved ' || pg_temp.open('b4') end) \g /dev/null
select pg_temp.run('admin', format('select public.reverse_supplier_payment(%L, ''test'', gen_random_uuid())', (select id from public.supplier_payments where request_id = '00000000-0000-4000-8000-0000000000cc'))) \g /dev/null
insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, quantity_mt, actual_rate, bill_rate) values (pg_temp.i('b7'), pg_temp.i('s'), pg_temp.i('g'), pg_temp.day(5), 1, null, null);
select pg_temp.t('C bill with neither rate', 'refused: A chosen bill has no agreed or invoice rate. Enter a rate first.', pg_temp.pay('10', '{' || pg_temp.i('b7') || '}')) \g /dev/null
select pg_temp.t('C dispatch bill', 'refused: A chosen bill is not a purchase bill of this supplier.', pg_temp.pay('10', '{' || pg_temp.i('b5') || '}')) \g /dev/null
select pg_temp.t('C another party''s bill', 'refused: A chosen bill is not a purchase bill of this supplier.', pg_temp.pay('10', '{' || pg_temp.i('b6') || '}')) \g /dev/null
select pg_temp.t('C a buyer', 'refused: This party is a customer, not a supplier.', pg_temp.pay('10', '{}', gen_random_uuid(), 0, 'c')) \g /dev/null
select pg_temp.t('C too little for the chosen bills', 'refused: The amount does not reach every chosen bill. Choose fewer bills.', pg_temp.pay('10', '{' || pg_temp.i('b1') || ',' || pg_temp.i('b2') || '}')) \g /dev/null
select pg_temp.t('C zero', 'refused: Enter an amount above 0.', pg_temp.pay('0')) \g /dev/null
select pg_temp.t('C NaN', 'refused: Enter an amount above 0.', pg_temp.pay('''NaN''')) \g /dev/null
select pg_temp.t('C tomorrow', 'refused: The payment date cannot be in the future.', pg_temp.pay('10', '{}', gen_random_uuid(), -1)) \g /dev/null
select pg_temp.t('C the same form twice is one payment', 'same', case when pg_temp.pay('7', '{}', '00000000-0000-4000-8000-0000000000bb') = pg_temp.pay('7', '{}', '00000000-0000-4000-8000-0000000000bb') then 'same' end) \g /dev/null
select pg_temp.t('C the same form with another amount', 'refused: This form was already used for another payment. Close it and open it again.', pg_temp.pay('8', '{}', '00000000-0000-4000-8000-0000000000bb')) \g /dev/null
select pg_temp.t('C reversing twice', 'refused: This payment is already reversed.', pg_temp.run('admin', format('select public.reverse_supplier_payment(%L, ''again'', gen_random_uuid())', (select id from public.supplier_payments where request_id = '00000000-0000-4000-8000-0000000000aa')))) \g /dev/null
create function pg_temp.owner(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'done'; exception when others then return 'refused: ' || sqlerrm; end $$;
select pg_temp.t('C even the owner cannot edit: ' || q, 'refused: Payment history cannot be changed or deleted.', pg_temp.owner(q))
  from unnest(array['update public.supplier_payments set amount = 1', 'delete from public.supplier_payment_bills', 'truncate public.supplier_payment_bills']) q \g /dev/null
select pg_temp.t('C a supplier with payments cannot be deleted', 'refused', left(pg_temp.owner('delete from public.parties where id = ' || pg_temp.q(pg_temp.i('s'))), 7)) \g /dev/null

-- D. Transport ----------------------------------------------------------------------------------------------------------------------
create function pg_temp.fr(p_trip text, p_rest text) returns text language sql as $$ select pg_temp.run('admin', 'select public.save_trip_freight(' || pg_temp.q(pg_temp.i(p_trip)) || ', ' || p_rest || ')') $$;
create function pg_temp.f(p_trip text) returns uuid language sql as $$ select id from public.trip_freight where pg_temp.i(p_trip) in (inward_id, dispatch_id) $$;
create function pg_temp.tr(p_path text, p_more text default '') returns text language sql as $$
  select pg_temp.run('admin', 'select public.get_transport_payment_summary(p_search => ''QX''' || p_more || ')#>>' || quote_literal(p_path)) $$;
create function pg_temp.tpay(p_amount text, p_trips text default '{}') returns text language sql as $$
  select pg_temp.run('admin', format('select public.record_transporter_payment(%s, %s, pg_temp.day(0), ''Cash'', null, null, %L, gen_random_uuid())', pg_temp.q(pg_temp.i('x')), p_amount, p_trips)) $$;
create function pg_temp.topen(p_trip text) returns text language sql as $$ select open_balance::text || ' ' || state from public.transport_trip_positions(pg_temp.day(0)) where trip_id = pg_temp.i(p_trip) $$;
select pg_temp.t('D freight saved: ' || k, 'saved', case when pg_temp.fr(k, v) !~ 'refused' then 'saved' end) from (values ('i1', '''US'', ''PER_MT'', 500, 200, 100, 300'), ('d1', '''US'', ''PER_TRIP'', 3000'), ('i2', '''SUPPLIER'''), ('i3', '''US'', ''PER_TRIP'', 1000')) v(k, v) \g /dev/null
-- PART, because the advance already paid some of it.
select pg_temp.t('D per MT: 500 x 10 + 200 + 100 - 300', '5000.00 PART', pg_temp.topen('i1')) \g /dev/null
select pg_temp.t('D per trip', '3000.00 PENDING', pg_temp.topen('d1')) \g /dev/null
select pg_temp.t('D only trips we pay for count', '8000.00', pg_temp.tr('{totals,open_balance}')) \g /dev/null
select pg_temp.t('D supplier-paid trip is counted apart', '1', pg_temp.tr('{not_ours,trips}')) \g /dev/null
select pg_temp.t('D no transporter: shown apart with its money', '1 / 1000.00', pg_temp.tr('{unassigned,trips}') || ' / ' || pg_temp.tr('{unassigned,open_balance}')) \g /dev/null
select pg_temp.t('D no freight entered: counted, never 0', '2', pg_temp.tr('{missing,trips}')) \g /dev/null
select pg_temp.t('D pay 4,000 for d1: rest goes to the oldest', '0.00 PAID / 4000.00 PART', case when pg_temp.tpay('4000', '{' || pg_temp.f('d1') || '}') !~ 'refused' then pg_temp.topen('d1') || ' / ' || pg_temp.topen('i1') end) \g /dev/null
select pg_temp.t('D direction filter', '0.00', pg_temp.tr('{totals,open_balance}', ', p_direction => ''Dispatch''')) \g /dev/null
select pg_temp.t('D from 30 days ago: older money still shown', '0.00 / 4000.00', pg_temp.tr('{totals,open_balance}', ', p_from => pg_temp.day(30)') || ' / ' || pg_temp.tr('{totals,older_open}', ', p_from => pg_temp.day(30)')) \g /dev/null
select pg_temp.t('D correcting the weight corrects the freight', '5000.00 PART', case when pg_temp.owner('update public.inventory_transactions set weight_mt = 12 where id = ' || pg_temp.q(pg_temp.i('i1'))) = 'done' then pg_temp.topen('i1') end) \g /dev/null
select pg_temp.t('D ledger closing', '5000.00', pg_temp.run('admin', 'select public.get_transport_trip_ledger(' || pg_temp.q(pg_temp.i('x')) || ')->>''closing''')) \g /dev/null
select pg_temp.t('D overpaying is kept as extra paid', '1000.00', case when pg_temp.tpay('6000') !~ 'refused' then pg_temp.run('admin', 'select public.get_transport_payment_summary(p_transporter_id => ' || pg_temp.q(pg_temp.i('x')) || ')#>>''{totals,extra_paid}''') end) \g /dev/null
select pg_temp.t('D advance above the freight', 'refused: The advance is more than the freight and charges.', pg_temp.fr('i5', '''US'', ''PER_MT'', 10, 0, 0, 11')) \g /dev/null
select pg_temp.t('D money on a trip somebody else pays', 'refused: Leave the amounts empty when somebody else pays the freight.', pg_temp.fr('i5', '''CUSTOMER'', ''PER_TRIP'', 10')) \g /dev/null
select pg_temp.t('D pay for a trip we do not pay for', 'refused: A chosen trip is not one we pay this transporter for.', pg_temp.tpay('10', '{' || pg_temp.f('i2') || '}')) \g /dev/null
select pg_temp.t('D change the payer after a payment', 'refused: A payment was recorded for this trip. Reverse it first.', pg_temp.fr('d1', '''SUPPLIER''')) \g /dev/null
select pg_temp.t('D remove freight after a payment', 'refused: A payment was recorded for this trip. Reverse it first.', pg_temp.run('admin', format('select public.remove_trip_freight(%L, ''x'')::text', pg_temp.f('d1')))) \g /dev/null
select pg_temp.t('D remove freight with no payment', '', pg_temp.run('admin', format('select public.remove_trip_freight(%L, ''wrong trip'')::text', pg_temp.f('i3')))) \g /dev/null
select pg_temp.t('D every save and removal is logged', '4 0 1', (select concat_ws(' ', count(*) filter (where action = 'CREATE'), count(*) filter (where action = 'UPDATE'), count(*) filter (where action = 'REMOVE')) from public.trip_freight_log)) \g /dev/null
select pg_temp.t('D an entry with freight cannot be deleted', 'refused', left(pg_temp.owner('delete from public.inventory_transactions where id = ' || pg_temp.q(pg_temp.i('i1'))), 7)) \g /dev/null
select pg_temp.t('D nothing about freight reaches audit_logs', '0', (select count(*)::text from public.audit_logs where entity ~ 'freight|transporter_pay|supplier_pay')) \g /dev/null

-- E. Only Admin, for every function and every table ----------------------------------------------------------------------------------------
create temp table _c (f text) on commit drop;
insert into _c values ('public.record_supplier_payment(null,1,current_date,''Cash'',null,null,null,gen_random_uuid())'), ('public.reverse_supplier_payment(null,''x'',gen_random_uuid())'), ('public.get_supplier_aging()'),
  ('public.get_supplier_ledger(null)'), ('public.save_trip_freight(null,''US'')'), ('public.remove_trip_freight(null,''x'')::text'), ('public.record_transporter_payment(null,1,current_date,''Cash'',null,null,null,gen_random_uuid())'),
  ('public.reverse_transporter_payment(null,''x'',gen_random_uuid())'), ('public.get_transport_payment_summary()'), ('public.get_transport_trip_ledger()');
select pg_temp.t('E ' || u.role || ' ' || split_part(c.f, '(', 1), 'refused: FORBIDDEN: Admin only.', pg_temp.run(u.role, 'select ' || c.f)) from _u u, _c c where u.role <> 'admin' \g /dev/null
select pg_temp.t('E ' || u.role || ' reads ' || t, case when u.role = 'admin' then 'rows' else 'nothing' end, pg_temp.run(u.role, 'select case when count(*) > 0 then ''rows'' else ''nothing'' end from public.' || t))
  from _u u, unnest(array['supplier_payments', 'supplier_payment_bills', 'trip_freight', 'trip_freight_log', 'transporter_payments', 'transporter_payment_trips']) t \g /dev/null
select pg_temp.t('E admin cannot write past the functions: ' || t, 'refused: permission denied for table ' || t, pg_temp.run('admin', 'insert into public.' || t || ' default values returning 1'))
  from unnest(array['supplier_payments', 'supplier_payment_bills', 'trip_freight', 'trip_freight_log', 'transporter_payments', 'transporter_payment_trips']) t \g /dev/null
select pg_temp.t('E inner function closed: ' || p.proname, 'false', (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))::text) from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('require_admin', 'supplier_bill_positions', 'supplier_bill_scope', 'supplier_difference_moves', 'party_buys_only', 'age_bucket', 'transport_trip_positions', 'money_records_append_only') \g /dev/null
select pg_temp.t('E visitors cannot call any of them', '0', (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and p.proname ~ 'supplier|transport|freight')) \g /dev/null

select n, test, expected, actual from _r where expected is distinct from actual order by n;
select count(*) filter (where expected is not distinct from actual) as pass, count(*) filter (where expected is distinct from actual) as fail from _r;
rollback;
