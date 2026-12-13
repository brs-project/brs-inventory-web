-- Move credit_terms_days off the parties table into a money-roles-only private table.
-- Operators and Viewers can read parties (name, contact, types) but not payment terms.

-- 1. Private table -------------------------------------------------------------------------
create table public.party_credit_terms (
  party_id      uuid    primary key references public.parties(id) on delete cascade,
  credit_terms_days integer not null default 0,
  updated_at    timestamptz not null default now()
);

-- 2. Seed from existing column -------------------------------------------------------------
insert into public.party_credit_terms (party_id, credit_terms_days)
select id, coalesce(credit_terms_days, 0)
from   public.parties;

-- 3. Row-level security -------------------------------------------------------------------
alter table public.party_credit_terms enable row level security;

-- Only money roles (admin / manager / accountant / auditor) may see credit terms.
create policy pct_select on public.party_credit_terms
  for select to authenticated
  using (public.is_money_role());

-- Only admin / manager may change credit terms.
create policy pct_write on public.party_credit_terms
  for all to authenticated
  using      (public.app_role() in ('admin', 'manager'))
  with check (public.app_role() in ('admin', 'manager'));

-- 4. Remove from parties ------------------------------------------------------------------
alter table public.parties drop column credit_terms_days;
