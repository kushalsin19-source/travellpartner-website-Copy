-- Additive, idempotent migration. No existing lead or booking rows are modified.
-- Website enquiries and legacy leads retain their existing total-only traveller count.
CREATE TABLE IF NOT EXISTS crm_lead_guest_counts (
  lead_id INTEGER PRIMARY KEY REFERENCES crm_leads(id) ON DELETE CASCADE,
  adult_count INTEGER NOT NULL CHECK(typeof(adult_count)='integer' AND adult_count BETWEEN 0 AND 10000),
  child_count INTEGER NOT NULL CHECK(typeof(child_count)='integer' AND child_count BETWEEN 0 AND 10000),
  infant_count INTEGER NOT NULL CHECK(typeof(infant_count)='integer' AND infant_count BETWEEN 0 AND 10000),
  CHECK(adult_count + child_count + infant_count BETWEEN 1 AND 10000)
);
