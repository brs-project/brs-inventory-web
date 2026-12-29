#!/bin/sh
# Runs in a postgres:17-alpine container that shares the network of the local scratch database (see restore.ps1).
# 127.0.0.1 is therefore that database, and the address is fixed here on purpose.
set -eu
unset PGHOSTADDR PGSERVICE PGOPTIONS 2>/dev/null || true
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGDATABASE=postgres PGPASSWORD=postgres PGCONNECT_TIMEOUT=15
sql() { psql -X -A -t -q -v ON_ERROR_STOP=1 "$@"; }
T=/tmp/restore; mkdir -p "$T"
cd /backup

echo '1/5 Checking the backup files are intact'
sha256sum -c SHA256SUMS > /dev/null

echo '2/5 Checking the scratch database is empty'
v=$(sql -c 'show server_version_num')
[ "$((v / 10000))" = "$(($(cat server_version.txt) / 10000))" ] || { echo "STOP: the scratch database runs Postgres $((v / 10000)), the backup needs $(($(cat server_version.txt) / 10000)). Nothing was changed."; exit 1; }
n=$(sql -c "select (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'))
  + (select count(*) from auth.users)")
[ "$n" = 0 ] || { echo "STOP: the scratch database already has $n tables or logins. Clear it first (docs/scratch-testing.md). Nothing was changed."; exit 1; }

echo '3/5 Preparing the restore'
# Left out: the public schema itself, and default permissions that only Supabase may set.
pg_restore --list public.dump | grep -vE '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public |COMMENT - SCHEMA public |DEFAULT ACL .* supabase_admin$)' > "$T/public.list"
pg_restore --use-list="$T/public.list" --section=pre-data -f "$T/1-pre.sql" public.dump
pg_restore --data-only --table=users -f "$T/2-users.sql" auth.dump
pg_restore --data-only --table=identities -f "$T/3-identities.sql" auth.dump
pg_restore --use-list="$T/public.list" --section=data -f "$T/4-data.sql" public.dump
pg_restore --use-list="$T/public.list" --section=post-data -f "$T/5-post.sql" public.dump
: > "$T/0-ext.sql"
while IFS='|' read -r ext schema; do
  case "$ext" in plpgsql|supabase_vault|pg_stat_statements) continue ;; esac
  echo "create extension if not exists \"$ext\" with schema \"$schema\";" >> "$T/0-ext.sql"
done < extensions.txt
# Supabase gives the app's roles full access to every new table. The backup sets the real permissions, so switch that off first.
for k in tables sequences functions; do
  echo "alter default privileges for role postgres in schema public revoke all on $k from anon, authenticated, service_role;" >> "$T/0-ext.sql"
done
# Live passwords and sign-in codes must not work here, or be kept here.
cat > "$T/6-no-live-passwords.sql" <<'SQL'
update auth.users set encrypted_password = '', confirmation_token = '', recovery_token = '',
  email_change_token_new = '', email_change_token_current = '', reauthentication_token = '';
SQL

echo '4/5 Restoring. If anything fails, everything is undone'
sql --single-transaction -c 'set client_min_messages = warning' -f "$T/0-ext.sql" -f "$T/1-pre.sql" -f "$T/2-users.sql" -f "$T/3-identities.sql" \
  -f "$T/4-data.sql" -f "$T/5-post.sql" -f "$T/6-no-live-passwords.sql" > "$T/out.txt" || { echo 'RESTORE FAILED. It was undone, so the scratch database is still empty.'; exit 1; }
sql -c "notify pgrst, 'reload schema'"

echo '5/5 Comparing with the backup'
bad=0
same() { if diff "$1" "$2" > "$T/diff"; then echo "    OK    $3"; else echo "    FAIL  $3 (< backup, > restored)"; cat "$T/diff"; bad=1; fi; }
while IFS='|' read -r table _; do
  echo "$table|$(sql -c 'set row_security = off' -c "select count(*) from $table" < /dev/null)"
done < counts.txt > "$T/counts.txt"
same counts.txt "$T/counts.txt" "row counts of all $(wc -l < counts.txt) tables"
perms() { grep -E '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)' | grep -vE 'ON SCHEMA public|FOR ROLE supabase_admin' | sort; }
pg_restore --schema-only -f - public.dump | perms > "$T/perms.backup"
pg_dump --schema-only --schema=public | perms > "$T/perms.scratch"
same "$T/perms.backup" "$T/perms.scratch" "all $(wc -l < "$T/perms.backup") permission lines"
[ "$(sql -c "select count(*) from auth.users where encrypted_password <> ''")" = 0 ] && echo '    OK    no live password was kept' || { echo '    FAIL  a live password was kept'; bad=1; }
[ "$bad" = 0 ] && echo 'SCRATCH RESTORE PASSED' || { echo 'SCRATCH RESTORE FAILED'; exit 1; }
