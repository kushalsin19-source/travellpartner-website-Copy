-- Revert Worker and Pages first, then optionally remove only the two performance indexes.
-- Keep receipt history and all lead/enquiry rows for safe replays and audit.
DROP INDEX IF EXISTS tp_dup2b_phone;
DROP INDEX IF EXISTS tp_dup2b_email;
