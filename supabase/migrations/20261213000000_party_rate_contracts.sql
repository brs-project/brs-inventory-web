-- Party / Firm Rate Contract & Validity master.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Needs: 20261211010000 (app_role) and 20261211030000 (is_money_role).
--
-- Access (enforced here, not only in the screens):
--   read    admin, manager, accountant, auditor         (public.is_money_role())
--   create  admin, manager, accountant
--   update  admin, manager, accountant
--   delete  nobody. Rows are switched off with is_active = false.
--   operator, viewer, signed-out: no access to the table, the view or the lookup function.
--
-- Rate diff is Actual rate minus Over Billing rate, the same sign as bill_settlements.rate_diff.
-- Rates are in the unit set in app_settings.rate_unit (default ₹/kg, same as bill_settlements).
--
-- Rollback:
--   drop view if exists public.party_rate_contracts_view;
--   drop function if exists public.get_party_rate(uuid, date), public.expire_party_rate_contract(uuid),
--                           public.party_rate_contract_usage(uuid);
--   drop table if exists public.party_rate_contracts;   -- also removes its triggers and policies

begin;

do $$
begin
  if to_regprocedure('public.is_money_role()') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'Run 20261211010000_inward_rate_private.sql and 20261211030000_bill_settlements_by_role.sql first.';
  end if;
end $$;

create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

-- 1. Helpers ---------------------------------------------------------------------------------
-- Today in India. Used for every "is this slab active" decision so UTC midnight cannot shift it.
create or replace function public.ist_today()
returns date
language sql
stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

grant execute on function public.ist_today() to authenticated, service_role;

-- 2. Unit label setting ------------------------------------------------------------------------
alter table public.app_settings add column if not exists rate_unit text not null default '₹/kg';
alter table public.app_settings drop constraint if exists app_settings_rate_unit_check;
alter table public.app_settings add constraint app_settings_rate_unit_check check (rate_unit in ('₹/kg', '₹/MT'));

-- 3. Table ---------------------------------------------------------------------------------------
create table if not exists public.party_rate_contracts (
  id                uuid primary key default gen_random_uuid(),
  party_id          uuid not null references public.parties(id),
  start_date        date not null,
  end_date          date not null,
  actual_rate       numeric(12,2) not null,
  over_billing_rate numeric(12,2) not null,
  rate_diff         numeric(12,2) generated always as (actual_rate - over_billing_rate) stored,
  is_active         boolean not null default true,
  remarks           text,
  created_by        text,
  created_at        timestamptz not null default now(),
  updated_by        text,
  updated_at        timestamptz not null default now()
);

alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_dates_check;
alter table public.party_rate_contracts add  constraint party_rate_contracts_dates_check  check (end_date >= start_date);
alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_actual_check;
alter table public.party_rate_contracts add  constraint party_rate_contracts_actual_check check (actual_rate > 0);
alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_over_check;
alter table public.party_rate_contracts add  constraint party_rate_contracts_over_check   check (over_billing_rate > 0);

-- One live slab per firm on any day. Inactive rows are ignored, so a switched-off slab frees its dates.
alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_no_overlap;
alter table public.party_rate_contracts
  add constraint party_rate_contracts_no_overlap
  exclude using gist (party_id with =, daterange(start_date, end_date, '[]') with &&)
  where (is_active);

create index if not exists party_rate_contracts_party_dates_idx
  on public.party_rate_contracts (party_id, start_date, end_date);

-- 4. Guard: who did it, what may change ----------------------------------------------------------
create or replace function public.party_rate_contracts_guard()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  actor      text := coalesce(auth.jwt() ->> 'email', session_user);
  today      date := public.ist_today();
  used_count int;
  used_last  date;
begin
  if tg_op = 'INSERT' then
    new.created_by := actor;
    new.created_at := now();
    new.updated_by := actor;
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_by := actor;
  new.updated_at := now();

  -- Switching a slab off is always allowed.
  if old.is_active and not new.is_active then
    return new;
  end if;

  if not old.is_active then
    raise exception 'RATE_INACTIVE: This slab is switched off. Use Clone / Renew to create a new one.'
      using errcode = 'P0001';
  end if;

  if old.end_date < today then
    raise exception 'RATE_EXPIRED: An expired slab cannot be edited. Use Clone / Renew to create a new one.'
      using errcode = 'P0001';
  end if;

  -- Bills of this firm that fall inside the slab. Their own saved rates never change.
  select count(*), max(bill_date)
    into used_count, used_last
    from public.bill_settlements
   where party_id = old.party_id
     and bill_date between old.start_date and old.end_date;

  if used_count > 0 and (new.party_id <> old.party_id or new.start_date <> old.start_date) then
    raise exception 'RATE_LOCKED: % bill(s) already use this slab, so the firm and start date are locked.', used_count
      using errcode = 'P0001';
  end if;

  if old.start_date <= today then   -- slab is running now
    if new.end_date < greatest(today, coalesce(used_last, today)) then
      raise exception 'RATE_END_TOO_EARLY: The end date cannot be before today or the latest bill (%).',
        to_char(greatest(today, coalesce(used_last, today)), 'DD Mon YYYY')
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists party_rate_contracts_guard on public.party_rate_contracts;
create trigger party_rate_contracts_guard
  before insert or update on public.party_rate_contracts
  for each row execute function public.party_rate_contracts_guard();

-- 5. Audit trail: written by the database so it cannot be skipped -------------------------------
create or replace function public.party_rate_contracts_audit()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  act    text;
  actor  text := coalesce(auth.jwt() ->> 'email', session_user);
  old_json text;
  new_json text := to_jsonb(new)::text;
begin
  if tg_op = 'INSERT' then
    act := 'CREATE';
    old_json := null;
  else
    act := coalesce(
      nullif(current_setting('app.audit_action', true), ''),
      case when old.is_active and not new.is_active then 'DEACTIVATE' else 'UPDATE' end
    );
    old_json := to_jsonb(old)::text;
  end if;

  -- Literals keep this working whether entity_id / the json columns are text, uuid, json or jsonb.
  execute format(
    'insert into public.audit_logs (entity, entity_id, action, before_json, after_json, performed_by) values (%L, %L, %L, %L, %L, %L)',
    'party_rate_contracts', new.id::text, act, old_json, new_json, actor
  );
  return new;
end;
$$;

drop trigger if exists party_rate_contracts_audit on public.party_rate_contracts;
create trigger party_rate_contracts_audit
  after insert or update on public.party_rate_contracts
  for each row execute function public.party_rate_contracts_audit();

-- 6. Row-level security: no delete policy, so deleting is impossible --------------------------------
alter table public.party_rate_contracts enable row level security;

drop policy if exists party_rate_contracts_read   on public.party_rate_contracts;
drop policy if exists party_rate_contracts_insert on public.party_rate_contracts;
drop policy if exists party_rate_contracts_update on public.party_rate_contracts;

create policy party_rate_contracts_read on public.party_rate_contracts
  for select to authenticated using (public.is_money_role());

create policy party_rate_contracts_insert on public.party_rate_contracts
  for insert to authenticated
  with check (public.app_role() in ('admin', 'manager', 'accountant'));

create policy party_rate_contracts_update on public.party_rate_contracts
  for update to authenticated
  using      (public.app_role() in ('admin', 'manager', 'accountant'))
  with check (public.app_role() in ('admin', 'manager', 'accountant'));

revoke all on public.party_rate_contracts from anon, authenticated;
grant select, insert, update on public.party_rate_contracts to authenticated;

-- 7. Grid view with the firm details and the status worked out in IST -----------------------------
create or replace view public.party_rate_contracts_view
with (security_invoker = true) as
select
  c.id, c.party_id, c.start_date, c.end_date, c.actual_rate, c.over_billing_rate, c.rate_diff,
  c.is_active, c.remarks, c.created_by, c.created_at, c.updated_by, c.updated_at,
  case
    when not c.is_active              then 'Inactive'
    when c.end_date   < public.ist_today() then 'Expired'
    when c.start_date > public.ist_today() then 'Upcoming'
    else 'Active'
  end as status,
  p.code  as party_code,
  p.name  as party_name,
  p.city  as party_city,
  p.gstin as party_gstin
from public.party_rate_contracts c
join public.parties p on p.id = c.party_id;

revoke all on public.party_rate_contracts_view from anon;
grant select on public.party_rate_contracts_view to authenticated;

-- 8. Functions the app calls -------------------------------------------------------------------------
-- Rate that applies to a firm on a date. Returns nothing for operators, viewers and signed-out callers.
create or replace function public.get_party_rate(p_party_id uuid, p_txn_date date)
returns table (contract_id uuid, actual_rate numeric, over_billing_rate numeric)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select c.id, c.actual_rate, c.over_billing_rate
    from public.party_rate_contracts c
   where public.is_money_role()
     and c.party_id = p_party_id
     and c.is_active
     and p_txn_date between c.start_date and c.end_date
   limit 1;
$$;

revoke all on function public.get_party_rate(uuid, date) from public, anon;
grant execute on function public.get_party_rate(uuid, date) to authenticated, service_role;

-- How many bills use a slab and the date of the latest one (drives which fields the edit form locks).
create or replace function public.party_rate_contract_usage(p_id uuid)
returns table (linked_count bigint, latest_bill_date date)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select count(b.id), max(b.bill_date)
    from public.party_rate_contracts c
    left join public.bill_settlements b
      on b.party_id = c.party_id and b.bill_date between c.start_date and c.end_date
   where public.is_money_role() and c.id = p_id
   group by c.id;
$$;

revoke all on function public.party_rate_contract_usage(uuid) from public, anon;
grant execute on function public.party_rate_contract_usage(uuid) to authenticated, service_role;

-- Ends a running slab today (or switches an upcoming one off) and records EXPIRE / DEACTIVATE.
create or replace function public.expire_party_rate_contract(p_id uuid)
returns setof public.party_rate_contracts
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.party_rate_contracts;
  today date := public.ist_today();
begin
  if public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'RATE_FORBIDDEN: Only admin, manager or accountant can expire a slab.' using errcode = '42501';
  end if;

  select * into c from public.party_rate_contracts where id = p_id for update;
  if not found then
    raise exception 'RATE_NOT_FOUND: Slab not found.' using errcode = 'P0002';
  end if;

  if not c.is_active or c.end_date < today or (c.start_date <= today and c.end_date = today) then
    raise exception 'RATE_EXPIRED: This slab has already ended, ends today, or is switched off.' using errcode = 'P0001';
  end if;

  if c.start_date > today then
    perform set_config('app.audit_action', 'DEACTIVATE', true);
    return query update public.party_rate_contracts set is_active = false where id = p_id returning *;
  else
    perform set_config('app.audit_action', 'EXPIRE', true);
    return query update public.party_rate_contracts set end_date = today where id = p_id returning *;
  end if;
end;
$$;

revoke all on function public.expire_party_rate_contract(uuid) from public, anon;
grant execute on function public.expire_party_rate_contract(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- Check after running (as the SQL editor):
--   select conname from pg_constraint where conrelid = 'public.party_rate_contracts'::regclass;
--   -- expect ..._dates_check, ..._actual_check, ..._over_check, ..._no_overlap and the primary key / foreign key
--   select policyname, cmd from pg_policies where tablename = 'party_rate_contracts';   -- select, insert, update only
