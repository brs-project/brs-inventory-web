-- Who can ADD, CHANGE or DELETE weighbridge and dispatch data? Tried as each role.
-- Tables: dispatch_records, inventory_transactions, inventory_stocks, godown_chits, trips, weighments, override_logs.
-- Run in the Supabase SQL editor. Paste the WHOLE file and run it once. It returns a results table.
-- Nothing is kept: every attempt is undone inside its own sub-transaction (deletes included, with anything they cascade to).
--
-- How to read "result":  a number = rows the statement touched (0 = nothing allowed or nothing there),
--                        'ok' = the insert was accepted (then undone),  'blocked: ...' = refused.
--
-- AFTER 20261216000000_lock_down_operations_tables.sql: admin and manager allowed; operator add/change allowed, delete 0 or
--   blocked; accountant, auditor, viewer 0 / blocked on everything. Inserts only report 'ok' for admin, manager, operator.
-- Expected (the point is to find anything different):
--   admin, manager      add / change / delete: allowed everywhere
--   operator            add and change weighments and dispatches (that is their job). Delete: see what you get and
--                       decide; the app's own screens may delete drafts.
--   accountant          view only: 0 / blocked on every table
--   auditor, viewer     view only: 0 / blocked on every table
-- Any number above 0 or 'ok' for accountant, auditor or viewer means that role could change operations data.

drop table if exists pg_temp._ops_check;
create temp table _ops_check (step int, role text, email text, what text, result text);

do $$
declare
  r      record;
  n      int := 0;
  k      int;
  res    text;
  w      text;
  tbl    text;
  p      uuid;
  g      uuid;
  tables text[] := array['dispatch_records','inventory_transactions','inventory_stocks','godown_chits',
                         'trips','weighments','override_logs'];
  stmts  text[];
begin
  select id into p from public.parties        order by created_at limit 1;
  select id into g from public.quality_grades order by created_at limit 1;

  for r in
    select distinct on (lower(role)) lower(role) as role, email, coalesce(auth_user_id, gen_random_uuid()) as uid
    from public.user_profiles
    where is_active and email is not null
      and lower(role) in ('operator', 'viewer', 'admin', 'manager', 'accountant', 'auditor')
    order by lower(role), created_at
  loop
    n := n + 1;

    -- Build the list of attempts: an insert for the two main tables, then update and delete for every table.
    stmts := array[
      'insert dispatch_records~~insert into public.dispatch_records (dispatch_date, lorry_no, outward_bill_no, purchase_bill_no, party_id, quality_grade_id, bill_wt_mt) values (public.ist_today(), ''ZZOPSTEST'', ''ZZ-'' || gen_random_uuid(), ''ZZ-'' || gen_random_uuid(), ''' || p || ''', ''' || g || ''', 1)',
      'insert inventory_transactions~~insert into public.inventory_transactions (transaction_date, invoice_no, party_id, quality_grade_id, lorry_number, weight_mt, transaction_type, status) values (public.ist_today(), ''ZZ-'' || gen_random_uuid(), ''' || p || ''', ''' || g || ''', ''ZZOPSTEST'', 1, ''INWARD'', ''Completed'')'
    ];
    foreach tbl in array tables loop
      stmts := stmts || ('update ' || tbl || '~~update public.' || tbl || ' set id = id');
      stmts := stmts || ('delete ' || tbl || '~~delete from public.' || tbl);
    end loop;

    foreach w in array stmts loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      res := '0';
      begin
        execute split_part(w, '~~', 2);
        get diagnostics k = row_count;
        res := case when w like 'insert %' then 'ok' else k::text end;
        raise exception 'undo';
      exception when others then
        if sqlerrm <> 'undo' then res := 'blocked: ' || left(sqlerrm, 70); end if;
      end;
      execute 'reset role';
      insert into _ops_check values (n, r.role, r.email, split_part(w, '~~', 1), res);
    end loop;
  end loop;

  if n = 0 then
    insert into _ops_check values (0, '(no active user with an email)', null, null, null);
  end if;
end $$;

select role, email, what, result
from _ops_check
order by step, (what like 'insert%') desc, (what like 'update%') desc, what;
