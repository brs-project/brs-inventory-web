-- Keep the inward Basic rate away from Operators and Viewers, at the database.
-- Review before running. Not applied automatically. Safe to run more than once.
--
-- Why a new table: row-level security cannot hide ONE column of a row. Every signed-in
-- person uses the same database role, so a column privilege cannot tell Operator from Admin.
-- The rate therefore moves to its own table whose policies check the person's app role.
--
-- Run 20261211000000_inward_bill_fields.sql first.
-- Effect: inventory_transactions.basic_rate_per_kg is copied across, then dropped.

begin;

-- 1. Role lookup ------------------------------------------------------------------------
-- security definer so the lookup does not run into user_profiles' own policies.
-- Same matching as public.is_admin(): auth_user_id, or the email in the JWT.
create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(p.role)
  from public.user_profiles p
  where p.is_active
    and (
      p.auth_user_id = auth.uid()
      or lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  limit 1;
$$;

revoke all on function public.app_role() from public;
grant execute on function public.app_role() to authenticated;

-- 2. The private table ------------------------------------------------------------------
create table if not exists public.inventory_transaction_rates (
  transaction_id     uuid primary key
                       references public.inventory_transactions (id) on delete cascade,
  basic_rate_per_kg  numeric(12, 2) not null check (basic_rate_per_kg >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

comment on table public.inventory_transaction_rates is
  'Money for an inward entry. Readable by every role except operator and viewer. See policies.';

-- 3. Copy any rate already saved on the transaction, then remove it from there ---------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'inventory_transactions'
      and column_name = 'basic_rate_per_kg'
  ) then
    insert into public.inventory_transaction_rates (transaction_id, basic_rate_per_kg)
    select id, basic_rate_per_kg
    from public.inventory_transactions
    where basic_rate_per_kg is not null
    on conflict (transaction_id) do nothing;

    alter table public.inventory_transactions
      drop constraint if exists inventory_transactions_basic_rate_check;
    alter table public.inventory_transactions
      drop column basic_rate_per_kg;
  end if;
end $$;

-- 4. Row-level security -----------------------------------------------------------------
alter table public.inventory_transaction_rates enable row level security;

-- Read: any known, active role except operator and viewer (same rule as canSeeMoney in the app).
drop policy if exists inward_rates_read on public.inventory_transaction_rates;
create policy inward_rates_read on public.inventory_transaction_rates
  for select to authenticated
  using (public.app_role() is not null and public.app_role() not in ('operator', 'viewer'));

-- Write: the roles allowed to edit money in the app (BILLING_EDIT_ROLES) plus manager.
drop policy if exists inward_rates_write on public.inventory_transaction_rates;
create policy inward_rates_write on public.inventory_transaction_rates
  for all to authenticated
  using (public.app_role() in ('admin', 'manager', 'accountant'))
  with check (public.app_role() in ('admin', 'manager', 'accountant'));

revoke all on public.inventory_transaction_rates from anon;
grant select, insert, update, delete on public.inventory_transaction_rates to authenticated;

commit;

notify pgrst, 'reload schema';

-- To check it after running (SQL editor runs as postgres, so impersonate a user):
--   begin;
--   set local role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<an operator auth_user_id>","email":"<operator email>"}', true);
--   select count(*) from public.inventory_transaction_rates;   -- expect 0, even if rows exist
--   rollback;
-- Repeat with an admin's id and email: expect the real count.
