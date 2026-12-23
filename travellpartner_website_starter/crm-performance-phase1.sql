-- Phase 1: additive indexes only. No row changes or application code changes.
-- Run preflight in crm-performance-phase1-readme.md before applying remotely.
-- INTEGER PRIMARY KEY rowid is implicitly the second key in these indexes.
CREATE INDEX IF NOT EXISTS tp_perf1_leads_owner ON crm_leads(assigned_employee_id);
CREATE INDEX IF NOT EXISTS tp_perf1_activities_lead ON crm_lead_activities(lead_id);
CREATE INDEX IF NOT EXISTS tp_perf1_followups_lead ON crm_followups(lead_id);
CREATE INDEX IF NOT EXISTS tp_perf1_quotations_lead ON crm_quotations(lead_id);
CREATE INDEX IF NOT EXISTS tp_perf1_followups_pending ON crm_followups(lead_id, due_at) WHERE status='pending';
