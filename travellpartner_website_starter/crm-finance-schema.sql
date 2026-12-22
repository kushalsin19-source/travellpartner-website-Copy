-- Accounts & Finance. Additive and idempotent; apply before deploying the Worker.
-- Requires existing booking test mode, supplier and operations schema.
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS crm_finance_refunds (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL REFERENCES crm_booking_cases(id),
 payment_id INTEGER NOT NULL REFERENCES crm_booking_payments(id),
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 refunded_on TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('upi','bank_transfer','card','cash','other')),
 reference TEXT NOT NULL COLLATE NOCASE,
 reason TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 voided_at TEXT,
 voided_by TEXT,
 void_reason TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_finance_refund_ref_active ON crm_finance_refunds(reference COLLATE NOCASE) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS crm_finance_refund_payment ON crm_finance_refunds(payment_id,voided_at);
CREATE INDEX IF NOT EXISTS crm_finance_refund_case_date ON crm_finance_refunds(case_id,refunded_on,voided_at);

CREATE TABLE IF NOT EXISTS crm_finance_expenses (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER REFERENCES crm_booking_cases(id),
 category TEXT NOT NULL,
 payee TEXT NOT NULL,
 description TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 paid_on TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('upi','bank_transfer','card','cash','other')),
 reference TEXT NOT NULL COLLATE NOCASE,
 recorded_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 voided_at TEXT,
 voided_by TEXT,
 void_reason TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_finance_expense_ref_active ON crm_finance_expenses(reference COLLATE NOCASE) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS crm_finance_expense_date ON crm_finance_expenses(paid_on,voided_at);
CREATE INDEX IF NOT EXISTS crm_finance_expense_case ON crm_finance_expenses(case_id,voided_at);

CREATE TABLE IF NOT EXISTS crm_finance_invoices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL UNIQUE REFERENCES crm_booking_cases(id),
 quotation_version_id INTEGER NOT NULL REFERENCES crm_quotation_versions(id),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 billing_name TEXT NOT NULL,
 billing_address TEXT NOT NULL DEFAULT '',
 prepared_on TEXT NOT NULL,
 external_reference TEXT COLLATE NOCASE,
 external_issued_on TEXT,
 external_total_minor INTEGER CHECK(external_total_minor>0),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK((external_reference IS NULL AND external_issued_on IS NULL AND external_total_minor IS NULL)
 OR (external_reference IS NOT NULL AND external_issued_on IS NOT NULL AND external_total_minor IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_finance_invoice_ref ON crm_finance_invoices(external_reference COLLATE NOCASE) WHERE external_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm_finance_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER REFERENCES crm_booking_cases(id),
 entity_type TEXT NOT NULL,
 entity_id INTEGER NOT NULL,
 action TEXT NOT NULL,
 summary TEXT NOT NULL,
 actor TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS crm_finance_audit_case ON crm_finance_audit(case_id,id DESC);
CREATE INDEX IF NOT EXISTS crm_finance_audit_entity ON crm_finance_audit(entity_type,entity_id,id DESC);
