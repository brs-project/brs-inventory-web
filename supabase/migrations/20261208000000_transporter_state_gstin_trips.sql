-- Transporters: state / GST state code / GSTIN, trip linkage and per-transporter trip counts.
-- Review before running. Not applied automatically.

begin;

-- 1. New transporter columns -------------------------------------------------
alter table public.transporters
  add column if not exists state      text,
  add column if not exists state_code char(2),
  add column if not exists gstin      text;

alter table public.transporters
  add constraint transporters_state_code_format
    check (state_code is null or state_code ~ '^[0-9]{2}$'),
  add constraint transporters_gstin_format
    check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add constraint transporters_gstin_matches_state
    check (gstin is null or state_code is null or left(gstin, 2) = state_code);

-- GSTIN must be unique when present; many transporters may have none.
create unique index if not exists transporters_gstin_key
  on public.transporters (gstin) where gstin is not null;

-- 2. dispatch_records.transporter_id: parties -> transporters ----------------
-- Existing values point at rows in public.parties. Make sure every referenced
-- party has a transporters row (matched by name), then remap the ids.
insert into public.transporters (name, contact_person, phone, city, state, is_active)
select distinct on (lower(trim(p.name)))
       p.name, p.contact_person, p.phone, p.city, p.state, true
from public.dispatch_records d
join public.parties p on p.id = d.transporter_id
where not exists (
  select 1 from public.transporters t where lower(trim(t.name)) = lower(trim(p.name))
)
order by lower(trim(p.name));

alter table public.dispatch_records
  drop constraint if exists dispatch_records_transporter_id_fkey;

update public.dispatch_records d
set transporter_id = (
  select t.id
  from public.parties p
  join public.transporters t on lower(trim(t.name)) = lower(trim(p.name))
  where p.id = d.transporter_id
  order by t.created_at
  limit 1
)
where d.transporter_id is not null;

alter table public.dispatch_records
  add constraint dispatch_records_transporter_id_fkey
  foreign key (transporter_id) references public.transporters (id) on delete restrict;

create index if not exists dispatch_records_transporter_id_idx
  on public.dispatch_records (transporter_id);

-- 3. Inward transactions get a transporter ------------------------------------
alter table public.inventory_transactions
  add column if not exists transporter_id uuid
    references public.transporters (id) on delete restrict;

create index if not exists inventory_transactions_transporter_id_idx
  on public.inventory_transactions (transporter_id);

-- 4. List view with trip counts (one aggregated query, no per-row requests) ---
create or replace view public.view_transporters_with_trips
with (security_invoker = true) as
select
  t.*,
  coalesce(i.trips, 0)::int as inward_trips,
  coalesce(d.trips, 0)::int as dispatch_trips
from public.transporters t
left join (
  select transporter_id, count(*) as trips
  from public.inventory_transactions
  where transporter_id is not null and upper(transaction_type) = 'INWARD'
  group by transporter_id
) i on i.transporter_id = t.id
left join (
  select transporter_id, count(*) as trips
  from public.dispatch_records
  where transporter_id is not null
  group by transporter_id
) d on d.transporter_id = t.id;

grant select on public.view_transporters_with_trips to anon, authenticated;

commit;

-- Make PostgREST pick up the new columns and view immediately.
notify pgrst, 'reload schema';
