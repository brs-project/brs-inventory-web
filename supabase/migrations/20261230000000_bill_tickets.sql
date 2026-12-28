-- Phase 1: a bill is made from its weighbridge ticket and stays linked to it.
-- NOT APPLIED. Run by hand in the SQL Editor, with the address bar showing the BRS production project. Safe to run more than once.
-- Needs 20261229000000 first. Run this BEFORE the matching app version goes live.
-- Changes no existing rows and links no old bills: only a person may decide which old bill belongs to which ticket.
-- The app that is live now keeps working. The guards apply to linked records only, and it makes none.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.app_role()') is null or to_regprocedure('public.is_money_role()') is null
     or to_regprocedure('public.bill_settlements_empty_invoice_rate()') is null then
    raise exception 'STOP: 20261229000000 has not been run, or this is the wrong project.';
  end if;
end $$;

-- 1. Which bill belongs to which ticket: one bill per ticket and one ticket per bill ------------------------------------
create table if not exists public.bill_tickets (
  id          uuid primary key default gen_random_uuid(),
  bill_id     uuid not null references public.bill_settlements (id) on delete cascade,
  inward_id   uuid references public.inventory_transactions (id) on delete restrict,
  dispatch_id uuid references public.dispatch_records (id) on delete restrict,
  link_source text not null check (link_source in ('CREATED_FROM_TICKET', 'CONFIRMED_BY_PERSON')),
  linked_by   uuid default auth.uid(),
  linked_at   timestamptz not null default now(),
  constraint bill_tickets_one_ticket check (num_nonnulls(inward_id, dispatch_id) = 1)
);
create unique index if not exists bill_tickets_bill_key on public.bill_tickets (bill_id);
create unique index if not exists bill_tickets_inward_key on public.bill_tickets (inward_id) where inward_id is not null;
create unique index if not exists bill_tickets_dispatch_key on public.bill_tickets (dispatch_id) where dispatch_id is not null;

-- New tables here give signed-in users every right by default, so take them away first. Only the function below writes.
alter table public.bill_tickets enable row level security;
revoke all on public.bill_tickets from public, anon, authenticated;
grant select on public.bill_tickets to authenticated;
drop policy if exists bill_tickets_read on public.bill_tickets;
create policy bill_tickets_read on public.bill_tickets for select to authenticated using ((select public.is_money_role()));

-- 2. An unlinked bill that looks like the same load. Used to stop double billing, never to link anything ----------------
create or replace function public.unlinked_bill_like(t public.inventory_transactions)
returns boolean
language sql stable set search_path = public as $$
  select exists (
    select 1 from public.bill_settlements b
     where b.party_id = t.party_id and b.bill_date = t.transaction_date and b.quantity_mt = t.weight_mt
       and (b.quality_grade_id = t.quality_grade_id or b.quality_grade_id is null)
       and regexp_replace(upper(coalesce(b.lorry_no, '')), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(coalesce(t.lorry_number, '')), '[^A-Z0-9]', '', 'g')
       and b.dispatch_id is null
       and not exists (select 1 from public.bill_tickets k where k.bill_id = b.id));
$$;
revoke all on function public.unlinked_bill_like(public.inventory_transactions) from public, anon, authenticated;

-- 3. Make the bill. The app sends the ticket and the invoice rate per kg, if known; every other fact is copied here -------
create or replace function public.create_bill_from_ticket(p_inward_id uuid, p_bill_rate numeric default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  who    text := public.app_role();
  t      public.inventory_transactions;
  v_bill uuid;
begin
  if who is null or who not in ('admin', 'manager', 'accountant', 'operator') then
    raise exception 'You cannot create bills.' using errcode = '42501';
  end if;
  if who = 'operator' and p_bill_rate is not null then
    raise exception 'You cannot enter an invoice rate.' using errcode = '42501';
  end if;
  if p_bill_rate < 0 or p_bill_rate = 'NaN' then
    raise exception 'Enter an invoice rate above 0, or leave it empty.' using errcode = '22023';
  end if;

  -- The lock makes a second person wait here, and then find the ticket already billed.
  select * into t from public.inventory_transactions i where i.id = p_inward_id for update;
  if not found then raise exception 'This weighbridge entry was not found.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.bill_tickets k where k.inward_id = t.id) then
    raise exception 'This entry is already billed.' using errcode = '23505';
  end if;
  if t.transaction_type <> 'INWARD' or t.status <> 'Completed' or t.party_id is null then
    raise exception 'Only a completed inward entry with a supplier can be billed.' using errcode = '23514';
  end if;
  if public.unlinked_bill_like(t) then
    raise exception 'A bill for this load may already exist. Check it before making another.' using errcode = '23505';
  end if;

  -- The existing triggers on bills store 0 as empty and add the contract rate.
  insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, bill_rate, payment_status, notes)
    values (t.party_id, t.quality_grade_id, t.lorry_number, t.weight_mt, t.transaction_date, round(p_bill_rate, 2), 'pending', 'Inward Slip: ' || t.invoice_no)
    returning id into v_bill;
  insert into public.bill_tickets (bill_id, inward_id, link_source) values (v_bill, t.id, 'CREATED_FROM_TICKET');
  return v_bill;
end;
$$;
revoke all on function public.create_bill_from_ticket(uuid, numeric) from public, anon;
grant execute on function public.create_bill_from_ticket(uuid, numeric) to authenticated;

-- 4. Completed inward tickets with no linked bill. Money roles only; for anyone else the list is empty --------------------
create or replace function public.get_unbilled_tickets()
returns table (id uuid, transaction_date date, invoice_no text, party_name text, grade_name text, lorry_number text, weight_mt numeric, may_be_billed boolean)
language sql stable security definer set search_path = public as $$
  select t.id, t.transaction_date, t.invoice_no::text, p.name::text, g.name::text, t.lorry_number::text, t.weight_mt, public.unlinked_bill_like(t)
    from public.inventory_transactions t
    join public.parties p on p.id = t.party_id
    left join public.quality_grades g on g.id = t.quality_grade_id
   where (select public.is_money_role())
     and t.transaction_type = 'INWARD' and t.status = 'Completed'
     and not exists (select 1 from public.bill_tickets k where k.inward_id = t.id)
   order by t.transaction_date desc, t.created_at desc;
$$;
revoke all on function public.get_unbilled_tickets() from public, anon;
grant execute on function public.get_unbilled_tickets() to authenticated;

-- 5. A linked bill and its ticket cannot drift apart -----------------------------------------------------------------------
create or replace function public.bill_follows_ticket()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.party_id, new.quality_grade_id, new.quantity_mt, new.bill_date, upper(btrim(new.lorry_no)))
       is distinct from (old.party_id, old.quality_grade_id, old.quantity_mt, old.bill_date, upper(btrim(old.lorry_no)))
     and exists (select 1 from public.bill_tickets k where k.bill_id = old.id and k.inward_id is not null) then
    raise exception 'This bill follows its weighbridge entry. To correct the supplier, grade, lorry, weight or date, delete the unpaid bill, correct the entry, and bill it again.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.bill_follows_ticket() from public, anon, authenticated;
drop trigger if exists bill_follows_ticket on public.bill_settlements;
create trigger bill_follows_ticket before update on public.bill_settlements
  for each row execute function public.bill_follows_ticket();

create or replace function public.billed_ticket_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (new.party_id, new.quality_grade_id, new.weight_mt, new.transaction_date, upper(btrim(new.lorry_number)), new.status, new.transaction_type)
         is not distinct from (old.party_id, old.quality_grade_id, old.weight_mt, old.transaction_date, upper(btrim(old.lorry_number)), old.status, old.transaction_type) then
      return new;
    end if;
  end if;
  if exists (select 1 from public.bill_tickets k where k.inward_id = old.id) then
    raise exception 'This entry has a bill. Delete the unpaid bill first, then correct the entry and bill it again.' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.billed_ticket_guard() from public, anon, authenticated;
drop trigger if exists billed_ticket_guard on public.inventory_transactions;
create trigger billed_ticket_guard before update or delete on public.inventory_transactions
  for each row execute function public.billed_ticket_guard();

commit;
notify pgrst, 'reload schema';
