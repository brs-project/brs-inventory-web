-- Batch C, part 1: the Stock Reconciliation report. One new read-only function.
-- NOT APPLIED. Draft approved by the owner on 2026-12-30; not yet run on any live project. Run by hand in the SQL Editor. Safe to run more than once.
-- Needs 20261231020000 (live since 2026-12-29). Adds no table, and changes no existing table, function, rule or row.
-- Rollback: supabase/rollback/20261231050000_stock_reconciliation.sql
--
-- Per grade: opening + inward - out + adjustments = computed closing, next to the stored (system) figure, and the difference.
-- "Out" is dispatches, plus any outward or godown-transfer entries. Both come from stock_ledger(), the formula the dashboard uses.
-- WHO: Admin, Manager and Auditor, the people who can already see this working in get_stock_position(). Everybody else is refused.
-- Average cost and stock value: Admin only, from get_stock_summary(), so there is one definition. NULL for the others.
--   Average cost = weighted average agreed rate (rupees per kg) of all rated supplier purchases of the grade. No purchases: NULL, never 0.
--   Opening stock has no cost of its own, so it is valued at the same average. Stock below 0 has no value.
-- status: MATCH; DIFFERENT; NO_RECORD (the grade has no stored figure, so there is no difference to show).
-- early_*: entries dated before the opening balance. The formula counts them on top of it, so they may be counted twice. For a person to check.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.app_role()') is null or to_regprocedure('public.stock_ledger(uuid)') is null
     or to_regprocedure('public.get_stock_summary()') is null then
    raise exception 'STOP: 20261231020000 has not been run, or this is the wrong project.';
  end if;
end $$;

create or replace function public.get_stock_reconciliation()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare who text := public.app_role();
begin
  if who is null or who not in ('admin', 'manager', 'auditor') then
    raise exception 'You cannot see the stock reconciliation.' using errcode = '42501';
  end if;

  return (
    with cost as (
      select c.grade_id, c.avg_cost, c.stock_value from public.get_stock_summary() c where who = 'admin'
    ), early as (
      select m.grade_id, count(*) as entries, sum(m.mt) as net_mt
        from (select t.quality_grade_id as grade_id, t.transaction_date as on_date, case when t.transaction_type = 'INWARD' then t.weight_mt else -t.weight_mt end as mt
                from public.inventory_transactions t
               where t.status = 'Completed' and t.transaction_type in ('INWARD', 'OUTWARD', 'GODOWN_TRANSFER')
              union all
              select d.quality_grade_id, d.dispatch_date, -d.bill_wt_mt from public.dispatch_records d where d.status = 'dispatched') m
        join public.stock_opening_balances o on o.grade_id = m.grade_id and m.on_date < o.as_of
       group by m.grade_id
    ), g as (
      select q.name::text as grade_name, l.*, o.as_of, s.current_stock_kg / 1000 as system_mt, s.current_stock_kg / 1000 - l.closing_mt as difference_mt,
             case when s.quality_grade_id is null then 'NO_RECORD' when s.current_stock_kg / 1000 = l.closing_mt then 'MATCH' else 'DIFFERENT' end as status,
             coalesce(e.entries, 0) as early_entries, coalesce(e.net_mt, 0) as early_net_mt, c.avg_cost, c.stock_value
        from public.stock_ledger() l
        join public.quality_grades q on q.id = l.grade_id
        left join public.stock_opening_balances o on o.grade_id = l.grade_id
        left join public.inventory_stocks s on s.quality_grade_id = l.grade_id
        left join early e on e.grade_id = l.grade_id
        left join cost c on c.grade_id = l.grade_id
    )
    select jsonb_build_object(
      'as_at', now(),
      'rows', coalesce(jsonb_agg(jsonb_build_object(
        'grade_id', g.grade_id, 'grade_name', g.grade_name,
        'opening_mt', round(g.opening_mt, 3), 'opening_as_of', g.as_of, 'inward_mt', round(g.inward_mt, 3), 'out_mt', round(g.dispatch_mt, 3),
        'adjustments_mt', round(g.adjustments_mt, 3), 'computed_mt', round(g.closing_mt, 3), 'system_mt', round(g.system_mt, 3),
        'difference_mt', round(g.difference_mt, 6), 'status', g.status,
        'early_entries', g.early_entries, 'early_net_mt', round(g.early_net_mt, 3),
        'avg_cost', g.avg_cost, 'stock_value', g.stock_value) order by g.grade_name, g.grade_id), '[]'::jsonb),
      'totals', jsonb_build_object(
        'opening_mt', round(coalesce(sum(g.opening_mt), 0), 3), 'inward_mt', round(coalesce(sum(g.inward_mt), 0), 3), 'out_mt', round(coalesce(sum(g.dispatch_mt), 0), 3),
        'adjustments_mt', round(coalesce(sum(g.adjustments_mt), 0), 3), 'computed_mt', round(coalesce(sum(g.closing_mt), 0), 3),
        'system_mt', round(coalesce(sum(g.system_mt), 0), 3),
        'not_matching', count(*) filter (where g.status <> 'MATCH'),     -- a count, because +5 and -5 would add up to no difference
        'below_zero', count(*) filter (where g.closing_mt < 0),
        'with_early_entries', count(*) filter (where g.early_entries > 0),
        'stock_value', sum(g.stock_value),                               -- NULL when nothing can be valued
        'not_valued', case when who = 'admin' then count(*) filter (where g.closing_mt <> 0 and g.stock_value is null) end))
      from g);
end;
$$;
revoke all on function public.get_stock_reconciliation() from public, anon;
grant execute on function public.get_stock_reconciliation() to authenticated;

commit;
notify pgrst, 'reload schema';
