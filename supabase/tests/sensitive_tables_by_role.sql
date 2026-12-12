-- What can each role READ and CHANGE on the master and people tables? (GSTIN, phone, credit terms, profiles, audit log)
-- Run in the Supabase SQL editor. Paste the WHOLE file and run it once. It returns a results table.
-- Nothing is kept: every change is undone inside its own sub-transaction.
--
-- Expected for operator and viewer (the point of this test is to find anything different):
--   read:   user_profiles 1 (their own row only), audit_logs 0
--           parties / transporters / transports / vehicles / quality_grades: all rows (the Inward and Dispatch
--           screens need names and codes), so a number here is expected, not a fault
--   change: every "update ..." and "delete ..." should say 0 rows or blocked.
--           ANY number above 0 on user_profiles means that role could change roles, which is serious.
-- AFTER 20261214000000_lock_down_master_and_profiles.sql, expected:
--   operator / viewer:  read user_profiles 1, audit_logs 0; update parties / quality_grades / transporters /
--                       app_settings 0 or blocked; update user_profiles 1 (their own row only, role unchanged,
--                       admin sees 4); update own name 1;
--                       promote self to admin = blocked; update transports / vehicles: operator >0, viewer 0.
--   admin:              everything as before; audit_logs update and delete stay 0 (nobody may).
-- manager: changes parties / grades / transporters / settings (they are allowed); accountant and auditor: 0 or blocked
--          on all master tables; auditor also reads audit_logs (accountant reads 0); manager reads audit_logs too.
-- Expected for admin: reads everything; user_profiles update and master-table updates touch rows.

drop table if exists pg_temp._sens_check;
create temp table _sens_check (step int, role text, email text, what text, result text);

do $$
declare
  r      record;
  n      int := 0;
  k      int;
  v      bigint;
  res    text;
  tbl    text;
  reads  text[] := array['user_profiles','parties','transporters','transports','vehicles','quality_grades',
                         'audit_logs','app_settings','dispatch_records','inventory_transactions'];
  writes text[] := array[
    'update user_profiles|update public.user_profiles set role = role',
    'update parties|update public.parties set name = name',
    'update transporters|update public.transporters set name = name',
    'update quality_grades|update public.quality_grades set name = name',
    'update app_settings|update public.app_settings set id = id',
    'update audit_logs|update public.audit_logs set action = action',
    'delete audit_logs|delete from public.audit_logs',
    'update transports|update public.transports set vehicle_number = vehicle_number',
    'update vehicles|update public.vehicles set plate_number = plate_number',
    'update own name|update public.user_profiles set full_name = full_name where lower(email) = lower(auth.jwt() ->> ''email'')',
    'promote self to admin|update public.user_profiles set role = ''admin'' where lower(email) = lower(auth.jwt() ->> ''email'')'
  ];
  w      text;
begin
  for r in
    select distinct on (lower(role)) lower(role) as role, email, coalesce(auth_user_id, gen_random_uuid()) as uid
    from public.user_profiles
    where is_active and email is not null and lower(role) in ('operator', 'viewer', 'admin', 'manager', 'accountant', 'auditor')
    order by lower(role), created_at
  loop
    n := n + 1;

    -- reads
    foreach tbl in array reads loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        execute format('select count(*) from public.%I', tbl) into v;
        res := v::text;
      exception when others then
        res := 'blocked: ' || sqlerrm;
      end;
      execute 'reset role';
      insert into _sens_check values (n, r.role, r.email, 'read ' || tbl, res);
    end loop;

    -- changes, each undone
    foreach w in array writes loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      res := '0';
      begin
        execute split_part(w, '|', 2);
        get diagnostics k = row_count;
        res := k::text;
        raise exception 'undo';
      exception when others then
        if sqlerrm <> 'undo' then res := 'blocked: ' || sqlerrm; end if;
      end;
      execute 'reset role';
      insert into _sens_check values (n, r.role, r.email, split_part(w, '|', 1), res);
    end loop;
  end loop;

  if n = 0 then
    insert into _sens_check values (0, '(no active operator, viewer or admin with an email)', null, null, null);
  end if;
end $$;

select role, email, what, result from _sens_check order by step, (what like 'read %') desc, what;
