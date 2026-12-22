# Profitability & P&L (operational reporting)

Super Admin only. Read-only GET /api/admin/crm/profitability with from/to (inclusive India calendar dates; default current month to today; max 366 days), basis=confirmed|completed for breakdowns, and summary=1 to omit individual bookings and detailed breakdowns. Requires existing booking test mode, operations, supplier and Accounts & Finance migrations. **No new database migration.** No changes to customers, bookings, payment records, quotations/PDFs or permissions.

## Definitions and guardrails
- Bookings are confirmed live cases (is_test=0, non-null code and confirmation timestamp, not TP-TEST-*). Confirmation period uses IST; completed cohort uses marked-completed operations and valid return date, not operations updated_at. The cohorts may overlap: do not add them.
- Amounts use integer paise, and all aggregation checks safe integers. Profit estimates are only available for cases with INR accepted quote totals and integer consistent recorded GST/TCS, non-void supplier cost(s), no planned services, costing approved and no active refund.
- Net sales = accepted booking value minus recorded GST and TCS. Gross profit estimate = net sales minus all recorded non-void supplier service commitments. Contribution = gross estimate minus all non-void booking-linked expenses (regardless of payment date). This matches the existing Accounts & Finance per-case estimate. It does not subtract supplier payment cash again.
- Refunded bookings are excluded from reviewed estimates because the CRM does not store an explicitly reconciled revised contractual/tax value. Refunds are disclosed (all-date records on the cohort) but not deducted as if all are net-of-tax revenue adjustments. Exclusion reason is one per case (refund, tax, missing cost, review). Covered figures are reviewed subtotals, not complete cohort totals.
- Completed-trip estimated operating result = reviewed completed-trip contribution minus **unlinked** non-void general business expenses paid in the selected period. Withhold it if any completed case in scope is unreconciled, any completed trip has an invalid/unknown return date across all dates, or there is no completed activity or expense. If recorded expenses exist and no completed cases, the estimate is negative expenses. Costing coverage is shown. Monthly results use currently recorded data for each month, not historical snapshots; first/last months can be partial. General expenses are recorded paid costs, not accruals; other unrecorded costs, tax recoverability, payroll liabilities, depreciation and other adjustments are not represented. This is **not accounting/statutory P&L**.
- Employee breakdown uses current lead assignment and destination uses the current lead destination. Groups are case-insensitive by destination and employee id; unassigned included. All reports exclude customer contacts, notes, proof images, quote snapshots, payment references. No new public or employee financial capability.
- Return 422 for more than 2000 selected bookings or expense groups instead of silently truncating. SQL queries use one read-only D1 batch; no compound SELECT.

## Testing
Node 24+:
```
node --test tests/profitability-api.test.mjs tests/e2e-crm-local.test.mjs
node tests/profitability-ui.test.cjs
```
Live acceptance: after both Worker and Pages deployment, sign in as Super Admin, check Business Health and open Profitability & P&L. Compare reviewed case subtotal with Accounts & Finance; confirm no test bookings. Change selected period and completed/confirmed breakdown. Reconcile real costing and expenses; never record fake live receipts or expenses to test. A result of “—” indicates no estimate or incomplete coverage, not zero profit.
