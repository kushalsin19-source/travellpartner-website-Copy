# Accounts & Finance — release notes

## Install

Back up remote D1 before applying crm-finance-schema.sql. The migration is additive/idempotent: one PRAGMA, four new tables, nine indexes (14 statements). It requires the existing booking test-mode, operations and supplier tables. Deploy the Worker and Pages files only after the migration succeeds. Existing records are not rewritten by the migration.

## Usage and boundaries

- Super Admin only: Admin > Business Operations > Accounts & finance. The server verifies identity on every request; employees cannot access account ledgers. Existing scoped employee booking reports display their assigned bookings' refund/retained totals only. All new account and MIS financial queries exclude flagged cases and legacy TP-TEST booking codes.
- Overview: select a cash date period (India calendar dates, up to 366 days). Gross verified receipts include receipts on live accepted cases still awaiting confirmation. Supplier payments must be non-void on confirmed live cases. Completed refunds and already-paid non-supplier expenses are deducted to show recorded cash movement, not accounting profit. Current balance cards ignore the date period.
- Customer ledger: search code, guest name, destination, or case #; paginate in groups of 100. Case detail shows verified receipt entries only, never pending/rejected receipts or payment evidence. A printable payment acknowledgement is derived from the verified entry; it shows original amount, payment reference/date and currently recorded refunds. Print / Save PDF uses the browser print dialog, not the quotation renderer. The acknowledgement is not a tax invoice or evidence of refund execution. It is not sent automatically.
- Refunds: choose a verified payment from a live case; enter the date, amount, mode, transaction reference and reason only after the refund is actually completed. Multiple partial refunds are allowed up to the remaining verified receipt. Duplicate active references and cross-case references are rejected. A refund never moves funds, cancels a booking, revises the accepted contract value, or automatically issues a credit note. Incorrect entries may be voided with a reason; voiding is a ledger correction, not reversing a real transfer. Gross receipts and the original pre-refund balance stay auditable; net retained is separate. Existing booking advance verification compares required advance against net retained verified funds; additional payment capacity uses original quote less net retained receipts and pending amounts. Booking codes previously issued remain unchanged. If refund correction reveals overpayment, reconcile before further collection. Actual amended contractual amounts, cancellation charges and statutory credit notes require separate workflows.
- Expenses: record paid non-supplier operating expenses only, optionally linked to a confirmed live booking. General expenses are not forcibly allocated to a destination or team member. Record supplier payments through the existing supplier module. Confirmation prevents intentional duplication; the system cannot independently verify bank transfers or determine if an expense was recorded in an external ledger. Voids retain history.
- Invoice preparation: one internal draft per confirmed live booking, based on the accepted quote version/amount. Tax amounts are copied from the recorded quote only if internally consistent; otherwise the breakdown remains unavailable. Billing name/address can be edited in draft. Browser print is clearly marked DRAFT ONLY / NOT A TAX INVOICE / NOT FOR COLLECTION. Register the reference, date and actual total of an already-issued external invoice; registration does not issue an official invoice, schedule a payment, revise the booking, or cancel an external invoice. Incorrect registration can be cleared with reason and history. Multiple statutory documents, invoice numbering, credit notes, tax compliance and official invoice issuance are not implemented in this release.
- Contribution: per-booking estimate requires completed and reviewed supplier costing, no active refund, and consistent quote tax amounts. Deduct linked non-supplier expenses in addition to supplier commitments; general overhead and other accounting adjustments are excluded. MIS reviewed contribution is before non-supplier expenses and excludes refunded cases; use the account ledger for the direct-expense-adjusted estimate. Supplier dashboard remains an original-value pre-refund estimate as labelled. No accounting profit claim.
- MIS: refunds and expenses feed daily activity, financial summary, cash movement and Excel; general expenses included only with All employees and All destinations. Employee/destination finance tables are gross; apply filters for corresponding refund/expense summary. Original-balance labels on bookings and operations explicitly distinguish the old gross balance from a revised amount due.
- All monetary input uses INR with at most two decimals, stored as integer paise; positive bounded amounts only. Ledger changes and corrections are audited. Case detail shows latest 50 audit events, rejects rather than silently truncating if over 500 ledger rows. No auto-reminders, B2B portal or public site/PDF changes.

## Tests

Node 24+:
```
node --test tests/finance-api.test.mjs tests/reports-api.test.mjs tests/suppliers-api.test.mjs tests/operations-api.test.mjs
node tests/finance-ui-dom.cjs
node tests/reports-ui-dom.cjs
node tests/suppliers-ui-dom.cjs
node tests/operations-ui-dom.cjs
```
All test records are synthetic, isolated in memory. Live authenticated functional and browser Print/Save PDF testing still required; do not manufacture real collections, expenses or refunds to populate production. 
