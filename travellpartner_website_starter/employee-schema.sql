-- Run manually in D1 only after reviewing the migration.
-- Existing administrator remains configured through Worker secrets.
CREATE TABLE IF NOT EXISTS employee_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  mobile TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL CHECK(password_iterations >= 100000),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  session_version INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS employee_permissions (
  employee_id INTEGER NOT NULL REFERENCES employee_accounts(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY(employee_id, permission)
);
CREATE TABLE IF NOT EXISTS employee_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER REFERENCES employee_accounts(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL CHECK(actor_role IN ('super_admin','employee')),
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS employee_audit_actor_time ON employee_audit_log(employee_id, created_at);
