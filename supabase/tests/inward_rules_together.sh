#!/bin/sh
# Two or more people saving Inward entries at the same moment. Needs several connections, so it cannot be a .sql test.
# Run on an OFFLINE COPY only:  sh supabase/tests/inward_rules_together.sh <docker container> <database>
# <database> must be a throwaway copy with 20261231070000: this leaves test rows in it.
C=$1; D=$2
db() { docker exec -i "$C" psql -X -q -At -U postgres -h 127.0.0.1 -d "$D" 2>&1; }
eq() { if [ "$2" = "$3" ]; then echo "PASS|$1"; else echo "FAIL|$1|wanted: $2|got: $3"; fi; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
MGR=$(echo "select auth_user_id from public.user_profiles where role='manager' and is_active and auth_user_id is not null limit 1;" | db)
OPR=$(echo "select auth_user_id from public.user_profiles where role='operator' and is_active and auth_user_id is not null limit 1;" | db)
P=$(echo "select id from public.parties limit 1;" | db)
# as <person> <query> [seconds to keep the transaction open]
as() { printf '%s\n' "begin; set local lock_timeout='20s'; select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',true); set local role authenticated;" "\\echo START" "$2;" "select pg_sleep(${3:-0});" "commit;" | db | sed -n '/^START/,$p' | grep -E '^ok|ERROR'; }
grade() { echo "insert into public.quality_grades (name) values ('ZZT ' || gen_random_uuid()) returning id;" | db; }
entry() { echo "insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, lorry_number, invoice_no) values ('$P', '$1', $2, 'ZZT', nullif('$3','')) returning id;" | db; }
add() { echo "insert into public.inventory_transactions (party_id, quality_grade_id, weight_mt, lorry_number, invoice_no) values ('$P', '$1', 1, 'ZZT', '$2') returning 'ok'"; }
send() { echo "insert into public.dispatch_records (dispatch_date, party_id, quality_grade_id, bill_wt_mt, lorry_no, outward_bill_no, purchase_bill_no, status) values (current_date, '$P', '$1', $2, 'ZZT', 'ZZT' || gen_random_uuid(), '', 'dispatched') returning 'ok'"; }
cancel() { echo "update public.inventory_transactions set status='Cancelled' where id='$1' returning 'ok'"; }
move() { echo "update public.inventory_transactions set quality_grade_id='$2' where id='$1' returning 'ok'"; }
stock() { echo "select round(l.closing_mt, 3) || ' ' || s.current_stock_mt from public.stock_ledger('$1') l join public.inventory_stocks s on s.quality_grade_id = l.grade_id;" | db; }
oks() { cat "$T"/$1.* | grep -c '^ok'; }
says() { cat "$T"/$1.* | grep -c "$2"; }

one() (
  g=$(grade); s="ZZT-$g"; for i in 1 2 3 4 5 6 7 8; do as "$OPR" "$(add "$g" "$s")" 0.2 > "$T/slip.$i" & done; wait
  eq "8 people save one slip number: 1 saved, 7 refused with the reason, stock counts it once" "1 7 1.000 1.000" "$(oks slip) $(says slip 'This slip number was already used') $(stock "$g")"
)
two() (
  g=$(grade); a=$(entry "$g" 5); as "$OPR" "$(send "$g" 4)" 1 > "$T/dc.1" & sleep 0.4; as "$OPR" "$(cancel "$a")" > "$T/dc.2"; wait
  eq "dispatch first, then the entry is cancelled: the cancel waits and is refused" "1 1 1.000 1.000" "$(oks dc) $(says dc 'takes 5.000 MT .* only 1.000 MT is in stock') $(stock "$g")"
  g=$(grade); a=$(entry "$g" 5); as "$OPR" "$(cancel "$a")" 1 > "$T/cd.1" & sleep 0.4; as "$OPR" "$(send "$g" 4)" > "$T/cd.2"; wait
  eq "cancel first, then a dispatch: the dispatch waits and is refused" "1 1 0.000 0.000" "$(oks cd) $(says cd 'OVER_DISPATCH: Only 0 MT') $(stock "$g")"
)
three() (
  g=$(grade); a=$(entry "$g" 5); b=$(entry "$g" 5); eq "the dispatch before it is saved" "ok" "$(as "$OPR" "$(send "$g" 5)")"
  as "$OPR" "$(cancel "$a")" 0.6 > "$T/cc.1" & as "$MGR" "delete from public.inventory_transactions where id='$b' returning 'ok'" 0.6 > "$T/cc.2"; wait
  eq "5 left, a cancel and a delete of 5 together: only one fits" "1 1 0.000 0.000" "$(oks cc) $(says cc 'below zero') $(stock "$g")"
)
four() (
  g=$(grade); h=$(grade); n=0; for i in 1 2 3 4 5 6; do a=$(entry "$g" 1); b=$(entry "$h" 1); as "$OPR" "$(move "$a" "$h")" 0.1 > "$T/mv.$i" & as "$OPR" "$(move "$b" "$g")" 0.1 > "$T/mw.$i"; wait; done
  eq "two people move entries between the same grades, opposite ways, 6 times: nobody is blocked" "6 6 6.000 6.000 6.000 6.000" "$(oks mv) $(oks mw) $(stock "$g") $(stock "$h")"
)
five() (
  g=$(grade); s="ZZD-$g"; a=$(entry "$g" 1 "$s"); as "$MGR" "delete from public.inventory_transactions where id='$a' returning 'ok'" 1 > "$T/ds.1" & sleep 0.4; as "$OPR" "$(add "$g" "$s")" > "$T/ds.2"; wait
  eq "an entry is deleted while someone saves its number: the number stays used" "1 1 0.000 0.000" "$(oks ds) $(says ds 'This slip number was already used') $(stock "$g")"
)
for f in one two three four five; do $f > "$T/out_$f" & done; wait
cat "$T"/out_*
