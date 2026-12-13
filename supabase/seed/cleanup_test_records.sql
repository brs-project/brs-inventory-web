-- =============================================================================
-- BRS Inventory — Cleanup ZZSEED Test Records
-- Removes all rows inserted by seed_120_test_records.sql
-- Safe to run multiple times (idempotent DELETE … WHERE)
--
-- Deletion order respects FK constraints (children before parents):
--   1. bill_settlements          (FK → parties, quality_grades)
--   2. inventory_transaction_rates (FK ON DELETE CASCADE from inventory_transactions)
--   3. inventory_transactions    (FK → parties, quality_grades)
--   4. dispatch_records          (FK → parties, quality_grades)
--   5. party_rate_contracts      (FK → parties)
--   6. party_credit_terms        (FK → parties — also ON DELETE CASCADE, explicit here)
--   7. inventory_stocks          (seed rows only — DB triggers may have updated these;
--                                  deleting them keeps grades clean; triggers that
--                                  maintain stock will fire again on future transactions)
--   8. quality_grade_rates       (FK ON DELETE CASCADE from quality_grades, explicit)
--   9. parties                   (cascades to party_credit_terms as well)
--  10. quality_grades             (cascades to quality_grade_rates, inventory_stocks)
-- =============================================================================

BEGIN;

-- 1. Bill settlements
DELETE FROM public.bill_settlements
WHERE notes LIKE 'ZZSEED:%';

-- 2+3. Inventory transaction rates cascade automatically; delete transactions
DELETE FROM public.inventory_transactions
WHERE invoice_no LIKE 'INV-ZZSEED-%';

-- 4. Dispatch records
DELETE FROM public.dispatch_records
WHERE outward_bill_no LIKE 'ZZSEED-OB-%';

-- 5. Party rate contracts
DELETE FROM public.party_rate_contracts
WHERE id IN (
  'cc000001-0000-4000-8000-000000000001',
  'cc000001-0000-4000-8000-000000000002',
  'cc000001-0000-4000-8000-000000000003',
  'cc000001-0000-4000-8000-000000000004',
  'cc000001-0000-4000-8000-000000000005'
);

-- 6. Party credit terms
DELETE FROM public.party_credit_terms
WHERE party_id IN (
  'aa000001-0000-4000-8000-000000000001',
  'aa000001-0000-4000-8000-000000000002',
  'aa000001-0000-4000-8000-000000000003',
  'aa000001-0000-4000-8000-000000000004',
  'aa000001-0000-4000-8000-000000000005'
);

-- 7. Inventory stocks (seed rows; DB triggers would have adjusted these;
--    deleting restores a clean slate for the seed grades)
DELETE FROM public.inventory_stocks
WHERE quality_grade_id IN (
  'bb000001-0000-4000-8000-000000000001',
  'bb000001-0000-4000-8000-000000000002',
  'bb000001-0000-4000-8000-000000000003'
);

-- 8. Quality grade rates
DELETE FROM public.quality_grade_rates
WHERE grade_id IN (
  'bb000001-0000-4000-8000-000000000001',
  'bb000001-0000-4000-8000-000000000002',
  'bb000001-0000-4000-8000-000000000003'
);

-- 9. Parties (also cascades party_credit_terms if any remain)
DELETE FROM public.parties
WHERE code LIKE 'ZZSEED-%';

-- 10. Quality grades (also cascades quality_grade_rates, inventory_stocks if any remain)
DELETE FROM public.quality_grades
WHERE name LIKE 'ZZSEED-%';

-- Confirm all seed rows are gone
SELECT 'quality_grades'       AS tbl, count(*) AS remaining FROM public.quality_grades      WHERE name  LIKE 'ZZSEED-%'
UNION ALL
SELECT 'parties',               count(*) FROM public.parties              WHERE code  LIKE 'ZZSEED-%'
UNION ALL
SELECT 'party_rate_contracts',  count(*) FROM public.party_rate_contracts WHERE remarks LIKE 'ZZSEED%'
UNION ALL
SELECT 'inventory_transactions',count(*) FROM public.inventory_transactions WHERE invoice_no LIKE 'INV-ZZSEED-%'
UNION ALL
SELECT 'dispatch_records',      count(*) FROM public.dispatch_records     WHERE outward_bill_no LIKE 'ZZSEED-OB-%'
UNION ALL
SELECT 'bill_settlements',      count(*) FROM public.bill_settlements     WHERE notes LIKE 'ZZSEED:%'
ORDER BY tbl;
-- All counts should be 0

COMMIT;
