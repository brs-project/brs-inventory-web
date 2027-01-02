-- The books must agree, for many suppliers, transporters and grades at once: age groups add up to Net Payable, every ledger closes on
-- the figure in its report, the grades add up to Yard Stock, and all of it equals the bills and payments added up here.
-- Checks the functions of 20261231020000 to 20261231060000.
-- OFFLINE COPY ONLY. It refuses to run unless the connection comes from the database's own machine AND carries this marker:
--   docker exec -i -e PGOPTIONS='-c brs.offline_copy=yes' <container> psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 < this file
-- The Supabase SQL Editor has neither. Never set the marker on a live database.
-- Made-up records, the same on every run. Everything is undone; it returns one results table. Every row must say PASS.

set jit = off;   -- with it on, compiling makes this take a minute instead of two seconds
drop table if exists pg_temp._ba;
create temp table _ba (n serial, test text, expected text, actual text, verdict text);

do $$
declare
  out text[] := '{}'; x text; got text; want text; e uuid := gen_random_uuid(); s uuid[]; c uuid[]; g uuid[]; ids uuid[]; id_ uuid; r record; a record; j jsonb; k jsonb; day date; today date; i int;
  wrong int[] := '{0,0,0,0,0,0,0,0,0,0}'; seen int[] := '{0,0}'; advances int := 0; groups_ int[] := '{0,0,0}'; opening numeric;
begin
  -- Hard stop, before anything is written. It is outside the block below, so nothing can swallow it.
  if current_setting('brs.offline_copy', true) is distinct from 'yes'
     or not coalesce(inet_client_addr() <<= inet '127.0.0.0/8' or inet_client_addr() = inet '::1', true) then
    raise exception 'STOP: this test is for an offline copy only. Nothing was changed.';
  end if;

  begin
    today := public.ist_today();
    perform setseed(0.42);
    insert into auth.users (id) values (e);
    insert into public.user_profiles (auth_user_id, full_name, email, role, is_active) values (e, 'T books', 't-books@example.invalid', 'admin', true);
    perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
    for i in 1 .. 6 loop
      insert into public.parties (code, name, types, contact_person, phone, city) values ('ZZB' || i, 'ZZ Books Supplier ' || i, '{SELLER}', 'x', '0', 'x') returning id into id_; s := s || id_;
    end loop;
    for i in 1 .. 4 loop
      insert into public.transporters (name) values ('ZZ Books Roadways ' || i) returning id into id_; c := c || id_;
      insert into public.quality_grades (name) values ('ZZ Books Grade ' || i) returning id into id_; g := g || id_;
    end loop;

    -- 120 bills over 60 days. One in nine has no agreed rate, one in seven no invoice rate. Odd weights, so rounding matters.
    for i in 1 .. 120 loop
      insert into public.bill_settlements (party_id, quality_grade_id, bill_date, quantity_mt, lorry_no, bill_rate, actual_rate) values
        (s[1 + i % 6], g[1 + i % 4], today - (i * 7) % 60, round((1 + random() * 24)::numeric, 3), 'ZB' || i,
         case when i % 7 <> 0 then round((30 + random() * 15)::numeric, 2) end, case when i % 9 <> 0 then round((30 + random() * 15)::numeric, 2) end);
    end loop;
    -- Supplier payments: 5 each, every other one for a chosen bill. The first supplier is paid far too much. Every fourth payment is reversed today.
    for i in 1 .. 30 loop
      ids := '{}';
      if i % 2 = 0 then select coalesce(array_agg(b.bill_id), '{}') into ids from (select bill_id from public.supplier_bill_positions(today, s[1 + i % 6]) where open_balance > 0 and age_days >= 20 order by lorry_no limit 1) b; end if;
      id_ := public.record_supplier_payment(s[1 + i % 6], case when i % 6 = 0 then 9000000 else round((10000 + random() * 400000)::numeric, 2) end, today - (i * 5) % 18, 'Cash', null, null, ids, gen_random_uuid());
      if i % 4 = 0 then perform public.reverse_supplier_payment(id_, 'made up', gen_random_uuid()); end if;
    end loop;
    -- Part of the rate difference paid or received on 20 bills
    for r in select b.id, abs(b.rtgs_amount) as left_, b.bill_date from public.bill_settlements b where b.party_id = any (s) and abs(b.rtgs_amount) > 100 order by b.lorry_no limit 20 loop
      perform public.record_bill_payment(r.id, round(r.left_ / 3, 2), r.bill_date, 'Cash', null, gen_random_uuid());
    end loop;
    -- 80 trips in and 20 out, with a transporter on most and freight on most, then 12 transporter payments
    for i in 1 .. 80 loop
      insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number, transporter_id) values
        (today - (i * 7) % 60, s[1 + i % 6], g[1 + i % 4], round((2 + random() * 20)::numeric, 3), 'INWARD', 'Completed', 'ZT' || i, case when i % 10 <> 0 then c[1 + i % 4] end) returning id into id_;
      if i % 8 <> 0 then perform public.save_trip_freight(id_, 'US', case when i % 3 = 0 then 'PER_TRIP' else 'PER_MT' end, round((400 + random() * 900)::numeric, 2), 150, 50, 100); end if;
    end loop;
    for i in 1 .. 20 loop
      insert into public.inventory_transactions (transaction_date, party_id, quality_grade_id, weight_mt, transaction_type, status, lorry_number) values
        (today - i, s[1 + i % 6], g[1 + i % 4], round((1 + random() * 3)::numeric, 3), 'OUTWARD', 'Completed', 'ZX' || i);
      if i <= 4 then insert into public.stock_adjustments (grade_id, qty_delta_mt, reason_code) values (g[i], case when i % 2 = 0 then 1.125 else -0.375 end, case when i % 2 = 0 then 'TOP_UP' else 'SHRINKAGE' end); end if;
    end loop;
    for i in 1 .. 12 loop
      id_ := public.record_transporter_payment(c[1 + i % 4], case when i % 4 = 0 then 900000 else round((1000 + random() * 20000)::numeric, 2) end, today - i, 'Cash', null, null, '{}', gen_random_uuid());
      if i % 5 = 0 then perform public.reverse_transporter_payment(id_, 'made up', gen_random_uuid()); end if;
    end loop;

    foreach day in array array[today, today - 7, today - 16, today - 31] loop
      -- Suppliers
      j := public.get_supplier_aging(p_as_on => day, p_limit => 1000);
      if (j->'totals'->>'to_15')::numeric + (j->'totals'->>'to_30')::numeric + (j->'totals'->>'over_30')::numeric is distinct from (j->'totals'->>'open_balance')::numeric
         or (select sum((v->>'open_balance')::numeric) from jsonb_array_elements(j->'rows') v) is distinct from (j->'totals'->>'open_balance')::numeric then wrong[1] := wrong[1] + 1; end if;
      for a in select * from jsonb_to_recordset(j->'rows') as v(party_id uuid, open_balance numeric, advance numeric, to_15 numeric, to_30 numeric, over_30 numeric) loop
        seen[1] := seen[1] + 1; advances := advances + (a.advance > 0)::int;
        groups_ := array[groups_[1] + (a.to_15 > 0)::int, groups_[2] + (a.to_30 > 0)::int, groups_[3] + (a.over_30 > 0)::int];
        if a.to_15 + a.to_30 + a.over_30 is distinct from a.open_balance then wrong[2] := wrong[2] + 1; end if;
        -- Money goes to open bills first, so an advance is never below 0 and never exists beside an open bill.
        if (a.advance >= 0 and a.open_balance >= 0 and least(a.advance, a.open_balance) = 0) is not true then wrong[10] := wrong[10] + 1; end if;
        k := public.get_supplier_ledger(a.party_id, null, day);
        if (k->>'closing')::numeric is distinct from a.open_balance - a.advance then wrong[3] := wrong[3] + 1; end if;
        if (k->'entries'->-1->>'balance')::numeric is distinct from (k->>'closing')::numeric then wrong[4] := wrong[4] + 1; end if;
        -- Starting later must not change where it ends: opening + what is listed = closing.
        k := public.get_supplier_ledger(a.party_id, day - 10, day);
        select coalesce(sum((v->>'change')::numeric), 0) into opening from jsonb_array_elements(k->'entries') v;
        if (k->>'opening')::numeric + opening is distinct from (k->>'closing')::numeric or (k->>'closing')::numeric is distinct from a.open_balance - a.advance then wrong[5] := wrong[5] + 1; end if;
        -- The same figure from the tables, without any of the report functions. With no agreed rate the invoice rate counts.
        if (select coalesce(sum(round(coalesce(b.actual_rate, b.bill_rate) * b.quantity_mt * 1000, 2)), 0) from public.bill_settlements b where b.party_id = a.party_id and b.bill_date <= day)
         - (select coalesce(sum(case p.kind when 'PAYMENT' then p.amount else -p.amount end), 0) from public.supplier_payments p where p.party_id = a.party_id and p.paid_on <= day)
         - (select coalesce(sum(p.amount * sign(b.actual_rate - b.bill_rate) * case p.kind when 'PAYMENT' then 1 else -1 end), 0) from public.bill_payments p join public.bill_settlements b on b.id = p.bill_id
             where b.party_id = a.party_id and b.bill_date <= day and p.paid_on <= day)
         is distinct from a.open_balance - a.advance and a.party_id = any (s) then wrong[6] := wrong[6] + 1; end if;
      end loop;
      -- Transporters
      j := public.get_transport_payment_summary(p_to => day);
      if (j->'totals'->>'to_15')::numeric + (j->'totals'->>'to_30')::numeric + (j->'totals'->>'over_30')::numeric is distinct from (j->'totals'->>'open_balance')::numeric then wrong[7] := wrong[7] + 1; end if;
      for a in select * from jsonb_to_recordset(j->'rows') as v(transporter_id uuid, open_balance numeric, extra_paid numeric, to_15 numeric, to_30 numeric, over_30 numeric) loop
        seen[2] := seen[2] + 1; advances := advances + (a.extra_paid > 0)::int;
        if a.to_15 + a.to_30 + a.over_30 is distinct from a.open_balance then wrong[8] := wrong[8] + 1; end if;
        if (public.get_transport_trip_ledger(a.transporter_id, null, day)->>'closing')::numeric is distinct from a.open_balance - a.extra_paid then wrong[9] := wrong[9] + 1; end if;
      end loop;
      j := public.get_director_financial_overview(day, day);
      k := public.get_supplier_aging(p_as_on => day);
      out := out || array[format('%s days ago: Director Overview net payable, its age groups and Supplier Ledger agree', today - day), concat_ws(' ', k->'totals'->>'open_balance', k->'totals'->>'open_balance'),
        concat_ws(' ', j->'payable'->>'open_balance', (select sum((v->>'amount')::numeric) from jsonb_array_elements(j->'aging') v))];
    end loop;

    for x, want, got in
      select v.t, v.w, v.g from (values
        (1, 'Suppliers: the age groups, and the rows, add up to Net Payable', '0 wrong', wrong[1] || ' wrong'),
        (2, 'Each supplier: 0-15 + 16-30 + 30+ = net payable', '0 wrong', wrong[2] || ' wrong'),
        (3, 'Each supplier: ledger closing = net payable less advance', '0 wrong', wrong[3] || ' wrong'),
        (4, 'Each supplier: the last running balance = closing', '0 wrong', wrong[4] || ' wrong'),
        (5, 'Each supplier: opening + entries of the last 10 days = the same closing', '0 wrong', wrong[5] || ' wrong'),
        (6, 'Each supplier: closing = bills less payments, added up from the tables', '0 wrong', wrong[6] || ' wrong'),
        (7, 'Transporters: the age groups add up to pending freight', '0 wrong', wrong[7] || ' wrong'),
        (8, 'Each transporter: the age groups add up', '0 wrong', wrong[8] || ' wrong'),
        (9, 'Each transporter: ledger closing = pending less extra paid', '0 wrong', wrong[9] || ' wrong'),
        (10, 'Each supplier: an advance only when every bill is paid, and never below 0', '0 wrong', wrong[10] || ' wrong'),
        (11, 'The checks above had something to check: suppliers, transporters, advances, all three age groups', 'true true true true',
            concat_ws(' ', (seen[1] >= 20)::text, (seen[2] >= 12)::text, (advances >= 4)::text, (groups_[1] > 0 and groups_[2] > 0 and groups_[3] > 0)::text))) v(o, t, w, g) order by v.o
    loop out := out || array[x, want, got]; end loop;

    -- Stock
    j := public.get_stock_reconciliation();
    out := out || array['Yard Stock on the dashboard = the grades of Stock Reconciliation added up = its total',
      (select concat_ws(' ', round(sum(l.closing_mt), 3), round(sum(l.closing_mt), 3)) from public.get_stock_summary() l),
      concat_ws(' ', (select sum((v->>'computed_mt')::numeric) from jsonb_array_elements(j->'rows') v), j->'totals'->>'computed_mt')];
    out := out || array['Each made-up grade = in less out plus adjustments, from the tables; the stored figure is the same', '4 right',
      (select count(*) from jsonb_array_elements(j->'rows') v where (v->>'grade_id')::uuid = any (g) and v->>'status' = 'MATCH' and (v->>'computed_mt')::numeric
        = (select sum(case t.transaction_type when 'INWARD' then t.weight_mt else -t.weight_mt end) from public.inventory_transactions t where t.quality_grade_id = (v->>'grade_id')::uuid)
        + (select sum(d.qty_delta_mt) from public.stock_adjustments d where d.grade_id = (v->>'grade_id')::uuid)) || ' right'];
    raise exception 'undo' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;

  for i in 1 .. coalesce(array_length(out, 1), 0) / 3 loop
    insert into _ba (test, expected, actual, verdict) values (out[i*3-2], out[i*3-1], out[i*3], case when out[i*3-1] is not distinct from out[i*3] then 'PASS' else 'FAIL' end);
  end loop;
end $$;

select n, test, expected, actual, verdict from _ba order by n;
