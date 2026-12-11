-- Checks the role rules on bill_settlements (20261211030000) and on the private master-rate tables
-- (20261212000000) by impersonating one real user per role.
-- Run in the Supabase SQL editor AFTER the migration. Paste the WHOLE file and run it once.
-- It returns a results table (the editor does not show RAISE NOTICE output, so none is used).
-- Nothing is changed: the one write test is undone inside a sub-transaction, and the
-- scratch table is temporary and is dropped at the top of every run.
--
-- Expected rows
--   role                         can_read   update_touched
--   admin / manager / accountant  = total     = total
--   auditor                       = total     0
--   operator / viewer             0           0
--   rate_view_rows               same rule as can_read (view_rate_difference_details)
--   grade_rates / transport_rates / vehicle_rates  (rows the role can read; each X_of is the real total)
--                                admin / manager / accountant / auditor = total, operator / viewer = 0
--   rates_update_touched         rows an update on quality_grade_rates touches:
--                                admin / manager / accountant = total, everyone else 0

drop table if exists pg_temp._role_check;

create temp table _role_check (
  step            int,
  role            text,
  email           text,
  can_read        int,
  total_rows      int,
  update_touched  int,
  rate_view_rows  int,
  grade_rates     int,
  grade_total     int,
  transport_rates int,
  transport_total int,
  vehicle_rates   int,
  vehicle_total   int,
  rates_update_touched int
);

do $$
declare
  r      record;
  total  int;
  seen   int;
  upd    int;
  vrows  int;
  gr int; tr int; vr int; gt int; tt int; vt int; rupd int;
  n      int := 0;
begin
  select count(*) into total from public.bill_settlements;     -- as the editor role: sees everything
  select count(*) into gt from public.quality_grade_rates;
  select count(*) into tt from public.transport_rates;
  select count(*) into vt from public.vehicle_rates;

  for r in
    select distinct on (lower(role)) lower(role) as role, coalesce(auth_user_id, gen_random_uuid()) as auth_user_id, email
    from public.user_profiles
    where is_active and email is not null
    order by lower(role), created_at
  loop
    n := n + 1;
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', r.auth_user_id, 'email', r.email, 'role', 'authenticated')::text,
      true
    );
    execute 'set local role authenticated';

    select count(*) into seen  from public.bill_settlements;
    select count(*) into vrows from public.view_rate_difference_details;
    select count(*) into gr from public.quality_grade_rates;
    select count(*) into tr from public.transport_rates;
    select count(*) into vr from public.vehicle_rates;

    upd := 0;
    begin
      update public.bill_settlements set notes = notes;        -- no-op write
      get diagnostics upd = row_count;
      raise exception 'undo';                                   -- throw the write away
    exception when others then
      if sqlerrm <> 'undo' then upd := -1; end if;              -- -1 = the write itself errored
    end;

    rupd := 0;
    begin
      update public.quality_grade_rates set updated_at = updated_at;   -- no-op write
      get diagnostics rupd = row_count;
      raise exception 'undo';
    exception when others then
      if sqlerrm <> 'undo' then rupd := -1; end if;
    end;

    execute 'reset role';
    insert into _role_check values (n, r.role, r.email, seen, total, upd, vrows, gr, gt, tr, tt, vr, vt, rupd);
  end loop;

  if n = 0 then
    insert into _role_check values (0, '(no active user with an email found)', null, null, total, null, null,
                                    null, gt, null, tt, null, vt, null);
  end if;
end $$;

select role, email, can_read, total_rows, update_touched, rate_view_rows,
       grade_rates, grade_total, transport_rates, transport_total, vehicle_rates, vehicle_total,
       rates_update_touched
from _role_check
order by step;
