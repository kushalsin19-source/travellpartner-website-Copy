CREATE TABLE IF NOT EXISTS employee_login_limits (
 bucket TEXT NOT NULL,
 window_id INTEGER NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts > 0),
 PRIMARY KEY(bucket,window_id)
);
CREATE INDEX IF NOT EXISTS employee_login_limits_window ON employee_login_limits(window_id);
