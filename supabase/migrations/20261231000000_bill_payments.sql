-- Part payments, step 1 of 2: one record for each payment on a bill.
-- NOT APPLIED. Run by hand in the SQL Editor, with the address bar showing the BRS production project. Safe to run more than once.
-- Needs 20261230000000 first. Run this BEFORE the matching app version goes live; step 2 (20261231010000) goes in after it.
-- Changes no existing rows. Bills that are already paid get no invented payment records.
-- The app that is live now keeps working: its settle_bill call keeps its name and now also writes a record.
-- "Payment" is the rate difference, kg x (agreed rate - invoice rate) without its sign. It is not the invoice amount.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.bill_tickets') is null or to_regprocedure('public.is_money_role()') is null or to_regclass('public.audit_logs') is null then
    raise exception 'STOP: 20261230000000 has not been run, or this is the wrong project.';
  end if;
end $$;

-- 1. The records. Never edited and never deleted: a mistake is undone by adding a reversal ---------------------------------
-- bill_id is not a foreign key on purpose: the records stay when an Admin deletes a bill whose payments were all reversed.
create table if not exists public.bill_payments (
  id               uuid primary key default gen_random_uuid(),
  bill_id          uuid not null,
  kind             text not null check (kind in ('PAYMENT', 'REVERSAL')),
  amount           numeric(14, 2) not null check (amount > 0 and amount <> 'NaN'),
  paid_on          date not null,
  payment_mode     text check (payment_mode in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash')),
  utr              text check (length(utr) <= 64),
  reason           text,
  reverses_id      uuid unique references public.bill_payments (id) on delete restrict,
  request_id       uuid not null unique,
  recorded_by      uuid default auth.uid(),
  recorded_by_name text,
  recorded_at      timestamptz not null default clock_timestamp(),
  constraint bill_payments_reversal check ((kind = 'REVERSAL') = (reverses_id is not null) and (kind = 'PAYMENT' or length(btrim(reason)) > 0))
);
create index if not exists bill_payments_bill_idx on public.bill_payments (bill_id);

-- New tables here give signed-in users every right by default, so take them away first. Only the functions below write.
alter table public.bill_payments enable row level security;
revoke all on public.bill_payments from public, anon, authenticated;
grant select on public.bill_payments to authenticated;
drop policy if exists bill_payments_read on public.bill_payments;
create policy bill_payments_read on public.bill_payments for select to authenticated using ((select public.is_money_role()));

-- Holds for everyone, the owner and the functions below included.
create or replace function public.bill_payments_append_only()
returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Payment history cannot be changed or deleted.' using errcode = '42501';
end;
$$;
revoke all on function public.bill_payments_append_only() from public, anon, authenticated;
drop trigger if exists bill_payments_append_only on public.bill_payments;
create trigger bill_payments_append_only before update or delete or truncate on public.bill_payments
  for each statement execute function public.bill_payments_append_only();

-- 2. Shared by the functions below; nobody can call these directly ---------------------------------------------------------
create or replace function public.bill_payment_actor()
returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select p.full_name::text from public.user_profiles p where p.auth_user_id = auth.uid() limit 1), auth.jwt() ->> 'email', session_user::text);
$$;
revoke all on function public.bill_payment_actor() from public, anon, authenticated;

-- Moves the bill's total by p_change and works out its status from it. The caller holds the lock on the bill.
create or replace function public.bill_payment_apply(p_bill_id uuid, p_change numeric)
returns void
language plpgsql security definer set search_path = public as $$
declare
  owed  numeric;
  total numeric;
  last  record;
begin
  select abs(b.rtgs_amount), greatest(b.amount_paid + p_change, 0) into owed, total from public.bill_settlements b where b.id = p_bill_id;
  select p.utr, p.payment_mode into last
    from public.bill_payments p
   where p.bill_id = p_bill_id and p.kind = 'PAYMENT' and not exists (select 1 from public.bill_payments r where r.reverses_id = p.id)
   order by p.recorded_at desc limit 1;
  update public.bill_settlements b
     set amount_paid       = total,
         payment_status    = case when total = 0 then 'pending' when total >= owed then 'paid' else 'partial' end,
         settled_at        = case when total > 0 and total >= owed then clock_timestamp() end,
         bank_utr          = last.utr,
         payment_reference = last.utr,
         payment_mode      = last.payment_mode
   where b.id = p_bill_id;
end;
$$;
revoke all on function public.bill_payment_apply(uuid, numeric) from public, anon, authenticated;

-- p_amount null means everything that is left.
create or replace function public.bill_payment_add(p_bill_id uuid, p_amount numeric, p_paid_on date, p_mode text, p_utr text, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  today  date := (now() at time zone 'Asia/Kolkata')::date;
  on_day date := coalesce(p_paid_on, (now() at time zone 'Asia/Kolkata')::date);
  utr_in text := nullif(btrim(p_utr), '');
  bill   record;
  seen   public.bill_payments;
  left_  numeric;
  amt    numeric;
  new_id uuid;
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: You cannot settle bills.' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'This payment form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;

  -- A second person waits here, and then sees what the first one paid.
  select b.id, b.actual_rate, b.bill_rate, b.amount_paid, abs(b.rtgs_amount) as owed into bill from public.bill_settlements b where b.id = p_bill_id for update;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;

  -- The same form sent twice is one payment.
  select * into seen from public.bill_payments p where p.request_id = p_request_id;
  if found then
    if seen.kind = 'PAYMENT' and seen.bill_id = p_bill_id and seen.amount = round(p_amount, 2) and (p_paid_on is null or seen.paid_on = p_paid_on)
       and seen.payment_mode is not distinct from p_mode and seen.utr is not distinct from utr_in then
      return seen.id;
    end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;

  if coalesce(bill.bill_rate, 0) <= 0 then
    raise exception 'Enter the invoice rate before marking this bill paid or part paid.' using errcode = '23514';
  end if;
  if coalesce(bill.actual_rate, 0) <= 0 then
    raise exception 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.' using errcode = '23514';
  end if;
  if bill.owed = 0 then raise exception 'There is nothing to pay on this bill.' using errcode = '23514'; end if;
  left_ := bill.owed - bill.amount_paid;
  if left_ <= 0 then raise exception 'This bill is already paid in full.' using errcode = '23514'; end if;

  amt := case when p_amount is null then left_ else round(p_amount, 2) end;
  if amt = 'NaN' or amt <= 0 then raise exception 'Enter an amount above 0.' using errcode = '22023'; end if;
  if amt > left_ then raise exception 'Only % is left to pay on this bill.', to_char(left_, 'FM999999999990.00') using errcode = '23514'; end if;
  if on_day > today then raise exception 'The payment date cannot be in the future.' using errcode = '22023'; end if;
  if p_mode is not null and p_mode not in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash') then raise exception 'Choose a payment mode.' using errcode = '22023'; end if;
  if length(utr_in) > 64 then raise exception 'The UTR or reference is too long.' using errcode = '22023'; end if;

  begin
    insert into public.bill_payments (bill_id, kind, amount, paid_on, payment_mode, utr, request_id, recorded_by_name)
      values (p_bill_id, 'PAYMENT', amt, on_day, p_mode, utr_in, p_request_id, public.bill_payment_actor())
      returning id into new_id;
  exception when unique_violation then   -- the same ID saved on another bill at the same moment
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;
  perform public.bill_payment_apply(p_bill_id, amt);
  return new_id;
end;
$$;
revoke all on function public.bill_payment_add(uuid, numeric, date, text, text, uuid) from public, anon, authenticated;

-- 3. Record a payment ------------------------------------------------------------------------------------------------------
create or replace function public.record_bill_payment(p_bill_id uuid, p_amount numeric, p_paid_on date, p_mode text, p_utr text, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null then raise exception 'Enter an amount above 0.' using errcode = '22023'; end if;
  if p_mode is null then raise exception 'Choose a payment mode.' using errcode = '22023'; end if;
  return public.bill_payment_add(p_bill_id, p_amount, p_paid_on, p_mode, p_utr, p_request_id);
end;
$$;
revoke all on function public.record_bill_payment(uuid, numeric, date, text, text, uuid) from public, anon;
grant execute on function public.record_bill_payment(uuid, numeric, date, text, text, uuid) to authenticated;

-- The name the live app calls. It pays whatever is left, as one record. A bill that is already paid stays as it is.
create or replace function public.settle_bill(p_id uuid, p_utr text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  cur record;
begin
  if public.app_role() is null or public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: You cannot settle bills.' using errcode = '42501';
  end if;
  select b.payment_status, b.amount_paid, abs(b.rtgs_amount) as owed into cur from public.bill_settlements b where b.id = p_id for update;
  if found and cur.payment_status = 'paid' and cur.amount_paid >= cur.owed then return p_id; end if;
  perform public.bill_payment_add(p_id, null, null, null, p_utr, gen_random_uuid());
  return p_id;
end;
$$;
revoke all on function public.settle_bill(uuid, text) from public, anon;
grant execute on function public.settle_bill(uuid, text) to authenticated;

-- 4. Reverse a payment: Admin only, the whole of it, once, with a reason ----------------------------------------------------
create or replace function public.reverse_bill_payment(p_payment_id uuid, p_reason text, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pay    public.bill_payments;
  seen   public.bill_payments;
  new_id uuid;
begin
  if public.app_role() is distinct from 'admin' then raise exception 'FORBIDDEN: Only an Admin can reverse a payment.' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'This form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Enter a reason for the reversal.' using errcode = '22023'; end if;

  select * into pay from public.bill_payments p where p.id = p_payment_id;
  if not found then raise exception 'NOT_FOUND: Payment not found.' using errcode = 'P0002'; end if;
  -- A payment never moves to another bill, so its bill can be read before the lock. Everything that can change is read after it.
  perform 1 from public.bill_settlements b where b.id = pay.bill_id for update;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;

  select * into seen from public.bill_payments p where p.request_id = p_request_id;
  if found then
    if seen.reverses_id = p_payment_id then return seen.id; end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;
  if pay.kind <> 'PAYMENT' then raise exception 'A reversal cannot be reversed. Record the payment again.' using errcode = '23514'; end if;
  if exists (select 1 from public.bill_payments r where r.reverses_id = pay.id) then
    raise exception 'This payment is already reversed.' using errcode = '23505';
  end if;

  begin
    insert into public.bill_payments (bill_id, kind, amount, paid_on, payment_mode, utr, reason, reverses_id, request_id, recorded_by_name)
      values (pay.bill_id, 'REVERSAL', pay.amount, (now() at time zone 'Asia/Kolkata')::date, pay.payment_mode, pay.utr, btrim(p_reason), pay.id, p_request_id, public.bill_payment_actor())
      returning id into new_id;
  exception when unique_violation then
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;
  perform public.bill_payment_apply(pay.bill_id, -pay.amount);
  return new_id;
end;
$$;
revoke all on function public.reverse_bill_payment(uuid, text, uuid) from public, anon;
grant execute on function public.reverse_bill_payment(uuid, text, uuid) to authenticated;

-- 5. What a bill owes, what was paid, and every record ---------------------------------------------------------------------
-- "earlier" is money recorded before payment records existed. "blocked" says why it cannot be paid, without naming the agreed rate.
create or replace function public.get_bill_payments(p_bill_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b       record;
  net     numeric;
  entries jsonb;
  owed    numeric;   -- stays empty while a rate is missing or 0
begin
  if not public.is_money_role() then raise exception 'FORBIDDEN: You cannot see payments.' using errcode = '42501'; end if;
  select s.actual_rate, s.bill_rate, s.rtgs_amount, s.amount_paid, s.payment_status into b from public.bill_settlements s where s.id = p_bill_id;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;
  select coalesce(sum(case when p.kind = 'PAYMENT' then p.amount else -p.amount end), 0),
         coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'amount', p.amount, 'paid_on', p.paid_on, 'payment_mode', p.payment_mode, 'utr', p.utr,
           'reason', p.reason, 'reverses_id', p.reverses_id, 'recorded_by_name', p.recorded_by_name, 'recorded_at', p.recorded_at,
           'reversed', exists (select 1 from public.bill_payments r where r.reverses_id = p.id)) order by p.recorded_at), '[]'::jsonb)
    into net, entries from public.bill_payments p where p.bill_id = p_bill_id;
  if b.actual_rate > 0 and b.bill_rate > 0 then owed := abs(b.rtgs_amount); end if;
  return jsonb_build_object(
    'owed', owed, 'paid', b.amount_paid, 'left', case when owed is not null then greatest(owed - b.amount_paid, 0) end,
    'earlier', greatest(b.amount_paid - net, 0), 'direction', case when b.rtgs_amount < 0 then 'RECEIVE' else 'PAY' end, 'status', b.payment_status,
    'blocked', case when coalesce(b.bill_rate, 0) <= 0 then 'Enter the invoice rate before marking this bill paid or part paid.'
                    when coalesce(b.actual_rate, 0) <= 0 then 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.'
                    when b.rtgs_amount = 0 then 'There is nothing to pay on this bill.' end,
    'entries', entries);
end;
$$;
revoke all on function public.get_bill_payments(uuid) from public, anon;
grant execute on function public.get_bill_payments(uuid) to authenticated;

-- The same amounts for every bill, for lists and the bank export. Empty while a rate is missing or 0. Never the agreed rate.
create or replace function public.get_bill_balances()
returns table (bill_id uuid, owed numeric, amount_left numeric, direction text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_money_role() then raise exception 'FORBIDDEN: You cannot see payments.' using errcode = '42501'; end if;
  return query
    select b.id, o.amt, case when o.amt is not null then greatest(o.amt - b.amount_paid, 0) end, case when o.amt is null then null when b.rtgs_amount < 0 then 'RECEIVE' else 'PAY' end
      from public.bill_settlements b
      cross join lateral (select case when b.actual_rate > 0 and b.bill_rate > 0 then abs(b.rtgs_amount) end as amt) o;
end;
$$;
revoke all on function public.get_bill_balances() from public, anon;
grant execute on function public.get_bill_balances() to authenticated;

-- 6. Delete a bill whose payments were all reversed: Admin only. Its payment records stay ------------------------------------
-- Runs for every way a bill can go, also when its dispatch or supplier is deleted. The row is already locked at this point.
-- The audit copy holds the agreed rate. Only Admin can read audit rows of bill_settlements (policy audit_logs_read).
create or replace function public.bill_payment_delete_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  history jsonb;
begin
  select jsonb_agg(to_jsonb(p) order by p.recorded_at) into history from public.bill_payments p where p.bill_id = old.id;
  if history is null then return old; end if;
  if old.amount_paid <> 0 or old.payment_status <> 'pending' then
    raise exception 'This bill has a payment, so it cannot be deleted. An Admin can reverse the payment first.' using errcode = '23514';
  end if;
  if auth.uid() is not null and public.app_role() is distinct from 'admin' then
    raise exception 'This bill has payment history. Only an Admin can delete it.' using errcode = '23514';
  end if;
  insert into public.audit_logs (entity, entity_id, action, before_json, after_json, performed_by)
    values ('bill_settlements', old.id, 'DELETE', jsonb_build_object('bill', to_jsonb(old), 'bill_payments', history), null, public.bill_payment_actor());
  return old;
end;
$$;
revoke all on function public.bill_payment_delete_guard() from public, anon, authenticated;
drop trigger if exists bill_settlements_payment_delete_guard on public.bill_settlements;
create trigger bill_settlements_payment_delete_guard before delete on public.bill_settlements
  for each row execute function public.bill_payment_delete_guard();

create or replace function public.delete_reversed_bill(p_bill_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b record;
begin
  if public.app_role() is distinct from 'admin' then raise exception 'FORBIDDEN: Only an Admin can delete this bill.' using errcode = '42501'; end if;
  select s.amount_paid, s.payment_status into b from public.bill_settlements s where s.id = p_bill_id for update;
  if not found then raise exception 'NOT_FOUND: Bill not found.' using errcode = 'P0002'; end if;
  if b.amount_paid <> 0 or b.payment_status <> 'pending' then
    raise exception 'This bill has a payment. Reverse it first, then delete the bill.' using errcode = '23514';
  end if;
  delete from public.bill_settlements s where s.id = p_bill_id;
end;
$$;
revoke all on function public.delete_reversed_bill(uuid) from public, anon;
grant execute on function public.delete_reversed_bill(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
