# Smart Auto-Fill, Private Contract Linking and Stock Adjustments: final report

Branch `feat/smart-autofill-contract-link` (cut from `main` at `ccd2124`). **Not pushed.** Total diff against `main`: 31 files, +1,837 / −86 (`src`: 26 files, +932 / −86; `supabase/drafts`: 5 files, +905).

Checks at the last commit (`d273668`): `npm test` 114 passed (7 files), `npx tsc -b` clean, `npm run build` clean. Nothing was already failing.

## What is applied, and what is only reported

| Item | Status | Source |
| --- | --- | --- |
| `20261218…` contract auto-link, `stock_adjustments`, audit constraint | Applied on production | your SQL Editor outputs |
| `20261219…` variance view, Admin-only report functions, `settle_bill`, lock-down | Applied, no errors | your message |
| `20261220…` stock position, opening balances, adjustment trigger | Applied, no errors | your message |
| `20261221…` over-dispatch guard, corrected stock formula | Applied, no errors | your message |
| `20261222…` column lock on `bill_settlements` rate columns, Admin read function, Admin-only report functions, report views closed | Applied, "Success. No rows returned" | your message |
| `20261223…` revoke default PUBLIC/anon execute on `get_bill_settlements_billing` and five trigger functions | Applied, "Success. No rows returned" (reported); CHECK query output **not yet seen** | your message |
| Stock after the SQL | Matches the baseline on all 10 grades | your output |
| Post-run role checks (Admin vs manager) | **Not yet seen by me** | pending |
| Code on this branch | Committed, **not deployed, not pushed** | git |

I ran no database query at any point. Every database fact below comes from output you pasted.

## Phase → commit → test → evidence

| Phase | Commit | What changed | Tests | Evidence |
| --- | --- | --- | --- | --- |
| 0 Discovery | none (read-only) | Schema, roles, triggers, existing objects found | n/a | Findings reported in the session |
| 1 Auto-fill | `56a46db`, later fixed in `d273668` | Last-entry suggestion for Inward and Dispatch; physical fields only; never overwrites typing; skips Draft and cancelled rows | `rateIsolation.test.ts` section 6 (column lists carry no rate fields, no `*`, skipped statuses, NULL `bill_type` stays unset, patch rules) | Unit tests. **Not tried in a browser on live data** |
| 2 Contract link and variance | `616c7f4`, `f2364e9`, `571a89b`, `001459b` | DB links the contract rate on bill save; stored `contract_id`; Valued-not-billed bucket; Admin-only report functions and lookups; non-admin billing writes never send or read `actual_rate`; `settle_bill` | Rewritten isolation tests (no `actual_rate` from non-admin, rate-free column list, no `select('*')`, settle via RPC); golden cases still pass | Unit tests plus your SQL runs. **Totals before/after not yet compared (your check)** |
| 3 Stock | `55d1f94`, `a3eaa45` | Opening balances, `get_stock_position()`, Admin adjustments (reason codes, negative allowed, reversal-only corrections), Adjust dialog | `stockAdjustment.test.ts` (formula, sign rules, below-zero, reversal) | Before figures from your query C. **After figures not yet captured** |
| 4 Dispatch next and guard | `d273668` | Admin "Dispatch next"; stock shown on Add dispatch; BEFORE trigger with per-grade row lock | `dispatchGuard.test.ts` | Concurrency check is written but **not run** |

Golden cases untouched and passing: −₹8,000 Over-billed; +₹2,000 Under-billed (₹/MT); +₹5,000 Under-billed; Matched ₹0.

## Decisions

- **D1** NC bills with no `bill_rate` leave the Over/Under totals; Admin sees them as "Valued, not billed" (view, `get_rate_variance_unbilled`, banner).
- **D2** Manager and accountant enter `bill_rate` through rate-free paths (`save_bill_rate`, `settle_bill`); auditor read-only.
- **D3** Negative adjustments need a reason code; corrections are reversing entries only (no screen button for Reverse yet).
- **D4** Stock per grade, matching `inventory_stocks`. Godown is not part of any check or of "Dispatch next".
- **D5** Contract read through stored `contract_id`; legacy rows fall back to a grade-aware date match; MATCH/MISMATCH/NO_CONTRACT unchanged.

## Defects found and fixed along the way

1. Phase 1 dispatch auto-fill was wired into the edit form only; `/dispatch/add` never got it. Fixed in `d273668`.
2. Non-admin billing forms sent `actual_rate = bill_rate`, which would overwrite a linked contract rate. Removed.
3. `party_rate_contracts` had an extra open read policy and manager/accountant write policies. Replaced by Admin-only.
4. `get_party_rate` (money roles) and `expire_party_rate_contract` (manager, accountant) are now Admin-only; broken legacy overloads dropped.
5. First stock formula ignored `weight_kg`, OUTWARD and GODOWN_TRANSFER. Corrected to match the live triggers.
6. My `audit_logs` constraint parsing broke on the live array literal. Replaced by an explicit list.

## Known gaps and untested

- **Direct `bill_settlements` reads:** closed by `20261222…` (reported applied). The three report views (`view_rate_difference_details`, `view_party_payable_summary`, `view_item_wise_sauda_summary`) were readable by every signed-in user and are now Admin-only functions. Not yet verified with a manager login.
- **Writes to `actual_rate`:** a manager can still write the column through the API (it does not disclose it, but can overwrite a linked rate). Needs the policy text for `bill_settlements`.
- **Melting Scrap:** 70 MT dispatched, none received. Stored 0 (live triggers floor at 0), formula −70 MT. Left visible as a gap. Needs your data decision.
- **8,500 kg godown chit:** a chit writer I have not seen added stock once. Not in the formula.
- **Unfinished UI:** Reverse button for adjustments; separate "Entries needing a check" list (the existing Flagged filter covers it); the contract-link toast appears on the billing form only, not on the Inward flow.
- **Not written or run:** SQL integration tests (midnight IST boundaries, grade-specific vs NULL-grade contracts, MANUAL override precedence, operator-triggered link, audit rows free of rates, concurrent over-dispatch). No dev project exists, so these need a safe place or ZZSEED data.
- **Not verified in a browser:** auto-fill, Adjust dialog, Dispatch next, variance banner.
- **Existing risk:** the `bill_settlements_rate_guard` function exists with no trigger; do not attach it (operator inserts would fail).
- Seed scripts that dispatch more than stock will now fail by design.

## Manual regression checklist per role

Use ZZSEED- data. Never test writes on live grades.

**Operator**
- [ ] Inward: pick a supplier, grade, bill type, bill-to and transporter fill from the last entry; type over any of them and re-pick the supplier: your typing stays.
- [ ] No rate, amount, contract or "Pay / Recover" text anywhere (Inward, Dispatch, error messages, exports, network responses).
- [ ] Add dispatch: grade and transporter fill from the buyer's last dispatch; stock in hand shows; a weight above stock is refused with "Only X MT of this grade is in stock."
- [ ] No Adjust and no Dispatch next buttons.

**Viewer**
- [ ] Read-only; same no-rate rule; cannot reach Add dispatch or Adjust.

**Manager and accountant**
- [ ] Create, edit and settle a bill: bill rate and bill-derived amounts only. In the browser network tab, no `actual_rate`, `rate_diff`, `rtgs_amount`, `contract_id` or `rate_source` in any request or response.
- [ ] Mark a bill paid: paid amount is recorded; nothing about the agreed rate comes back.
- [ ] Party Rates, Rate Variance, Rate difference reports: blocked or empty. Cannot expire a rate slab.
- [ ] No Adjust and no Dispatch next buttons. Stock position readable (manager).

**Auditor**
- [ ] Read-only everywhere; cannot save or settle a bill; no rate fields; `audit_logs` rows for contracts, links, adjustments and bills not visible.

**Admin**
- [ ] Save a bill for a supplier with a contract: the agreed rate is linked; toast "Linked to contract #…" appears.
- [ ] Enter a manual agreed rate: it stays after editing quantity or notes (not re-linked); rate source is MANUAL.
- [ ] Rate Variance: golden cases correct; Over/Under totals equal the figures before the SQL for bills that have a bill rate; an NC bill with no bill rate shows "Valued, not billed" and is outside the totals.
- [ ] Adjust: positive top-up, negative loss, below-zero attempt refused, stock figure moves by exactly the quantity; the entry cannot be edited or deleted.
- [ ] Dispatch next: opens Add dispatch with the grade and the grade's stock quantity; the form never says it is lot-specific.
- [ ] `select * from get_stock_position()` as Admin: every grade shows opening, inward, dispatch, adjustments, closing, stored and gap; gaps only where explained above.
- [ ] Two dispatches of the same grade at the same moment (test grade): one succeeds, the other is refused.

## Update after merge (2026-12-18)

- Branch merged to `main` as PR #2 (`aa894ce`) and deployed (GitHub Pages run #33). Reported by the owner.
- `20261224000000_lock_actual_rate_writes.sql` (BEFORE trigger: only Admin can set or change `actual_rate`) applied on production. Reported; **no backup was taken first**. Rollback: `drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;`
- Also fixed in `904747d`: managers and accountants could not save a bill from `/billing/add` because the hidden agreed-rate field was required (bug since `cf205a4`).
- The 404 on `/billing/add` is a GitHub Pages direct-load fallback, not a database call.

### Live verification status (owner runs these; none had results when this was written)

| Check | Result |
| --- | --- |
| Admin screens on the deployed build (Billing, Rate Variance, Settings, CSV) | Reported passing |
| `authenticated` role cannot select `actual_rate`; can select `bill_rate` | Reported passing |
| 3 Operator inward save still creates the bill row | **Not run** |
| 1 Manager Save bill fires POST 201; saved `actual_rate` is the contract rate | **Not run** |
| 2 Manager edit leaves `actual_rate` unchanged | **Not run** |
| 5 Manager PATCH `{"actual_rate": 1}` is ignored | **Not run** |
| 4 Admin manual rate kept after editing quantity | **Not run** |
| Manager read check (Billing list loads, rate screens blocked) | **Not run** |
| `20261223` grant check query output | **Not seen** |

Cleanup needed after the checks: the ZZSEED rows created by the checks, the two temporary test accounts (Auth and `user_profiles`), and the ZZSEED grades and rows already in production.

### Database-level results for `20261224` (owner ran `supabase/drafts/zzseed_write_lock_test_rollback.sql`)

Run in the SQL Editor, one transaction, rolled back, impersonating the three real test users with `SET LOCAL ROLE authenticated`. Result reported by the owner: 36 checks, 0 failed. A first run had 8 failures, all because the operator test account had no linked `user_profiles` row (`app_role()` returned NULL). Once linked, the same script passed unchanged.

| Check | Level | Result |
| --- | --- | --- |
| 3 Operator inward-style insert creates the bill row (contract date, no contract, and an attempted rate of 9 never stored) | Database | Pass (reported) |
| 1 Manager insert sends `actual_rate = bill_rate`; stored value is the contract rate; NULL when no contract | Database | Pass (reported) |
| 2 Manager edit of quantity and bill rate leaves `actual_rate` unchanged | Database | Pass (reported) |
| 5 Manager direct write of `actual_rate` (1, NULL, 99) is ignored | Database | Pass (reported) |
| 4 Admin manual rate kept and recorded MANUAL, through later admin and manager edits; admin insert with typed rate wins | Database | Pass (reported) |
| Audit rows for link and override contain no `actual_rate` value | Database | Pass (reported) |

Still **not run**, because they need the live screens:
- Manager Save bill on `/billing/add` fires POST 201 (the `904747d` fix) and the autofill and contract-link UI.
- Operator inward save in the app, including the stock change. The inward screen swallows a failed bill insert with a console warning, so watch the console.
- Manager read check (Billing list loads, rate screens blocked) and the `20261223` grant check output.
- The compact sidebar (`5cabc6e`) on the deployed build.

Rollback of the write lock stays: `drop trigger if exists bill_settlements_rate_guard on public.bill_settlements;`
