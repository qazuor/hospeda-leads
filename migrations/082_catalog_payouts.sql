-- Spec 113 phase 2b (docs/crm-roadmap/113-ganancias-reales.md §Catálogo de planes y precios, §Liquidación).
-- `hospeda_catalog` keeps only the latest valid version of Hospeda's plans and prices (`GET /api/v1/integrations/catalog`):
-- one row, replaced on every 200 that validates; a 304 only touches `fetched_at`. Invalid answers are never stored.
-- `seller_payouts` records what the admin paid each seller. Rows are never deleted: a mistaken payout is voided with a reason.

CREATE TABLE hospeda_catalog(
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  catalog jsonb NOT NULL,
  etag text CHECK(etag IS NULL OR length(etag)<=500),
  -- Last successful contact with Hospeda (200 or 304): the simulator shows «Precios al …» when it is older than 24 h.
  fetched_at timestamptz NOT NULL DEFAULT now(),
  -- When the stored version last changed (200).
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seller_payouts(
  id bigserial PRIMARY KEY,
  seller_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE,
  paid_on date NOT NULL,
  amount integer NOT NULL CHECK(amount>0),
  note text CHECK(note IS NULL OR length(note)<=1000),
  created_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  void_reason text CHECK(void_reason IS NULL OR length(void_reason) BETWEEN 1 AND 1000),
  CHECK((voided_at IS NULL)=(void_reason IS NULL)),
  CHECK(voided_at IS NOT NULL OR voided_by_email IS NULL)
);
CREATE INDEX seller_payouts_seller ON seller_payouts(seller_email,paid_on DESC);

-- Never deleted, never edited: the only change allowed is voiding a live payout once (voided_at, voided_by_email, void_reason), plus
-- the email cascades of the user foreign keys, which run inside the FK triggers (pg_trigger_depth() > 1) and touch only those columns.
CREATE FUNCTION seller_payouts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF pg_trigger_depth()>1 AND (to_jsonb(NEW)-'seller_email'-'created_by_email'-'voided_by_email')=(to_jsonb(OLD)-'seller_email'-'created_by_email'-'voided_by_email') THEN RETURN NEW; END IF;
    IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
      AND (to_jsonb(NEW)-'voided_at'-'voided_by_email'-'void_reason')=(to_jsonb(OLD)-'voided_at'-'voided_by_email'-'void_reason') THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'seller_payouts rows are never edited or deleted: void the payout instead';
END $$;
CREATE TRIGGER seller_payouts_guard BEFORE UPDATE OR DELETE ON seller_payouts FOR EACH ROW EXECUTE FUNCTION seller_payouts_guard();
CREATE TRIGGER seller_payouts_no_truncate BEFORE TRUNCATE ON seller_payouts FOR EACH STATEMENT EXECUTE FUNCTION seller_payouts_guard();
