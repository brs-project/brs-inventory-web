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

## Rate Variance report (Rate Diff × Qty)

Reports › Rate Variance (`/reports/rate-diff-qty`). Admin, Manager, Accountant and Auditor (read-only, export allowed). Operator and Viewer are blocked in the sidebar, the route, and the database.

**Rules (all in the database, `supabase/migrations/20261215000000_rate_variance_report.sql`; the page does no maths)**
- `rate_diff = Actual − Bill` (same as `bill_settlements.rate_diff`). 40 − 42 = −2.
- Negative = Over-billed, positive = Under-billed, zero = Matched. No Recovery / Payable wording yet.
- Quantity is converted to the rate's unit from `app_settings.rate_unit` (kg or MT), then multiplied. 4 MT at ₹/kg, diff −2 → 4,000 kg × −2 = −₹8,000.00.
- Row variance is rounded to 2 decimals; totals are sums of those rounded rows.
- Contract: MATCH / MISMATCH / NO_CONTRACT against the active slab for the firm on the bill date.
- NC / C is saved on the inward weighment, so it is matched to a bill by firm + day + lorry. Unmatched bills show "—" and drop out of the NC and C filters.
- Settled = paid. Pending includes part-paid.
- There is no separate bill-number column, so "Lorry / Bill No." shows the lorry number.

**Database objects:** view `v_rate_variance_rows`; functions `rate_variance_amount`, `rate_variance_filtered`, `get_rate_variance_report`, `get_rate_variance_summary`, `get_rate_variance_by_party`. All run as the caller and refuse non-money roles.

**How to run it:** run the migration in the Supabase SQL editor, then run `supabase/tests/rate_variance_report.sql` (every row should say PASS).

**Files:** `src/lib/rateVariance.ts` (+ test), `src/types/rateVariance.ts`, `src/services/rateVarianceService.ts`, `src/hooks/useRateVariance.ts`, `src/pages/reports/RateVarianceReport.tsx`.

**Manual checklist**
1. As Admin: totals in the KPI strip match the sum of the rows with a wide date range.
2. Change a filter, copy the address, open it in a new tab: same view.
3. "Show only flagged" and the Flagged card agree.
4. Party-wise Summary: click a firm, you land on its bills.
5. Export CSV: opens in Excel with plain numbers, a filter header block and a Total line.
6. Print on each tab.
7. As Operator: no sidebar item; typing the address redirects; run the SQL test for refusals.
