# Party Rates (rate contracts)

Per-firm rate slabs with a validity period. They fill the Agreed rate in **Inward** and the
Actual / Invoice rate in **Billing**, based on the transaction date. Dispatch has no rate fields, so it is unchanged.

## Files
- `supabase/migrations/20261213000000_party_rate_contracts.sql` table, overlap constraint, rules, audit, RLS, view, functions
- `src/types/partyRates.ts` types
- `src/lib/partyRates.ts` (+ `partyRates.test.ts`) status, overlap, variance, edit rules, error messages
- `src/lib/dateUtils.ts` `daysInclusive` (all IST date handling stays here)
- `src/services/partyRatesService.ts`, `src/hooks/usePartyRates.ts`
- `src/pages/master/PartyRates.tsx`, `src/components/master/partyRates/*`
- Route `/master/party-rates` (`App.tsx`), sidebar item (`Sidebar.tsx`), breadcrumb (`Topbar.tsx`)
- Auto-fill: `InwardWeighbridgeWorkflow.tsx`, `InwardQuickForm.tsx`, `BillEntryForm.tsx`
- `app_settings.rate_unit` (`appSettingsService.ts`), default `₹/kg`. A label only, no conversion.

## Run the migration
Needs `20261211010000` and `20261211030000` first. Paste the file into the Supabase SQL editor and run it. Safe to run twice.

## Who can do what
| | view | add / edit / expire |
|---|---|---|
| admin, manager, accountant | yes | yes |
| auditor | yes | no |
| operator, viewer | no (menu hidden, route 403, table and lookup refused by the database) | no |

Rate diff = Actual − Over billing (same sign as bill_settlements.rate_diff).
The database also refuses: overlapping active slabs, editing expired or switched-off slabs, changing the firm or start
date once bills use the slab, and an end date before today or the latest bill. Nothing is ever deleted.
Audit entries (CREATE, UPDATE, EXPIRE, DEACTIVATE) are written by a database trigger.

## Manual test checklist
1. As admin: Master Hub › Party Rates › Add Firm Rate, save. Row appears, highlighted, toast shown, audit_logs has CREATE.
2. Add an overlapping slab for the same firm: red banner, Save disabled. Touching end/start dates also clash.
3. Over billing below Actual: amber checkbox must be ticked before Save enables.
4. Edit an upcoming slab: everything editable. Edit a running slab with bills: firm and start locked.
5. Expire a running slab: ends today, audit EXPIRE. Deactivate an upcoming one: audit DEACTIVATE.
6. Expired row: only View and Clone / Renew. Renew opens a pre-filled form with start = today.
7. Add Inward as admin, pick that firm and a date in the slab: Agreed rate fills; change it by hand and switch date: your value stays. Date outside any slab: "No rate contract found for this date."
8. Add bill: picking the firm and date fills Actual and Invoice rate, still editable.
9. Sign in as operator: no Party Rates menu, `/master/party-rates` shows 403, Inward shows no rate fields.
10. Run `supabase/tests/bill_settlements_by_role.sql` style impersonation against `party_rate_contracts` (operator expects 0 rows).

## Rate Diff × Qty report

Reports › Rate Diff × Qty (`/reports/rate-diff-qty`). Admin, Manager, Accountant and Auditor only; Operator and Viewer are blocked in the sidebar, the route and (by row-level security) the data.

- `rate_diff = Actual − Bill` (for example 40 − 42 = −2). Negative means the bill is higher than the actual rate.
- Quantity is converted to the rate unit from `app_settings.rate_unit`: per kg uses kg, per MT uses MT. Amount = rate_diff × that quantity.
- Contract check: each bill is compared with the active slab for its firm on its bill date: "No slab", "Differs from slab" or "Matches slab".
- Bill type (NC / C) is saved on the inward weighment, not on the bill, so it is matched by firm + day + lorry. Bills with no matching weighment show "—" and drop out when NC or C is chosen.
- Settlement: "Settled" = paid; "Pending" includes part-paid.
- Files: `src/lib/rateDiffReport.ts` (maths, tests in `rateDiffReport.test.ts`), `src/services/rateDiffReportService.ts`, `src/hooks/useRateDiffReport.ts`, `src/pages/reports/RateDiffQtyReport.tsx`.
