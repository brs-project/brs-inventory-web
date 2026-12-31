-- Checks 20261231020000_stock_source_and_bill_type.sql.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- The Supabase SQL Editor has neither. Never set the marker on a live database.
-- Everything is done inside one sub-transaction and undone; it returns one results table.
-- Before the migration most rows say FAIL. After it every row must say PASS.

drop table if exists pg_temp._st;
create temp table _st (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}'; roles text[] := array['admin','manager','accountant','auditor','operator','viewer'];
  u uuid[]; ids jsonb := '{}'; p uuid; ga uuid; gb uuid; gc uuid; e uuid; e2 uuid; d uuid; b uuid; got text; r record; x text;
begin
  -- Hard stop, before anything is written. It is outside the block below, so nothing can swallow it.
  if current_setting('brs.offline_copy', true) is distinct from 'yes'
     or not coalesce(inet_client_addr() <<= inet '127.0.0.0/8' or inet_client_addr() = inet '::1', true) then
    raise exception 'STOP: this test is for an offline copy only. Nothing was changed.';
  end if;

  begin
    foreach x in array roles loop
      e := gen_random_uuid(); ids := ids || jsonb_build_object(x, e);
      insert into auth.users (id) values (e);
      insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (e, 'T ' || x, 't-' || x || '@example.invalid', x, true);
    end loop;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZT0', 'ZZ Test Supplier', '{supplier}', 'x', '0', 'x') returning id into p;
    insert into public.quality_grades (name) values ('ZZ Test Grade A') returning id into ga;
    insert into public.quality_grades (name) values ('ZZ Test Grade B') returning id into gb;
    insert into public.quality_grades (name) values ('ZZ Test Grade C') returning id into gc;

    -- A. Opening stock and adjustments reach the dispatch block ------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.stock_opening_balances (grade_id, opening_mt, as_of) values (ga, 10, current_date);
    execute 'reset role';
    select current_stock_mt::text into got from public.inventory_stocks where quality_grade_id = ga;
    out := out || array['A opening balance of 10 reaches the stored figure', '10.000', got];
    begin
      insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
        values (current_date, p, ga, 6, 'ZZT', 'ZZT-1', '', 'dispatched') returning id into d; got := 'accepted';
    exception when others then got := sqlerrm; end;
    out := out || array['A 6 of 10 opening stock can go out', 'accepted', got];
    insert into public.stock_adjustments (grade_id, qty_delta_mt, reason_code) values (ga, 2, 'COUNT_CORRECTION');
    begin
      insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
        values (current_date, p, ga, 6.001, 'ZZT', 'ZZT-2', '', 'dispatched'); got := 'accepted';
    exception when others then got := sqlerrm; end;
    out := out || array['A 6.001 of the 6 left is refused', 'OVER_DISPATCH: Only 6 MT of this grade is in stock.', got];

    -- B. A wrong stored figure cannot let a dispatch out ----------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'operator', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update public.inventory_stocks set current_stock_kg = 500000 where quality_grade_id = ga;
    begin
      insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
        values (current_date, p, ga, 100, 'ZZT', 'ZZT-3', '', 'dispatched'); got := 'accepted';
    exception when others then got := 'refused'; end;
    execute 'reset role';
    out := out || array['B an operator raises the stored figure to 500, then sends 100', 'refused', got];

    -- C. Stock below zero is kept, and does not hide later receipts --------------------------------------------------------
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type)
      values (current_date, p, gb, 20, 'INWARD', 'Completed', 'ZZC', 'NC') returning id into e;
    insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
      values (current_date, p, gb, 15, 'ZZT', 'ZZT-4', '', 'dispatched') returning id into d;
    -- 20261231070000 now refuses this change. Such stock can still exist in old data, so its rule is switched off for this one line.
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions disable trigger zz_inward_stock_guard; end if;
    update public.inventory_transactions set weight_mt = 5 where id = e;
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions enable trigger zz_inward_stock_guard; end if;
    select current_stock_mt::text into got from public.inventory_stocks where quality_grade_id = gb;
    out := out || array['C 20 in, 15 out, then the 20 corrected to 5', '-10.000', got];
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number)
      values (current_date, p, gb, 12, 'INWARD', 'Completed', 'ZZC2') returning id into e2;
    begin
      insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status)
        values (current_date, p, gb, 12, 'ZZT', 'ZZT-5', '', 'dispatched'); got := 'accepted';
    exception when others then got := sqlerrm; end;
    out := out || array['C 12 more comes in: only 2 may go out', 'OVER_DISPATCH: Only 2 MT of this grade is in stock.', got];
    -- The same: old data only.
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions disable trigger zz_inward_stock_guard; end if;
    update public.inventory_transactions set status = 'Cancelled' where id = e2;
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions enable trigger zz_inward_stock_guard; end if;
    begin update public.dispatch_records set bill_wt_mt = 14 where id = d; got := 'accepted'; exception when others then got := 'refused'; end;
    out := out || array['C below zero: lowering a dispatch weight', 'accepted', got];
    begin update public.dispatch_records set bill_wt_mt = 14.5 where id = d; got := 'accepted'; exception when others then got := 'refused'; end;
    out := out || array['C below zero: raising a dispatch weight', 'refused', got];
    begin insert into public.stock_adjustments (grade_id, qty_delta_mt, reason_code) values (gb, 4, 'COUNT_CORRECTION'); got := 'accepted'; exception when others then got := 'refused'; end;
    out := out || array['C below zero: an adjustment that adds stock', 'accepted', got];
    begin insert into public.stock_adjustments (grade_id, qty_delta_mt, reason_code) values (gb, -1, 'LOSS'); got := 'accepted'; exception when others then got := 'refused'; end;
    out := out || array['C below zero: an adjustment that removes stock', 'refused', got];

    -- D. Who sees what -----------------------------------------------------------------------------------------------------
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number)
      values (current_date, p, gc, 4, 'INWARD', 'Completed', 'ZZD');
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);   -- only an Admin may save an agreed rate
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate) values (p, gc, 1, 'ZZD1', 30, 40), (p, gc, 3, 'ZZD2', 30, 44);
    foreach x in array roles loop
      perform set_config('request.jwt.claims', json_build_object('sub', ids->>x, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        execute 'select closing_mt || '' / '' || coalesce(avg_cost::text, ''null'') || '' / '' || coalesce(stock_value::text, ''null'') from public.get_stock_summary() where grade_id = $1' into got using gc;
      exception when others then got := 'missing or refused'; end;
      out := out || array['D ' || x || ': weight / cost / value', case when x = 'admin' then '4.000 / 43.00 / 172000.00' else '4.000 / null / null' end, got];
      begin execute 'select count(*)::text from public.stock_ledger()' into got; exception when others then got := 'refused'; end;
      out := out || array['D ' || x || ' calls the internal formula', 'refused', got];
      execute 'reset role';
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin execute 'select count(*)::text from public.get_stock_summary()' into got; exception when others then got := sqlstate; end;
    out := out || array['D someone with no role', '42501', got];
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin execute 'select closing_mt || '' '' || coalesce(stock_value::text, ''null'') from public.get_stock_summary() where grade_id = $1' into got using gb; exception when others then got := sqlerrm; end;
    out := out || array['D admin: a grade below zero is shown, with no value', '-5.000 null', got];
    execute 'reset role';

    -- E. Bill type -----------------------------------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', '', true);
    -- entries: X1 = NC; X2 = blank type; X3 = one NC and one C; no lorry = NC
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type) values
      ('2020-01-01', p, gc, 1, 'INWARD', 'Completed', 'ZZ X1', 'NC'), ('2020-01-01', p, gc, 1, 'INWARD', 'Completed', 'ZZX2', null),
      ('2020-01-01', p, gc, 1, 'INWARD', 'Completed', 'ZZX3', 'NC'), ('2020-01-01', p, gc, 1, 'INWARD', 'Completed', 'ZZX3', 'C'),
      ('2020-01-01', p, gc, 1, 'INWARD', 'Completed', '', 'NC');
    for r in select * from (values ('zzx1', 'NC'), ('ZZX2', 'not set: BLANK'), ('ZZX3', 'not set: NO_ENTRY'), ('ZZX4', 'not set: NO_ENTRY'), (' ', 'not set: NO_ENTRY')) v(l, want) loop
      insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate, bill_date) values (p, gc, 1, r.l, 30, 40, '2020-01-01') returning id into b;
      begin execute 'select coalesce(bill_type, ''not set: '' || bill_type_reason) from public.v_rate_variance_rows where id = $1' into got using b; exception when others then select coalesce(bill_type, 'not set') into got from public.v_rate_variance_rows where id = b; end;
      out := out || array['E unlinked bill, lorry "' || r.l || '"', r.want, got];
    end loop;
    -- a link wins over a look-alike, even when the linked entry is blank; and a linked entry is not lent to another bill
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type)
      values ('2020-01-02', p, gc, 1, 'INWARD', 'Completed', 'ZZOTHER', 'C') returning id into e;
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, bill_type)
      values ('2020-01-02', p, gc, 1, 'INWARD', 'Completed', 'ZZX5', 'NC') returning id into e2;
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate, bill_date) values (p, gc, 1, 'ZZX5', 30, 40, '2020-01-02') returning id into b;
    insert into public.bill_tickets (bill_id, inward_id, link_source) values (b, e, 'CONFIRMED_BY_PERSON');
    select coalesce(bill_type, 'not set') into got from public.v_rate_variance_rows where id = b;
    out := out || array['E linked to a C entry, looks like an NC entry', 'C', got];
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate, bill_date) values (p, gc, 1, 'ZZOTHER', 30, 40, '2020-01-02') returning id into b;
    select coalesce(bill_type, 'not set') into got from public.v_rate_variance_rows where id = b;
    out := out || array['E another bill looks like that already linked entry', 'not set', got];
    -- filters
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    for r in select * from (values ('NC', 1), ('C', 1), ('NOT_SET', 5), ('NO_ENTRY', 4), ('BLANK', 1), ('rubbish', 0)) v(f, want) loop
      select row_count::text into got from public.get_rate_variance_summary(jsonb_build_object('party_id', p, 'date_to', '2020-01-02', 'bill_type', r.f));
      out := out || array['E filter ' || r.f, r.want::text, got];
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'manager', 'role', 'authenticated')::text, true);
    select count(*)::text into got from public.get_rate_variance_report('{"bill_type":"NOT_SET"}'::jsonb);
    out := out || array['E a manager gets no variance rows', '0', got];
    execute 'reset role';

    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then out := out || array['the test itself stopped', 'no error', sqlerrm]; end if;
  end;
  execute 'reset role';
  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _st (test, expected, actual, verdict) values (out[3*i-2], out[3*i-1], out[3*i], case when out[3*i] is not distinct from out[3*i-1] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select n, test, expected, actual, verdict from _st order by n;
