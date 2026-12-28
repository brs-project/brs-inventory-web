-- ZZSEED CLEANUP, by exact id.  Review before running.  Not applied automatically.
--
-- Run in the Supabase SQL Editor of the BRS project (ref ddsmjjkjsvwvvpgyoblc), in this order:
--   PART 1  read-only preview. Run each of the three queries on its own. Nothing is written.
--   PART 2  the delete. It starts as a DRY RUN: it does everything, then raises an error that rolls
--           it ALL back and prints what it would have removed. Only after you have read that,
--           change mode to 'COMMIT' and run it again.
--
-- What it can touch (and nothing else):
--   * auth users  4ce58a44-fa9e-44a3-a95e-1dbb291568e6 (zzseed-manager@example.com)
--                 b897d552-76dc-4edc-92f5-70bb145d3e9f (zzseed-operator@example.com)
--     and their user_profiles rows
--   * quality grades whose name starts ZZSEED
--   * the inward entry with slip WB-20261222-1001 (and its private basic-rate row, which goes with it)
--   * bill ff000001-0000-4000-8000-000000000001, and any bill whose notes name slip WB-20261222-1001,
--     with their inward_rate_links rows
--
-- It does NOT delete: audit_logs (the audit trail is kept on purpose), parties, rate contracts, or
-- anything else. If a row elsewhere still points at one of these, the delete stops with an error that
-- names it, and nothing is removed.
-- Production rule: no INSERT/UPDATE/TRUNCATE/DROP anywhere here. Only DELETE by id, and only in PART 2.

-- ============================== PART 1: PREVIEW (read-only) ==============================

-- 1A. Every row PART 2 would delete, with its exact id.
select kind, id, label from (
  select 1 as o, 'auth_user' as kind, id::text as id, email::text as label
    from auth.users
   where id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
     and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com')
  union all
  select 2, 'user_profile', id::text, coalesce(email, '') || ' | ' || coalesce(role, '')
    from public.user_profiles
   where auth_user_id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
     and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com')
  union all
  select 3, 'quality_grade', id::text, name
    from public.quality_grades where name ilike 'ZZSEED%'
  union all
  select 4, 'inventory_transaction', id::text, coalesce(invoice_no, '') || ' | ' || coalesce(lorry_number, '') || ' | ' || transaction_date::text
    from public.inventory_transactions where invoice_no = 'WB-20261222-1001'
  union all
  select 5, 'bill_settlement', id::text, coalesce(lorry_no, '') || ' | ' || coalesce(notes, '')
    from public.bill_settlements
   where id = 'ff000001-0000-4000-8000-000000000001'
      or notes ilike '%WB-20261222-1001%'
) x order by o, label;

-- 1B. Counts that go with 1A. These are the numbers PART 2 asks you to type in.
select
  (select count(*) from auth.users
    where id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
      and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com'))            as auth_users,
  (select count(*) from public.user_profiles
    where auth_user_id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
      and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com'))            as user_profiles,
  (select count(*) from public.quality_grades where name ilike 'ZZSEED%')                          as zzseed_grades,
  (select count(*) from public.inventory_transactions where invoice_no = 'WB-20261222-1001')       as inward_entries,
  (select count(*) from public.bill_settlements
    where id = 'ff000001-0000-4000-8000-000000000001' or notes ilike '%WB-20261222-1001%')         as bills,
  (select count(*) from public.inward_rate_links l
    where l.bill_settlement_id in (select id from public.bill_settlements
          where id = 'ff000001-0000-4000-8000-000000000001' or notes ilike '%WB-20261222-1001%')) as rate_links_that_go_with_them,
  (select count(*) from public.inventory_transaction_rates r
    where r.transaction_id in (select id from public.inventory_transactions
          where invoice_no = 'WB-20261222-1001'))                                                  as basic_rate_rows_that_go_with_them;

-- 1C. Things that mention ZZSEED but are NOT in the delete list. Look at these: if any is yours to
--     remove, tell me its id and I will add it. Nothing here is deleted by PART 2.
select 'bill with a ZZSEED lorry' as what, id::text as id, lorry_no as label
  from public.bill_settlements
 where lorry_no ilike 'ZZSEED%'
   and id <> 'ff000001-0000-4000-8000-000000000001' and coalesce(notes, '') not ilike '%WB-20261222-1001%'
union all
select 'party', id::text, name from public.parties where name ilike 'ZZSEED%'
union all
select 'other rows using a ZZSEED grade', 'bill_settlements', count(*)::text
  from public.bill_settlements b join public.quality_grades g on g.id = b.quality_grade_id
 where g.name ilike 'ZZSEED%'
union all
select 'other rows using a ZZSEED grade', 'inventory_transactions', count(*)::text
  from public.inventory_transactions t join public.quality_grades g on g.id = t.quality_grade_id
 where g.name ilike 'ZZSEED%';

-- ============================== PART 2: DELETE (dry run by default) ======================
-- Steps: 1) run PART 1.  2) copy the 1B numbers into the six exp_ lines below.  3) run as is (DRYRUN):
-- it ends with an error that starts "DRY RUN" and lists what it would remove; nothing is kept.
-- 4) Only if that matches what you expect, change mode to 'COMMIT' and run it again.

do $$
declare
  mode          text := 'DRYRUN';   -- 'DRYRUN' or 'COMMIT'
  exp_auth      int  := null;       -- fill in from 1B: auth_users
  exp_profiles  int  := null;       --                  user_profiles
  exp_grades    int  := null;       --                  zzseed_grades
  exp_txn       int  := null;       --                  inward_entries
  exp_bills     int  := null;       --                  bills
  a  uuid[]; pr uuid[]; g uuid[]; t uuid[]; b uuid[];
  n_links int := 0; n_rates int := 0; n int; report text := '';
begin
  if mode not in ('DRYRUN', 'COMMIT') then raise exception 'STOP: mode must be DRYRUN or COMMIT.'; end if;
  if exp_auth is null or exp_profiles is null or exp_grades is null or exp_txn is null or exp_bills is null then
    raise exception 'STOP: fill in the five exp_ numbers from PART 1 query 1B first.';
  end if;

  select coalesce(array_agg(id), '{}') into a from auth.users
   where id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
     and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com');
  select coalesce(array_agg(id), '{}') into pr from public.user_profiles
   where auth_user_id in ('4ce58a44-fa9e-44a3-a95e-1dbb291568e6', 'b897d552-76dc-4edc-92f5-70bb145d3e9f')
     and lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com');
  select coalesce(array_agg(id), '{}') into g from public.quality_grades where name ilike 'ZZSEED%';
  select coalesce(array_agg(id), '{}') into t from public.inventory_transactions where invoice_no = 'WB-20261222-1001';
  select coalesce(array_agg(id), '{}') into b from public.bill_settlements
   where id = 'ff000001-0000-4000-8000-000000000001' or notes ilike '%WB-20261222-1001%';

  if coalesce(cardinality(a), 0)  <> exp_auth     then raise exception 'STOP: found % auth users, you expected %.',   cardinality(a),  exp_auth;     end if;
  if coalesce(cardinality(pr), 0) <> exp_profiles then raise exception 'STOP: found % profiles, you expected %.',     cardinality(pr), exp_profiles; end if;
  if coalesce(cardinality(g), 0)  <> exp_grades   then raise exception 'STOP: found % ZZSEED grades, you expected %.', cardinality(g),  exp_grades;   end if;
  if coalesce(cardinality(t), 0)  <> exp_txn      then raise exception 'STOP: found % inward entries, you expected %.', cardinality(t), exp_txn;      end if;
  if coalesce(cardinality(b), 0)  <> exp_bills    then raise exception 'STOP: found % bills, you expected %.',        cardinality(b),  exp_bills;    end if;

  select count(*) into n_links from public.inward_rate_links where bill_settlement_id = any(b);
  select count(*) into n_rates from public.inventory_transaction_rates where transaction_id = any(t);

  delete from public.inward_rate_links where bill_settlement_id = any(b);
  delete from public.bill_settlements  where id = any(b);                       get diagnostics n = row_count; report := report || format('bills %s; ', n);
  delete from public.inventory_transactions where id = any(t);                  get diagnostics n = row_count; report := report || format('inward entries %s (+%s basic-rate rows cascade); ', n, n_rates);
  delete from public.quality_grades where id = any(g);                          get diagnostics n = row_count; report := report || format('grades %s; ', n);
  delete from public.user_profiles where id = any(pr);                          get diagnostics n = row_count; report := report || format('profiles %s; ', n);
  delete from auth.users where id = any(a);                                     get diagnostics n = row_count; report := report || format('auth users %s; ', n);
  report := report || format('rate links %s. Audit rows kept.', n_links);

  if mode = 'DRYRUN' then
    raise exception 'DRY RUN, nothing was kept. Would remove: %', report;
  end if;
  raise notice 'COMMITTED. Removed: %', report;
end $$;

-- After a COMMIT, run this. Every number should be 0.
select
  (select count(*) from public.quality_grades where name ilike 'ZZSEED%')                    as zzseed_grades_left,
  (select count(*) from public.inventory_transactions where invoice_no = 'WB-20261222-1001') as inward_entries_left,
  (select count(*) from public.bill_settlements
    where id = 'ff000001-0000-4000-8000-000000000001' or notes ilike '%WB-20261222-1001%')   as bills_left,
  (select count(*) from auth.users where lower(email) in ('zzseed-manager@example.com', 'zzseed-operator@example.com')) as test_accounts_left;
