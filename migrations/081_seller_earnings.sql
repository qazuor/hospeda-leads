-- Spec 113 phase 2a: real seller earnings (docs/crm-roadmap/113-ganancias-reales.md §Datos, §Reglas de cálculo reales).
-- `seller_earnings` is the accrued earnings ledger. Append-only: rows are never updated or deleted; a correction is a compensating
-- row. The reconciler (src/helpers/earningsLedger.ts) compares the engine output with the stored rows and inserts only the
-- difference. `source_key` is the deterministic key of the fact; a later adjustment of the same fact uses `<key>#<n>`, so
-- (seller_email, source_key) stays unique and reprocessing never duplicates.

CREATE TABLE seller_earnings(
  id bigserial PRIMARY KEY,
  seller_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE,
  account_id bigint REFERENCES crm_accounts(id),
  user_id text,
  vertical text,
  concept text NOT NULL CHECK(concept IN ('payment1','payment2','ficha','quantity','complement','continuity','upgrade','clawback')),
  amount integer NOT NULL CHECK(amount<>0),
  earned_month text NOT NULL CHECK(earned_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  source_key text NOT NULL CHECK(length(source_key) BETWEEN 1 AND 500),
  batch_month text CHECK(batch_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  retroactive boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(seller_email,source_key),
  CHECK(concept='clawback' OR concept='quantity' OR user_id IS NOT NULL),
  CHECK(concept<>'quantity' OR batch_month IS NOT NULL)
);
CREATE INDEX seller_earnings_month ON seller_earnings(earned_month,seller_email);
CREATE INDEX seller_earnings_client ON seller_earnings(user_id,vertical) WHERE user_id IS NOT NULL;
CREATE INDEX seller_earnings_batch ON seller_earnings(seller_email,batch_month) WHERE concept='quantity';

-- Append-only guard: the ledger is bookkeeping, so an UPDATE, DELETE or TRUNCATE is always a bug. The only exception is the
-- seller_email cascade when a user's email changes (ON UPDATE CASCADE): it runs inside the FK trigger (pg_trigger_depth() > 1) and
-- leaves every other column as it was. A direct UPDATE of seller_email fails like any other.
CREATE FUNCTION seller_earnings_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND pg_trigger_depth()>1 THEN
    IF (to_jsonb(NEW)-'seller_email')=(to_jsonb(OLD)-'seller_email') THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'seller_earnings is append-only: add a compensating row instead';
END $$;
CREATE TRIGGER seller_earnings_append_only BEFORE UPDATE OR DELETE ON seller_earnings FOR EACH ROW EXECUTE FUNCTION seller_earnings_append_only();
CREATE TRIGGER seller_earnings_no_truncate BEFORE TRUNCATE ON seller_earnings FOR EACH STATEMENT EXECUTE FUNCTION seller_earnings_append_only();

-- Admin decision per refund or chargeback of a payment that generated earnings (R5, P9): discount it from the seller or not.
-- `refund_key` = the contract refundId, or the event id when Hospeda sends none. Complement / upgrade decisions use hospeda_link_marks (079).
CREATE TABLE hospeda_refund_decisions(
  id bigserial PRIMARY KEY,
  link_id bigint NOT NULL REFERENCES hospeda_links(id) ON DELETE CASCADE,
  refund_key text NOT NULL,
  event_id uuid NOT NULL REFERENCES hospeda_events(event_id),
  discount boolean NOT NULL,
  decided_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  note text,
  UNIQUE(link_id,refund_key)
);

-- «Para decidir» reads refunds, complements and upgrades of linked clients on every admin badge refresh.
CREATE INDEX hospeda_events_decisions ON hospeda_events(subject_user_id,subject_vertical) WHERE type IN ('payment.refunded','subscription.created','subscription.plan_changed');

-- P13: a client back on a new PRINCIPAL chain after cancelling is a potential new sale; the admin decides «¿La vuelta la provocó el
-- vendedor?» with a mark of kind 'return' (subject_key = the new chain id).
ALTER TABLE hospeda_link_marks DROP CONSTRAINT hospeda_link_marks_kind_check;
ALTER TABLE hospeda_link_marks ADD CONSTRAINT hospeda_link_marks_kind_check CHECK(kind IN ('complement','upgrade','return'));
