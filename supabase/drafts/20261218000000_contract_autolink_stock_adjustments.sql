-- DRAFT FOR REVIEW. NOT APPLIED. Do not run on production until approved and a backup is confirmed.
-- Run order on the DEV project first. Whole file is one transaction; a failure changes nothing.
--
-- Parts
--   0  audit_logs: Admin reads everything; manager/auditor never read rate, link or stock rows. New action names.
--   A  party_rate_contracts.grade_id + overlap rule that allows different grades side by side.
--   B  Private link record (Admin only) + triggers on bill_settlements that link the contract rate.
--   B2 save_bill_rate(): the only way manager/accountant write bill_rate (no actual_rate in or out).
--   C  stock_adjustments (immutable, Admin insert) + a view without the free-text notes.
--
-- NOT in this file, waiting for live definitions (see "Open items" at the bottom):
--   * Variance view/functions using the stored contract_id and the "Valued, not billed" bucket (D1, D5)
--   * Unified stock formula and the server-side over-dispatch guard (D3, D4)
--   * Committing the Phase 2 guards that were applied by hand (get_party_rate, variance RPCs, contracts SELECT)
--
-- Needs: app_role(), is_money_role(), party_rate_contracts, bill_settlements, app_settings.rate_unit, audit_logs.

begin;

do $$
begin
  if to_regprocedure('public.app_role()') is null or to_regclass('public.party_rate_contracts') is null then
    raise exception 'Required objects are missing. Check you are on the right project.';
  end if;
end $$;

-- 0. audit_logs ---------------------------------------------------------------------------------------
do $$
declare def text; vals text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conname = 'audit_logs_action_check' and conrelid = 'public.audit_logs'::regclass;
  if def is not null then
    select array_agg(distinct v) into vals from (
      select m[1] as v from regexp_matches(def, '''([^'']+)''', 'g') as m
      union select unnest(array['AUTO_LINK', 'OVERRIDE', 'ADJUST'])
    ) s;
    execute 'alter table public.audit_logs drop constraint audit_logs_action_check';
    execute format('alter table public.audit_logs add constraint audit_logs_action_check check (action = any (%L::text[]))', vals);
  end if;
end $$;

-- Replaces ONLY audit_logs_read. If Q-policies shows other SELECT policies on audit_logs, drop them too,
-- because policies add up and an old open one would keep these rows readable.
drop policy if exists audit_logs_read on public.audit_logs;
create policy audit_logs_read on public.audit_logs
  for select to authenticated
  using (
    public.app_role() = 'admin'
    or (
      public.app_role() in ('manager', 'auditor')
      and entity not in ('party_rate_contracts', 'inward_rate_link', 'stock_adjustments', 'bill_settlements')
    )
  );

-- A. Grade-aware contracts ----------------------------------------------------------------------------
-- NULL grade_id = the slab covers every grade. A grade-specific slab wins over a NULL one on the same day.
alter table public.party_rate_contracts add column if not exists grade_id uuid references public.quality_grades (id);

alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_no_overlap;
alter table public.party_rate_contracts
  add constraint party_rate_contracts_no_overlap
  exclude using gist (
    party_id with =,
    (coalesce(grade_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    daterange(start_date, end_date, '[]') with &&
  ) where (is_active);

create index if not exists party_rate_contracts_party_grade_idx on public.party_rate_contracts (party_id, grade_id);

-- B. Private link record: Admin only. Nothing here is readable by billing, operator or viewer. -----------
create table if not exists public.inward_rate_links (
  bill_settlement_id uuid primary key references public.bill_settlements (id) on delete cascade,
  contract_id        uuid references public.party_rate_contracts (id),
  rate_source        text not null check (rate_source in ('CONTRACT', 'MANUAL')),
  agreed_unit        text not null,
  linked_at          timestamptz not null default now()
);

alter table public.inward_rate_links enable row level security;
drop policy if exists inward_rate_links_admin on public.inward_rate_links;
create policy inward_rate_links_admin on public.inward_rate_links
  for all to authenticated
  using (public.app_role() = 'admin') with check (public.app_role() = 'admin');
revoke all on public.inward_rate_links from anon, authenticated;
grant select, insert, update, delete on public.inward_rate_links to authenticated;

-- Q-A: only if bill_settlements.actual_rate is NOT NULL today. NO_CONTRACT needs "no rate", not "0".
-- Generated columns (rate_diff, rtgs_amount) become NULL while actual_rate is NULL.
-- alter table public.bill_settlements alter column actual_rate drop not null;

-- B1. Before save: only Admin may set or change actual_rate. ------------------------------------------------
-- Billing and yard users can still save bills; their actual_rate is ignored, never an error message with a rate.
create or replace function public.bill_settlements_rate_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;   -- our own link update below
  if public.app_role() is distinct from 'admin' then
    if tg_op = 'INSERT' then
      new.actual_rate := null;                          -- left empty; the link trigger fills it from the contract
    else
      new.actual_rate := old.actual_rate;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;
create trigger bill_settlements_rate_guard
  before insert or update on public.bill_settlements
  for each row execute function public.bill_settlements_rate_guard();

-- B2. After save: link the contract rate, or record an Admin override. -----------------------------------------
-- IST date: bill_date is a date already entered as an India date, so no timestamp conversion is needed here.
create or replace function public.bill_settlements_link_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c        record;
  n        int;
  unit     text := coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg');
  actor    text := coalesce(auth.jwt() ->> 'email', session_user);
begin
  if pg_trigger_depth() > 1 then return null; end if;

  -- Admin typed or changed the rate by hand: that value is final from now on.
  if public.app_role() = 'admin'
     and coalesce(new.actual_rate, 0) <> 0
     and (tg_op = 'INSERT' or new.actual_rate is distinct from old.actual_rate) then
    insert into public.inward_rate_links (bill_settlement_id, contract_id, rate_source, agreed_unit)
      values (new.id, null, 'MANUAL', unit)
      on conflict (bill_settlement_id) do update
        set contract_id = null, rate_source = 'MANUAL', agreed_unit = excluded.agreed_unit, linked_at = now();
    execute format(
      'insert into public.audit_logs (entity, entity_id, action, before_json, after_json, performed_by) values (%L, %L, %L, %L, %L, %L)',
      'inward_rate_link', new.id::text, 'OVERRIDE', null,
      jsonb_build_object('rate_source', 'MANUAL', 'rate_overridden', true)::text, actor);
    return null;
  end if;

  -- A weight or note edit never re-links. Only a change of party, grade or date can, and only when empty.
  if tg_op = 'UPDATE' and not (
       new.party_id is distinct from old.party_id
    or new.quality_grade_id is distinct from old.quality_grade_id
    or new.bill_date is distinct from old.bill_date) then
    return null;
  end if;
  if coalesce(new.actual_rate, 0) <> 0 then return null; end if;
  if exists (select 1 from public.inward_rate_links l where l.bill_settlement_id = new.id and l.rate_source = 'MANUAL') then
    return null;
  end if;

  select count(*) into n from public.party_rate_contracts pc
   where pc.is_active and pc.party_id = new.party_id
     and (pc.grade_id = new.quality_grade_id or pc.grade_id is null)
     and new.bill_date between pc.start_date and pc.end_date;
  if n = 0 then return null; end if;                    -- NO_CONTRACT: nothing invented
  if n > 1 then raise warning 'link_rate: % slabs match bill %; using the most specific, latest start', n, new.id; end if;

  select pc.id, pc.actual_rate into c from public.party_rate_contracts pc
   where pc.is_active and pc.party_id = new.party_id
     and (pc.grade_id = new.quality_grade_id or pc.grade_id is null)
     and new.bill_date between pc.start_date and pc.end_date
   order by (pc.grade_id is not null) desc, pc.start_date desc
   limit 1;

  update public.bill_settlements set actual_rate = c.actual_rate where id = new.id;
  insert into public.inward_rate_links (bill_settlement_id, contract_id, rate_source, agreed_unit)
    values (new.id, c.id, 'CONTRACT', unit)
    on conflict (bill_settlement_id) do update
      set contract_id = excluded.contract_id, rate_source = 'CONTRACT', agreed_unit = excluded.agreed_unit, linked_at = now();
  -- Audit holds ids and a flag only. No rate value is stored.
  execute format(
    'insert into public.audit_logs (entity, entity_id, action, before_json, after_json, performed_by) values (%L, %L, %L, %L, %L, %L)',
    'inward_rate_link', new.id::text, 'AUTO_LINK', null,
    jsonb_build_object('contract_id', c.id, 'rate_source', 'CONTRACT', 'rate_linked', true)::text, actor);
  return null;
end;
$$;

revoke all on function public.bill_settlements_rate_guard() from public, anon, authenticated;
revoke all on function public.bill_settlements_link_rate()  from public, anon, authenticated;

drop trigger if exists bill_settlements_link_rate on public.bill_settlements;
create trigger bill_settlements_link_rate
  after insert or update on public.bill_settlements
  for each row execute function public.bill_settlements_link_rate();

-- B3. Billing writes bill_rate here and nowhere else. No actual_rate goes in or comes out. ---------------------
create or replace function public.save_bill_rate(p_bill_id uuid, p_bill_rate numeric)
returns table (id uuid, bill_rate numeric, quantity_mt numeric, invoice_amount numeric)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare per_mt boolean := upper(coalesce((select s.rate_unit from public.app_settings s limit 1), '₹/kg')) like '%/MT';
begin
  if public.app_role() not in ('admin', 'manager', 'accountant') then
    raise exception 'FORBIDDEN: Your role cannot change the invoice rate.' using errcode = '42501';
  end if;
  if p_bill_rate is null or p_bill_rate < 0 then
    raise exception 'INVALID: Enter an invoice rate of zero or more.' using errcode = '22023';
  end if;
  return query
    update public.bill_settlements b set bill_rate = round(p_bill_rate, 2) where b.id = p_bill_id
    returning b.id, b.bill_rate, b.quantity_mt,
      round(b.bill_rate * case when per_mt then b.quantity_mt else b.quantity_mt * 1000 end, 2);
end;
$$;
revoke all on function public.save_bill_rate(uuid, numeric) from public, anon;
grant execute on function public.save_bill_rate(uuid, numeric) to authenticated;

-- C. stock_adjustments: immutable, Admin only to add ---------------------------------------------------------------
create table if not exists public.stock_adjustments (
  id                    uuid primary key default gen_random_uuid(),
  inward_transaction_id uuid references public.inventory_transactions (id),
  party_id              uuid references public.parties (id),
  grade_id              uuid not null references public.quality_grades (id),
  godown                text,                                   -- informational until dispatch carries a godown (D4)
  qty_delta_mt          numeric(12, 3) not null check (qty_delta_mt <> 0),
  reason_code           text not null check (reason_code in ('TOP_UP', 'SHRINKAGE', 'LOSS', 'COUNT_CORRECTION', 'REVERSAL')),
  reverses_id           uuid unique references public.stock_adjustments (id),
  notes                 text,                                   -- free text: Admin only
  created_by            text not null default coalesce(auth.jwt() ->> 'email', session_user),
  created_at            timestamptz not null default now(),
  check ((reason_code = 'REVERSAL') = (reverses_id is not null))
);

alter table public.stock_adjustments enable row level security;
drop policy if exists stock_adjustments_read   on public.stock_adjustments;
drop policy if exists stock_adjustments_insert on public.stock_adjustments;
create policy stock_adjustments_read   on public.stock_adjustments for select to authenticated using (public.app_role() = 'admin');
create policy stock_adjustments_insert on public.stock_adjustments for insert to authenticated with check (public.app_role() = 'admin');
-- no update or delete policy, and no privilege either
revoke all on public.stock_adjustments from anon, authenticated;
grant select, insert on public.stock_adjustments to authenticated;

-- Everyone with a profile may read adjustments, without notes. Runs with owner rights on purpose.
create or replace view public.stock_adjustments_public with (security_invoker = false) as
  select id, inward_transaction_id, party_id, grade_id, godown, qty_delta_mt, reason_code, reverses_id, created_by, created_at
    from public.stock_adjustments
   where public.app_role() is not null;
revoke all on public.stock_adjustments_public from anon;
grant select on public.stock_adjustments_public to authenticated;

create or replace function public.stock_adjustments_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  execute format(
    'insert into public.audit_logs (entity, entity_id, action, before_json, after_json, performed_by) values (%L, %L, %L, %L, %L, %L)',
    'stock_adjustments', new.id::text, 'ADJUST', null,
    jsonb_build_object('grade_id', new.grade_id, 'qty_delta_mt', new.qty_delta_mt, 'reason_code', new.reason_code)::text,
    new.created_by);
  return new;
end;
$$;
revoke all on function public.stock_adjustments_audit() from public, anon, authenticated;
drop trigger if exists stock_adjustments_audit on public.stock_adjustments;
create trigger stock_adjustments_audit after insert on public.stock_adjustments
  for each row execute function public.stock_adjustments_audit();

commit;
notify pgrst, 'reload schema';

-- ============================================================================================================
-- Open items (answers needed before the next SQL can be written)
--   Q-A  is bill_settlements.actual_rate NOT NULL?  select is_nullable from information_schema.columns
--          where table_name='bill_settlements' and column_name='actual_rate';
--   Q-policies  select policyname, cmd, qual from pg_policies where tablename='audit_logs';
--   Q-fn  live bodies of get_party_rate, get_bill_settlements_billing, get_rate_variance_*  (to redefine them safely)
--   Q-trg what keeps inventory_stocks up to date:
--          select tgrelid::regclass, tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal;
--   The variance view change, the unified stock formula and the over-dispatch guard are written once these are known.
--
-- ROLLBACK (run as one block; adjustments and links are dropped with their data, so export first if any exist)
--   begin;
--   drop trigger if exists bill_settlements_link_rate on public.bill_settlements;
--   drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;
--   drop function if exists public.bill_settlements_link_rate(), public.bill_settlements_rate_guard();
--   drop function if exists public.save_bill_rate(uuid, numeric);
--   drop trigger if exists stock_adjustments_audit on public.stock_adjustments;
--   drop function if exists public.stock_adjustments_audit();
--   drop view if exists public.stock_adjustments_public;
--   drop table if exists public.stock_adjustments;
--   drop table if exists public.inward_rate_links;
--   alter table public.party_rate_contracts drop constraint if exists party_rate_contracts_no_overlap;
--   alter table public.party_rate_contracts drop column if exists grade_id;
--   alter table public.party_rate_contracts add constraint party_rate_contracts_no_overlap
--     exclude using gist (party_id with =, daterange(start_date, end_date, '[]') with &&) where (is_active);
--   drop policy if exists audit_logs_read on public.audit_logs;
--   -- re-create the saved original audit_logs_read policy here (from Q-policies output)
--   -- the audit action list only grew, so audit_logs_action_check needs no rollback
--   commit;
