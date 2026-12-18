-- Booking foundation. Apply after verifying existing CRM schema.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS crm_booking_cases (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 lead_id INTEGER NOT NULL UNIQUE REFERENCES crm_leads(id),
 quotation_version_id INTEGER NOT NULL UNIQUE REFERENCES crm_quotation_versions(id),
 total_minor INTEGER NOT NULL CHECK(total_minor>0),
 advance_required_minor INTEGER NOT NULL CHECK(advance_required_minor>0 AND advance_required_minor<=total_minor),
 accepted_by TEXT NOT NULL,
 accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 acceptance_note TEXT NOT NULL,
 booking_code TEXT UNIQUE,
 confirmed_at TEXT,
 CHECK((booking_code IS NULL AND confirmed_at IS NULL) OR (booking_code IS NOT NULL AND confirmed_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS crm_booking_payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL REFERENCES crm_booking_cases(id),
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 mode TEXT NOT NULL CHECK(mode IN ('upi','bank_transfer','card','cash','payment_link','other')),
 transaction_reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
 paid_on TEXT NOT NULL,
 submitted_by TEXT NOT NULL,
 submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','rejected')),
 reviewed_by TEXT,
 reviewed_at TEXT,
 review_note TEXT,
 CHECK((status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status IN ('verified','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS crm_booking_payment_evidence (
 payment_id INTEGER PRIMARY KEY REFERENCES crm_booking_payments(id),
 mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png')),
 image_data BLOB NOT NULL CHECK(length(image_data)<=500000),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS crm_booking_payments_case_status ON crm_booking_payments(case_id,status);
