# MIS & Business Reporting

The reporting module adds one authenticated GET endpoint (/api/admin/crm/reports) and the Admin > Business Operations > MIS & business reports page. It uses the existing CRM, booking test-mode, operations and supplier schema. No migration, new tables, payment changes or public website/quotation changes are needed.

## Report definitions

- Event range is inclusive in India time. Creation/confirmation timestamps are converted from UTC; payment dates are recorded calendar dates. Default is this month through today; maximum range 366 days. Employee and destination are current lead attributes. Employees can be filtered individually or as unassigned; inactive employee records remain reportable.
- Lead cohort = leads created in the range; conversion = cohort leads with a confirmed live booking / cohort leads, as of the report generation time (blank when denominator is zero). Cohort quote count is based on saved versions, not delivery. Period quotation counts count distinct quotation records with a version created in range; versions and distinct leads are also reported. Confirmations may occur in range for leads created earlier.
- Known test cases (is_test=1 or TP-TEST-* code) and their linked leads/quotes are omitted. Untagged dummy leads without a linked test case are not automatically identifiable. No customer contact details, quote snapshots, notes, payment evidence or transaction references leave the reporting API.
- Period verified receipts are current verified records, grouped by recorded paid_on date, including real accepted cases awaiting confirmation. Supplier cash payments are non-void entries on confirmed live cases. Rejected and pending receipts are excluded from collections. Recorded non-void refunds and paid non-supplier expenses are also deducted in net recorded cash movement, which is not profit. Unlinked general expenses are included only without employee/destination filters. Grouped employee/destination finance tables remain gross; filter the report to view refunds and expense totals for a selected group.
- The original customer balance before refunds is the sum of per-confirmed-booking max(0, total - gross verified receipts); this is not a revised contractual amount due. Awaiting-confirmation receipts and pending verification are separate. Current supplier cost, paid, outstanding, unscheduled, overdue and due today through 7 days include non-void ledger entries on confirmed live cases; they are not limited by booking date. These are current ledger figures, not reconstructed historical accounting balances.
- Reviewed contribution includes only confirmed live cases with no active recorded refund, at least one non-void service, no planned services, approved costing review and consistent integer GST/TCS/subtotal on the accepted quote. Estimate = booking total - recorded GST - recorded TCS - committed supplier cost. Does not include overheads, refunds, tax-recovery adjustment or other accounting considerations. Missing, draft and unknown-tax counts may overlap. No reviewed estimate is shown if no cases qualify.
- Operations and open follow-ups are current; upcoming trips are not travelling or completed and depart from today through the next 7/30 calendar days. Current tasks follow the existing Operations rules. A missing operations record falls back to a valid lead travel date; an intentionally blank saved date is respected. Upcoming detail shows first 100 rows (disclosed); the counts include all matching records.
- Daily activity includes dates with activity. Excel is a genuine XLSX generated in the authenticated user's browser, with ten worksheets. Values use INR (not paise); workbook strings are typed as strings even when beginning with '='; no external dependency or data transfer. Summary sheet documents definitions and applied filters. 

## Boundaries

Super Admin only. Employee endpoint is denied on the server; expired sessions clear page results and disable export. Report API runs SELECT/CTE statements in a single D1 batch. The daily trend merges two grouped results by date, keeping each compound SELECT within D1’s five-term limit; finance-only days remain visible. If data exceeds supported group/option limits it returns an explicit error rather than silently truncating totals. Narrow employee/destination filters if needed. The operational preview has its own disclosed 100-row limit. The finance schema migration is required after the Accounts & Finance release. Exports contain only data in the current response; no API write actions.

## Tests

Node 24+ (built-in sqlite):
```
node --test tests/reports-api.test.mjs tests/suppliers-api.test.mjs tests/operations-api.test.mjs
node tests/reports-ui-dom.cjs
node tests/suppliers-ui-dom.cjs
node tests/operations-ui-dom.cjs
```
For XLSX QC, optionally run `node tests/reports-ui-dom.cjs /tmp/mis-synthetic.xlsx` and open the generated synthetic workbook using an XLSX reader. No live records are used in these tests.

Live acceptance: sign in as Super Admin in the same tab, open MIS, check test case exclusion, set an employee/destination and prior-month filter, export workbook and compare visible totals. Re-login if authorization expires. No real payment or booking should be invented to test current records.
