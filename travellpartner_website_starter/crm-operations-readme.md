# CRM — post-booking operations

The workspace lists confirmed **live** booking cases automatically. Cases do not
need manual creation in the operations module. Quotation acceptance, payment
verification, the package inventory and quotation PDFs are not modified.

## Authorization

- Super Admin: all confirmed live cases.
- Employee: confirmed live cases whose lead is assigned to that employee, with
  the existing `bookings.manage_assigned` permission. The Worker authenticates
  sessions and revalidates employee permissions. Writes re-check assignment.
- No simulated, test, awaiting-advance or unconfirmed cases.
- API paths: `GET /api/{admin|employee}/crm/operations` (paginated) and
  `GET|PUT /api/{admin|employee}/crm/operations/{case_id}`.

The checklist records supplier confirmations, driver details, actual voucher
issuance, briefing, departure, completion and feedback. References and notes
are text; the module does not generate vouchers, send messages or verify payments.
Payment totals are read-only from the existing ledger. Checklist completion does
not mark receipts verified or change the sales lead's status.

Operations writes are optimistic-concurrency checked and a change summary is
written in the same database batch. The accepted quotation's travel details
are read-only; commercial fields and payment settings are not exposed in
that context.

## Production rollout (database first)

1. Back up the live D1 database privately.
2. Apply `crm-operations-schema.sql` using Wrangler with `--remote`.
   It creates two new tables and indexes only. It is repeatable, and requires
   the existing booking schema and booking test mode migration.
3. Verify both operations tables exist (and are empty for a first install).
4. Release the staged code to main, allow the existing Pages and Worker builds
   to complete, and test the authenticated admin and employee workflows.

For rollback, revert the code release and redeploy. Do not delete operations
tables or existing records. The additive schema is harmless to older code.

## Local tests (Node.js 24+)

```sh
node --test tests/operations-api.test.mjs
node tests/operations-ui-dom.cjs
```

Tests use an isolated, in-memory SQLite fixture and simulated DOM/API, not
the production database or any customer/payment data.
