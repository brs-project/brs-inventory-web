-- Lets signed-in people read their own profile, and lets admins manage every profile.
-- Needed by sign-in (role lookup) and by the User Management screen.
-- Policies are additive: any existing policy on user_profiles keeps working.

begin;

alter table public.user_profiles
  add column if not exists updated_at timestamptz default now();

-- security definer so the check does not recurse into user_profiles' own policies
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles p
    where lower(p.role) = 'admin'
      and p.is_active
      and (
        p.auth_user_id = auth.uid()
        or lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.user_profiles enable row level security;

drop policy if exists user_profiles_read_own on public.user_profiles;
create policy user_profiles_read_own on public.user_profiles
  for select to authenticated
  using (
    auth_user_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists user_profiles_admin_all on public.user_profiles;
create policy user_profiles_admin_all on public.user_profiles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;

notify pgrst, 'reload schema';
