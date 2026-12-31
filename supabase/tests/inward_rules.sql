-- Checks 20261231070000_inward_rules.sql.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- The Supabase SQL Editor has neither. Never set the marker on a live database.
-- Everything is done inside one sub-transaction and undone; it returns one results table. Every row must say PASS.
-- Two people at the same moment: inward_rules_together.sh.

drop table if exists pg_temp._ir;
create temp table _ir (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}'; ids jsonb := '{}'; e uuid; p uuid; buyer uuid; g uuid; h uuid; a uuid; b uuid; d uuid; c uuid; o uuid; r uuid; i int; x text; t record; got text; n int;
  used constant text := '23505 This slip number was already used, maybe by a cancelled or deleted entry. Enter a different number.';
  low constant text := 'Stock cannot go below zero. This takes ';
begin
  -- Hard stop, before anything is written. It is outside the block below, so nothing can swallow it.
  if current_setting('brs.offline_copy', true) is distinct from 'yes'
     or not coalesce(inet_client_addr() <<= inet '127.0.0.0/8' or inet_client_addr() = inet '::1', true) then
    raise exception 'STOP: this test is for an offline copy only. Nothing was changed.';
  end if;

  begin
    foreach x in array array['manager','operator'] loop
      e := gen_random_uuid(); ids := ids || jsonb_build_object(x, e);
      insert into auth.users (id) values (e);
      insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (e, 'T ' || x, 't-' || x || '@example.invalid', x, true);
    end loop;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZI0', 'ZZ Rules Supplier', '{supplier}', 'x', '0', 'x') returning id into p;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZI1', 'ZZ Rules Buyer', '{customer}', 'x', '0', 'x') returning id into buyer;
    insert into public.quality_grades (name) values ('ZZ Grade A') returning id into g;
    insert into public.quality_grades (name) values ('ZZ Grade B') returning id into h;
    -- Grade A: 10 + 2 in, 9 out = 3 in stock. The draft (5) and the cancelled entry (4) do not count. Grade B: 1 in stock.
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, invoice_no) values (p, g, 10, 'Completed', 'ZA', 'WB-ZZ-1') returning id into a;
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, invoice_no) values (p, g, 2, 'Completed', 'ZB', 'WB-ZZ-2') returning id into b;
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, invoice_no) values (p, g, 5, 'Draft', 'ZD', null) returning id into d;
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, invoice_no) values (p, g, 4, 'Cancelled', 'ZC', 'WB-ZZ-4') returning id into c;
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, invoice_no) values (p, h, 1, 'Completed', 'ZH', 'WB-ZZ-5');
    insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status, lorry_number, transaction_type, invoice_no) values (p, h, 0, 'Draft', 'ZO', 'OUTWARD', 'WB-ZZ-1') returning id into o;
    insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status) values (current_date, buyer, g, 9, 'Z', 'ZZI-1', '', 'dispatched') returning id into r;

    -- Each change is tried by the named person and then undone. "saved | A | B" is the stored stock of both grades straight after it.
    for t in select * from (values
      -- Slip numbers
      ('slip: a new number is saved', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1.5, ''WB-ZZ-9'')', p, g), 'saved | 4.500 | 1.000'),
      ('slip: a used number is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, ''WB-ZZ-1'')', p, g), used),
      ('slip: a cancelled entry keeps its number', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, ''WB-ZZ-4'')', p, g), used),
      ('slip: small letters and spaces do not make it new', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, '' wb-zz-1 '')', p, g), used),
      ('slip: an edit cannot take another entry''s number', 'operator', format('update public.inventory_transactions set invoice_no = ''WB-ZZ-1'' where id = %L', b), used),
      ('slip: entries without a number are still allowed', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%1$L, %2$L, 1, null), (%1$L, %2$L, 1, ''''), (%1$L, %2$L, 1, '' '')', p, g), 'saved | 6.000 | 1.000'),
      ('slip: a deleted entry''s number is not given out again', 'manager', format('delete from public.inventory_transactions where id = %L; insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, ''WB-ZZ-2'')', b, p, g), used),
      ('slip: a deleted cancelled entry''s number neither', 'manager', format('delete from public.inventory_transactions where id = %L; insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, ''wb-zz-4'')', c, p, g), used),
      ('slip: a number an entry was corrected away from neither', 'operator', format('update public.inventory_transactions set invoice_no = ''WB-ZZ-8'' where id = %L; insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%L, %L, 1, ''WB-ZZ-2'')', b, p, g), used),
      ('slip: the same entry can go back to its own earlier number', 'operator', format('update public.inventory_transactions set invoice_no = ''WB-ZZ-8'' where id = %1$L; update public.inventory_transactions set invoice_no = ''WB-ZZ-2'' where id = %1$L', b), 'saved | 3.000 | 1.000'),
      ('slip: two new entries with one number, saved together', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%1$L, %2$L, 1, ''WB-ZZ-9''), (%1$L, %2$L, 1, ''WB-ZZ-9'')', p, g), used),
      ('slip: an outward entry turned into Inward cannot bring a used number', 'operator', format('update public.inventory_transactions set transaction_type = ''INWARD'', weight_mt = 1 where id = %L', o), used),
      ('slip: a refused save does not use up its number', 'operator', format('do $x$ begin insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%1$L, %2$L, 0, ''WB-ZZ-9''); exception when check_violation then null; end $x$; insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, invoice_no) values (%1$L, %2$L, 1, ''WB-ZZ-9'')', p, g), 'saved | 4.000 | 1.000'),
      ('used numbers: an operator can read them', 'operator', 'select 1 from public.inward_slip_numbers where slip_no = ''WB-ZZ-4''', 'saved | 3.000 | 1.000'),
      ('used numbers: nobody can remove one', 'manager', 'delete from public.inward_slip_numbers', '42501 permission denied for table inward_slip_numbers'),
      ('used numbers: nobody can change one', 'manager', 'update public.inward_slip_numbers set slip_no = ''X''', '42501 permission denied for table inward_slip_numbers'),
      ('used numbers: nobody can add one by hand', 'operator', 'insert into public.inward_slip_numbers (slip_no, inward_id) values (''X'', gen_random_uuid())', '42501 permission denied for table inward_slip_numbers'),
      -- Weight
      ('weight: 0 is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt) values (%L, %L, 0)', p, g), '23514 weight'),
      ('weight: below 0 is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt) values (%L, %L, -1)', p, g), '23514 weight'),
      ('weight: 0.0004 is stored as 0.000, so it is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt) values (%L, %L, 0.0004)', p, g), '23514 weight'),
      ('weight: not a number is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt) values (%L, %L, ''NaN'')', p, g), '23514 weight'),
      ('weight: left out is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id) values (%L, %L)', p, g), '23514 weight'),
      ('weight: a draft of 0 is refused', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, status) values (%L, %L, 0, ''Draft'')', p, g), '23514 weight'),
      ('weight: an edit to 0 is refused', 'operator', format('update public.inventory_transactions set weight_mt = 0 where id = %L', d), '23514 weight'),
      ('weight: 0.001 is saved', 'operator', format('insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt) values (%L, %L, 0.001)', p, g), 'saved | 3.001 | 1.000'),
      -- Stock, refused (3.000 in stock)
      ('stock: weight 10 to 6.999', 'operator', format('update public.inventory_transactions set weight_mt = 6.999 where id = %L', a), low || '3.001 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: cancel', 'operator', format('update public.inventory_transactions set status = ''Cancelled'' where id = %L', a), low || '10.000 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: back to draft', 'operator', format('update public.inventory_transactions set status = ''Draft'' where id = %L', a), low || '10.000 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: grade change', 'operator', format('update public.inventory_transactions set quality_grade_id = %L where id = %L', h, a), low || '10.000 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: delete', 'manager', format('delete from public.inventory_transactions where id = %L', a), low || '10.000 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: turned into an outward entry (2 in becomes 2 out)', 'operator', format('update public.inventory_transactions set transaction_type = ''OUTWARD'' where id = %L', b), low || '4.000 MT of ZZ Grade A out, but only 3.000 MT is in stock.'),
      ('stock: two deletes at once count together', 'manager', format('delete from public.inventory_transactions where id in (%L, %L)', a, b), low || '%'),
      -- Stock, allowed
      ('stock: weight 10 to 7 leaves exactly 0', 'operator', format('update public.inventory_transactions set weight_mt = 7 where id = %L', a), 'saved | 0.000 | 1.000'),
      ('stock: a higher weight', 'operator', format('update public.inventory_transactions set weight_mt = 12 where id = %L', a), 'saved | 5.000 | 1.000'),
      ('stock: cancel 2 of 3', 'operator', format('update public.inventory_transactions set status = ''Cancelled'' where id = %L', b), 'saved | 1.000 | 1.000'),
      ('stock: delete 2 of 3', 'manager', format('delete from public.inventory_transactions where id = %L', b), 'saved | 1.000 | 1.000'),
      ('stock: move 2 of 3 to another grade', 'operator', format('update public.inventory_transactions set quality_grade_id = %L where id = %L', h, b), 'saved | 1.000 | 3.000'),
      ('stock: complete a draft', 'operator', format('update public.inventory_transactions set status = ''Completed'' where id = %L', d), 'saved | 8.000 | 1.000'),
      ('stock: delete a draft', 'manager', format('delete from public.inventory_transactions where id = %L', d), 'saved | 3.000 | 1.000'),
      ('stock: delete a cancelled entry', 'manager', format('delete from public.inventory_transactions where id = %L', c), 'saved | 3.000 | 1.000'),
      ('stock: change only the lorry and party', 'operator', format('update public.inventory_transactions set lorry_number = ''ZNEW'', party_id = %L where id = %L', p, a), 'saved | 3.000 | 1.000'),
      ('stock: after the dispatch is cancelled, the entry can be', 'operator', format('update public.dispatch_records set status = ''cancelled'' where id = %L; update public.inventory_transactions set status = ''Cancelled'' where id = %L', r, a), 'saved | 2.000 | 1.000'),
      -- The other guards still answer
      ('dispatch: over-dispatch is still refused', 'operator', format('update public.dispatch_records set bill_wt_mt = 13 where id = %L', r), 'OVER_DISPATCH: Only 12 MT of this grade is in stock.'),
      ('delete: an operator still cannot', 'operator', format('delete from public.inventory_transactions where id = %L', b), 'nothing changed'),
      -- Emptying the tables
      ('empty the entries table', 'manager', 'truncate public.inventory_transactions cascade', '42501 permission denied for table inventory_transactions'),
      ('empty the stock table', 'manager', 'truncate public.inventory_stocks', '42501 permission denied for table inventory_stocks')
    ) v (test, who, sql, want) loop
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', ids->>t.who, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
        execute t.sql;
        get diagnostics n = row_count;
        execute 'reset role';
        got := case when n = 0 then 'nothing changed' else (select concat('saved | ', (select current_stock_mt from public.inventory_stocks where quality_grade_id = g), ' | ', (select current_stock_mt from public.inventory_stocks where quality_grade_id = h))) end;
        raise exception 'undo' using errcode = 'ZZ998';
      exception
        when sqlstate 'ZZ998' then null;
        when others then
          got := case when sqlstate = '23514' and sqlerrm like '%"inventory_transactions_inward_weight_check"' then '23514 weight'
                      when sqlstate = '23514' then sqlerrm else sqlstate || ' ' || sqlerrm end;
          if t.want like '%\%' and got like t.want then got := t.want; end if;
      end;
      out := out || array[t.test, t.want, got];
    end loop;

    -- A grade that is already below zero (old data): it can be put right, but not made worse.
    alter table public.inventory_transactions disable trigger user;
    update public.inventory_transactions set weight_mt = 1 where id = a;   -- 1 + 2 - 9 = -6
    alter table public.inventory_transactions enable trigger user;
    begin update public.inventory_transactions set weight_mt = 3 where id = a; got := 'saved'; exception when others then got := sqlerrm; end;
    out := out || array['below zero already: a higher weight is saved', 'saved', got];
    begin update public.inventory_transactions set weight_mt = 2 where id = a; got := 'saved'; exception when others then got := sqlerrm; end;
    out := out || array['below zero already: a lower weight is refused', low || '1.000 MT of ZZ Grade A out, but only 0.000 MT is in stock.', got];
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute 'select count(*)::text from public.inward_slip_numbers' into got;
    execute 'reset role';
    out := out || array['used numbers: someone with no role sees none', '0', got];
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
    begin execute 'select count(*)::text from public.inward_slip_numbers' into got; exception when others then got := sqlstate; end;
    execute 'reset role';
    out := out || array['used numbers: a visitor who is not signed in', '42501', got];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;

  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _ir (test, expected, actual, verdict) values (out[i*3-2], out[i*3-1], out[i*3], case when out[i*3-1] is not distinct from out[i*3] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select n, test, expected, actual, verdict from _ir order by n;
