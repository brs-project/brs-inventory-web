-- DRAFT FOR REVIEW. NOT APPLIED. One transaction.
-- Reconciled with the live trigger code you pasted (trg_fn_sync_inventory_stock, trg_fn_sync_dispatch_stock).
--
-- 1. get_stock_position() corrected to do exactly what the live triggers do:
--      * inward weight is weight_kg / 1000 (not weight_mt),
--      * Completed OUTWARD and GODOWN_TRANSFER rows on inventory_transactions are SUBTRACTED, as the trigger does.
--    The first version left both out. It would have shown too much stock for any grade with such rows.
--    Closing (MT) = Opening + Inward - Outward/Transfer - Dispatch + Adjustments.
--    NOTE: the live triggers floor the stored figure at 0 (GREATEST(0, ...)). After a floor, the stored number and the
--    formula differ for good (Melting Scrap: stored 0, formula -70 MT). gap_mt shows that; it is not silently fixed.
--
-- 2. Server-side over-dispatch guard (Phase 4). A BEFORE trigger on dispatch_records:
--      * locks the grade's inventory_stocks row (FOR UPDATE) so two dispatches of one grade run one after the other,
--      * refuses a 'dispatched' row larger than the stock (an edit gets its own old quantity back first),
--      * says only "Only X MT of this grade is in stock." No rates, no amounts.
--    It applies to everyone, Admin included: use a stock adjustment to correct stock, not an over-dispatch.
--    Stock is per grade (D4). Godown is not part of the check because dispatch carries no godown.
--    Rows already saved are not touched. Only new or changed 'dispatched' rows are checked.
--    Test or seed scripts that insert dispatches larger than stock will now fail by design.

begin;

do $$
begin
  if to_regprocedure('public.get_stock_position()') is null or to_regclass('public.stock_opening_balances') is null then
    raise exception 'Run 20261220000000_unified_stock_position.sql first.';
  end if;
end $$;

-- 1. Formula that matches the triggers ---------------------------------------------------------------------------------
create or replace function public.get_stock_position()
returns table (grade_id uuid, grade_name text, opening_mt numeric, inward_mt numeric, dispatch_mt numeric,
               adjustments_mt numeric, closing_mt numeric, stored_mt numeric, gap_mt numeric)
language sql stable security definer set search_path = public as $$
  with i as (select quality_grade_id g,
                    sum(case when transaction_type = 'INWARD' then weight_kg else 0 end) / 1000.0 as inward,
                    sum(case when transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then weight_kg else 0 end) / 1000.0 as out_mt
               from public.inventory_transactions where status = 'Completed' group by 1),
       d as (select quality_grade_id g, sum(bill_wt_mt) mt from public.dispatch_records
              where lower(status) = 'dispatched' group by 1),
       a as (select grade_id g, sum(qty_delta_mt) mt from public.stock_adjustments group by 1),
       o as (select grade_id g, opening_mt mt from public.stock_opening_balances),
       f as (select q.id, q.name,
                    coalesce(o.mt, 0) as op, coalesce(i.inward, 0) as inw,
                    coalesce(i.out_mt, 0) + coalesce(d.mt, 0) as outw, coalesce(a.mt, 0) as adj
               from public.quality_grades q
               left join i on i.g = q.id left join d on d.g = q.id left join a on a.g = q.id left join o on o.g = q.id)
  select f.id, f.name, f.op, f.inw, f.outw, f.adj,
         f.op + f.inw - f.outw + f.adj,
         s.current_stock_kg / 1000,
         coalesce(s.current_stock_kg / 1000, 0) - (f.op + f.inw - f.outw + f.adj)
    from f left join public.inventory_stocks s on s.quality_grade_id = f.id
   where public.app_role() in ('admin', 'manager', 'auditor')
   order by f.name;
$$;
revoke all on function public.get_stock_position() from public, anon;
grant execute on function public.get_stock_position() to authenticated;

-- 2. Over-dispatch guard ------------------------------------------------------------------------------------------------
create or replace function public.dispatch_records_over_dispatch_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  avail_kg numeric;
  want_kg  numeric;
begin
  if new.status is distinct from 'dispatched' then return new; end if;

  -- An edit that changes neither grade nor weight nor status cannot add to what is already counted.
  if tg_op = 'UPDATE' and old.status = 'dispatched'
     and old.quality_grade_id = new.quality_grade_id and old.bill_wt_mt = new.bill_wt_mt then
    return new;
  end if;

  want_kg := round(new.bill_wt_mt * 1000.0, 3);

  -- The lock is held to the end of this transaction, so a second dispatch of the same grade waits here, then sees the new figure.
  select s.current_stock_kg into avail_kg
    from public.inventory_stocks s where s.quality_grade_id = new.quality_grade_id for update;
  if not found then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;

  -- Editing a dispatch of the same grade: its own old quantity is still counted as out, so give it back first.
  if tg_op = 'UPDATE' and old.status = 'dispatched' and old.quality_grade_id = new.quality_grade_id then
    avail_kg := avail_kg + round(old.bill_wt_mt * 1000.0, 3);
  end if;

  if want_kg > avail_kg then
    raise exception 'OVER_DISPATCH: Only % MT of this grade is in stock.', trim(to_char(round(avail_kg / 1000.0, 3), 'FM999999990.999'))
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists dispatch_records_over_dispatch_guard on public.dispatch_records;
create trigger dispatch_records_over_dispatch_guard
  before insert or update of status, bill_wt_mt, quality_grade_id on public.dispatch_records
  for each row execute function public.dispatch_records_over_dispatch_guard();

commit;
notify pgrst, 'reload schema';

-- CHECK 1 (read-only, after applying): every grade with its gap.
--   Sign in as Admin in the app and open Stock, or run in the Editor:  select * from public.get_stock_position();   (empty there: no app role)
--   Without a role, use the raw form:
--     select g.name, s.current_stock_kg from public.quality_grades g left join public.inventory_stocks s on s.quality_grade_id = g.id order by 1;
--
-- CHECK 2 (concurrent over-dispatch is blocked). Use the ZZSEED- test data only, on a project that is not production:
--   Session A:  begin; insert into dispatch_records (...grade ZZSEED-HMS1, bill_wt_mt = stock) values (...); -- do not commit
--   Session B:  begin; insert into dispatch_records (...same grade, bill_wt_mt = 0.001) values (...);       -- waits
--   Session A:  commit;   Session B then fails with OVER_DISPATCH: Only 0 MT of this grade is in stock.
--
-- ROLLBACK
--   begin;
--   drop trigger if exists dispatch_records_over_dispatch_guard on public.dispatch_records;
--   drop function if exists public.dispatch_records_over_dispatch_guard();
--   -- get_stock_position(): re-create the version from 20261220000000_unified_stock_position.sql
--   commit;
