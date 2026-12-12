-- Stops Viewers, Auditors and Accountants from adding, changing or deleting weighbridge and dispatch data.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Found by supabase/tests/operations_writes_by_role.sql: every role, Viewer included, could update AND DELETE
-- dispatch_records, inventory_transactions, inventory_stocks, godown_chits and trips.
--
-- Needs: 20261211010000 (app_role).
--
--   tables: dispatch_records, inventory_transactions, inventory_stocks, godown_chits, trips, weighments, override_logs
--     read:           every signed-in role with an active profile (screens, dashboards and stock need them)
--     add / change:   admin, manager, operator   (the people who work the weighbridge; matches WEIGHT_ROLES in the app)
--     delete:         admin, manager
--   Accountant, auditor and viewer can read, never write. Signed-out callers get nothing.
--
-- Things to know before running:
--  * Existing policies on these tables are DROPPED and replaced (policies add up, so an old "allow everyone" policy
--    would keep the table open). To keep a record first:
--      select tablename, policyname, cmd, roles, qual from pg_policies where schemaname = 'public'
--        and tablename in ('dispatch_records','inventory_transactions','inventory_stocks','godown_chits','trips','weighments','override_logs');
--  * Operators can no longer DELETE an inward entry or a dispatch. Edit still works. If Operators must delete, add
--    'operator' to the delete lists below.
--  * Stock tables allow operator writes because something (a database trigger, not in this repo) may update them while
--    an Operator saves a weighment. If you know those triggers are SECURITY DEFINER, stock can be tightened to admin/manager.
--  * The app's old fallback that creates a dispatch record while saving a bill (only if bill_settlements lacks columns it now has)
--    would be refused for an Accountant. It should never run today.
--
-- Rollback: alter table public.<table> disable row level security;   (and re-create any saved policy)

begin;

do $$
begin
  if to_regprocedure('public.app_role()') is null then
    raise exception 'Run 20261211010000_inward_rate_private.sql first.';
  end if;
end $$;

do $$
declare t text; p text;
begin
  foreach t in array array['dispatch_records','inventory_transactions','inventory_stocks','godown_chits',
                           'trips','weighments','override_logs']
  loop
    if to_regclass('public.' || t) is null then continue; end if;

    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p, t);
    end loop;

    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);

    execute format('create policy %I on public.%I for select to authenticated using (public.app_role() is not null)',
                   t || '_read', t);
    execute format($f$create policy %I on public.%I for insert to authenticated with check (public.app_role() in ('admin','manager','operator'))$f$,
                   t || '_insert', t);
    execute format($f$create policy %I on public.%I for update to authenticated using (public.app_role() in ('admin','manager','operator')) with check (public.app_role() in ('admin','manager','operator'))$f$,
                   t || '_update', t);
    execute format($f$create policy %I on public.%I for delete to authenticated using (public.app_role() in ('admin','manager'))$f$,
                   t || '_delete', t);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Check it with supabase/tests/operations_writes_by_role.sql
