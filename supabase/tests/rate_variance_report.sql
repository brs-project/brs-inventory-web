-- Checks the Rate Variance report after 20261215000000_rate_variance_report.sql has been run.
-- Run in the Supabase SQL editor. Paste the WHOLE file and run it once. It returns one results table.
-- Nothing is kept: no data is written.
--
-- Part A  the maths, with the worked examples (every row should say PASS)
-- Part B  access: Operator, Viewer and Admin call every report function (Operator and Viewer must be refused)
-- Part C  the footer rule: the summary total equals the sum of the rows the report returns (Admin)

drop table if exists pg_temp._rv_check;
create temp table _rv_check (part text, test text, expected text, actual text, verdict text);

-- Part A ------------------------------------------------------------------------------------------------
insert into _rv_check
select 'A maths', t.name, t.expected::text, t.actual::text,
       case when t.expected = t.actual then 'PASS' else 'FAIL' end
from (values
  ('actual 40, bill 42, 4.000 MT, Rs/kg -> -8,000.00 (OVER)',
     -8000.00::numeric, public.rate_variance_amount(40, 42, 4.000, 4000, 'kg')),
  ('actual 42, bill 40, 2.500 MT, Rs/kg -> +5,000.00 (UNDER)',
     5000.00::numeric,  public.rate_variance_amount(42, 40, 2.500, 2500, 'kg')),
  ('actual 40, bill 42, 4.000 MT, Rs/MT -> -8.00 (quantity in MT, not kg)',
     -8.00::numeric,    public.rate_variance_amount(40, 42, 4.000, 4000, 'MT')),
  ('kg missing: falls back to MT x 1000',
     -8000.00::numeric, public.rate_variance_amount(40, 42, 4.000, null, 'kg')),
  ('equal rates -> 0',
     0.00::numeric,     public.rate_variance_amount(40, 40, 4.000, 4000, 'kg')),
  ('rounds to 2 decimals',
     -0.67::numeric,    public.rate_variance_amount(0.333, 0.334, 667, 667, 'kg'))
) as t(name, expected, actual);

-- Part B ------------------------------------------------------------------------------------------------
do $$
declare
  r     record;
  res   text;
  fn    text;
  calls text[] := array[
    'select count(*) from public.get_rate_variance_report(''{}''::jsonb, 1, 5)',
    'select count(*) from public.get_rate_variance_summary(''{}''::jsonb)',
    'select count(*) from public.get_rate_variance_by_party(''{}''::jsonb)',
    'select count(*) from public.v_rate_variance_rows'
  ];
begin
  for r in
    select distinct on (lower(role)) lower(role) as role, email, coalesce(auth_user_id, gen_random_uuid()) as uid
    from public.user_profiles
    where is_active and email is not null and lower(role) in ('operator', 'viewer', 'admin', 'manager', 'accountant', 'auditor')
    order by lower(role), created_at
  loop
    foreach fn in array calls loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        execute fn into res;
        res := 'allowed, ' || res || ' row(s)';
      exception when others then
        res := 'refused: ' || left(sqlerrm, 60);
      end;
      execute 'reset role';
      insert into _rv_check values (
        'B access', r.role || ' · ' || regexp_replace(fn, '^select count\(\*\) from public\.', ''),
        case when r.role in ('admin','manager','accountant','auditor') then 'allowed' else 'refused (functions) / 0 rows (view)' end,
        res,
        case
          when r.role in ('admin','manager','accountant','auditor') and res like 'allowed%' then 'PASS'
          when r.role in ('operator','viewer') and (res like 'refused%' or res = 'allowed, 0 row(s)') then 'PASS'
          else 'FAIL'
        end
      );
    end loop;
  end loop;
end $$;

-- Part C ------------------------------------------------------------------------------------------------
do $$
declare
  r        record;
  sum_rows numeric;
  total    numeric;
begin
  select email, coalesce(auth_user_id, gen_random_uuid()) as uid into r
  from public.user_profiles where is_active and lower(role) = 'admin' order by created_at limit 1;
  if r.email is null then return; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', r.uid, 'email', r.email, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(sum(variance_amount), 0) into sum_rows from public.get_rate_variance_report('{}'::jsonb, 1, 10000);
  select net_variance into total from public.get_rate_variance_summary('{}'::jsonb);
  execute 'reset role';

  insert into _rv_check values ('C footer', 'summary net = sum of the rows returned', sum_rows::text, total::text,
                                case when sum_rows = total then 'PASS' else 'FAIL' end);
end $$;

select part, test, expected, actual, verdict from _rv_check order by part, test;
