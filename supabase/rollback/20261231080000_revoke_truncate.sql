-- Rollback of 20261231080000_revoke_truncate.sql. Puts the earlier permissions back exactly. No row is touched.
-- inventory_transactions and inventory_stocks stay closed: they belong to 20261231070000.
begin;
set local lock_timeout = '5s';
grant truncate on
  public.app_settings, public.audit_logs, public.bill_settlements, public.dispatch_records,
  public.godown_chits, public.inventory_transaction_rates, public.override_logs, public.parties,
  public.party_credit_terms, public.quality_grade_rates, public.quality_grades, public.transport_rates,
  public.transporters, public.transports, public.trips, public.user_profiles,
  public.vehicle_rates, public.vehicles, public.weighments
to authenticated;
alter default privileges for role postgres in schema public grant truncate on tables to authenticated;
commit;
