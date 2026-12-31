-- Checks 20261231050000_stock_reconciliation.sql.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- The Supabase SQL Editor has neither. Never set the marker on a live database.
-- Everything is done inside one sub-transaction and undone; it returns one results table. Every row must say PASS.

drop table if exists pg_temp._sr;
create temp table _sr (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}'; ids jsonb := '{}'; e uuid; p uuid; buyer uuid; ga uuid; gb uuid; gc uuid; gd uuid; ge uuid; got text; want text; x text; j jsonb; a jsonb; i int;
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
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZR0', 'ZZ Recon Supplier', '{supplier}', 'x', '0', 'x') returning id into p;
    insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZR1', 'ZZ Recon Buyer', '{customer}', 'x', '0', 'x') returning id into buyer;
    insert into public.quality_grades (name) values ('ZZ Recon A') returning id into ga;   -- everything, with early entries
    insert into public.quality_grades (name) values ('ZZ Recon B') returning id into gb;   -- stored figure changed by hand
    insert into public.quality_grades (name) values ('ZZ Recon C') returning id into gc;   -- no stored figure
    insert into public.quality_grades (name) values ('ZZ Recon D') returning id into gd;   -- below zero
    insert into public.quality_grades (name) values ('ZZ Recon E') returning id into ge;   -- stored figure changed the other way

    perform set_config('request.jwt.claims', json_build_object('sub', ids->>'admin', 'role', 'authenticated')::text, true);
    -- A: opening 10 (1 Jun) + 5 before + 20 on the day + 7 after - 4 out after - 2 out before + 1.5 - 0.25 = 37.250. Draft and cancelled do not count.
    insert into public.stock_opening_balances (grade_id, opening_mt, as_of) values (ga, 10, '2026-06-01');
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number) values
      ('2026-05-31', p, ga, 5, 'INWARD', 'Completed', 'Z1'), ('2026-06-01', p, ga, 20, 'INWARD', 'Completed', 'Z2'), ('2026-06-02', p, ga, 7, 'INWARD', 'Completed', 'Z3'),
      ('2026-05-01', p, ga, 100, 'INWARD', 'Draft', 'Z4'), ('2026-05-01', p, ga, 100, 'INWARD', 'Cancelled', 'Z5');
    insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status) values
      ('2026-06-03', buyer, ga, 4, 'Z', 'ZZR-1', '', 'dispatched'), ('2026-05-30', buyer, ga, 2, 'Z', 'ZZR-2', '', 'dispatched'), ('2026-05-30', buyer, ga, 9, 'Z', 'ZZR-3', '', 'cancelled');
    insert into public.stock_adjustments (grade_id, qty_delta_mt, reason_code) values (ga, 1.5, 'TOP_UP'), (ga, -0.25, 'SHRINKAGE');
    -- Cost: (1 MT at 40 + 3 MT at 44) / 4 = 43.00. The unrated bill and the buyer's bill must not change it.
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate) values
      (p, ga, 1, 'Z1', 30, 40), (p, ga, 3, 'Z2', 30, 44), (p, ga, 50, 'Z3', 30, null), (buyer, ga, 50, 'Z4', 30, 99);
    insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number) values
      (current_date, p, gb, 8, 'INWARD', 'Completed', 'Z6'), (current_date, p, gc, 3, 'INWARD', 'Completed', 'Z7'), (current_date, p, gd, 6, 'INWARD', 'Completed', 'Z8'), (current_date, p, ge, 8, 'INWARD', 'Completed', 'Z9');
    update public.inventory_stocks set current_stock_kg = 13000 where quality_grade_id = gb;
    update public.inventory_stocks set current_stock_kg = 3000 where quality_grade_id = ge;
    delete from public.inventory_stocks where quality_grade_id = gc;
    insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status) values (current_date, buyer, gd, 6, 'Z', 'ZZR-4', '', 'dispatched');
    -- 20261231070000 now refuses this change. Such stock can still exist in old data, so its rule is switched off for this one line.
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions disable trigger zz_inward_stock_guard; end if;
    update public.inventory_transactions set weight_mt = 4 where quality_grade_id = gd;
    if exists (select 1 from pg_trigger where tgname = 'zz_inward_stock_guard') then alter table public.inventory_transactions enable trigger zz_inward_stock_guard; end if;
    insert into public.bill_settlements (party_id, quality_grade_id, quantity_mt, lorry_no, bill_rate, actual_rate) values (p, gd, 1, 'Z8', 30, 40);

    execute 'set local role authenticated';
    execute 'select public.get_stock_reconciliation()' into j; a := j;
    execute 'reset role';
    for x, got, want in
      with r as (select v from jsonb_array_elements(j->'rows') v)
      select t.test, t.actual, t.expected from (
        select 1 as o, 'A opening + inward - out + adjustments' as test, '10.000 + 32.000 - 6.000 + 1.250 = 37.250' as expected, (select concat(v->>'opening_mt', ' + ', v->>'inward_mt', ' - ', v->>'out_mt', ' + ', v->>'adjustments_mt', ' = ', v->>'computed_mt') from r where v->>'grade_id' = ga::text) as actual
        union all select 2, 'A stored figure, difference, status', '37.250 0 MATCH', (select concat(v->>'system_mt', ' ', (v->>'difference_mt')::numeric::float, ' ', v->>'status') from r where v->>'grade_id' = ga::text)
        union all select 3, 'A entries dated before the opening: 5 in and 2 out, not the ones on the day', '2 / 3.000 / 2026-06-01', (select concat(v->>'early_entries', ' / ', v->>'early_net_mt', ' / ', v->>'opening_as_of') from r where v->>'grade_id' = ga::text)
        union all select 4, 'A average cost and value (37,250 kg x 43)', '43.00 / 1601750.00', (select concat(v->>'avg_cost', ' / ', v->>'stock_value') from r where v->>'grade_id' = ga::text)
        union all select 5, 'B stored figure 5 too high', '8.000 13.000 5 DIFFERENT', (select concat(v->>'computed_mt', ' ', v->>'system_mt', ' ', (v->>'difference_mt')::numeric::float, ' ', v->>'status') from r where v->>'grade_id' = gb::text)
        union all select 6, 'B no purchases: cost is empty, not 0', 'null null', (select concat(coalesce(v->>'avg_cost', 'null'), ' ', coalesce(v->>'stock_value', 'null')) from r where v->>'grade_id' = gb::text)
        union all select 7, 'C no stored figure: empty, not 0', '3.000 null null NO_RECORD', (select concat(v->>'computed_mt', ' ', coalesce(v->>'system_mt', 'null'), ' ', coalesce(v->>'difference_mt', 'null'), ' ', v->>'status') from r where v->>'grade_id' = gc::text)
        union all select 8, 'D below zero is shown as it is, and has no value', '-2.000 40.00 null MATCH', (select concat(v->>'computed_mt', ' ', v->>'avg_cost', ' ', coalesce(v->>'stock_value', 'null'), ' ', v->>'status') from r where v->>'grade_id' = gd::text)
        union all select 9, 'E stored figure 5 too low', '-5 DIFFERENT', (select concat((v->>'difference_mt')::numeric::float, ' ', v->>'status') from r where v->>'grade_id' = ge::text)
        union all select 10, 'Every grade is listed once', (select count(*)::text from public.quality_grades), (select concat(count(distinct v->>'grade_id')) from r)
        union all select 11, 'Total computed = the dashboard''s total stock', (select round(sum(closing_mt), 3)::text from public.stock_ledger()), j->'totals'->>'computed_mt'
        union all select 12, 'Totals = the sum of the rows', (select concat(sum((v->>'opening_mt')::numeric), ' ', sum((v->>'inward_mt')::numeric), ' ', sum((v->>'out_mt')::numeric), ' ', sum((v->>'adjustments_mt')::numeric), ' ', sum((v->>'system_mt')::numeric), ' ', sum((v->>'stock_value')::numeric)) from r),
                         concat(j->'totals'->>'opening_mt', ' ', j->'totals'->>'inward_mt', ' ', j->'totals'->>'out_mt', ' ', j->'totals'->>'adjustments_mt', ' ', j->'totals'->>'system_mt', ' ', j->'totals'->>'stock_value')
        union all select 13, 'B, C and E are counted, although +5 and -5 cancel out', (select count(*)::text from r where v->>'status' <> 'MATCH'), j->'totals'->>'not_matching'
        union all select 14, 'Counts agree with the rows: below zero, early, not valued', (select concat(count(*) filter (where (v->>'computed_mt')::numeric < 0), ' ', count(*) filter (where (v->>'early_entries')::int > 0), ' ', count(*) filter (where (v->>'computed_mt')::numeric <> 0 and v->>'stock_value' is null)) from r),
                         concat(j->'totals'->>'below_zero', ' ', j->'totals'->>'with_early_entries', ' ', j->'totals'->>'not_valued')
        union all select 15, 'Cost and value = the existing stock summary, on every grade', '0', (select count(*)::text from public.get_stock_summary() s join r on r.v->>'grade_id' = s.grade_id::text where (r.v->>'avg_cost')::numeric is distinct from s.avg_cost or (r.v->>'stock_value')::numeric is distinct from s.stock_value)
      ) t order by t.o
    loop out := out || array[x, want, got]; end loop;
    -- Test 13 must really see all three
    out := out || array['B, C and E are among the not matching', 'true', ((j->'totals'->>'not_matching')::int >= 3)::text];

    foreach x in array array['manager','auditor','accountant','operator','viewer','off'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', ids->>x, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      j := null;
      begin execute 'select public.get_stock_reconciliation()' into j; got := 'allowed'; exception when others then got := sqlstate; end;
      execute 'reset role';
      out := out || array[x || case x when 'off' then ' (an Admin whose login is switched off)' else '' end, case when x in ('manager', 'auditor') then 'allowed' else '42501' end, got];
      if x in ('manager', 'auditor') then
        out := out || array[x || ': same weights as Admin', 'true', ((select jsonb_agg(v - 'avg_cost' - 'stock_value') from jsonb_array_elements(j->'rows') v) = (select jsonb_agg(v - 'avg_cost' - 'stock_value') from jsonb_array_elements(a->'rows') v))::text];
        out := out || array[x || ': rows with any cost or value', '0', (select count(*)::text from jsonb_array_elements(j->'rows') v where v->'avg_cost' <> 'null'::jsonb or v->'stock_value' <> 'null'::jsonb or not (v ? 'avg_cost') or not (v ? 'stock_value'))];
        out := out || array[x || ': total value and count of not valued', 'null null', concat(j->'totals'->'stock_value', ' ', j->'totals'->'not_valued')];
      end if;
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin execute 'select public.get_stock_reconciliation()' into j; got := 'allowed'; exception when others then got := sqlstate; end;
    execute 'reset role';
    out := out || array['someone with no profile', '42501', got];
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
    begin execute 'select public.get_stock_reconciliation()' into j; got := 'allowed'; exception when others then got := sqlstate; end;
    execute 'reset role';
    out := out || array['a visitor who is not signed in', '42501', got];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;

  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _sr (test, expected, actual, verdict) values (out[i*3-2], out[i*3-1], out[i*3], case when out[i*3-1] is not distinct from out[i*3] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select n, test, expected, actual, verdict from _sr order by n;
