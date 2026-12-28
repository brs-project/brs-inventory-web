-- get_bill_settlements_billing(): the bill list for roles other than Admin. It refuses a signed-in user who has no role.
-- Applied by hand on the live project on 2026-12-28. Not applied automatically. Safe to run more than once. Changes no rows.
-- This is the first copy of this function in the repo. It was made on the live project, and this is its live text.
-- On a rebuild, run this file before drafts/20261223000000, which stops if the function is missing.
--
-- app_role() is NULL for a signed-in user with no active profile, and NULL not in (...) is not true, so the role check has
-- to test for NULL itself.
-- It must never return actual_rate, rate_diff, rtgs_amount or billing_type.

begin;

set local lock_timeout = '5s';

do $check$
begin
  if to_regclass('public.bill_settlements') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'STOP: bill_settlements or app_role() is missing. Wrong project, or earlier files have not been run.';
  end if;
end $check$;

CREATE OR REPLACE FUNCTION public.get_bill_settlements_billing(p_party_id uuid DEFAULT NULL::uuid, p_start_date date DEFAULT NULL::date, p_end_date date DEFAULT NULL::date)
 RETURNS TABLE(id uuid, dispatch_id uuid, party_id uuid, bill_date date, quantity_mt numeric, quantity_kg numeric, bill_rate numeric, payment_status character varying, bank_utr character varying, payment_mode character varying, notes text, settled_at timestamp with time zone, settled_by character varying, created_at timestamp with time zone, quality_grade_id uuid, lorry_no character varying, amount_paid numeric, payment_reference character varying, party_code text, party_name text, party_gstin text, party_city text, quality_name text, outward_bill_no text, dispatch_lorry_no character varying, dispatch_quality_grade_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.app_role() IS NULL OR public.app_role() NOT IN ('admin','manager','accountant','auditor') THEN
    RAISE EXCEPTION 'access denied';
  END IF;

  RETURN QUERY
  SELECT
    bs.id, bs.dispatch_id, bs.party_id, bs.bill_date,
    bs.quantity_mt, bs.quantity_kg, bs.bill_rate,
    bs.payment_status, bs.bank_utr, bs.payment_mode,
    bs.notes, bs.settled_at, bs.settled_by, bs.created_at,
    bs.quality_grade_id, bs.lorry_no, bs.amount_paid, bs.payment_reference,
    p.code::text, p.name::text, p.gstin::text, p.city::text,
    qg.name::text,
    dr.outward_bill_no::text, dr.lorry_no, dr.quality_grade_id
  FROM public.bill_settlements bs
  LEFT JOIN public.parties          p  ON p.id  = bs.party_id
  LEFT JOIN public.quality_grades   qg ON qg.id = bs.quality_grade_id
  LEFT JOIN public.dispatch_records dr ON dr.id = bs.dispatch_id
  WHERE (p_party_id   IS NULL OR bs.party_id  = p_party_id)
    AND (p_start_date IS NULL OR bs.bill_date >= p_start_date)
    AND (p_end_date   IS NULL OR bs.bill_date <= p_end_date)
  ORDER BY bs.created_at DESC;
END;
$function$;

revoke all on function public.get_bill_settlements_billing(uuid, date, date) from public, anon;
grant execute on function public.get_bill_settlements_billing(uuid, date, date) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
