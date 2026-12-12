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
--   contracts_read / contracts_view_read / lookup_rows   party_rate_contracts (20261213000000):
--                                admin / manager / accountant / auditor = total, operator / viewer = 0
--                                lookup_rows = rows get_party_rate() returns for a temporary slab (1 for the roles above, 0 for operator / viewer)
--   contracts_insert             'ok' for admin / manager / accountant, 'blocked' for everyone else
--                                (a test slab is inserted and rolled back; nothing is kept)
--   The temporary slab used for lookup_rows is deleted, with its audit entry, before the script ends.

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
  rates_update_touched int,
  contracts_read       int,
  contracts_view_read  int,
  contracts_total      int,   -- includes the temporary slab
  lookup_rows          int,
  contracts_insert     text
);

do $$
declare
  r      record;
  total  int;
  seen   int;
  upd    int;
  vrows  int;
  gr int; tr int; vr int; gt int; tt int; vt int; rupd int;
  cr int; cvr int; ct int; lk int; cins text;
  c_party uuid; c_date date; tmp_id uuid;
  n      int := 0;
begin
  select count(*) into total from public.bill_settlements;     -- as the editor role: sees everything
  select count(*) into gt from public.quality_grade_rates;
  select count(*) into tt from public.transport_rates;
  select count(*) into vt from public.vehicle_rates;
  -- A temporary slab for the lookup test, removed again (with its audit entry) at the end of this block.
  select id into c_party from public.parties limit 1;
  if c_party is not null then
    insert into public.party_rate_contracts (party_id, start_date, end_date, actual_rate, over_billing_rate, remarks)
    values (c_party, '2098-01-01', '2098-12-31', 1, 1, 'ROLE TEST')
    returning id into tmp_id;
  end if;
  c_date := '2098-06-15';
  select count(*) into ct from public.party_rate_contracts;     -- includes the temporary slab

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
    select count(*) into cr  from public.party_rate_contracts;
    select count(*) into cvr from public.party_rate_contracts_view;
    select count(*) into lk  from public.get_party_rate(c_party, c_date);

    -- Try to add a slab far in the future; it is always undone.
    cins := 'ok';
    begin
      insert into public.party_rate_contracts (party_id, start_date, end_date, actual_rate, over_billing_rate, remarks)
      values (c_party, '2099-01-01', '2099-01-31', 1, 1, 'ROLE TEST');
      raise exception 'undo';
    exception when others then
      if sqlerrm <> 'undo' then cins := 'blocked'; end if;
    end;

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
    insert into _role_check values (n, r.role, r.email, seen, total, upd, vrows, gr, gt, tr, tt, vr, vt, rupd, cr, cvr, ct, lk, cins);
  end loop;

  if tmp_id is not null then
    delete from public.audit_logs where entity = 'party_rate_contracts' and entity_id::text = tmp_id::text;
    delete from public.party_rate_contracts where id = tmp_id;
  end if;

  if n = 0 then
    insert into _role_check values (0, '(no active user with an email found)', null, null, total, null, null,
                                    null, gt, null, tt, null, vt, null, null, null, ct, null, null);
  end if;
end $$;

select role, email, can_read, total_rows, update_touched, rate_view_rows,
       grade_rates, grade_total, transport_rates, transport_total, vehicle_rates, vehicle_total,
       rates_update_touched, contracts_read, contracts_view_read, contracts_total, lookup_rows, contracts_insert
from _role_check
order by step;
