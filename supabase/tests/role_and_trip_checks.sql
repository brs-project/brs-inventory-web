-- Manual test helper. Run each numbered block on its own in the Supabase SQL editor.
-- It creates two clearly marked demo trips on the first transporter, switches one profile's
-- role for testing, and has a cleanup block that removes the demo data and restores the role.
--
-- Demo rows are marked: lorry 'ZZTEST0001' (inward) and 'ZZTEST0002' (dispatch).

-- 0. Note the profile you will switch and its current role. Replace the email everywhere below.
select id, email, role from public.user_profiles where lower(email) = lower('suresh67@gmail.com');

-- 1. CREATE demo inward and dispatch trips on the first transporter
with t as (select id from public.transporters order by created_at limit 1),
     p as (select id from public.parties order by created_at limit 1),
     q as (select id from public.quality_grades order by created_at limit 1)
insert into public.inventory_transactions
  (transaction_type, status, transaction_date, party_id, quality_grade_id, lorry_number, weight_mt, invoice_no, transporter_id)
select 'INWARD', 'Completed', current_date, p.id, q.id, 'ZZTEST0001', 1.000, 'ZZ-TEST-DEMO', t.id
from t, p, q;

with t as (select id from public.transporters order by created_at limit 1),
     p as (select id from public.parties order by created_at limit 1),
     q as (select id from public.quality_grades order by created_at limit 1)
insert into public.dispatch_records
  (dispatch_date, party_id, quality_grade_id, lorry_no, bill_wt_mt, outward_bill_no, purchase_bill_no, status, transporter_id)
select current_date, p.id, q.id, 'ZZTEST0002', 1.000, 'ZZ-TEST-OUT', 'ZZ-TEST-PUR', 'dispatched', t.id
from t, p, q;

-- 2. Trip counts should now read 1 and 1 for that transporter
select name, inward_trips, dispatch_trips from public.view_transporters_with_trips;

-- 3. TEMPORARILY switch the test profile's role (run one at a time, reload the app after each)
-- update public.user_profiles set role = 'accountant' where lower(email) = lower('suresh67@gmail.com');
-- update public.user_profiles set role = 'viewer'     where lower(email) = lower('suresh67@gmail.com');
-- update public.user_profiles set role = 'auditor'    where lower(email) = lower('suresh67@gmail.com');

-- 4. CLEANUP: remove the demo trips, restore the role, then confirm nothing is left
delete from public.bill_settlements where lorry_no in ('ZZTEST0001', 'ZZTEST0002');
delete from public.dispatch_records   where lorry_no = 'ZZTEST0002';
delete from public.inventory_transactions where lorry_number = 'ZZTEST0001';
update public.user_profiles set role = 'operator' where lower(email) = lower('suresh67@gmail.com');

select (select count(*) from public.inventory_transactions where lorry_number = 'ZZTEST0001') as demo_inward_left,
       (select count(*) from public.dispatch_records where lorry_no = 'ZZTEST0002') as demo_dispatch_left,
       (select role from public.user_profiles where lower(email) = lower('suresh67@gmail.com')) as role_now;
