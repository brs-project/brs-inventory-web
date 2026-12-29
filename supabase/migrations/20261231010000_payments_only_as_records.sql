-- Part payments, step 2 of 2: payments are saved only as records, and a bill with a payment is locked.
-- NOT APPLIED. Run by hand in the SQL Editor, with the address bar showing the BRS production project. Safe to run more than once.
-- Run this AFTER the matching app version is live. The older app saves payments straight on the bill, which this refuses.
-- Changes no existing rows.

begin;

set local lock_timeout = '5s';

do $$
declare n int;
begin
  if to_regclass('public.bill_payments') is null or to_regprocedure('public.get_bill_payments(uuid)') is null then
    raise exception 'STOP: 20261231000000 has not been run, or this is the wrong project.';
  end if;
  select count(*) into n
    from public.bill_settlements b
    join (select p.bill_id, sum(case when p.kind = 'PAYMENT' then p.amount else -p.amount end) as net from public.bill_payments p group by p.bill_id) r on r.bill_id = b.id
   where b.amount_paid < r.net;
  if n > 0 then raise exception 'STOP: % bill(s) show less paid than their payment records add up to. Nothing was changed.', n; end if;
end $$;

-- Runs as the caller on purpose: a direct save arrives as "authenticated", the payment functions arrive as their owner.
-- Named to run after the rate guard, which first puts back an agreed rate that a non-Admin may not change.
create or replace function public.bill_payment_guard()
returns trigger
language plpgsql set search_path = public as $$
declare
  direct boolean := current_user in ('authenticated', 'anon');
begin
  if tg_op <> 'INSERT' and auth.uid() is not null and (old.amount_paid > 0 or old.payment_status in ('paid', 'partial')) then
    if tg_op = 'DELETE' then
      raise exception 'This bill has a payment, so it cannot be deleted. An Admin can reverse the payment first.' using errcode = '23514';
    end if;
    if (new.actual_rate, new.bill_rate, new.quantity_mt, new.party_id, new.quality_grade_id, new.bill_date)
         is distinct from (old.actual_rate, old.bill_rate, old.quantity_mt, old.party_id, old.quality_grade_id, old.bill_date) then
      raise exception 'This bill has a payment, so its rates, weight, supplier, grade and date are locked. An Admin can reverse the payment first.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;   -- bills with payment records: see bill_payment_delete_guard in step 1

  if direct and (case when tg_op = 'INSERT' then
        new.payment_status is distinct from 'pending' or new.amount_paid <> 0 or new.settled_at is not null
      else
        (new.payment_status, new.amount_paid, new.settled_at, new.settled_by, new.bank_utr, new.payment_mode, new.payment_reference)
          is distinct from (old.payment_status, old.amount_paid, old.settled_at, old.settled_by, old.bank_utr, old.payment_mode, old.payment_reference)
      end) then
    raise exception 'Payments are now recorded one by one. Refresh the page, then use "Record payment" on the bill.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.bill_payment_guard() from public, anon, authenticated;

drop trigger if exists bill_settlements_zz_payment_guard on public.bill_settlements;
create trigger bill_settlements_zz_payment_guard before insert or update or delete on public.bill_settlements
  for each row execute function public.bill_payment_guard();

commit;
