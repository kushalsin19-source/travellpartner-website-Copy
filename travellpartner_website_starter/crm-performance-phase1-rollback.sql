-- Drop only indexes created by this release (verify names at preflight).
DROP INDEX IF EXISTS tp_perf1_followups_pending;
DROP INDEX IF EXISTS tp_perf1_quotations_lead;
DROP INDEX IF EXISTS tp_perf1_followups_lead;
DROP INDEX IF EXISTS tp_perf1_activities_lead;
DROP INDEX IF EXISTS tp_perf1_leads_owner;
