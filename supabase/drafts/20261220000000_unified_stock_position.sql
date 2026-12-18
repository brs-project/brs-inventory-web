-- DRAFT FOR REVIEW. NOT APPLIED. One transaction. Run the BEFORE query at the bottom first and keep the output.
--
-- What the live data told us (read-only queries, 2026-12):
--   * Stored stock = Completed inward - dispatched, to the gram, for CRC/Punching, Turning Scrap and the 3 ZZSEED grades.
--   * HMS 1&2 (36,420 kg) and MS Scrap (Light) (15,000 kg) are stored but have NO movements at all and no audit trail.
--     That is opening stock. It is NOT written here: you confirm each figure (section 2, commented).
--   * Melting Scrap: 70 MT dispatched, nothing received, stored 0. Closing would be -70 MT. It is shown as a gap, not hidden.
--   * One godown chit added 8,500 kg through code I have not seen; the gap column below will show where that landed.
--
-- Design: the two existing triggers stay the only writers for inward and dispatch (their code was not visible, so they are
-- not touched). New here: an explicit opening balance per grade, one read function that shows the whole formula, and a
-- trigger that applies an Admin adjustment to the stored figure.
--   Closing (MT) = Opening + Inward (Completed) - Dispatch (dispatched) + Adjustments        (per grade, D4)

begin;

do $$
begin
  if to_regclass('public.stock_adjustments') is null or to_regclass('public.inventory_stocks') is null then
    raise exception 'Run 20261218000000_contract_autolink_stock_adjustments.sql first / check the project.';
  end if;
end $$;

-- 1. Opening balance: one row per grade, Admin only to change -----------------------------------------------------
create table if not exists public.stock_opening_balances (
  grade_id   uuid primary key references public.quality_grades (id),
  opening_mt numeric(12, 3) not null check (opening_mt >= 0),
  as_of      date not null default (now() at time zone 'Asia/Kolkata')::date,
  note       text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.stock_opening_balances enable row level security;
drop policy if exists stock_opening_balances_select on public.stock_opening_balances;
drop policy if exists stock_opening_balances_insert on public.stock_opening_balances;
create policy stock_opening_balances_select on public.stock_opening_balances
  for select to authenticated using (public.app_role() = 'admin');
create policy stock_opening_balances_insert on public.stock_opening_balances
  for insert to authenticated with check (public.app_role() = 'admin');
revoke all on public.stock_opening_balances from anon, authenticated;
grant select, insert on public.stock_opening_balances to authenticated;   -- no update/delete: correct by a reversing stock adjustment

-- 2. Opening figures CONFIRMED by Admin (HMS 1&2 and MS Scrap (Light) only) ---------------------------------------
-- Equal to the stored stock today, so applying this changes no stock figure. It only makes the formula agree with it.
-- Fails the whole transaction if either grade name does not match exactly one grade.
do $$
declare n int;
begin
  insert into public.stock_opening_balances (grade_id, opening_mt, note)
  select g.id, v.mt, 'Opening stock confirmed by Admin'
    from (values ('HMS 1&2', 36.420::numeric), ('MS Scrap (Light)', 15.000::numeric)) v(name, mt)
    join public.quality_grades g on g.name = v.name
  on conflict (grade_id) do nothing;
  select count(*) into n from public.stock_opening_balances;
  if n <> 2 then raise exception 'Expected 2 opening balances, found %. Check the grade names.', n; end if;
end $$;
-- Melting Scrap, the empty grades and the 8,500 kg chit are NOT touched: still waiting for your decision.

-- 3. Applying an adjustment to the stored figure -------------------------------------------------------------------
create or replace function public.stock_adjustments_apply()
returns trigger language plpgsql security definer set search_path = public as $$
declare new_kg numeric;
begin
  update public.inventory_stocks
     set current_stock_kg = current_stock_kg + round(new.qty_delta_mt * 1000, 3)
   where quality_grade_id = new.grade_id
   returning current_stock_kg into new_kg;
  if not found then
    raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
  end if;
  if new_kg < 0 then
    raise exception 'STOCK_NEGATIVE: This adjustment would take stock below zero.' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists stock_adjustments_apply on public.stock_adjustments;
create trigger stock_adjustments_apply after insert on public.stock_adjustments
  for each row execute function public.stock_adjustments_apply();

-- 4. One place for the formula ---------------------------------------------------------------------------------------
create or replace function public.get_stock_position()
returns table (grade_id uuid, grade_name text, opening_mt numeric, inward_mt numeric, dispatch_mt numeric,
               adjustments_mt numeric, closing_mt numeric, stored_mt numeric, gap_mt numeric)
language sql stable security definer set search_path = public as $$
  with i as (select quality_grade_id g, sum(weight_mt) mt from public.inventory_transactions
              where transaction_type = 'INWARD' and status = 'Completed' group by 1),
       d as (select quality_grade_id g, sum(bill_wt_mt) mt from public.dispatch_records
              where lower(status) = 'dispatched' group by 1),
       a as (select grade_id g, sum(qty_delta_mt) mt from public.stock_adjustments group by 1),
       o as (select grade_id g, opening_mt mt from public.stock_opening_balances)
  select q.id, q.name,
         coalesce(o.mt, 0), coalesce(i.mt, 0), coalesce(d.mt, 0), coalesce(a.mt, 0),
         coalesce(o.mt, 0) + coalesce(i.mt, 0) - coalesce(d.mt, 0) + coalesce(a.mt, 0),
         s.current_stock_kg / 1000,
         coalesce(s.current_stock_kg / 1000, 0)
           - (coalesce(o.mt, 0) + coalesce(i.mt, 0) - coalesce(d.mt, 0) + coalesce(a.mt, 0))
    from public.quality_grades q
    left join public.inventory_stocks s on s.quality_grade_id = q.id
    left join i on i.g = q.id left join d on d.g = q.id left join a on a.g = q.id left join o on o.g = q.id
   where public.app_role() in ('admin', 'manager', 'auditor')
   order by q.name;
$$;
revoke all on function public.get_stock_position() from public, anon;
grant execute on function public.get_stock_position() to authenticated;

commit;
notify pgrst, 'reload schema';

-- BEFORE / AFTER (read-only; run as the SQL Editor, which has no app role, so use the raw form):
--   select g.name, s.current_stock_kg as stored_kg from public.quality_grades g
--     left join public.inventory_stocks s on s.quality_grade_id = g.id order by g.name;
-- After applying, sign in as Admin in the app and compare with get_stock_position(); gap_mt should be 0 for every grade
-- once opening balances are confirmed, except grades that carry the unexplained stock noted at the top.
--
-- ROLLBACK
--   begin;
--   drop trigger if exists stock_adjustments_apply on public.stock_adjustments;
--   drop function if exists public.stock_adjustments_apply();
--   drop function if exists public.get_stock_position();
--   drop table if exists public.stock_opening_balances;
--   commit;
-- (Adjustments already applied to inventory_stocks are NOT undone by the rollback: reverse each with a REVERSAL row first.)
