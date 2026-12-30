-- Batch B, part 2: freight per trip, payments to transporters, transport payment report. ADMIN ONLY, to enter and to see.
-- NOT APPLIED. Draft approved by the owner on 2026-12-29; not yet run on any live project. Run by hand in the SQL Editor. Safe to run more than once.
-- Needs 20261231030000. Adds four empty tables and their functions. Changes no existing table, function or row.
-- Rollback: supabase/rollback/20261231040000_transport_payments.sql
--
-- A trip is one completed inward entry or one dispatch. Each trip stores who pays its freight: US, SUPPLIER or CUSTOMER.
-- Only trips that WE pay for count as money owed. Freight owed = freight + hamali + weighment - advance - payments.
--   Freight = rate x MT for PER_MT, or the rate itself for PER_TRIP. The MT is read from the trip, so correcting the weight corrects the freight.
-- A payment goes first to the trips chosen when it was recorded, then to the transporter's oldest trips. What is left over is an advance.
-- Trips with no freight entered, or that we pay for but have no transporter, are counted and listed. They are never dropped or taken as 0.
-- The existing default rates on vehicles are not used and not changed.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.supplier_payments') is null or to_regprocedure('public.require_admin()') is null then
    raise exception 'STOP: 20261231030000 has not been run, or this is the wrong project.';
  end if;
end $$;

-- 1. Freight of a trip ---------------------------------------------------------------------------------------------------------
create table if not exists public.trip_freight (
  id           uuid primary key default gen_random_uuid(),
  inward_id    uuid unique references public.inventory_transactions (id) on delete restrict,
  dispatch_id  uuid unique references public.dispatch_records (id) on delete restrict,
  payer        text not null check (payer in ('US', 'SUPPLIER', 'CUSTOMER')),
  basis        text check (basis in ('PER_MT', 'PER_TRIP')),
  rate         numeric(12, 2) check (rate > 0 and rate <> 'NaN'),
  hamali       numeric(12, 2) not null default 0 check (hamali >= 0 and hamali <> 'NaN'),
  weighment    numeric(12, 2) not null default 0 check (weighment >= 0 and weighment <> 'NaN'),
  advance      numeric(12, 2) not null default 0 check (advance >= 0 and advance <> 'NaN'),
  note         text check (length(note) <= 500),
  saved_by_name text,
  saved_at     timestamptz not null default clock_timestamp(),
  constraint trip_freight_one_trip check (num_nonnulls(inward_id, dispatch_id) = 1),
  -- We pay: a rate is needed. Somebody else pays: no money of ours may sit on the trip.
  constraint trip_freight_payer_money check (case when payer = 'US' then basis is not null and rate is not null
                                                  else basis is null and rate is null and hamali = 0 and weighment = 0 and advance = 0 end)
);

-- Every save and removal. Not in audit_logs, because Managers and Auditors can read most of that.
create table if not exists public.trip_freight_log (
  id          bigint generated always as identity primary key,
  freight_id  uuid not null,
  action      text not null check (action in ('CREATE', 'UPDATE', 'REMOVE')),
  before_json jsonb,
  after_json  jsonb,
  reason      text,
  done_by     uuid default auth.uid(),
  done_by_name text,
  done_at     timestamptz not null default clock_timestamp()
);
create index if not exists trip_freight_log_freight_idx on public.trip_freight_log (freight_id);

-- 2. Payments to transporters. Never edited and never deleted ---------------------------------------------------------------------
create table if not exists public.transporter_payments (
  id               uuid primary key default gen_random_uuid(),
  transporter_id   uuid not null references public.transporters (id) on delete restrict,
  kind             text not null check (kind in ('PAYMENT', 'REVERSAL')),
  amount           numeric(14, 2) not null check (amount > 0 and amount <> 'NaN'),
  paid_on          date not null,
  payment_mode     text not null check (payment_mode in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash')),
  utr              text check (length(utr) <= 64),
  note             text check (length(note) <= 500),
  reason           text,
  reverses_id      uuid unique references public.transporter_payments (id) on delete restrict,
  request_id       uuid not null unique,
  recorded_by      uuid default auth.uid(),
  recorded_by_name text,
  recorded_at      timestamptz not null default clock_timestamp(),
  constraint transporter_payments_reversal check ((kind = 'REVERSAL') = (reverses_id is not null) and (kind = 'PAYMENT' or length(btrim(reason)) > 0))
);
create index if not exists transporter_payments_transporter_idx on public.transporter_payments (transporter_id, paid_on);

-- freight_id is not a foreign key on purpose: the record stays when freight entered by mistake is removed.
create table if not exists public.transporter_payment_trips (
  payment_id uuid not null references public.transporter_payments (id) on delete restrict,
  freight_id uuid not null,
  amount     numeric(14, 2) not null check (amount > 0 and amount <> 'NaN'),
  primary key (payment_id, freight_id)
);
create index if not exists transporter_payment_trips_freight_idx on public.transporter_payment_trips (freight_id);

do $$
declare t text;
begin
  foreach t in array array['trip_freight', 'trip_freight_log', 'transporter_payments', 'transporter_payment_trips'] loop
    -- New tables here give signed-in users every right by default, so take them away first. Only the functions below write.
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.app_role()) = ''admin'')', t || '_read', t);
    if t <> 'trip_freight' then
      execute format('drop trigger if exists %I on public.%I', t || '_append_only', t);
      execute format('create trigger %I before update or delete or truncate on public.%I for each statement execute function public.money_records_append_only()', t || '_append_only', t);
    end if;
  end loop;
end $$;

-- 3. Every trip as it stood at the end of a day. The one place where this is worked out ---------------------------------------------
-- state: NO_FREIGHT (nothing entered), NOT_OURS (somebody else pays), NO_TRANSPORTER (we pay, nobody named), PENDING, PART or PAID.
create or replace function public.transport_trip_positions(p_as_on date)
returns table (trip_id uuid, direction text, trip_date date, lorry_no text, party_id uuid, grade_id uuid, qty_mt numeric, transporter_id uuid, freight_id uuid, payer text,
  basis text, rate numeric, freight numeric, hamali numeric, weighment numeric, advance numeric, owed numeric, paid_chosen numeric, paid_oldest_first numeric,
  open_balance numeric, over_settled numeric, state text, age_days int)
language sql stable security definer set search_path = public as $$
  with trips as (
    select t.id, case when t.transaction_type = 'INWARD' then 'Inward' else 'Dispatch' end as direction, t.transaction_date as trip_date, t.lorry_number::text as lorry_no, t.party_id,
           t.quality_grade_id, t.weight_mt as mt, t.transporter_id, t.created_at, f.id as fid
      from public.inventory_transactions t left join public.trip_freight f on f.inward_id = t.id
     where t.status = 'Completed' and t.transaction_type in ('INWARD', 'OUTWARD', 'GODOWN_TRANSFER') and t.transaction_date <= p_as_on
    union all
    select d.id, 'Dispatch', d.dispatch_date, d.lorry_no::text, d.party_id, d.quality_grade_id, d.bill_wt_mt, d.transporter_id, d.created_at, f.id
      from public.dispatch_records d left join public.trip_freight f on f.dispatch_id = d.id where d.status = 'dispatched' and d.dispatch_date <= p_as_on
  ), cost as (
    select t.*, f.payer, f.basis, f.rate, f.hamali, f.weighment, f.advance, case f.basis when 'PER_MT' then round(f.rate * t.mt, 2) when 'PER_TRIP' then f.rate end as freight
      from trips t left join public.trip_freight f on f.id = t.fid
  ), due as (
    select c.*, case when c.payer = 'US' then c.freight + c.hamali + c.weighment - c.advance end as net from cost c
  ), live as (   -- payments that counted on that day
    select p.id, p.transporter_id, p.amount from public.transporter_payments p
     where p.kind = 'PAYMENT' and p.paid_on <= p_as_on and not exists (select 1 from public.transporter_payments r where r.reverses_id = p.id and r.paid_on <= p_as_on)
  ), k as (
    select l.freight_id, live.transporter_id, sum(l.amount) as chosen from public.transporter_payment_trips l join live on live.id = l.payment_id group by 1, 2
  ), room as (
    select d.*, greatest(d.net, 0) as room, greatest(-d.net, 0) as over_settled, least(coalesce(k.chosen, 0), greatest(d.net, 0)) as chosen
      from due d left join k on k.freight_id = d.fid and k.transporter_id = d.transporter_id where d.net is not null
  ), pool as (
    select t.transporter_id, sum(t.amt) as amt from (select live.transporter_id, live.amount as amt from live
      union all select r.transporter_id, r.over_settled - r.chosen from room r where r.transporter_id is not null) t group by 1
  ), done as (
    select r.*, case when r.transporter_id is null then 0 else least(r.room - r.chosen, greatest(coalesce(p.amt, 0)
             - coalesce(sum(r.room - r.chosen) over (partition by r.transporter_id order by r.trip_date, r.created_at, r.id rows between unbounded preceding and 1 preceding), 0), 0)) end as fifo
      from room r left join pool p on p.transporter_id = r.transporter_id
  )
  select d.id, d.direction, d.trip_date, d.lorry_no, d.party_id, d.quality_grade_id, d.mt, d.transporter_id, d.fid, d.payer, d.basis, d.rate, d.freight, d.hamali, d.weighment, d.advance,
         d.net, x.chosen, x.fifo, x.room - x.chosen - x.fifo, x.over_settled,
         case when d.payer is null then 'NO_FREIGHT' when d.payer <> 'US' then 'NOT_OURS' when d.transporter_id is null then 'NO_TRANSPORTER'
              when x.room - x.chosen - x.fifo <= 0 then 'PAID' when x.chosen + x.fifo > 0 or d.advance > 0 then 'PART' else 'PENDING' end, p_as_on - d.trip_date
    from due d left join done x on x.id = d.id and x.direction = d.direction;
$$;
revoke all on function public.transport_trip_positions(date) from public, anon, authenticated;

-- 4. Enter, correct or remove the freight of a trip ----------------------------------------------------------------------------------
create or replace function public.save_trip_freight(p_trip_id uuid, p_payer text, p_basis text default null, p_rate numeric default null, p_hamali numeric default 0,
  p_weighment numeric default 0, p_advance numeric default 0, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  trip   record;
  old_   public.trip_freight;
  new_   public.trip_freight;
  gross  numeric;
begin
  perform public.require_admin();
  -- Lock the trip, so two people cannot enter its freight at the same moment.
  select t.id, t.weight_mt as mt, true as inward, t.status = 'Completed' and t.transaction_type <> 'ADJUSTMENT' as ok into trip from public.inventory_transactions t where t.id = p_trip_id for no key update;
  if not found then
    select d.id, d.bill_wt_mt as mt, false as inward, d.status = 'dispatched' as ok into trip from public.dispatch_records d where d.id = p_trip_id for no key update;
    if not found then raise exception 'NOT_FOUND: Trip not found.' using errcode = 'P0002'; end if;
  end if;
  if not trip.ok then raise exception 'Freight can be entered only for a completed entry.' using errcode = '23514'; end if;
  if p_payer is null or p_payer not in ('US', 'SUPPLIER', 'CUSTOMER') then raise exception 'Choose who pays the freight.' using errcode = '22023'; end if;
  if p_payer = 'US' then
    if p_basis is null or p_basis not in ('PER_MT', 'PER_TRIP') then raise exception 'Choose per MT or per trip.' using errcode = '22023'; end if;
    if p_rate is null or p_rate = 'NaN' or round(p_rate, 2) <= 0 then raise exception 'Enter a freight rate above 0.' using errcode = '22023'; end if;
    if 'NaN' in (coalesce(p_hamali, 0), coalesce(p_weighment, 0), coalesce(p_advance, 0)) or least(coalesce(p_hamali, 0), coalesce(p_weighment, 0), coalesce(p_advance, 0)) < 0 then
      raise exception 'Hamali, weighment and advance cannot be below 0.' using errcode = '22023';
    end if;
    gross := case p_basis when 'PER_MT' then round(round(p_rate, 2) * trip.mt, 2) else round(p_rate, 2) end + round(coalesce(p_hamali, 0), 2) + round(coalesce(p_weighment, 0), 2);
    if round(coalesce(p_advance, 0), 2) > gross then raise exception 'The advance is more than the freight and charges.' using errcode = '23514'; end if;
  elsif p_basis is not null or p_rate is not null or coalesce(p_hamali, 0) <> 0 or coalesce(p_weighment, 0) <> 0 or coalesce(p_advance, 0) <> 0 then
    raise exception 'Leave the amounts empty when somebody else pays the freight.' using errcode = '22023';
  end if;
  if length(btrim(p_note)) > 500 then raise exception 'The note is too long.' using errcode = '22023'; end if;

  select * into old_ from public.trip_freight f where case when trip.inward then f.inward_id else f.dispatch_id end = p_trip_id;
  if old_.id is not null and p_payer <> 'US' and exists (select 1 from public.transporter_payment_trips l join public.transporter_payments p on p.id = l.payment_id
       where l.freight_id = old_.id and not exists (select 1 from public.transporter_payments r where r.reverses_id = p.id)) then
    raise exception 'A payment was recorded for this trip. Reverse it first.' using errcode = '23514';
  end if;
  if old_.id is null then
    insert into public.trip_freight (inward_id, dispatch_id, payer, basis, rate, hamali, weighment, advance, note, saved_by_name)
      values (case when trip.inward then p_trip_id end, case when not trip.inward then p_trip_id end, p_payer, p_basis, round(p_rate, 2), round(coalesce(p_hamali, 0), 2),
              round(coalesce(p_weighment, 0), 2), round(coalesce(p_advance, 0), 2), nullif(btrim(p_note), ''), public.bill_payment_actor()) returning * into new_;
  else
    update public.trip_freight f set payer = p_payer, basis = p_basis, rate = round(p_rate, 2), hamali = round(coalesce(p_hamali, 0), 2), weighment = round(coalesce(p_weighment, 0), 2),
           advance = round(coalesce(p_advance, 0), 2), note = nullif(btrim(p_note), ''), saved_by_name = public.bill_payment_actor(), saved_at = clock_timestamp()
     where f.id = old_.id returning * into new_;
  end if;
  insert into public.trip_freight_log (freight_id, action, before_json, after_json, done_by_name)
    values (new_.id, case when old_.id is null then 'CREATE' else 'UPDATE' end, case when old_.id is not null then to_jsonb(old_) end, to_jsonb(new_), public.bill_payment_actor());
  return new_.id;
end;
$$;

-- An entry with freight on it cannot be deleted until its freight is removed here.
create or replace function public.remove_trip_freight(p_freight_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  old_ public.trip_freight;
begin
  perform public.require_admin();
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Enter a reason.' using errcode = '22023'; end if;
  select * into old_ from public.trip_freight f where f.id = p_freight_id for update;
  if not found then raise exception 'NOT_FOUND: Freight not found.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.transporter_payment_trips l join public.transporter_payments p on p.id = l.payment_id
              where l.freight_id = old_.id and not exists (select 1 from public.transporter_payments r where r.reverses_id = p.id)) then
    raise exception 'A payment was recorded for this trip. Reverse it first.' using errcode = '23514';
  end if;
  insert into public.trip_freight_log (freight_id, action, before_json, reason, done_by_name) values (old_.id, 'REMOVE', to_jsonb(old_), btrim(p_reason), public.bill_payment_actor());
  delete from public.trip_freight f where f.id = old_.id;
end;
$$;

-- 5. Record and reverse a payment to a transporter -------------------------------------------------------------------------------------
create or replace function public.record_transporter_payment(p_transporter_id uuid, p_amount numeric, p_paid_on date, p_mode text, p_utr text, p_note text,
  p_freight_ids uuid[], p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  utr_in  text := nullif(btrim(p_utr), '');
  note_in text := nullif(btrim(p_note), '');
  trips   uuid[] := array(select distinct x from unnest(p_freight_ids) x where x is not null order by x);
  amt     numeric := round(p_amount, 2);
  seen    public.transporter_payments;
  new_id  uuid;
  left_   numeric;
  part    numeric;
  r       record;
  n       int;
begin
  perform public.require_admin();
  if p_request_id is null then raise exception 'This payment form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;
  perform 1 from public.transporters t where t.id = p_transporter_id for no key update;
  if not found then raise exception 'NOT_FOUND: Transporter not found.' using errcode = 'P0002'; end if;
  select * into seen from public.transporter_payments p where p.request_id = p_request_id;
  if found then
    if seen.kind = 'PAYMENT' and seen.transporter_id = p_transporter_id and seen.amount = amt and seen.paid_on = p_paid_on and seen.payment_mode = p_mode
       and seen.utr is not distinct from utr_in and trips = array(select l.freight_id from public.transporter_payment_trips l where l.payment_id = seen.id order by 1) then
      return seen.id;
    end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;
  if amt is null or amt = 'NaN' or amt <= 0 then raise exception 'Enter an amount above 0.' using errcode = '22023'; end if;
  if p_paid_on is null then raise exception 'Enter the payment date.' using errcode = '22023'; end if;
  if p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The payment date cannot be in the future.' using errcode = '22023'; end if;
  if p_mode is null or p_mode not in ('RTGS', 'Bank Transfer', 'Cheque', 'Cash') then raise exception 'Choose a payment mode.' using errcode = '22023'; end if;
  if length(utr_in) > 64 then raise exception 'The UTR or reference is too long.' using errcode = '22023'; end if;
  if length(note_in) > 500 then raise exception 'The note is too long.' using errcode = '22023'; end if;

  perform 1 from public.trip_freight f where f.id = any (trips) order by f.id for update;   -- the freight cannot be removed meanwhile
  begin
    insert into public.transporter_payments (transporter_id, kind, amount, paid_on, payment_mode, utr, note, request_id, recorded_by_name)
      values (p_transporter_id, 'PAYMENT', amt, p_paid_on, p_mode, utr_in, note_in, p_request_id, public.bill_payment_actor()) returning id into new_id;
  exception when unique_violation then
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;
  left_ := amt; n := 0;
  for r in select v.freight_id, v.owed - v.paid_chosen as room from public.transport_trip_positions(date '9999-12-31') v
            where v.freight_id = any (trips) and v.payer = 'US' and v.transporter_id = p_transporter_id order by v.trip_date, v.freight_id
  loop
    n := n + 1;
    if r.room <= 0 then raise exception 'A chosen trip is already covered by other payments.' using errcode = '23514'; end if;
    if left_ <= 0 then raise exception 'The amount does not reach every chosen trip. Choose fewer trips.' using errcode = '23514'; end if;
    part := least(left_, r.room);
    insert into public.transporter_payment_trips (payment_id, freight_id, amount) values (new_id, r.freight_id, part);
    left_ := left_ - part;
  end loop;
  if n <> cardinality(trips) then raise exception 'A chosen trip is not one we pay this transporter for.' using errcode = '23514'; end if;
  return new_id;
end;
$$;

create or replace function public.reverse_transporter_payment(p_payment_id uuid, p_reason text, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pay    public.transporter_payments;
  seen   public.transporter_payments;
  new_id uuid;
begin
  perform public.require_admin();
  if p_request_id is null then raise exception 'This form has no ID. Refresh the page and try again.' using errcode = '22023'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Enter a reason for the reversal.' using errcode = '22023'; end if;
  select * into pay from public.transporter_payments p where p.id = p_payment_id;
  if not found then raise exception 'NOT_FOUND: Payment not found.' using errcode = 'P0002'; end if;
  perform 1 from public.transporters t where t.id = pay.transporter_id for no key update;
  select * into seen from public.transporter_payments p where p.request_id = p_request_id;
  if found then
    if seen.reverses_id = p_payment_id then return seen.id; end if;
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end if;
  if pay.kind <> 'PAYMENT' then raise exception 'A reversal cannot be reversed. Record the payment again.' using errcode = '23514'; end if;
  if exists (select 1 from public.transporter_payments r where r.reverses_id = pay.id) then raise exception 'This payment is already reversed.' using errcode = '23505'; end if;
  begin
    insert into public.transporter_payments (transporter_id, kind, amount, paid_on, payment_mode, utr, reason, reverses_id, request_id, recorded_by_name)
      values (pay.transporter_id, 'REVERSAL', pay.amount, (now() at time zone 'Asia/Kolkata')::date, pay.payment_mode, pay.utr, btrim(p_reason), pay.id, p_request_id, public.bill_payment_actor())
      returning id into new_id;
  exception when unique_violation then
    raise exception 'This form was already used for another payment. Close it and open it again.' using errcode = '23505';
  end;
  return new_id;
end;
$$;

-- 6. Transport payment report ------------------------------------------------------------------------------------------------------------
-- Trips from p_from to p_to, as they stood at the end of p_to. "older_open" is what was still unpaid from before p_from.
-- "unassigned" is money we owe on trips with no transporter. "missing" counts trips with nothing entered. Neither is in "totals".
create or replace function public.get_transport_payment_summary(p_from date default null, p_to date default null, p_transporter_id uuid default null, p_direction text default null,
  p_status text default null, p_search text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  last_day date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
  first_day date := coalesce(p_from, date '0001-01-01');
  by_trip  boolean := p_direction is not null or p_status is not null or btrim(coalesce(p_search, '')) <> '';
  look     text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  result   jsonb;
begin
  perform public.require_admin();
  if first_day > last_day then raise exception 'The first date is after the last date.' using errcode = '22023'; end if;
  if p_direction is not null and p_direction not in ('Inward', 'Dispatch') then raise exception 'Unknown direction.' using errcode = '22023'; end if;
  if p_status is not null and p_status not in ('PENDING', 'PART', 'PAID') then raise exception 'Unknown status.' using errcode = '22023'; end if;
  with pos as materialized (select * from public.transport_trip_positions(last_day)),
  hit as (select * from pos where (p_direction is null or direction = p_direction) and coalesce(lorry_no, '') ilike look and (p_transporter_id is null or transporter_id = p_transporter_id)),
  mine as (select * from hit where state in ('PENDING', 'PART', 'PAID') and (p_status is null or state = p_status)),
  sums as (
    select m.transporter_id, count(*) filter (where i) as trips, coalesce(sum(qty_mt) filter (where i), 0) as mt, coalesce(sum(freight) filter (where i), 0) as freight,
           coalesce(sum(hamali) filter (where i), 0) as hamali, coalesce(sum(weighment) filter (where i), 0) as weighment, coalesce(sum(m.advance) filter (where i), 0) as trip_advance,
           coalesce(sum(paid_chosen + paid_oldest_first) filter (where i), 0) as paid, coalesce(sum(open_balance) filter (where i), 0) as open_balance,
           coalesce(sum(open_balance) filter (where not i), 0) as older_open,
           coalesce(sum(open_balance) filter (where i and public.age_bucket(age_days) = '0-15'), 0) as to_15, coalesce(sum(open_balance) filter (where i and public.age_bucket(age_days) = '16-30'), 0) as to_30,
           coalesce(sum(open_balance) filter (where i and public.age_bucket(age_days) = '30+'), 0) as over_30, max(age_days) filter (where i and open_balance > 0) as oldest_days
      from (select *, trip_date >= first_day as i from mine) m group by 1
  ), adv as (   -- paid beyond every trip up to the last day; cannot be split by trip
    select t.transporter_id, sum(t.amt) as left_over from (
      select transporter_id, case kind when 'PAYMENT' then amount else -amount end as amt from public.transporter_payments where paid_on <= last_day
      union all select transporter_id, over_settled - paid_chosen - paid_oldest_first from pos where state in ('PENDING', 'PART', 'PAID')) t
     where p_transporter_id is null or t.transporter_id = p_transporter_id group by 1
  ), rows as (
    select t.id as transporter_id, t.name as transporter, coalesce(s.trips, 0) as trips, coalesce(s.mt, 0) as mt, round(s.freight / nullif(s.mt, 0), 2) as avg_per_mt, coalesce(s.freight, 0) as freight,
           coalesce(s.hamali, 0) as hamali, coalesce(s.weighment, 0) as weighment, coalesce(s.trip_advance, 0) as trip_advance, coalesce(s.paid, 0) as paid, coalesce(s.open_balance, 0) as open_balance,
           coalesce(s.older_open, 0) as older_open, coalesce(s.to_15, 0) as to_15, coalesce(s.to_30, 0) as to_30, coalesce(s.over_30, 0) as over_30, s.oldest_days,
           case when not by_trip then coalesce(a.left_over, 0) end as extra_paid
      from sums s full join (select * from adv where left_over > 0 and not by_trip) a on a.transporter_id = s.transporter_id join public.transporters t on t.id = coalesce(s.transporter_id, a.transporter_id)
     where s.trips > 0 or s.older_open > 0 or a.left_over > 0
  )
  select jsonb_build_object('from', p_from, 'to', last_day,
    'totals', (select jsonb_build_object('transporters', count(*), 'trips', coalesce(sum(trips), 0), 'mt', coalesce(sum(mt), 0), 'freight', coalesce(sum(freight), 0), 'hamali', coalesce(sum(hamali), 0),
                 'weighment', coalesce(sum(weighment), 0), 'trip_advance', coalesce(sum(trip_advance), 0), 'paid', coalesce(sum(paid), 0), 'open_balance', coalesce(sum(open_balance), 0),
                 'older_open', coalesce(sum(older_open), 0), 'to_15', coalesce(sum(to_15), 0), 'to_30', coalesce(sum(to_30), 0), 'over_30', coalesce(sum(over_30), 0), 'oldest_days', max(oldest_days),
                 'extra_paid', case when not by_trip then coalesce(sum(extra_paid), 0) end) from rows),
    'rows', (select coalesce(jsonb_agg(to_jsonb(r) order by r.open_balance desc, lower(r.transporter), r.transporter_id), '[]'::jsonb) from rows r),
    'unassigned', (select jsonb_build_object('trips', count(*), 'mt', coalesce(sum(qty_mt), 0), 'open_balance', coalesce(sum(open_balance), 0)) from hit where state = 'NO_TRANSPORTER' and trip_date >= first_day),
    'missing', (select jsonb_build_object('trips', count(*), 'mt', coalesce(sum(qty_mt), 0)) from hit where state = 'NO_FREIGHT' and trip_date >= first_day),
    'not_ours', (select jsonb_build_object('trips', count(*), 'mt', coalesce(sum(qty_mt), 0)) from hit where state = 'NOT_OURS' and trip_date >= first_day)
  ) into result;
  return result;
end;
$$;

-- One transporter's trips and payments, or (p_transporter_id empty) the trips that still need a transporter or freight.
-- Balance above 0: we owe the transporter. Below 0: the transporter holds our money.
create or replace function public.get_transport_trip_ledger(p_transporter_id uuid default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  last_day  date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date);
  first_day date := coalesce(p_from, date '0001-01-01');
  who       record;
  result    jsonb;
begin
  perform public.require_admin();
  if first_day > last_day then raise exception 'The first date is after the last date.' using errcode = '22023'; end if;
  select t.id, t.name, t.city, t.phone, t.gstin into who from public.transporters t where t.id = p_transporter_id;
  if p_transporter_id is not null and not found then raise exception 'NOT_FOUND: Transporter not found.' using errcode = 'P0002'; end if;
  with pos as materialized (select v.*, g.name as grade, p.name as party from public.transport_trip_positions(last_day) v left join public.quality_grades g on g.id = v.grade_id
                              left join public.parties p on p.id = v.party_id
                             where case when p_transporter_id is null then v.state in ('NO_FREIGHT', 'NO_TRANSPORTER') else v.transporter_id = p_transporter_id end),
  pay as (select * from public.transporter_payments p where p.transporter_id = p_transporter_id and p.paid_on <= last_day),
  moves as (select trip_date as on_day, owed as change from pos where state in ('PENDING', 'PART', 'PAID')
            union all select paid_on, case kind when 'PAYMENT' then -amount else amount end from pay)
  select jsonb_build_object('transporter', case when p_transporter_id is not null then to_jsonb(who) end, 'from', p_from, 'to', last_day,
    'opening', case when p_transporter_id is not null then (select coalesce(sum(change), 0) from moves where on_day < first_day) end,
    'closing', case when p_transporter_id is not null then (select coalesce(sum(change), 0) from moves) end,
    'trips', (select coalesce(jsonb_agg(jsonb_build_object('trip_id', trip_id, 'freight_id', freight_id, 'direction', direction, 'date', trip_date, 'lorry_no', lorry_no, 'party', party, 'grade', grade,
                'mt', qty_mt, 'payer', payer, 'basis', basis, 'rate', rate, 'freight', freight, 'hamali', hamali, 'weighment', weighment, 'advance', advance, 'owed', owed,
                'paid', paid_chosen + paid_oldest_first, 'open_balance', open_balance, 'state', state, 'age_days', age_days) order by trip_date, lorry_no, trip_id), '[]'::jsonb) from pos where trip_date >= first_day),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'date', paid_on, 'amount', amount, 'payment_mode', payment_mode, 'utr', utr, 'note', coalesce(reason, note),
                'reversed', exists (select 1 from public.transporter_payments r where r.reverses_id = pay.id)) order by paid_on, recorded_at), '[]'::jsonb) from pay where paid_on >= first_day)
  ) into result;
  return result;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['save_trip_freight(uuid, text, text, numeric, numeric, numeric, numeric, text)', 'remove_trip_freight(uuid, text)',
    'record_transporter_payment(uuid, numeric, date, text, text, text, uuid[], uuid)', 'reverse_transporter_payment(uuid, text, uuid)',
    'get_transport_payment_summary(date, date, uuid, text, text, text)', 'get_transport_trip_ledger(uuid, date, date)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);   -- each one refuses anybody who is not an Admin
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
