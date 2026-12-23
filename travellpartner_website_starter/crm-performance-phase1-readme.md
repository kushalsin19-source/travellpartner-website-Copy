# Travellpartner Phase 1 — Database performance and scalability

Status: local validation passed; production approval and remote D1 preflight pending.
Base: main at d257ada7171074f3106b73652427d33e81c9f1df (mandatory destination validation).

## Scope and guardrails

The migration adds five non-unique indexes only. No application/Worker code, table definitions, records, authorization rules, API shapes, quotation math, tax policies or UI changes. No database reset, deletes, table rebuilds, or new constraints. The primary-key rowid implicitly provides an ordered tie-breaker in the four single-column indexes. The partial pending follow-ups index supports the lead reassignment and reporting paths without indexing completed rows.

Existing finance, booking, supplier, employee, operations and quotation-version indexes were reviewed; do not create redundant indexes over their existing keys. Live core CRM schema and index inventory must be checked because core schema is represented by the integration test, not a complete production migration history. Existing live indexes may already cover some patterns; skip redundant definitions after review, and only roll back indexes actually created by this release.

## Reproduce local validation

Run from travellpartner_website_starter on Node 24 or later:

```sh
node --test tests/e2e-crm-local.test.mjs
TP_PERFORMANCE_PHASE1=1 node --test tests/e2e-crm-local.test.mjs
node --test tests/database-performance-phase1.test.mjs
node --test tests/lead-destination-required.test.cjs tests/profitability-api.test.mjs tests/reports-api.test.mjs
```

PowerShell: use `$env:TP_PERFORMANCE_PHASE1="1"` before the second command, then `Remove-Item Env:TP_PERFORMANCE_PHASE1`.

Baseline and indexed end-to-end checks: 16/16 tests each, 218 Worker API responses each. Additional standalone tests: 16/16. Indexed benchmark checks row parity, query-plan use, unchanged row counts, foreign-key and integrity checks, idempotent apply, update maintenance and idempotent rollback. It uses 100,000 leads, 200,000 activities, 200,000 follow-ups (1% pending), 100,000 quotations and 1,000 synthetic employees. Lead listing is the core predicate without optional guest joins; pending aggregate is representative, not the entire MIS report. Sample warm in-memory SQLite median of 21 executions (milliseconds):

| Query | Baseline | Indexed |
|---|---:|---:|
| Employee lead pagination | 4.895 | 0.224 |
| Lead activity history | 12.886 | 0.014 |
| Lead follow-up history | 7.309 | 0.023 |
| Quotation list | 5.329 | 0.019 |
| Pending follow-up aggregate | 14.052 | 0.591 |

All five query plans used intended indexes. Synthetic page allocation increased from 42,328,064 to 49,266,688 bytes (~6.9 MB, 16.4%). Timings vary with data distribution, environment and other indexes. These are not live D1 latency, rows-read billing, throughput, or simultaneous-user measurements. Indexes add overhead to writes and database size.

## Deployment gate — do not run in production yet

1. Verify current main and current production Worker version. Use read-only D1 preflight against the configured database name `travellpartner-db`. Inspect schema and all existing indexes (including automatic/partial indexes):
   ```sql
   SELECT type,name,tbl_name,sql FROM sqlite_master
   WHERE tbl_name IN ('crm_leads','crm_lead_activities','crm_followups','crm_quotations')
   AND type IN ('table','index') ORDER BY tbl_name,type,name;
   ```
   Confirm these columns and INTEGER PRIMARY KEY declarations match the fixture. Check index column definitions with PRAGMA index_list/index_xinfo where needed; ensure tp_perf1_* names are unused or exactly match this migration and were created by this release. Stop and reconcile any schema mismatch or overlapping index.
2. Obtain baseline D1 dashboard metrics for rows read/written, storage, query latency, and top slow/expensive queries; verify expected existing row counts without exporting customer data to untrusted locations.
3. Test on a separate staging D1 bound exclusively to a staging Worker. Use synthetic seed data or properly protected/redacted data. Apply with the staging DB's verified name, never point the staging Worker at production. Compare EXPLAIN QUERY PLAN and rows_read metadata for the key queries before/after; rerun the full CRM smoke workflow with both roles, check test-booking isolation, mandatory destination, and report/finance reconciliation.
4. Obtain explicit production go-ahead. Confirm D1 backup/Time Travel recovery bookmark and record current index inventory. Use a quiet period because index creation may affect responsiveness and writes. From the repo's starter directory, apply ONLY the reviewed migration:
   ```sh
   npx wrangler d1 execute travellpartner-db --remote --file=crm-performance-phase1.sql
   npx wrangler d1 execute travellpartner-db --remote --command="PRAGMA optimize"
   ```
   No Worker deployment is required for these indexes. Recheck index definitions, representative plans, read-only row counts and CRM smoke checks, compare dashboard latency/rows read/write rates over a consistent time window. Monitor errors and write latency. Do not execute a production load test without separate authorization.
5. In case of regression, review inventory and drop only newly created phase indexes using `crm-performance-phase1-rollback.sql` (or selected individual statements if some existed previously). Do not restore a whole database simply to remove indexes; doing so can lose legitimate newer writes.

## Deliberately deferred

The duplicate-contact guard currently pages through historical contact records in batches of 500; it is a significant remaining scaling risk. Replacing it needs a normalized contact lookup with tested parity for +91, leading-zero, formatted, Unicode and legacy data, backfill and consistency on every write path. Preserve it until independently tested. The frontend loads successive pages for some lists; changing UI pagination/search and large-report 2,001-record safety caps requires a separate compatibility design. Broad MIS aggregations, public catalog caching and concurrent load testing are separate work. Do not claim a new user-capacity threshold from this index-only synthetic benchmark.
