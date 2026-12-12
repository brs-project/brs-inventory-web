-- Lets audit_logs.action hold the Party Rates actions: CREATE, UPDATE, EXPIRE, DEACTIVATE.
-- DRAFT: review before running. Not applied automatically. Safe to run more than once.
--
-- Why: audit_logs has a check constraint (audit_logs_action_check) on the allowed action names, and
-- it rejected CREATE, so no rate slab could be saved. This keeps every value the constraint allows
-- today and adds the four above. Nothing else about the table changes.
--
-- Rollback: it only widens the list, so there is nothing to undo for existing data.

begin;

do $$
declare
  def  text;
  vals text[];
begin
  select pg_get_constraintdef(oid) into def
    from pg_constraint
   where conname = 'audit_logs_action_check' and conrelid = 'public.audit_logs'::regclass;

  if def is null then
    raise notice 'audit_logs has no action check; nothing to change.';
    return;
  end if;

  -- Every quoted word in the current definition, plus ours.
  select array_agg(distinct v) into vals
    from (
      select m[1] as v from regexp_matches(def, '''([^'']+)''', 'g') as m
      union
      select unnest(array['CREATE', 'UPDATE', 'EXPIRE', 'DEACTIVATE'])
    ) s;

  execute 'alter table public.audit_logs drop constraint audit_logs_action_check';
  execute format('alter table public.audit_logs add constraint audit_logs_action_check check (action = any (%L::text[]))', vals);
end $$;

commit;

-- Check after running:
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'audit_logs_action_check';
