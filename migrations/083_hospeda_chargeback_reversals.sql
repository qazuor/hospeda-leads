-- Spec 113 P15: a chargeback Hospeda won (`payment.chargeback_reversed`). The processor records the reversal against the chargeback
-- refund it reverses (matched by creditId, chainId, sequence and payment ids). For earnings that refund then never happened: a discount
-- the admin applied is compensated by the reconciler, and the chargeback is no longer pending in «Para decidir».
-- One reversal per chargeback and per event, so reprocessing never records it twice.
CREATE TABLE hospeda_chargeback_reversals(
  refund_event_id uuid PRIMARY KEY REFERENCES hospeda_events(event_id),
  reversal_event_id uuid NOT NULL UNIQUE REFERENCES hospeda_events(event_id),
  credit_id text NOT NULL REFERENCES hospeda_payments(credit_id),
  reversed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hospeda_chargeback_reversals_credit ON hospeda_chargeback_reversals(credit_id);
