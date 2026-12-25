-- Travel documents: additive, idempotent and independent of quotation/payment rendering.
-- Each revision is immutable; a final revision records staff review, not delivery.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS crm_travel_document_versions (
  case_id INTEGER NOT NULL REFERENCES crm_booking_cases(id),
  revision INTEGER NOT NULL CHECK(revision>0),
  quotation_version_id INTEGER NOT NULL REFERENCES crm_quotation_versions(id),
  status TEXT NOT NULL CHECK(status IN ('draft','final')),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,revision)
);
