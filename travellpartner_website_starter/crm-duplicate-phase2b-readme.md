# Phase 2B — Duplicate lead optimization (staging only)

## What changes
- Non-unique expression indexes compare phone formatting (India +91/0/0091 and common international 00 prefixes) and trimmed, ASCII-case-insensitive email. No existing contact strings, IDs, ownership, quotations, bookings, or history change. No fuzzy last-digit matching, deletion, automatic merge, or uniqueness constraint on customer contact. Malformed/multi-number strings are not guessed.
- Manual creation uses an atomic indexed conditional insert. A possible repeat requires explicit confirmation; employees receive a generic warning only, not other employees' records. Guest counts and ages are conditional writes in the same D1 batch.
- Super-admin contact warning rendering builds a keyed map once per lead-list load; trip/date match is a warning, not a decision. The rest of CRM pagination/search and permissions are unchanged.
- Public forms, guided assistant and manual forms send optional cryptographically random submission IDs, preserved in memory while retrying an identical payload. A receipt keyed by actor scope and ID stores a digest of the effective payload plus the original record ID. Identical replay returns original success; a changed payload with the same key returns conflict. New ID, new trip: normal website capture; manual contact match still needs confirmation. This is retry protection, not cross-tab/history suppression. Older clients remain compatible. Receipts are retained; any future retention policy must be evaluated separately.
- The existing enquiries → crm_leads trigger remains unchanged. Public replies never expose matching contact details. Staff access remains controlled by existing verified identity/permissions.

## Validation
Run from the website starter directory:
```
node --test tests/*.test.mjs tests/*.test.cjs employee-security.test.mjs
for f in tests/*-ui-dom.cjs; do node "$f" || exit; done
```
The full Worker test uses the migration and synthetic records; the dedicated test verifies expression parity, 50,000-record query plans, concurrent manual creation, repeat confirmation, receipt replay/conflict, guest counts/ages, public trigger, authorization, and preserved history. No production credentials/data in test fixtures.

## Pre-production D1 checks
Only use a dedicated staging database with synthetic records first. Verify schema, trigger, current counts, and correct D1 binding. Apply `crm-duplicate-phase2b.sql` twice on staging, verify `sqlite_master` entries and EXPLAIN QUERY PLAN for the two equality predicates and the combined OR. Test D1 batch behavior with both inserted and skipped parent rows, including last_insert_rowid() after the existing enquiry trigger and guest child inserts. Confirm no unexpected child records on a blocked or replay request. Verify existing counts and histories unaffected by migration. Run the hosted smoke test with a staging Worker bound only to staging D1.

## Production release (only after approval)
1. Record currently deployed Worker version and Pages commit; verify D1 binding, schema and existing trigger. Verify no unexpected branch changes. Take/verify recoverable D1 backup and record counts (do not export customer data into test fixtures).
2. Apply additive DB migration before Worker code. Verify both indexes and receipt table; repeat data-integrity counts and query plan. Do not run any destructive operations.
3. Deploy Worker from tested commit with existing secrets, bindings, CORS and permissions unchanged. Confirm current website and legacy clients still work. Then deploy Pages from same tested commit. Do not submit a real enquiry during smoke tests unless explicitly authorized; use isolated synthetic staging instead.
4. Verify public package / enquiry UI, sign-in, admin and employee lead listings, existing customer history, quotations, follow-ups, booking, finance; monitor errors and D1 metrics.
5. Rollback: revert Pages and Worker to recorded versions first; additive indexes/table can safely remain with old code. Optional `crm-duplicate-phase2b-rollback.sql` drops only indexes. Never delete receipt/lead/enquiry history as part of rollback.

## Limits
No claim about actual production throughput from local synthetic tests. Duplicate contact warnings intentionally do not assert customer identity or automatically block distinct enquiries. Submission reference is per in-memory form attempt, not cross-tab or across browser reload. The new receipt table grows with successful keyed submissions; monitor it and agree a retention policy if needed.
