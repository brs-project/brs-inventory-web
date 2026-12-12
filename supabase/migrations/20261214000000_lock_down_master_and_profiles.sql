-- Stops Operators and Viewers from changing master data, settings and user profiles, and from reading
-- everyone's profile and the audit log.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Found by supabase/tests/sensitive_tables_by_role.sql: an Operator and a Viewer could update
-- user_profiles (including their own role), parties, quality_grades, transporters and app_settings,
-- and read all of user_profiles and audit_logs.
--
-- Needs: 20261211010000 (app_role).
--
--   table                          read                           add / change            delete
--   parties, quality_grades,       every signed-in role           admin, manager          admin, manager
--   transporters                   (Inward/Dispatch need names)
--   transports, vehicles           every signed-in role           admin, manager,         admin, manager
--                                                                 operator (the weigh-
--                                                                 bridge remembers tare)
--   app_settings                   every signed-in role           admin, manager          nobody
--   user_profiles                  your own row; admin: all       own name and phone;     admin
--                                                                 admin: everything
--   audit_logs                     admin, manager, auditor        nobody (the database    nobody
--                                                                 writes it itself)
--
-- A person with no active profile, or an unknown role, gets nothing.
-- Existing policies on these tables are DROPPED and replaced (policies add up, so an old
-- "allow everyone" policy would keep the table open). List them first if you want a record:
--   select tablename, policyname, cmd, roles, qual from pg_policies
--   where schemaname = 'public' and tablename in
--     ('parties','quality_grades','transporters','transports','vehicles','app_settings','user_profiles','audit_logs');
--
-- Rollback: alter table public.<table> disable row level security;   (and re-create any saved policy)

begin;

do $$
begin
  if to_regprocedure('public.app_role()') is null then
    raise exception 'Run 20261211010000_inward_rate_private.sql first.';
  end if;
end $$;

-- 1. Clear old policies and switch row-level security on -------------------------------------------
do $$
declare t text; p text;
begin
  foreach t in array array['parties','quality_grades','transporters','transports','vehicles',
                           'app_settings','user_profiles','audit_logs']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- 2. Master data: everyone reads, admin and manager change ------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['parties','quality_grades','transporters']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('create policy %I on public.%I for select to authenticated using (public.app_role() is not null)', t || '_read', t);
    execute format($f$create policy %I on public.%I for insert to authenticated with check (public.app_role() in ('admin','manager'))$f$, t || '_insert', t);
    execute format($f$create policy %I on public.%I for update to authenticated using (public.app_role() in ('admin','manager')) with check (public.app_role() in ('admin','manager'))$f$, t || '_update', t);
    execute format($f$create policy %I on public.%I for delete to authenticated using (public.app_role() in ('admin','manager'))$f$, t || '_delete', t);
  end loop;
end $$;

-- 3. Transports and vehicles: the weighbridge updates a lorry's saved tare, so operators may too --------
do $$
declare t text;
begin
  foreach t in array array['transports','vehicles']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('create policy %I on public.%I for select to authenticated using (public.app_role() is not null)', t || '_read', t);
    execute format($f$create policy %I on public.%I for insert to authenticated with check (public.app_role() in ('admin','manager','operator'))$f$, t || '_insert', t);
    execute format($f$create policy %I on public.%I for update to authenticated using (public.app_role() in ('admin','manager','operator')) with check (public.app_role() in ('admin','manager','operator'))$f$, t || '_update', t);
    execute format($f$create policy %I on public.%I for delete to authenticated using (public.app_role() in ('admin','manager'))$f$, t || '_delete', t);
  end loop;
end $$;

-- 4. Settings: everyone reads, admin and manager change -----------------------------------------------
create policy app_settings_read on public.app_settings
  for select to authenticated using (public.app_role() is not null);
create policy app_settings_insert on public.app_settings
  for insert to authenticated with check (public.app_role() in ('admin','manager'));
create policy app_settings_update on public.app_settings
  for update to authenticated
  using (public.app_role() in ('admin','manager')) with check (public.app_role() in ('admin','manager'));

-- 5. Audit log: read-only for admin, manager and auditor. Triggers write it as the table owner. ---------
create policy audit_logs_read on public.audit_logs
  for select to authenticated using (public.app_role() in ('admin','manager','auditor'));
revoke insert, update, delete on public.audit_logs from authenticated;

-- 6. Profiles: your own row, or everything for an admin --------------------------------------------------
create policy user_profiles_read_own on public.user_profiles
  for select to authenticated
  using (auth_user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

create policy user_profiles_update_own on public.user_profiles
  for update to authenticated
  using      (auth_user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (auth_user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

create policy user_profiles_admin_all on public.user_profiles
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Someone editing their own row may change their name and phone, never role, status, email or login id.
-- (SQL run from the editor has no sign-in, so it is not blocked.)
create or replace function public.user_profiles_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.jwt() is null or public.is_admin() then
    return new;
  end if;
  if new.role is distinct from old.role
     or new.is_active is distinct from old.is_active
     or new.email is distinct from old.email
     or new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'PROFILE_FORBIDDEN: Only an admin can change a role, status or email.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists user_profiles_guard on public.user_profiles;
create trigger user_profiles_guard
  before update on public.user_profiles
  for each row execute function public.user_profiles_guard();

commit;

notify pgrst, 'reload schema';

-- Check it with supabase/tests/sensitive_tables_by_role.sql
