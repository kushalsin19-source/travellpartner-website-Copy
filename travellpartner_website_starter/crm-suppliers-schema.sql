-- Additive Supplier & DMC Management schema. Requires existing CRM booking
-- and test-mode migrations. Safe to run more than once.
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS crm_suppliers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 supplier_type TEXT NOT NULL,
 destinations_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(destinations_json)),
 contact_person TEXT NOT NULL DEFAULT '',
 phone TEXT NOT NULL DEFAULT '',
 email TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS crm_supplier_services (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL REFERENCES crm_booking_cases(id),
 supplier_id INTEGER NOT NULL REFERENCES crm_suppliers(id),
 service_type TEXT NOT NULL,
 description TEXT NOT NULL,
 confirmation_ref TEXT NOT NULL DEFAULT '',
 service_date TEXT NOT NULL DEFAULT '',
 cost_minor INTEGER NOT NULL CHECK(cost_minor>0),
 status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','confirmed','voided')),
 notes TEXT NOT NULL DEFAULT '',
 void_reason TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS crm_supplier_installments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 service_id INTEGER NOT NULL REFERENCES crm_supplier_services(id),
 label TEXT NOT NULL,
 due_date TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 voided_at TEXT,
 void_reason TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS crm_supplier_payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 installment_id INTEGER NOT NULL REFERENCES crm_supplier_installments(id),
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 paid_on TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('upi','bank_transfer','card','cash','other')),
 reference TEXT NOT NULL COLLATE NOCASE,
 notes TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 voided_at TEXT,
 voided_by TEXT,
 void_reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS crm_supplier_costing_reviews (
 case_id INTEGER PRIMARY KEY REFERENCES crm_booking_cases(id),
 reviewed INTEGER NOT NULL DEFAULT 0 CHECK(reviewed IN (0,1)),
 reviewed_by TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS crm_supplier_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER REFERENCES crm_booking_cases(id),
 entity_type TEXT NOT NULL,
 entity_id INTEGER NOT NULL,
 action TEXT NOT NULL,
 summary TEXT NOT NULL,
 actor TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS crm_supplier_services_case ON crm_supplier_services(case_id,status);
CREATE INDEX IF NOT EXISTS crm_supplier_services_supplier ON crm_supplier_services(supplier_id,status);
CREATE INDEX IF NOT EXISTS crm_supplier_installments_service ON crm_supplier_installments(service_id,voided_at,due_date);
CREATE INDEX IF NOT EXISTS crm_supplier_payments_installment ON crm_supplier_payments(installment_id,voided_at);
CREATE UNIQUE INDEX IF NOT EXISTS crm_supplier_payment_reference ON crm_supplier_payments(installment_id,reference COLLATE NOCASE) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS crm_supplier_audit_case ON crm_supplier_audit(case_id,id DESC);
CREATE INDEX IF NOT EXISTS crm_supplier_audit_entity ON crm_supplier_audit(entity_type,entity_id,id DESC);
