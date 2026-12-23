-- Additive and idempotent; no changes to existing lead/contact values.
CREATE INDEX IF NOT EXISTS tp_dup2b_phone ON crm_leads(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(phone,''),' ',''),'-',''),'(',''),')',''),'.',''),'+',''),char(9),''),char(13),''),char(10),''),char(160),''),char(8239),''),char(8211),''),char(8212),''));
CREATE INDEX IF NOT EXISTS tp_dup2b_email ON crm_leads(lower(trim(coalesce(email,''),char(32,9,13,10,160,8239))));
CREATE TABLE IF NOT EXISTS tp_submission_receipts (
  scope TEXT NOT NULL,
  submission_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(scope,submission_key)
) WITHOUT ROWID;
