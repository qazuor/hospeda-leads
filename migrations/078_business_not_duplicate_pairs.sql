-- Owner decision 2026-12-02 (spec 111): Duplicados remembers the pairs the admin reviewed as «No son duplicados», so they stop showing.
-- A pair is stored once with account_a < account_b. Sources: the manual action in Duplicados (`manual`) and the admin approval of an
-- «Es otro negocio» request (`new_business_request`), which marks the new business against the businesses it was confused with.
-- Merges and the Papelera keep working: Duplicados only compares live businesses, so a pair with a merged or trashed member stops
-- mattering. A hard-deleted business takes its pairs with it.
--
-- New table created after 074 (spec 111 carry-over restore): scripts/lib/spec111Reset.mjs runs on the 066 schema and never sees it.
CREATE TABLE crm_business_not_duplicates (
  id bigserial PRIMARY KEY,
  account_a bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  account_b bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  reason text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 1000),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','new_business_request')),
  decided_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_business_not_duplicates_order CHECK (account_a < account_b),
  CONSTRAINT crm_business_not_duplicates_pair UNIQUE (account_a,account_b)
);
CREATE INDEX crm_business_not_duplicates_b ON crm_business_not_duplicates(account_b);
COMMENT ON TABLE crm_business_not_duplicates IS 'Pairs of businesses an admin reviewed as not duplicates (account_a < account_b); excluded from Duplicados.';
