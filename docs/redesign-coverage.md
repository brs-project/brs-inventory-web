# Redesign coverage

Checked at 1366x768 and 1920x1080: no page scrolls sideways, one H1 per screen, no console errors on a fresh load.
Role used for the final sweep: operator (403 screens confirmed for Billing, Reports, Settings, Users). Earlier passes covered admin and accountant for Masters, Billing and Users.

| Screen | Route | Roles | Status |
|---|---|---|---|
| Login | /login | all | done |
| Forgot password | /forgot-password | all | not restyled |
| Dashboard | /dashboard | all (money KPIs hidden for operator) | done |
| Masters: Parties, Transporters, Grades | /master | read: all; edit: admin, manager | done |
| Operations hub (Inward, Dispatch, Billing tabs) | /inventory | all (Billing: accountant, admin) | done |
| Add inward | /inventory/add | operator, manager, admin | done |
| Inward entries (View Transactions) | /inventory/list | all | done (kept route, not merged) |
| Add dispatch | /dispatch/add | operator, manager, admin | done |
| Dispatch entries | /dispatch/list | all | done |
| Bills list + drawer | /billing/list | accountant, admin | done |
| Add / edit bill entry | /billing/add, /billing/edit/:id | accountant, admin | done (add checked; edit page not opened) |
| Mark settled dialog | in Bills | accountant, admin | done |
| Users | /settings/users | admin | done |
| Profile | /profile | all | H1 visible; body not restyled |
| Reports (2) | /reports/* | money roles | H1 visible; body not restyled |
| App settings | /settings/app | admin, manager | H1 visible; body not restyled |
| Inward and dispatch print slips | print | all | done (A5, black and white) |
| 403, 404, offline, session ended, crash, disabled account | n/a | all | done |
| Help ("How it works") | top bar | all | kept as is |
| Custom IST range picker | filters | all | NOT done; native date inputs remain |
| Legacy master pages (Parties, Qualities, Godowns, Vehicles, Transports) | /master/* | admin | NOT restyled |

## Questions to confirm (not decided by me)

1. Stock mismatch (280 vs 350 MT): four identical inward rows (15 Oct, Shree Om Scrap Traders, Turning Scrap, MH 12 EW 4171, 80 MT, INV-2026-1001) are flagged as possible duplicates. Delete the extras, or are they real?
2. Dispatches booked to grades with no inward ("Melting Scrap", "melting grade"): should those be moved to the right grade?
3. Duplicate bill numbers: INV-2026-1001 appears on several rows. Is that allowed?
4. Party code format: P006 or C-248?
5. Inward form rate unit: the field says ₹/MT while bills use ₹/kg. Which is right?
6. Mixed MT and kg entry: weights are entered in MT on inward and kg-based in billing. Add a unit switch?
7. Is "Outward lorry no." the same thing as "Vehicle no."?
8. Should operators see "Pending bills"? Today they see "Trucks today" instead.
9. What should the notification bell show? It used hard-coded sample data, so I removed it.
10. Sample bill with agreed rate 646.20 vs invoice 40.00 (adjustment 12,12,400): is that a typing mistake?
11. Payment mode and Paid on are not in the database, so the settlement block shows status and UTR only. Add them?
12. The old slip printed a company address, GSTIN and scale ID that looked like placeholders. I removed them. What should the letterhead say?
13. Reports and Settings are kept as small Setup links, though the spec lists four sidebar items. Keep?
14. Merge View Transactions into the Operations hub? Both exist today.

## Update: remaining screens and your answers

Done: Forgot password, My profile, Settings, Agreed rate report, Rate difference report, and a shared date-range picker (`src/components/ui/DateRangePicker.tsx`, India time, no future dates) used by both reports.

Decisions applied: slip header "BRS Metals Enterprise, Jalna, Maharashtra"; new party codes read `C-n` (existing codes unchanged; the next number is the highest existing number plus 1); the inward Agreed rate field is typed in ₹/kg and stored as before (₹/MT).

Not checked in the browser yet: Settings, both reports, and the date-range picker (all need an admin or accountant sign-in).

Open: the Agreed rate report still shows ₹/MT because the data view is not confirmed to be per kg. The "High rate difference" setting is saved but nothing in the app reads it yet.

## Update: Paid status and report totals

Cause: saving a bill as Paid (form, edit, or Mark settled) never wrote `amount_paid`, so reports showed Paid with 0 paid. Fixed in `billingService.ts`: Paid now records the full amount (MT x 1,000 x rate difference) and the settle time.

The database view `view_rate_difference_details` computes total as MT x rate difference, 1,000 times too low next to `bill_settlements.rtgs_amount`. Both reports now work the amount out in the app as MT x 1,000 x difference, and rates read in rupees per kg. The view itself is unchanged.

Existing rows that are Paid with nothing recorded need a one-off update, run by the owner (see the chat).

## Deep Forest Emerald theme
- Tokens centralised in `tailwind.config.ts` and `src/index.css`: canvas #F7FAF9, border #DCE6E2, primary #0F5132, lime #84CC16, cool slate neutrals, radius 8px (controls) / 12px (cards).
- Sidebar (232px, emerald gradient, wave, user card), top bar (52px, Home breadcrumb, IST date), dashboard KPI cards/charts, status chips, PageHeader wash.
- Remaining: per-screen visual pass at 1920 and as accountant/admin not yet done.
