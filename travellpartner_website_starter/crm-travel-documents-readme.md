# Travel Documents & Vouchers

Apply the additive `crm-travel-documents-schema.sql` to the same D1 used by the CRM worker before deploying the code. It introduces a single append-only revision table and does not modify existing bookings, quotes, payments or tasks. Repeatable migration. Do not generate fictitious live bookings to test.

## Workflow

- Admin > Business Operations > Travel documents & vouchers, or open a booking's post-booking operations checklist. Employees use the link in their assigned operations workspace; the API requires the existing `bookings.manage_assigned` permission, current active session and lead assignment. Test cases, legacy TP-TEST references and unconfirmed cases are excluded.
- Select a confirmed booking. The first draft uses the accepted quotation's structured stays, room/meal details, booked transport (excludes self-arranged), and structured itinerary. Legacy free-text itinerary is copied only if no structured itinerary exists. Dates come from saved operations, or the lead/accepted quote when not yet saved. Company display details come from the accepted quotation. No payment, pricing, supplier ledger, commercial terms, internal notes, evidence, photos or credentials are copied. Guest count is suggested from the lead. Missing or legacy hotel/transport details and activity bookings need manual entry. Quotation suggestions are not proof of supplier confirmation.
- Edit guest-facing fields in tabs. Hotel confirmation references and dates, transport reference or guest contact, and activity reference and date are checked when finalizing. All included service dates must be within the reviewed trip dates. Require traveller details and emergency contact. Use structured days or legacy itinerary, not both. Review all fields, including free text, for confidentiality and accuracy before finalizing. The person finalizing explicitly confirms review; no email, message, voucher delivery, financial or operations checklist mutation happens automatically.
- Save draft or finalize a reviewed pack. Each save appends an immutable snapshot with actor, timestamp, status and revision reason (after the first version). Stale revisions and concurrent access changes are rejected; previously finalized content remains in history after edits. The latest revision is current; a subsequent draft supersedes it. 
- Select Combined travel pack, Booking confirmation, Hotel voucher, Transport voucher, Activity voucher, or Final itinerary; choose a saved revision and preview. Draft and non-current revisions carry clear watermarks. Incomplete/empty sections cannot produce an individual voucher. The preview contains only guest-facing mapped fields. Print / Save as PDF opens the browser's A4 print flow; select Save as PDF. The current website logo is used with a textual fallback. This is a separate print template and does not change the quotation PDF renderer. Revision creation/finalization is recorded, but browser printing/download and actual customer delivery cannot be confirmed by the CRM. Mark the existing Operations voucher task done only after delivery.
- Recheck scope on every request including preview/print and atomically before every save. CRM retains version history; downloaded copies cannot be recalled. No public guest links are generated.

## Testing

Node 24+:
```
node --test tests/*-api.test.mjs
node tests/travel-documents-ui-dom.cjs
node tests/operations-ui-dom.cjs
node tests/reports-ui-dom.cjs
node tests/finance-ui-dom.cjs
node tests/suppliers-ui-dom.cjs
```
Optional real browser test with locally installed Playwright/Chromium and pdftotext; all data are synthetic:
```
node tests/travel-documents-browser.cjs
```
The local execution environment does not include a usable Chromium executable; the real PDF acceptance test remains pending. Test all six document types, especially a multi-page itinerary, in the deployed CRM using a controlled legitimate booking or a separate test environment. Do not misclassify production dummy records as live.
