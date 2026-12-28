-- Two views no longer give signed-in users more access than their role allows.
-- Applied by hand on the live project on 2026-12-28. Not applied automatically. Safe to run more than once. Changes no rows.
-- Needs drafts/20261218000000 first.
--
--   view_rate_difference_statement  includes the agreed rate, which only an Admin may see. Nobody signed in can read it now,
--                                   and it follows the caller's own rights if access is ever granted again. The app does not
--                                   use it. It was made on the live project and is not in this repo, so a rebuild skips it.
--   stock_adjustments_public        is read-only for signed-in users. It still runs with owner rights on purpose: it leaves
--                                   out the notes column, and it checks for a role itself.
--
-- New views in public get full permissions for signed-in users by default. Revoke them when adding a view.

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.stock_adjustments_public') is null then
    raise exception 'STOP: stock_adjustments_public is missing. Wrong project, or earlier files have not been run.';
  end if;
  if to_regclass('public.view_rate_difference_statement') is not null then
    alter view public.view_rate_difference_statement set (security_invoker = true);
    revoke all on public.view_rate_difference_statement from public, anon, authenticated;
  end if;
end $$;

revoke all on public.stock_adjustments_public from public, anon, authenticated;
grant select on public.stock_adjustments_public to authenticated;

commit;
notify pgrst, 'reload schema';
