# Supplier & DMC management

## Scope and access

- Super Admin only, using the existing server-verified admin identity.
- Supplier directory supports DMCs, hotels, transport, flights and other
  suppliers, contact details, multiple destination labels, active/inactive
  status, and revision-checked updates. No supplier accounts or external messages.
- A confirmed LIVE booking may have multiple Supplier service commitments.
  Test and unconfirmed cases never appear or accept costs.
- Each service has a contracted INR cost, confirmation status/reference,
  service date and notes. Multiple dated installments allocate the cost.
- Record payments already made outside the CRM, with date, amount, mode
  and transaction/receipt reference. No bank transfers are performed.
- Active schedules may not exceed the cost, and payment records may not
  exceed their schedule balance. Duplicate active references within the
  same installment are rejected. A consolidated transfer may be allocated
  to different installments; only record each allocated amount once.
- Voiding a payment corrects the ledger only, not a bank transfer or refund.
  Voiding schedules with active payments, or costs with active schedules,
  is prohibited. No hard deletes. Booking audit history shows changes.
- Cost reviews are invalidated when a service commitment changes.
  Review requires all current service commitments to be confirmed.
- Estimated contribution = accepted booking total minus the GST/TCS
  expressly recorded in its accepted snapshot, less recorded supplier
  costs. When the consistent quote tax breakdown is unavailable, the
  contribution is not calculated. Costs are entered as INR totals;
  adjustments for recoverable taxes, rebates/refunds, exchange rates,
  overheads and actual accounting profit are outside this module.

## Release

1. Confirm the existing CRM booking test-mode and operations migrations are present.
2. Back up the live D1 privately, then apply `crm-suppliers-schema.sql`.
   It creates six new tables and indexes only; the script is repeatable.
3. Verify the six tables exist. Release the staged code to main only when the
   migration succeeds. The existing Worker/Pages deployment should update.
4. Test authenticated Super Admin directory and booking ledger; confirm
   employee routes deny access; ensure the old operations page still works.

The existing booking, customer-payment, lead, quotation, package, and
operations records are not changed by the migration or supplier API.

## Tests (Node.js 24+)

```sh
node --test tests/suppliers-api.test.mjs tests/operations-api.test.mjs
node tests/suppliers-ui-dom.cjs
node tests/operations-ui-dom.cjs
```

All fixtures are synthetic and isolated. UI tests simulate a DOM and API;
live browser layout and logged-in production interactions require validation
after deployment.
