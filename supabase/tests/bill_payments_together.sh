#!/bin/sh
# Two or more people saving at the same moment. Needs several connections, so it cannot be a .sql test.
# Run on an OFFLINE COPY only:  sh supabase/tests/bill_payments_together.sh <docker container> <database>
# <database> must be a throwaway copy with 20261231000000 (and 20261231010000 if wanted): this leaves test rows in it.
C=$1; D=$2
db() { docker exec -i "$C" psql -X -q -At -U postgres -h 127.0.0.1 -d "$D" 2>&1; }
eq() { if [ "$2" = "$3" ]; then echo "PASS|$1"; else echo "FAIL|$1|wanted: $2|got: $3"; fi; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

ADM=$(echo "select auth_user_id from public.user_profiles where role='admin' and is_active and auth_user_id is not null limit 1;" | db)
MGR=$(echo "select auth_user_id from public.user_profiles where role='manager' and is_active and auth_user_id is not null limit 1;" | db)
# as <person> <query> [seconds to keep the transaction open]
as() { printf '%s\n' "begin; set local lock_timeout='${LT:-20s}'; select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',true); set local role authenticated;" "\\echo START" "$2;" "select pg_sleep(${3:-0});" "commit;" | db | sed -n '/^START/,$p' | grep -v '^START' | grep -v '^$' | grep -v 'current transaction' | grep -v '^CONTEXT'; }
bill() { echo "insert into public.bill_settlements (party_id, quality_grade_id, lorry_no, quantity_mt, bill_date, actual_rate, bill_rate) select p.id, null, 'ZZTOGETHER', 4, current_date - 400, 45, 42 from public.parties p limit 1 returning id;" | db; }
pay() { echo "select 'ok' from (select public.record_bill_payment('$1', $2, null, 'Cash', '', ${3:-gen_random_uuid()})) q"; }
rev() { echo "select 'ok' from (select public.reverse_bill_payment('$1', 'test', ${2:-gen_random_uuid()})) q"; }
del() { echo "select 'ok' from (select public.delete_reversed_bill('$1')) q"; }
state() { echo "select concat_ws(' ', coalesce((select payment_status||' '||amount_paid from public.bill_settlements where id='$1'), 'gone'), (select count(*) from public.bill_payments where bill_id='$1' and kind='PAYMENT'), (select count(*) from public.bill_payments where bill_id='$1' and kind='REVERSAL'));" | db; }
first() { echo "select id from public.bill_payments where bill_id='$1' and kind='PAYMENT' limit 1;" | db; }
oks() { cat "$T"/$1.* | grep -c '^ok'; }
msgs() { cat "$T"/$1.* | grep ERROR | sed 's/ERROR:  //' | sort -u; }

# Each function waits for the bill row and does nothing until it has it
one() (
  b=$(bill); as "$MGR" "$(pay "$b" 100)" >/dev/null; p=$(first "$b"); before=$(state "$b")
  z=$(bill); as "$MGR" "$(pay "$z" 100)" >/dev/null; as "$ADM" "$(rev "$(first "$z")")" >/dev/null
  printf '%s\n' "begin; select 1 from public.bill_settlements where id in ('$b','$z') for update; select pg_sleep(5); commit;" | db >/dev/null & sleep 1.5
  LT=300ms; W='ERROR:  canceling statement due to lock timeout'
  w() { eq "$1 waits for the bill" "$W" "$(as "$2" "$3" | head -1)"; }
  w record "$MGR" "$(pay "$b" 100)" & w settle "$MGR" "select public.settle_bill('$b')" & w reverse "$ADM" "$(rev "$p")" &
  w delete "$ADM" "$(del "$z")" & w "a direct delete" "$ADM" "delete from public.bill_settlements where id='$z'" &
  wait; eq "and nothing was stored while waiting" "$before" "$(state "$b")"
)
two() (
  b=$(bill); for i in 1 2 3 4 5 6 7 8; do as "$MGR" "$(pay "$b" 12000)" 0.1 > "$T/full.$i" & done; wait
  eq "8 people pay the whole bill: one payment" "1 paid 12000.00 1 0" "$(oks full) $(state "$b")"; eq "the others are told why" "This bill is already paid in full." "$(msgs full)"
  b=$(bill); for i in 1 2 3 4 5 6 7 8; do as "$MGR" "$(pay "$b" 5000)" 0.1 > "$T/part.$i" & done; wait
  eq "8 people pay 5,000 of 12,000: two fit" "2 partial 10000.00 2 0" "$(oks part) $(state "$b")"; eq "the others see what is left" "Only 2000.00 is left to pay on this bill." "$(msgs part)"
)
three() (
  b=$(bill); for i in 1 2 3 4 5 6 7 8; do as "$MGR" "$(pay "$b" 10 "'aaaaaaaa-0000-4000-8000-000000000001'")" 0.1 > "$T/form.$i" & done; wait
  eq "one form sent 8 times: one payment, 8 same answers" "8 partial 10.00 1 0" "$(oks form) $(state "$b")"
  b=$(bill); c=$(bill); as "$MGR" "$(pay "$b" 10 "'aaaaaaaa-0000-4000-8000-000000000002'")" 0.5 > "$T/ids.1" & sleep 0.1; as "$MGR" "$(pay "$c" 10 "'aaaaaaaa-0000-4000-8000-000000000002'")" 0.5 > "$T/ids.2"; wait
  eq "one form ID on two bills: one payment" "1 1" "$(oks ids) $(echo "select count(*) from public.bill_payments where request_id='aaaaaaaa-0000-4000-8000-000000000002';" | db)"
  eq "the other is told why" "This form was already used for another payment. Close it and open it again." "$(msgs ids)"
)
four() (
  b=$(bill); as "$MGR" "$(pay "$b" 100)" >/dev/null; p=$(first "$b")
  for i in 1 2 3 4 5 6 7 8; do as "$ADM" "$(rev "$p")" 0.1 > "$T/rev.$i" & done; wait
  eq "8 reversals of one payment: one reversal" "1 pending 0.00 1 1" "$(oks rev) $(state "$b")"; eq "the others are told why" "This payment is already reversed." "$(msgs rev)"
  for i in 1 2 3 4; do as "$ADM" "$(del "$b")" 0.1 > "$T/del.$i" & done; wait
  eq "4 deletes of the reversed bill: one, and its history stays" "1 gone 1 1" "$(oks del) $(state "$b")"
  eq "one audit copy" "1" "$(echo "select count(*) from public.audit_logs where entity_id='$b' and action='DELETE';" | db)"
)
five() (
  b=$(bill); as "$MGR" "$(pay "$b" 100)" >/dev/null; as "$ADM" "$(rev "$(first "$b")")" >/dev/null
  as "$MGR" "$(pay "$b" 200)" 1 > "$T/pd.1" & sleep 0.4; as "$ADM" "$(del "$b")" > "$T/pd.2"; wait
  eq "a payment first, then a delete: the bill stays" "partial 200.00 2 1" "$(state "$b")"; eq "the delete is told why" "This bill has a payment. Reverse it first, then delete the bill." "$(msgs pd)"
  b=$(bill); as "$MGR" "$(pay "$b" 100)" >/dev/null; as "$ADM" "$(rev "$(first "$b")")" >/dev/null
  as "$ADM" "$(del "$b")" 1 > "$T/dp.1" & sleep 0.4; as "$MGR" "$(pay "$b" 200)" > "$T/dp.2"; wait
  eq "a delete first, then a payment: no payment on a missing bill" "gone 1 1" "$(state "$b")"; eq "the payment is told why" "NOT_FOUND: Bill not found." "$(msgs dp)"
)
six() (
  b=$(bill); as "$MGR" "$(pay "$b" 7000)" >/dev/null; p=$(first "$b")
  as "$ADM" "$(rev "$p")" 0.8 > "$T/rp.1" & sleep 0.3; as "$MGR" "$(pay "$b" 12000)" > "$T/rp.2"; wait
  eq "a reversal and a full payment together: both count" "2 paid 12000.00 2 1" "$(oks rp) $(state "$b")"
  b=$(bill); as "$MGR" "$(pay "$b" 100)" >/dev/null; p=$(first "$b")
  as "$ADM" "$(rev "$p")" 0.8 > "$T/rd.1" & sleep 0.3; as "$ADM" "$(del "$b")" > "$T/rd.2"; wait
  eq "a reversal, then a delete that waited for it: both work" "2 gone 1 1" "$(oks rd) $(state "$b")"
)
for f in one two three four five six; do $f > "$T/out_$f" & done; wait
cat "$T"/out_*
