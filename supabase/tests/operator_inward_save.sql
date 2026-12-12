-- Simulates what an inward save does, as each Operator and one Admin, and reports what the database allows.
-- Run in the Supabase SQL editor. Paste the WHOLE file and run it once. It returns a results table.
-- Nothing is kept: every insert is undone inside its own sub-transaction.
--
-- An inward save does two inserts (src/services/inventoryService.ts):
--   1. inventory_transactions  (with RETURNING, the app reads the new row back)
--   2. bill_settlements        (no RETURNING) with actual_rate = the agreed rate (0 for an Operator,
--                              whose form has no rate field) and bill_rate = 0
--
-- Expected
--   test                                   operator                      admin
--   1 weighment saved                      ok                            ok
--   2 bill row, no money (Operator save)   ok                            ok
--   3 bill row with agreed rate 45         blocked (policy)              ok
--   4 can read the bill row back           no                            yes

drop table if exists pg_temp._op_check;
create temp table _op_check (step int, role text, email text, test text, result text);

do $$
declare
  r        record;
  p        uuid;
  g        uuid;
  n        int := 0;
  res      text;
  seen     int;
  tid      uuid;
begin
  select id into p from public.parties        order by created_at limit 1;
  select id into g from public.quality_grades order by created_at limit 1;

  for r in
    select lower(role) as role, email, coalesce(auth_user_id, gen_random_uuid()) as uid
    from public.user_profiles
    where is_active and email is not null and lower(role) in ('operator', 'admin')
    order by lower(role) desc, email
  loop
    n := n + 1;
    perform set_config('request.jwt.claims',
      json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    -- 1. the weighment itself (RETURNING needs read access to the new row)
    res := 'ok';
    begin
      insert into public.inventory_transactions
        (transaction_date, invoice_no, party_id, quality_grade_id, lorry_number, weight_mt, transaction_type, status)
      values (public.ist_today(), 'ROLETEST-' || gen_random_uuid(), p, g, 'ZZROLETEST', 4, 'INWARD', 'Completed')
      returning id into tid;
      raise exception 'undo';
    exception when others then
      if sqlerrm <> 'undo' then res := 'blocked: ' || sqlerrm; end if;
    end;
    execute 'reset role';
    insert into _op_check values (n, r.role, r.email, '1 weighment saved', res);

    perform set_config('request.jwt.claims',
      json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    -- 2. the bill row an Operator save creates: no money on it
    res := 'ok';
    begin
      insert into public.bill_settlements (bill_date, party_id, quality_grade_id, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (public.ist_today(), p, g, 'ZZROLETEST', 4, 0, 0, 'pending');
      raise exception 'undo';
    exception when others then
      if sqlerrm <> 'undo' then res := 'blocked: ' || sqlerrm; end if;
    end;
    execute 'reset role';
    insert into _op_check values (n, r.role, r.email, '2 bill row, no money', res);

    perform set_config('request.jwt.claims',
      json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    -- 3. a bill row carrying an agreed rate: only billing roles may add this
    res := 'ok';
    begin
      insert into public.bill_settlements (bill_date, party_id, quality_grade_id, lorry_no, quantity_mt, actual_rate, bill_rate, payment_status)
      values (public.ist_today(), p, g, 'ZZROLETEST', 4, 45, 0, 'pending');
      raise exception 'undo';
    exception when others then
      if sqlerrm <> 'undo' then res := 'blocked: ' || sqlerrm; end if;
    end;
    execute 'reset role';
    insert into _op_check values (n, r.role, r.email, '3 bill row with agreed rate 45', res);

    perform set_config('request.jwt.claims',
      json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    -- 4. can this person read bill rows back?
    select count(*) into seen from public.bill_settlements;
    execute 'reset role';
    insert into _op_check values (n, r.role, r.email, '4 bill rows readable', seen::text);
  end loop;

  if n = 0 then
    insert into _op_check values (0, '(no active operator or admin with an email)', null, null, null);
  end if;
end $$;

select role, email, test, result from _op_check order by step, test;
