-- Allow the 'accountant' role in user_profiles.
-- Review before running. Not applied automatically.

begin;

-- Drop any existing check on the role column, then re-add it with accountant included.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.user_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.user_profiles drop constraint %I', c);
  end loop;
end $$;

-- Existing rows may store roles as 'ADMIN', 'Operator', etc. Make them lowercase first.
update public.user_profiles set role = lower(trim(role)) where role <> lower(trim(role));

-- NOT VALID: new and edited rows must use a known role; any old odd row is left for you to fix.
alter table public.user_profiles
  add constraint user_profiles_role_check
  check (role in ('admin', 'manager', 'accountant', 'operator', 'viewer', 'auditor')) not valid;

-- To list rows that still have an unknown role, run:
--   select id, email, role from public.user_profiles
--   where role not in ('admin','manager','accountant','operator','viewer','auditor');

commit;

notify pgrst, 'reload schema';
