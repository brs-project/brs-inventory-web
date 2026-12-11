-- Stop signed-out requests from reading or changing any business data.
-- Review before running. Not applied automatically. Safe to run more than once.
--
-- Why: the public (publishable) key is shipped inside the app's JavaScript, so anyone can send
-- requests as the `anon` role. Tables such as bill_settlements, user_profiles, audit_logs and the
-- rate views currently answer those requests. The app never needs that: sign-in, password reset and
-- sign-out use Supabase's /auth endpoints, and every data page runs with a signed-in session
-- (the `authenticated` role). It uses no rpc() calls and no file storage.
--
-- What this does NOT do: it does not separate roles. A signed-in Operator can still read these
-- tables until per-role row-level security is added table by table (like inventory_transaction_rates).
--
-- Rollback (restores the old, open behaviour):
--   grant select, insert, update, delete on all tables in schema public to anon;

begin;

-- 1. Tables and views --------------------------------------------------------------------
revoke all on all tables in schema public from anon;

-- 2. Sequences (anonymous inserts could otherwise still advance counters) ----------------
revoke all on all sequences in schema public from anon;

-- 3. Functions ----------------------------------------------------------------------------
-- New functions are executable by PUBLIC by default, and anon inherits that. Remove it, then
-- give back to the two roles that need it. is_admin() and app_role() already grant to authenticated.
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated, service_role;

-- 4. Things created later: do not hand anon anything by default ---------------------------
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

commit;

notify pgrst, 'reload schema';

-- After running, confirm nothing is left for anon (expect zero rows):
--   select table_name, privilege_type
--   from information_schema.role_table_grants
--   where grantee = 'anon' and table_schema = 'public';
--
-- Then, from any browser console on the site (no sign-in), this should now return 401:
--   fetch(<project url> + '/rest/v1/bill_settlements?select=id&limit=1', { headers: { apikey: <publishable key> } })
--
-- Supabase also sets default privileges for the supabase_admin role. If tables created by the
-- dashboard still show anon grants afterwards, run the three ALTER DEFAULT PRIVILEGES lines
-- again with `for role supabase_admin` (needs a role that is allowed to do that).
