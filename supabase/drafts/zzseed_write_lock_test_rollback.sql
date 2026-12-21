-- ZZSEED ROLLBACK TEST for 20261224000000_lock_actual_rate_writes.sql  (and the contract auto-link trigger)
-- FOR YOU TO REVIEW AND RUN in the Supabase SQL Editor. Nothing here is applied by Claude.
--
-- SAFE BY CONSTRUCTION
--   * One transaction. There is NO COMMIT anywhere in this file.
--   * The last step raises an error that carries the whole report. An error aborts the transaction, so
--     everything below (test contract, test bills, links, audit rows) is undone even if you click Run twice.
--     The error is the intended output. "ZZSEED REPORT" in the red box is the result, not a failure of the script.
--     (The SQL Editor only shows the last result set, so this is the one way to get all steps back in a single paste.)
--   * It writes only rows it creates: one contract for a party whose name starts ZZSEED, and ZZSEED- lorry bills.
--   * Real users are impersonated with SET LOCAL ROLE authenticated + request.jwt.claims, so RLS, column
--     privileges and the guard trigger all apply exactly as for the app. No password or token is used.
--
-- PREREQUISITES (the script stops with a clear message if missing)
--   * a party whose name starts with ZZSEED, and a grade whose name starts with ZZSEED (they already exist)
--   * no live contract for that party in March 2026 and none covering 10 Feb 2026
--
-- NOT COVERED: stock. Stock moves on inventory_transactions, which 20261224 does not touch. Check 3 here is the
-- bill_settlements row only. Do the real inward save in the app to see stock change.
--
-- Contract used: 1 Mar - 31 Mar 2026, agreed (actual) rate 40.00, over-billing rate 42.00, all grades.
-- Bill rate used by the tests is 42.50, so "agreed rate came from the contract" and "agreed rate equals bill rate"
-- are different numbers.

begin;

create temp table zz_out (n serial primary key, label text, expected text, got text, ok boolean);
create temp table zz_ctx (k text primary key, v text);

create function pg_temp.zz_log(p_label text, p_expected text, p_got text) returns void
language sql as $$
  insert into zz_out (label, expected, got, ok) values (p_label, p_expected, p_got, p_expected is not distinct from p_got)
$$;

-- What the row looks like, read as the postgres role (sees every column). Call only after RESET ROLE.
create function pg_temp.zz_state(p_id uuid) returns text
language sql as $$
  select coalesce(
    (select 'actual=' || coalesce(b.actual_rate::numeric(12,2)::text, 'NULL')
         || ' | src=' || coalesce((select l.rate_source from public.inward_rate_links l where l.bill_settlement_id = b.id), 'none')
       from public.bill_settlements b where b.id = p_id),
    'ROW NOT FOUND')
$$;

create function pg_temp.zz_bill_rate(p_id uuid) returns text
language sql as $$
  select coalesce((select b.bill_rate::numeric(12,2)::text from public.bill_settlements b where b.id = p_id), 'ROW NOT FOUND')
$$;

-- ---------------------------------------------------------------------------------------------------------
-- 0. SETUP (as the SQL Editor role). Test contract, ids, and a check that the guard is really attached.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare p uuid; g uuid; pname text; gname text;
begin
  select id, name into p, pname from public.parties        where name ilike 'ZZSEED%' order by created_at limit 1;
  select id, name into g, gname from public.quality_grades where name ilike 'ZZSEED%' order by created_at limit 1;
  if p is null then raise exception 'STOP: no party whose name starts with ZZSEED. Create one in Masters first.'; end if;
  if g is null then raise exception 'STOP: no grade whose name starts with ZZSEED.'; end if;

  if exists (select 1 from public.party_rate_contracts pc
              where pc.is_active and pc.party_id = p
                and daterange(pc.start_date, pc.end_date, '[]') && daterange(date '2026-03-01', date '2026-03-31', '[]')) then
    raise exception 'STOP: party % already has a live contract in March 2026. Pick another ZZSEED party or dates.', pname;
  end if;
  if exists (select 1 from public.party_rate_contracts pc
              where pc.is_active and pc.party_id = p and date '2026-02-10' between pc.start_date and pc.end_date) then
    raise exception 'STOP: party % has a live contract covering 10 Feb 2026, so the no-contract test is not possible.', pname;
  end if;

  insert into zz_ctx values ('party', p::text), ('grade', g::text);
  insert into public.party_rate_contracts (party_id, start_date, end_date, actual_rate, over_billing_rate, is_active, remarks)
    values (p, date '2026-03-01', date '2026-03-31', 40.00, 42.00, true, 'ZZSEED rollback test');

  perform pg_temp.zz_log('SETUP  party / grade used', 'info', pname || ' / ' || gname);
  perform pg_temp.zz_log('SETUP  guard trigger bill_settlements_rate_guard is attached', 'attached',
    case when exists (select 1 from pg_trigger where tgrelid = 'public.bill_settlements'::regclass
                         and tgname = 'bill_settlements_rate_guard' and not tgisinternal) then 'attached' else 'NOT ATTACHED' end);
  perform pg_temp.zz_log('SETUP  link trigger bill_settlements_link_rate is attached', 'attached',
    case when exists (select 1 from pg_trigger where tgrelid = 'public.bill_settlements'::regclass
                         and tgname = 'bill_settlements_link_rate' and not tgisinternal) then 'attached' else 'NOT ATTACHED' end);
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- CHECK 3. OPERATOR inward save. Same insert the inward screen makes: bill_rate 0, rate 0, pending.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare e text; r text; p uuid; g uuid;
  o1 uuid := 'aaaaaaaa-0000-4000-8000-0000000000a1';   -- contract date, operator sends 0
  o2 uuid := 'aaaaaaaa-0000-4000-8000-0000000000a2';   -- contract date, operator tries to send 9
  o3 uuid := 'aaaaaaaa-0000-4000-8000-0000000000a3';   -- no contract
begin
  select v::uuid into p from zz_ctx where k = 'party';
  select v::uuid into g from zz_ctx where k = 'grade';
  perform set_config('request.jwt.claims', json_build_object('sub','b897d552-76dc-4edc-92f5-70bb145d3e9f','role','authenticated','email','zzseed-operator@example.com')::text, true);
  perform set_config('request.jwt.claim.sub', 'b897d552-76dc-4edc-92f5-70bb145d3e9f', true);
  set local role authenticated;
  r := public.app_role();

  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (o1, p, g, date '2026-03-10', 'ZZSEED-OP1', 2.500, 0, 0, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 3  signed in as role', 'operator', r);
  perform pg_temp.zz_log('CHECK 3a operator inward insert (contract date) accepted', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 3a row exists, agreed rate linked from contract', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(o1));

  e := null;
  perform set_config('request.jwt.claims', json_build_object('sub','b897d552-76dc-4edc-92f5-70bb145d3e9f','role','authenticated','email','zzseed-operator@example.com')::text, true);
  set local role authenticated;
  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (o2, p, g, date '2026-03-11', 'ZZSEED-OP2', 1.000, 9, 0, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 3b operator sends a rate of 9: insert accepted or refused', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 3b operator rate of 9 is never stored (contract rate instead)', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(o2));

  e := null;
  set local role authenticated;
  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (o3, p, g, date '2026-02-10', 'ZZSEED-OP3', 1.000, 0, 0, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 3c operator insert, no contract: accepted', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 3c no contract: agreed rate stays empty', 'actual=NULL | src=none', pg_temp.zz_state(o3));
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- CHECK 1. MANAGER save. Sends actual_rate = bill_rate (what the OLD frontend did) to prove it cannot win.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare e text; r text; p uuid; g uuid;
  m1 uuid := 'aaaaaaaa-0000-4000-8000-0000000000b1';
  m2 uuid := 'aaaaaaaa-0000-4000-8000-0000000000b2';
begin
  select v::uuid into p from zz_ctx where k = 'party';
  select v::uuid into g from zz_ctx where k = 'grade';
  perform set_config('request.jwt.claims', json_build_object('sub','4ce58a44-fa9e-44a3-a95e-1dbb291568e6','role','authenticated','email','zzseed-manager@example.com')::text, true);
  perform set_config('request.jwt.claim.sub', '4ce58a44-fa9e-44a3-a95e-1dbb291568e6', true);
  set local role authenticated;
  r := public.app_role();

  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (m1, p, g, date '2026-03-12', 'ZZSEED-MG1', 4.000, 42.50, 42.50, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 1  signed in as role', 'manager', r);
  perform pg_temp.zz_log('CHECK 1a manager insert (contract date) accepted', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 1a agreed rate = contract 40.00, NOT bill rate 42.50', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(m1));
  perform pg_temp.zz_log('CHECK 1a bill rate stored as sent', '42.50', pg_temp.zz_bill_rate(m1));

  e := null;
  set local role authenticated;
  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (m2, p, g, date '2026-02-10', 'ZZSEED-MG2', 4.000, 42.50, 42.50, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 1b manager insert, no contract: accepted', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 1b no contract: agreed rate is NULL (not the bill rate)', 'actual=NULL | src=none', pg_temp.zz_state(m2));
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- CHECK 2 and CHECK 5. MANAGER updates the row from Check 1a.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare e text; n int;
  m1 uuid := 'aaaaaaaa-0000-4000-8000-0000000000b1';
begin
  perform set_config('request.jwt.claims', json_build_object('sub','4ce58a44-fa9e-44a3-a95e-1dbb291568e6','role','authenticated','email','zzseed-manager@example.com')::text, true);
  perform set_config('request.jwt.claim.sub', '4ce58a44-fa9e-44a3-a95e-1dbb291568e6', true);

  -- Check 2: change quantity and bill rate
  set local role authenticated;
  begin
    update public.bill_settlements set quantity_mt = 5.000, bill_rate = 43.00 where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 2  manager edits quantity and bill rate: rows changed', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 2  bill rate now 43.00', '43.00', pg_temp.zz_bill_rate(m1));
  perform pg_temp.zz_log('CHECK 2  agreed rate unchanged', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(m1));

  -- Check 5a: direct write of actual_rate = 1
  e := null; n := null;
  set local role authenticated;
  begin
    update public.bill_settlements set actual_rate = 1 where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 5a PATCH actual_rate=1: request outcome (rows changed, or the error)', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 5a agreed rate still 40.00 (write ignored)', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(m1));

  -- Check 5b: try to blank it
  e := null; n := null;
  set local role authenticated;
  begin
    update public.bill_settlements set actual_rate = null where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 5b PATCH actual_rate=NULL: request outcome', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 5b agreed rate still 40.00', 'actual=40.00 | src=CONTRACT', pg_temp.zz_state(m1));

  -- Check 5c: a manager must not be able to flip a no-contract row to a chosen rate either
  e := null; n := null;
  set local role authenticated;
  begin
    update public.bill_settlements set actual_rate = 99 where id = 'aaaaaaaa-0000-4000-8000-0000000000b2';
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 5c PATCH actual_rate=99 on the no-contract row: request outcome', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 5c no-contract row still NULL', 'actual=NULL | src=none', pg_temp.zz_state('aaaaaaaa-0000-4000-8000-0000000000b2'));
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- CHECK 4. ADMIN states the agreed rate by hand. It must be kept and recorded as MANUAL.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare e text; r text; n int; p uuid; g uuid;
  m1 uuid := 'aaaaaaaa-0000-4000-8000-0000000000b1';
  a1 uuid := 'aaaaaaaa-0000-4000-8000-0000000000c1';
begin
  select v::uuid into p from zz_ctx where k = 'party';
  select v::uuid into g from zz_ctx where k = 'grade';
  perform set_config('request.jwt.claims', json_build_object('sub','1f9c8400-5955-420c-97a3-069813546357','role','authenticated','email','vsalve293@gmail.com')::text, true);
  perform set_config('request.jwt.claim.sub', '1f9c8400-5955-420c-97a3-069813546357', true);

  -- 4a: update the manager's row, set the rate by hand
  set local role authenticated;
  r := public.app_role();
  begin
    update public.bill_settlements set actual_rate = 43.25 where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 4  signed in as role', 'admin', r);
  perform pg_temp.zz_log('CHECK 4a admin sets actual_rate 43.25: rows changed', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 4a manual rate kept, source MANUAL', 'actual=43.25 | src=MANUAL', pg_temp.zz_state(m1));

  -- 4b: a later edit of quantity must not undo it
  e := null; n := null;
  set local role authenticated;
  begin
    update public.bill_settlements set quantity_mt = 6.000, notes = 'ZZSEED admin edit' where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 4b admin edits quantity and notes: rows changed', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 4b manual rate still kept', 'actual=43.25 | src=MANUAL', pg_temp.zz_state(m1));

  -- 4c: a manager edit after the admin override must not undo it either
  e := null; n := null;
  perform set_config('request.jwt.claims', json_build_object('sub','4ce58a44-fa9e-44a3-a95e-1dbb291568e6','role','authenticated','email','zzseed-manager@example.com')::text, true);
  perform set_config('request.jwt.claim.sub', '4ce58a44-fa9e-44a3-a95e-1dbb291568e6', true);
  set local role authenticated;
  begin
    update public.bill_settlements set bill_rate = 44.00 where id = m1;
    get diagnostics n = row_count;
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 4c manager edits bill rate after the admin override: rows changed', '1', coalesce(e, n::text));
  perform pg_temp.zz_log('CHECK 4c admin rate still 43.25, still MANUAL', 'actual=43.25 | src=MANUAL', pg_temp.zz_state(m1));

  -- 4d: admin inserts a bill with a typed rate on a contract date
  e := null;
  perform set_config('request.jwt.claims', json_build_object('sub','1f9c8400-5955-420c-97a3-069813546357','role','authenticated','email','vsalve293@gmail.com')::text, true);
  perform set_config('request.jwt.claim.sub', '1f9c8400-5955-420c-97a3-069813546357', true);
  set local role authenticated;
  begin
    insert into public.bill_settlements (id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (a1, p, g, date '2026-03-15', 'ZZSEED-AD1', 3.000, 44.50, 42.50, 'pending');
  exception when others then e := sqlstate || ': ' || sqlerrm; end;
  reset role;
  perform pg_temp.zz_log('CHECK 4d admin insert with a typed rate: accepted', 'accepted', coalesce(e, 'accepted'));
  perform pg_temp.zz_log('CHECK 4d typed 44.50 wins over the contract 40.00, source MANUAL', 'actual=44.50 | src=MANUAL', pg_temp.zz_state(a1));
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- AUDIT. The link and override audit rows must carry ids and flags only, never a rate.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare n_rows int; n_rate int;
begin
  select count(*), count(*) filter (where after_json::text ilike '%actual_rate%' or before_json::text ilike '%actual_rate%')
    into n_rows, n_rate
    from public.audit_logs
   where entity = 'inward_rate_link'
     and entity_id in ('aaaaaaaa-0000-4000-8000-0000000000a1','aaaaaaaa-0000-4000-8000-0000000000a2',
                       'aaaaaaaa-0000-4000-8000-0000000000b1','aaaaaaaa-0000-4000-8000-0000000000c1');
  perform pg_temp.zz_log('AUDIT   link/override audit rows were written (expect at least 4)', 'yes', case when n_rows >= 4 then 'yes' else 'only ' || n_rows end);
  perform pg_temp.zz_log('AUDIT   none of them contains an actual_rate value', '0', n_rate::text);
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- REPORT. Raises on purpose: this aborts the transaction (so everything is rolled back) and returns the table.
-- ---------------------------------------------------------------------------------------------------------
do $$
declare rep text; fails int; total int;
begin
  select count(*) filter (where not ok and expected <> 'info'), count(*) into fails, total from zz_out;
  select string_agg(
           case when expected = 'info' then 'INFO ' when ok then 'PASS ' else 'FAIL ' end
           || lpad(n::text, 2, '0') || '  ' || label
           || case when ok or expected = 'info' then '   -> ' || got else E'\n        expected: ' || expected || E'\n        got:      ' || coalesce(got, 'NULL') end,
           E'\n' order by n)
    into rep from zz_out;
  raise exception E'ZZSEED REPORT  (intended. Everything was rolled back.)\n% checks, % failed\n\n%', total, fails, rep;
end $$;

rollback;  -- never reached; kept so the file reads as rollback-only
