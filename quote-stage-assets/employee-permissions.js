// Shared server/UI authorization vocabulary. New grants are opt-in; there is no employee wildcard.
export const permissionGroups=[
 ["Sales (assigned customers)",[
  ["leads.view_assigned","View assigned leads","crm.html"],["leads.create","Create leads","crm.html?create=1"],["leads.edit_assigned","Update assigned leads (includes lead view)","crm.html"],["followups.manage_assigned","Manage assigned follow-ups","../followups.html?role=employee"],["quotations.manage_assigned","Create/revise/export quotations (assigned leads)","quotations.html"],["performance.view_own","View own sales performance","module.html?module=performance"]
 ]],
 ["Bookings and travel (assigned customers)",[
  ["bookings.view_assigned","View assigned bookings","bookings.html"],["bookings.manage_assigned","Manage assigned bookings (includes booking view)","bookings.html"],["operations.view_assigned","View operations","../admin/operations.html?role=employee"],["operations.manage_assigned","Manage operations (includes view)","../admin/operations.html?role=employee"],["documents.view_assigned","View travel documents","../admin/travel-documents.html?role=employee"],["documents.manage_assigned","Prepare travel documents (includes view)","../admin/travel-documents.html?role=employee"]
 ]],
 ["Website catalogue (company-wide)",[
  ["packages.view","View package catalogue (including drafts)","module.html?module=packages"],["packages.edit","Create/edit packages (includes view; no publish or delete)","module.html?module=packages"],["packages.publish","Publish/unpublish packages","module.html?module=packages"],["destinations.view","View destinations (including inactive)","module.html?module=destinations"],["destinations.edit","Create/edit destinations (includes view)","module.html?module=destinations"],["destinations.publish","Activate/deactivate destinations","module.html?module=destinations"]
 ]],
 ["Customer payments",[
  ["payments.view_assigned","View detailed payments on assigned bookings","bookings.html"],["payments.record_assigned","Record payments on assigned bookings (includes payment view)","bookings.html"],["payments.verify_assigned","Review other users’ payments on assigned bookings (includes payment view)","bookings.html"],["payments.view_company","View detailed customer payment ledger across all bookings","bookings.html"],["payments.record_company","Record payments across all bookings (includes payment view)","bookings.html"],["payments.verify_company","Review other users’ payments across all bookings (includes payment view)","bookings.html"]
 ]],
 ["Suppliers (company-wide, includes supplier rates and payables)",[
  ["supplier_rates.view","View supplier directory (no costs/payables)","module.html?module=supplier-directory"],["suppliers.view_company","View supplier costs and payables for all bookings","../admin/suppliers.html?role=employee"],["suppliers.manage_company","Manage supplier directory, services and schedules (includes supplier view)","../admin/suppliers.html?role=employee"],["suppliers.payments_company","Record/correct supplier payments already made (includes supplier view)","../admin/suppliers.html?role=employee"]
 ]],
 ["Accounts and financial records (company-wide)",[
  ["finance.overview_company","View company financial overview and cash movements","module.html?module=finance-overview"],["finance.refunds.view_company","View customer refunds and verified receipt references","module.html?module=refunds"],["finance.refunds.manage_company","Record/correct refunds already made (includes refund view)","module.html?module=refunds"],["finance.expenses.view_company","View expense ledger","module.html?module=expenses"],["finance.expenses.manage_company","Record/correct expenses already paid (includes expense view)","module.html?module=expenses"],["finance.invoices.view_company","View internal invoice preparation and external invoice records","module.html?module=invoices"],["finance.invoices.manage_company","Prepare/correct invoice records (includes invoice view)","module.html?module=invoices"]
 ]],
 ["Company reporting (company-wide)",[
  ["reports.business_company","View sales and operational business health (no receipt, cost or profit ledger)","module.html?module=business"],["reports.financial_company","View comprehensive company financial reports, including aggregate margins and Excel export","../admin/reports.html?role=employee"],["finance.profitability_company","View company profitability, booking margins and P&L","../admin/profitability.html?role=employee"]
 ]]
];
export const PERMISSIONS=Object.freeze(permissionGroups.flatMap(([,items])=>items.map(([p])=>p)));
export const granted=(identity,...keys)=>identity?.role==="employee"&&identity.must_change_password===false&&Array.isArray(identity.permissions)&&keys.some(k=>identity.permissions.includes(k));
export const canSupplierView=i=>granted(i,"suppliers.view_company","suppliers.manage_company","suppliers.payments_company");
export const paymentCompany=i=>granted(i,"payments.view_company","payments.record_company","payments.verify_company");
export const paymentAssigned=i=>granted(i,"payments.view_assigned","payments.record_assigned","payments.verify_assigned");
export const canPaymentView=i=>paymentCompany(i)||paymentAssigned(i);
export const canBookingView=i=>granted(i,"bookings.view_assigned","bookings.manage_assigned")||canPaymentView(i);
export const canOperationsView=i=>granted(i,"operations.view_assigned","operations.manage_assigned");
export const canDocumentsView=i=>granted(i,"documents.view_assigned","documents.manage_assigned");
