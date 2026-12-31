-- Rules for Inward entries, kept by the database whatever screen or script saves them.
-- NOT APPLIED. Draft for the owner's review; not run on any live project. Run by hand in the SQL Editor. Safe to run more than once.
-- Needs 20261231020000 (stock_ledger). Release the app version that retries a used slip number first.
-- Rollback: supabase/rollback/20261231070000_inward_rules.sql
--
-- 1. SLIP NUMBER: no two Inward entries share one. A cancelled entry keeps its number. Small letters and spaces at the ends do not make
--    a number different. Entries without a number are allowed. A DELETED entry's number is not remembered.
-- 2. WEIGHT: above 0 on every Inward entry, drafts and cancelled ones too.
-- 3. STOCK: correcting, cancelling, returning to draft, moving to another grade or deleting an Inward entry cannot take a grade below zero.
--    Like the dispatch rule: the same formula, the same lock, and a change that takes nothing out is never refused.
-- 4. The signed-in role can no longer empty (TRUNCATE) the entries and stock tables. That would skip every rule. No screen does it.
--
-- Changes no rows. If existing entries break rule 1 or 2 it stops and changes nothing.

begin;
set local lock_timeout = '5s';

do $$
declare n int;
begin
  if to_regprocedure('public.stock_ledger(uuid)') is null or to_regclass('public.inventory_stocks') is null then
    raise exception 'STOP: 20261231020000 has not been run, or this is the wrong project.';
  end if;
  -- Nobody can save between these checks and the rules.
  lock table public.inventory_transactions in share row exclusive mode;
  select count(*) into n from (select 1 from public.inventory_transactions where transaction_type = 'INWARD' and btrim(invoice_no) <> '' group by upper(btrim(invoice_no)) having count(*) > 1) x;
  if n > 0 then raise exception 'STOP: % slip numbers are used more than once. Nothing was changed.', n; end if;
  select count(*) into n from public.inventory_transactions where transaction_type = 'INWARD' and (weight_mt <= 0 or weight_mt = 'NaN');
  if n > 0 then raise exception 'STOP: % Inward entries have no weight above 0. Nothing was changed.', n; end if;
end $$;

-- 1. Slip number
create unique index if not exists inventory_transactions_inward_slip_key on public.inventory_transactions (upper(btrim(invoice_no)))
  where transaction_type = 'INWARD' and btrim(invoice_no) <> '';

-- 2. Weight. NaN counts as larger than every number, so it is named.
alter table public.inventory_transactions drop constraint if exists inventory_transactions_inward_weight_check;
alter table public.inventory_transactions add constraint inventory_transactions_inward_weight_check
  check (transaction_type <> 'INWARD' or (weight_mt > 0 and weight_mt <> 'NaN'));

-- 3. Stock
create or replace function public.inward_stock_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  g    record;
  left_mt numeric;
begin
  -- What this change does to each grade it touches. Only a grade that loses stock is checked. One order, so two people cannot block each other.
  for g in
    select x.grade_id, sum(x.mt) as change
      from (values
        (old.quality_grade_id, case when old.status = 'Completed' then -old.weight_mt else 0 end),
        (new.quality_grade_id, case when new.status <> 'Completed' then 0 when new.transaction_type = 'INWARD' then new.weight_mt
                                    when new.transaction_type in ('OUTWARD', 'GODOWN_TRANSFER') then -new.weight_mt else 0 end)) x (grade_id, mt)
     where x.grade_id is not null
     group by x.grade_id having sum(x.mt) < 0
     order by x.grade_id
  loop
    -- The lock is held to the end of this transaction, so a dispatch or another change of the same grade waits here, then is counted.
    perform 1 from public.inventory_stocks s where s.quality_grade_id = g.grade_id for update;
    if not found then
      raise exception 'STOCK_ROW_MISSING: No stock record for this grade.' using errcode = 'P0002';
    end if;
    select l.closing_mt into left_mt from public.stock_ledger(g.grade_id) l;   -- already counts this change
    if left_mt < 0 then
      raise exception 'Stock cannot go below zero. This takes % MT of % out, but only % MT is in stock.',
        to_char(-g.change, 'FM999999990.000'), (select q.name from public.quality_grades q where q.id = g.grade_id),
        to_char(greatest(left_mt - g.change, 0), 'FM999999990.000') using errcode = '23514';
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.inward_stock_guard() from public, anon, authenticated;

-- "zz" so it runs after trg_sync_inventory_stock, which takes the same locks in the same order.
drop trigger if exists zz_inward_stock_guard on public.inventory_transactions;
create trigger zz_inward_stock_guard
  after delete or update of status, weight_mt, quality_grade_id, transaction_type on public.inventory_transactions
  for each row when (old.transaction_type = 'INWARD') execute function public.inward_stock_guard();

-- 4. Emptying the tables
revoke truncate on public.inventory_transactions, public.inventory_stocks from authenticated, anon;

commit;
notify pgrst, 'reload schema';
