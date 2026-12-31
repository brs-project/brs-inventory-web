-- Offline copies only. Tries to empty every table as a signed-in admin and as a visitor, and a table made just now. Everything is undone at the end.
begin;
do $$
declare t text; who text; tried int := 0; emptied text := '';
begin
  if current_setting('brs.offline_copy', true) is distinct from 'yes' then raise exception 'STOP: offline copies only.'; end if;
  create table public.zz_new_table (id int);
  foreach who in array array['authenticated', 'anon'] loop
    for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
      tried := tried + 1;
      execute format('set local role %I', who);
      begin
        execute format('truncate public.%I cascade', t);
        emptied := emptied || ' ' || who || ':' || t;
      exception when insufficient_privilege then null;
      end;
      reset role;
    end loop;
  end loop;
  raise notice '% | tried % | emptied:%', case when emptied = '' then 'PASS' else 'FAIL' end, tried, coalesce(nullif(emptied, ''), ' none');
end $$;
rollback;
