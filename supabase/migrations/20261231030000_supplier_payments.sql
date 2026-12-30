-- Batch B, part 1: full supplier payments, supplier ledger and payable aging. ADMIN ONLY.
-- NOT APPLIED. Draft approved by the owner on 2026-12-29; not yet run on any live project. Run by hand in the SQL Editor. Safe to run more than once.
-- Needs 20261231020000. Adds two empty tables and their functions. Changes no existing table, function or row.
-- Rollback: supabase/rollback/20261231030000_supplier_payments.sql
--
-- What a supplier is owed = agreed value - supplier payments - rate difference we paid + rate difference we got back.
--   agreed value = agreed rate x kg. A bill with no agreed rate has no value: it is counted and listed, never taken as 0.
--   The rate difference payments are the ones already recorded per bill (bill_payments). They are never entered twice.
-- How a payment is spread: first the bills chosen when it was recorded, then the oldest bills. What is left over is an advance.
-- Left out: bills that belong to a dispatch, and bills of customers who are not suppliers. Both are counted in "checks".

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.stock_ledger(uuid)') is null or to_regprocedure('public.bill_payment_actor()') is null then
    raise exception 'STOP: 20261231020000 has not been run, or this is the wrong project.';
  end if;
end $$;

-- 1. The records. Never edited and never deleted: a mistake is undone by a reversal ------------------------------------------
create table if not exists public.supplier_payments (
  id               uuid primary key default gen_random_uuid(),
  party_id         uuid not null references public.parties (id) on delete restrict,
  kind             text not null check (kind in ('PAYMENT', 'REVERSAL')),
  amount           numeric(14, 2) not null check (amount > 0 and amount <> 'NaN'),
  paid_on          date not null,
  payment_mode     text not null check (payment_mode in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash')),
  utr              text check (length(utr) <= 64),
  note             text check (length(note) <= 500),
  reason           text,
  reverses_id      uuid unique references public.supplier_payments (id) on delete restrict,
  request_id       uuid not null unique,
  recorded_by      uuid default auth.uid(),
  recorded_by_name text,
  recorded_at      timestamptz not null default clock_timestamp(),
  constraint supplier_payments_reversal check ((kind = 'REVERSAL') = (reverses_id is not null) and (kind = 'PAYMENT' or length(btrim(reason)) > 0))
);
create index if not exists supplier_payments_party_idx on public.supplier_payments (party_id, paid_on);

-- The bills chosen for a payment. bill_id is not a foreign key on purpose: the record stays if the bill is deleted,
-- and the money then goes to the supplier's oldest bills.
create table if not exists public.supplier_payment_bills (
  payment_id uuid not null references public.supplier_payments (id) on delete restrict,
  bill_id    uuid not null,
  amount     numeric(14, 2) not null check (amount > 0 and amount <> 'NaN'),
  primary key (payment_id, bill_id)
);
create index if not exists supplier_payment_bills_bill_idx on public.supplier_payment_bills (bill_id);

-- New tables here give signed-in users every right by default, so take them away first. Only the functions below write.
alter table public.supplier_payments enable row level security;
alter table public.supplier_payment_bills enable row level security;
revoke all on public.supplier_payments, public.supplier_payment_bills from public, anon, authenticated;
grant select on public.supplier_payments, public.supplier_payment_bills to authenticated;
drop policy if exists supplier_payments_read on public.supplier_payments;
create policy supplier_payments_read on public.supplier_payments for select to authenticated using ((select public.app_role()) = 'admin');
drop policy if exists supplier_payment_bills_read on public.supplier_payment_bills;
create policy supplier_payment_bills_read on public.supplier_payment_bills for select to authenticated using ((select public.app_role()) = 'admin');

-- Holds for everyone, the owner and the functions below included.
create or replace function public.money_records_append_only()
returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Payment history cannot be changed or deleted.' using errcode = '42501';
end;
$$;
revoke all on function public.money_records_append_only() from public, anon, authenticated;
drop trigger if exists supplier_payments_append_only on public.supplier_payments;
create trigger supplier_payments_append_only before update or delete or truncate on public.supplier_payments
  for each statement execute function public.money_records_append_only();
drop trigger if exists supplier_payment_bills_append_only on public.supplier_payment_bills;
create trigger supplier_payment_bills_append_only before update or delete or truncate on public.supplier_payment_bills
  for each statement execute function public.money_records_append_only();

-- 2. Shared by the functions below; nobody can call these directly -----------------------------------------------------------
create or replace function public.require_admin()
returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then raise exception 'FORBIDDEN: Admin only.' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.require_admin() from public, anon, authenticated;

-- The rate difference on each bill that was settled by a day. Signed: above 0 we paid the supplier, below 0 the supplier paid us.
-- "earlier" is money from before payment records existed. Its day is the settled date, or the bill date if there is none.
create or replace function public.supplier_difference_moves(p_party uuid default null)
returns table (bill_id uuid, party_id uuid, moved_on date, recorded_at timestamptz, kind text, change numeric, payment_mode text, utr text)
language sql stable security definer set search_path = public as $$
  select b.id, b.party_id, p.paid_on, p.recorded_at,
         case when p.kind = 'REVERSAL' then 'DIFF_REVERSAL' when b.rtgs_amount < 0 then 'DIFF_RECEIVED' else 'DIFF_PAID' end,
         p.amount * sign(b.rtgs_amount) * case p.kind when 'PAYMENT' then 1 else -1 end, p.payment_mode, p.utr
    from public.bill_payments p join public.bill_settlements b on b.id = p.bill_id
   where b.rtgs_amount <> 0 and (p_party is null or b.party_id = p_party)
  union all
  select b.id, b.party_id, coalesce((b.settled_at at time zone 'Asia/Kolkata')::date, b.bill_date), coalesce(b.settled_at, b.created_at),
         'DIFF_EARLIER', (b.amount_paid - n.net) * sign(b.rtgs_amount), null, null
    from public.bill_settlements b
    cross join lateral (select coalesce(sum(case p.kind when 'PAYMENT' then p.amount else -p.amount end), 0) as net from public.bill_payments p where p.bill_id = b.id) n
   where b.rtgs_amount <> 0 and b.amount_paid > n.net and (p_party is null or b.party_id = p_party);
$$;
revoke all on function public.supplier_difference_moves(uuid) from public, anon, authenticated;

-- The party form saves SELLER and BUYER; older rows say supplier and customer.
create or replace function public.party_buys_only(p_types text[])
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(bool_or(lower(x) in ('customer', 'buyer')) and not bool_or(lower(x) in ('supplier', 'seller')), false) from unnest(p_types) x;
$$;
revoke all on function public.party_buys_only(text[]) from public, anon, authenticated;

-- Which bills are purchases. SUPPLIER bills count. The others are only counted, so they can be checked.
create or replace function public.supplier_bill_scope(p_party uuid default null)
returns table (bill_id uuid, scope text)
language sql stable security definer set search_path = public as $$
  select b.id, case when b.dispatch_id is not null or exists (select 1 from public.bill_tickets k where k.bill_id = b.id and k.dispatch_id is not null) then 'DISPATCH'
                    when public.party_buys_only(p.types) then 'CUSTOMER' else 'SUPPLIER' end
    from public.bill_settlements b join public.parties p on p.id = b.party_id
   where p_party is null or b.party_id = p_party;
$$;
revoke all on function public.supplier_bill_scope(uuid) from public, anon, authenticated;

-- Every supplier bill as it stood at the end of a day, with the payments spread over it. The one place where this is worked out.
create or replace function public.supplier_bill_positions(p_as_on date, p_party uuid default null)
returns table (bill_id uuid, party_id uuid, grade_id uuid, bill_date date, lorry_no text, qty_mt numeric, bill_rate numeric, agreed_rate numeric,
  invoice_value numeric, agreed_value numeric, diff_value numeric, diff_settled numeric, paid_chosen numeric, paid_oldest_first numeric,
  open_balance numeric, over_settled numeric, age_days int)
language sql stable security definer set search_path = public as $$
  with b as (
    select s.id, s.party_id, s.quality_grade_id, s.bill_date, s.created_at, s.lorry_no::text as lorry_no, s.quantity_mt,
           nullif(s.bill_rate, 0) as bill_rate, nullif(s.actual_rate, 0) as agreed_rate,
           round(nullif(s.bill_rate, 0) * s.quantity_mt * 1000, 2) as invoice_value, round(nullif(s.actual_rate, 0) * s.quantity_mt * 1000, 2) as agreed_value
      from public.bill_settlements s join public.supplier_bill_scope(p_party) c on c.bill_id = s.id and c.scope = 'SUPPLIER'
     where s.bill_date <= p_as_on
  ), live as (   -- payments that counted on that day
    select p.id, p.party_id, p.amount from public.supplier_payments p
     where p.kind = 'PAYMENT' and p.paid_on <= p_as_on and (p_party is null or p.party_id = p_party)
       and not exists (select 1 from public.supplier_payments r where r.reverses_id = p.id and r.paid_on <= p_as_on)
  ), d as (
    select m.bill_id, sum(m.change) as settled from public.supplier_difference_moves(p_party) m where m.moved_on <= p_as_on group by 1
  ), k as (
    select l.bill_id, live.party_id, sum(l.amount) as chosen from public.supplier_payment_bills l join live on live.id = l.payment_id group by 1, 2
  ), room as (
    select b.*, coalesce(d.settled, 0) as diff_settled,
           greatest(b.agreed_value - coalesce(d.settled, 0), 0) as room, greatest(coalesce(d.settled, 0) - b.agreed_value, 0) as over_settled,
           least(coalesce(k.chosen, 0), greatest(b.agreed_value - coalesce(d.settled, 0), 0)) as chosen   -- all empty when there is no agreed rate
      from b left join d on d.bill_id = b.id left join k on k.bill_id = b.id and k.party_id = b.party_id
  ), pool as (   -- what is left of a supplier's payments after the chosen bills
    select t.party_id, sum(t.amt) as amt from (
      select live.party_id, live.amount as amt from live union all select r.party_id, r.over_settled - r.chosen from room r where r.room is not null) t group by 1
  ), spread as (
    select r.*, coalesce(p.amt, 0) as pool,
           coalesce(sum(r.room - r.chosen) over (partition by r.party_id order by r.bill_date, r.created_at, r.id rows between unbounded preceding and 1 preceding), 0) as before
      from room r left join pool p on p.party_id = r.party_id
  ), done as (
    select s.*, case when s.room is not null then least(s.room - s.chosen, greatest(s.pool - s.before, 0)) end as fifo from spread s
  )
  select id, party_id, quality_grade_id, bill_date, lorry_no, quantity_mt, bill_rate, agreed_rate, invoice_value, agreed_value, agreed_value - invoice_value,
         diff_settled, chosen, fifo, room - chosen - fifo, over_settled, p_as_on - bill_date
    from done;
$$;
revoke all on function public.supplier_bill_positions(date, uuid) from public, anon, authenticated;

create or replace function public.age_bucket(p_days int)
returns text
language sql immutable set search_path = public as $$
  select case when p_days <= 15 then '0-15' when p_days <= 30 then '16-30' else '30+' end;
$$;
revoke all on function public.age_bucket(int) from public, anon, authenticated;

-- 3. Record a supplier payment -----------------------------------------------------------------------------------------------
-- p_bill_ids: the bills it is for. May be empty. The oldest chosen bill is filled first. Any rest goes to the oldest open bills.
create or replace function public.record_supplier_payment(p_party_id uuid, p_amount numeric, p_paid_on date, p_mode text, p_utr text, p_note text,
  p_bill_ids uuid[], p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  utr_in  text := nullif(btrim(p_utr), '');
  note_in text := nullif(btrim(p_note), '');
  bills   uuid[] := array(select distinct x from unnest(p_bill_ids) x where x is not null order by x);
  amt     numeric := round(p_amount, 2);
  seen    public.supplier_payments;
  new_id  uuid;
  left_   numeric;
  part    numeric;
  r       record;
  n       int;
begin
  perform public.require_admin();
  if p_request_id is null then raise exception 'This payment form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;
  -- A second person waits here, and then sees what the first one recorded.
  perform 1 from public.parties p where p.id = p_party_id for no key update;
  if not found then raise exception 'NOT_FOUND: Supplier not found.' using errcode = 'P0002'; end if;

  -- The same form sent twice is one payment.
  select * into seen from public.supplier_payments p where p.request_id = p_request_id;
  if found then
    if seen.kind = 'PAYMENT' and seen.party_id = p_party_id and seen.amount = amt and seen.paid_on = p_paid_on and seen.payment_mode = p_mode
       and seen.utr is not distinct from utr_in and bills = array(select l.bill_id from public.supplier_payment_bills l where l.payment_id = seen.id order by 1) then
      return seen.id;
    end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;

  if exists (select 1 from public.parties p where p.id = p_party_id and public.party_buys_only(p.types)) then
    raise exception 'This party is a customer, not a supplier.' using errcode = '23514';
  end if;
  if amt is null or amt = 'NaN' or amt <= 0 then raise exception 'Enter an amount above 0.' using errcode = '22023'; end if;
  if p_paid_on is null then raise exception 'Enter the payment date.' using errcode = '22023'; end if;
  if p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The payment date cannot be in the future.' using errcode = '22023'; end if;
  if p_mode is null or p_mode not in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash') then raise exception 'Choose a payment mode.' using errcode = '22023'; end if;
  if length(utr_in) > 64 then raise exception 'The UTR or reference is too long.' using errcode = '22023'; end if;
  if length(note_in) > 500 then raise exception 'The note is too long.' using errcode = '22023'; end if;

  begin
    insert into public.supplier_payments (party_id, kind, amount, paid_on, payment_mode, utr, note, request_id, recorded_by_name)
      values (p_party_id, 'PAYMENT', amt, p_paid_on, p_mode, utr_in, note_in, p_request_id, public.bill_payment_actor()) returning id into new_id;
  exception when unique_violation then   -- the same ID saved for another supplier at the same moment
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;

  -- The new payment has no chosen bills yet, so it does not change the room on any bill here.
  left_ := amt; n := 0;
  for r in select v.bill_id, v.agreed_value, v.agreed_value - v.diff_settled - v.paid_chosen as room
             from public.supplier_bill_positions(date '9999-12-31', p_party_id) v where v.bill_id = any (bills) order by v.bill_date, v.bill_id
  loop
    n := n + 1;
    if r.agreed_value is null then raise exception 'A chosen bill has no agreed rate. Enter the rate first.' using errcode = '23514'; end if;
    if r.room <= 0 then raise exception 'A chosen bill is already covered by other payments.' using errcode = '23514'; end if;
    if left_ <= 0 then raise exception 'The amount does not reach every chosen bill. Choose fewer bills.' using errcode = '23514'; end if;
    part := least(left_, r.room);
    insert into public.supplier_payment_bills (payment_id, bill_id, amount) values (new_id, r.bill_id, part);
    left_ := left_ - part;
  end loop;
  if n <> cardinality(bills) then raise exception 'A chosen bill is not a purchase bill of this supplier.' using errcode = '23514'; end if;
  return new_id;
end;
$$;

-- 4. Reverse a supplier payment: the whole of it, once, with a reason ---------------------------------------------------------
create or replace function public.reverse_supplier_payment(p_payment_id uuid, p_reason text, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pay    public.supplier_payments;
  seen   public.supplier_payments;
  new_id uuid;
begin
  perform public.require_admin();
  if p_request_id is null then raise exception 'This form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Enter a reason for the reversal.' using errcode = '22023'; end if;
  select * into pay from public.supplier_payments p where p.id = p_payment_id;
  if not found then raise exception 'NOT_FOUND: Payment not found.' using errcode = 'P0002'; end if;
  perform 1 from public.parties p where p.id = pay.party_id for no key update;

  select * into seen from public.supplier_payments p where p.request_id = p_request_id;
  if found then
    if seen.reverses_id = p_payment_id then return seen.id; end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;
  if pay.kind <> 'PAYMENT' then raise exception 'A reversal cannot be reversed. Record the payment again.' using errcode = '23514'; end if;
  if exists (select 1 from public.supplier_payments r where r.reverses_id = pay.id) then raise exception 'This payment is already reversed.' using errcode = '23505'; end if;
  begin
    insert into public.supplier_payments (party_id, kind, amount, paid_on, payment_mode, utr, reason, reverses_id, request_id, recorded_by_name)
      values (pay.party_id, 'REVERSAL', pay.amount, (now() at time zone 'Asia/Kolkata')::date, pay.payment_mode, pay.utr, btrim(p_reason), pay.id, p_request_id, public.bill_payment_actor())
      returning id into new_id;
  exception when unique_violation then
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;
  return new_id;
end;
$$;

-- 5. Supplier summary with aging, counted from the bill date -------------------------------------------------------------------
-- Payments are always spread over all of a supplier's bills first; the filters only choose what is shown.
-- "advance" cannot be split by bill, so it is empty when a bill filter (grade, type, bucket) is on.
-- diff_to_pay and diff_to_recover are the whole rate differences and are never netted here.
create or replace function public.get_supplier_aging(p_as_on date default null, p_party_id uuid default null, p_grade_id uuid default null, p_bill_type text default null,
  p_bucket text default null, p_only_open boolean default false, p_search text default null, p_sort text default 'open_balance', p_desc boolean default true,
  p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  day       date := coalesce(p_as_on, (now() at time zone 'Asia/Kolkata')::date);
  by_bill   boolean := p_grade_id is not null or p_bill_type is not null or p_bucket is not null;
  look      text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  result    jsonb;
begin
  perform public.require_admin();
  if p_bill_type is not null and p_bill_type not in ('NC', 'C', 'NOT_SET', 'NO_ENTRY', 'BLANK') then raise exception 'Unknown bill type.' using errcode = '22023'; end if;
  if p_bucket is not null and p_bucket not in ('0-15', '16-30', '30+') then raise exception 'Unknown age bucket.' using errcode = '22023'; end if;
  if p_sort not in ('party_name', 'mt', 'invoice_value', 'agreed_value', 'paid', 'open_balance', 'over_30', 'oldest_days') then raise exception 'Unknown sort column.' using errcode = '22023'; end if;

  with pos as materialized (select * from public.supplier_bill_positions(day, p_party_id)),
  typed as (
    select pos.*, t.bill_type, t.bill_type_reason, case when pos.open_balance > 0 then public.age_bucket(pos.age_days) end as bucket
      from pos left join public.v_rate_variance_rows t on t.id = pos.bill_id
  ), shown as (
    select * from typed t
     where (p_grade_id is null or t.grade_id = p_grade_id) and (p_bucket is null or t.bucket = p_bucket)
       and (p_bill_type is null or t.bill_type = p_bill_type or (p_bill_type = 'NOT_SET' and t.bill_type is null) or t.bill_type_reason = p_bill_type)
  ), sums as (
    select s.party_id, count(*) as bills, sum(s.qty_mt) as mt,
           coalesce(sum(s.qty_mt) filter (where s.bill_type = 'C'), 0) as c_mt, coalesce(sum(s.qty_mt) filter (where s.bill_type = 'NC'), 0) as nc_mt,
           coalesce(sum(s.qty_mt) filter (where s.bill_type is null), 0) as not_set_mt,
           sum(s.invoice_value) as invoice_value, count(*) filter (where s.invoice_value is null) as no_invoice_rate,
           sum(s.agreed_value) as agreed_value, count(*) filter (where s.agreed_value is null) as no_agreed_rate,
           coalesce(sum(s.diff_value) filter (where s.diff_value > 0), 0) as diff_to_pay, coalesce(-sum(s.diff_value) filter (where s.diff_value < 0), 0) as diff_to_recover,
           coalesce(sum(s.diff_settled) filter (where s.diff_settled > 0), 0) as diff_paid, coalesce(-sum(s.diff_settled) filter (where s.diff_settled < 0), 0) as diff_received,
           coalesce(sum(s.paid_chosen + s.paid_oldest_first), 0) as paid_on_bills, coalesce(sum(s.over_settled), 0) as over_settled,
           coalesce(sum(s.open_balance), 0) as open_balance, count(*) filter (where s.open_balance > 0) as open_bills,
           coalesce(sum(s.open_balance) filter (where s.bucket = '0-15'), 0) as to_15, coalesce(sum(s.open_balance) filter (where s.bucket = '16-30'), 0) as to_30,
           coalesce(sum(s.open_balance) filter (where s.bucket = '30+'), 0) as over_30, max(s.age_days) filter (where s.open_balance > 0) as oldest_days
      from shown s group by 1
  ), paid as (
    select p.party_id, sum(case p.kind when 'PAYMENT' then p.amount else -p.amount end) as total from public.supplier_payments p
     where p.paid_on <= day and (p_party_id is null or p.party_id = p_party_id) group by 1
  ), rows as (
    select p.id as party_id, p.code, p.name as party_name, p.city, coalesce(s.bills, 0) as bills, coalesce(s.mt, 0) as mt, coalesce(s.c_mt, 0) as c_mt, coalesce(s.nc_mt, 0) as nc_mt,
           coalesce(s.not_set_mt, 0) as not_set_mt, s.invoice_value, coalesce(s.no_invoice_rate, 0) as no_invoice_rate, s.agreed_value, coalesce(s.no_agreed_rate, 0) as no_agreed_rate,
           coalesce(s.diff_to_pay, 0) as diff_to_pay, coalesce(s.diff_to_recover, 0) as diff_to_recover, coalesce(s.diff_paid, 0) as diff_paid, coalesce(s.diff_received, 0) as diff_received,
           case when by_bill then coalesce(s.paid_on_bills, 0) else coalesce(d.total, 0) end as paid,
           coalesce(s.open_balance, 0) as open_balance, coalesce(s.open_bills, 0) as open_bills, coalesce(s.to_15, 0) as to_15, coalesce(s.to_30, 0) as to_30, coalesce(s.over_30, 0) as over_30,
           s.oldest_days, case when not by_bill then coalesce(d.total, 0) - coalesce(s.paid_on_bills, 0) + coalesce(s.over_settled, 0) end as advance
      from sums s full join (select * from paid where not by_bill and total <> 0) d on d.party_id = s.party_id join public.parties p on p.id = coalesce(s.party_id, d.party_id)
     where (p.name ilike look or p.code ilike look or p.city ilike look) and (not p_only_open or s.open_balance > 0)
  ), page as (
    select r.*, row_number() over (order by
             case when p_sort = 'party_name' and not p_desc then lower(r.party_name) end, case when p_sort = 'party_name' and p_desc then lower(r.party_name) end desc,
             case when not p_desc then v.x end nulls last, case when p_desc then v.x end desc nulls last, lower(r.party_name), r.party_id) as at
      from rows r cross join lateral (select case p_sort when 'mt' then r.mt when 'invoice_value' then r.invoice_value when 'agreed_value' then r.agreed_value when 'paid' then r.paid
                                                        when 'open_balance' then r.open_balance when 'over_30' then r.over_30 when 'oldest_days' then r.oldest_days end as x) v
  )
  select jsonb_build_object(
    'as_on', day,
    'totals', (select jsonb_build_object('parties', count(*), 'bills', coalesce(sum(bills), 0), 'mt', coalesce(sum(mt), 0), 'c_mt', coalesce(sum(c_mt), 0), 'nc_mt', coalesce(sum(nc_mt), 0),
                 'not_set_mt', coalesce(sum(not_set_mt), 0), 'invoice_value', sum(invoice_value), 'agreed_value', sum(agreed_value), 'diff_to_pay', coalesce(sum(diff_to_pay), 0),
                 'diff_to_recover', coalesce(sum(diff_to_recover), 0), 'diff_paid', coalesce(sum(diff_paid), 0), 'diff_received', coalesce(sum(diff_received), 0), 'paid', coalesce(sum(paid), 0),
                 'open_balance', coalesce(sum(open_balance), 0), 'open_bills', coalesce(sum(open_bills), 0), 'to_15', coalesce(sum(to_15), 0), 'to_30', coalesce(sum(to_30), 0),
                 'over_30', coalesce(sum(over_30), 0), 'oldest_days', max(oldest_days), 'advance', case when not by_bill then coalesce(sum(advance), 0) end,
                 'no_invoice_rate', coalesce(sum(no_invoice_rate), 0), 'no_agreed_rate', coalesce(sum(no_agreed_rate), 0)) from rows),
    'rows', (select coalesce(jsonb_agg(to_jsonb(g) - 'at' order by g.at), '[]'::jsonb) from page g where g.at > greatest(p_offset, 0) and g.at <= greatest(p_offset, 0) + least(greatest(p_limit, 1), 1000)),
    'checks', (select jsonb_build_object('dispatch_bills', count(*) filter (where c.scope = 'DISPATCH'), 'customer_bills', count(*) filter (where c.scope = 'CUSTOMER'),
                 'customers', coalesce(jsonb_agg(distinct p.name) filter (where c.scope = 'CUSTOMER'), '[]'::jsonb))
                 from public.supplier_bill_scope(p_party_id) c join public.bill_settlements b on b.id = c.bill_id join public.parties p on p.id = b.party_id where b.bill_date <= day)
  ) into result;
  return result;
end;
$$;

-- 6. One supplier's ledger -----------------------------------------------------------------------------------------------------
-- Balance above 0: we owe the supplier. Below 0: the supplier holds our advance. closing = open_balance - advance, always.
create or replace function public.get_supplier_ledger(p_party_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  last_day  date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
  first_day date := coalesce(p_from, date '0001-01-01');
  who       record;
  result    jsonb;
begin
  perform public.require_admin();
  select p.id, p.code, p.name, p.city into who from public.parties p where p.id = p_party_id;
  if not found then raise exception 'NOT_FOUND: Supplier not found.' using errcode = 'P0002'; end if;
  if first_day > last_day then raise exception 'The first date is after the last date.' using errcode = '22023'; end if;

  with pos as materialized (select v.*, t.bill_type, t.bill_type_reason, g.name as grade_name from public.supplier_bill_positions(last_day, p_party_id) v
                              left join public.v_rate_variance_rows t on t.id = v.bill_id left join public.quality_grades g on g.id = v.grade_id),
  moves as (
    select v.bill_date as on_day, 1 as seq, b.created_at as at, 'BILL' as kind, v.bill_id as id, v.bill_id, v.agreed_value as change, null::text as payment_mode, null::text as utr, null::text as note
      from pos v join public.bill_settlements b on b.id = v.bill_id
    union all
    select m.moved_on, 2, m.recorded_at, m.kind, m.bill_id, m.bill_id, -m.change, m.payment_mode, m.utr, null
      from public.supplier_difference_moves(p_party_id) m join pos on pos.bill_id = m.bill_id where m.moved_on <= last_day and pos.agreed_value is not null
    union all
    select p.paid_on, 2, p.recorded_at, p.kind, p.id, null, case p.kind when 'PAYMENT' then -p.amount else p.amount end, p.payment_mode, p.utr, coalesce(p.reason, p.note)
      from public.supplier_payments p where p.party_id = p_party_id and p.paid_on <= last_day
  ), run as (
    select m.*, sum(coalesce(m.change, 0)) over (order by m.on_day, m.seq, m.at, m.id rows unbounded preceding) as balance, row_number() over (order by m.on_day, m.seq, m.at, m.id) as no from moves m
  )
  select jsonb_build_object(
    'party', to_jsonb(who), 'from', p_from, 'to', last_day,
    'opening', (select coalesce(sum(change), 0) from moves where on_day < first_day), 'closing', (select coalesce(sum(change), 0) from moves),
    'open_balance', (select coalesce(sum(open_balance), 0) from pos),
    'advance', (select coalesce(sum(open_balance), 0) from pos) - (select coalesce(sum(change), 0) from moves),
    'no_agreed_rate', (select count(*) from pos where agreed_value is null),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('date', r.on_day, 'kind', r.kind, 'id', r.id, 'bill_id', r.bill_id, 'lorry_no', v.lorry_no, 'grade', v.grade_name,
                  'bill_type', v.bill_type, 'bill_type_reason', v.bill_type_reason, 'change', r.change, 'balance', r.balance, 'payment_mode', r.payment_mode, 'utr', r.utr, 'note', r.note,
                  'reversed', r.kind = 'PAYMENT' and exists (select 1 from public.supplier_payments x where x.reverses_id = r.id))
                  || case when r.kind = 'BILL' then jsonb_build_object('mt', v.qty_mt, 'bill_rate', v.bill_rate, 'agreed_rate', v.agreed_rate, 'invoice_value', v.invoice_value,
                       'agreed_value', v.agreed_value, 'diff_value', v.diff_value, 'paid', v.paid_chosen + v.paid_oldest_first, 'paid_chosen', v.paid_chosen, 'open_balance', v.open_balance, 'age_days', v.age_days)
                     else '{}'::jsonb end order by r.no), '[]'::jsonb) from run r left join pos v on v.bill_id = r.bill_id where r.on_day >= first_day)
  ) into result;
  return result;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['record_supplier_payment(uuid, numeric, date, text, text, text, uuid[], uuid)', 'reverse_supplier_payment(uuid, text, uuid)',
    'get_supplier_aging(date, uuid, uuid, text, text, boolean, text, text, boolean, int, int)', 'get_supplier_ledger(uuid, date, date)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);   -- each one refuses anybody who is not an Admin
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
