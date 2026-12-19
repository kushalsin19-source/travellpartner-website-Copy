-- Run once before deploying test-mode API.
ALTER TABLE crm_booking_cases ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0 CHECK(is_test IN (0,1));
CREATE INDEX IF NOT EXISTS crm_booking_cases_test_mode ON crm_booking_cases(is_test,id);
