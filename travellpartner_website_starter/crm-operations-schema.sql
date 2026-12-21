-- Post-booking operations: additive and safe to run more than once.
-- Requires crm_booking_cases and the booking test-mode migration.
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS crm_booking_operations (
  case_id INTEGER PRIMARY KEY REFERENCES crm_booking_cases(id),
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  tasks_json TEXT NOT NULL CHECK(json_valid(tasks_json)),
  internal_notes TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS crm_booking_operations_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES crm_booking_operations(case_id),
  revision INTEGER NOT NULL CHECK(revision >= 1),
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(case_id, revision)
);

CREATE INDEX IF NOT EXISTS crm_booking_operations_dates
  ON crm_booking_operations(start_date, end_date);

CREATE INDEX IF NOT EXISTS crm_booking_operations_history_case
  ON crm_booking_operations_history(case_id, revision DESC);
