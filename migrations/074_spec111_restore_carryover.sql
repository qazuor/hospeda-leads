-- Spec 111 (owner rule of 2026-12-02): no business is ever deleted, and the business history and La Comarca's messages survive.
-- 067 (immutable) refuses to run while a business is trashed or merged, or while crm_account_merges, crm_commercial_journal,
-- crm_messages, crm_inbound_messages, email_outbox or crm_email_events have rows; 068 would also fail updating a merged business
-- (merged-business guard of 009). So the production data step (scripts/lib/spec111Reset.mjs) parks those rows in
-- `spec111_carryover` and clears the trash / merge flags; this migration puts everything back with the same ids and renames the
-- parking table to `spec111_carryover_done` (dropped later, after the owner's smoke OK). Without a carry-over table (CI, a new
-- database) it does nothing.
-- jsonb_populate_record ignores keys that are not columns (lead_id, dropped by 067) and does NOT apply column DEFAULTs: a column
-- missing from the parked row is restored as NULL, and a NOT NULL one makes this migration fail (fail closed).
-- User triggers of the restored tables are off while restoring: these rows are history, not new events (no audit row, no notice).

DO $$
DECLARE
  expected int;
  restored int;
BEGIN
  IF to_regclass('spec111_carryover') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM spec111_carryover WHERE source NOT IN ('crm_accounts','crm_account_merges','crm_commercial_journal','email_outbox','crm_email_events','crm_messages','crm_inbound_messages')) THEN
    RAISE EXCEPTION 'Spec 111: spec111_carryover tiene un origen desconocido';
  END IF;

  ALTER TABLE crm_accounts DISABLE TRIGGER USER;
  ALTER TABLE crm_account_merges DISABLE TRIGGER USER;
  ALTER TABLE crm_commercial_journal DISABLE TRIGGER USER;
  ALTER TABLE email_outbox DISABLE TRIGGER USER;
  ALTER TABLE crm_email_events DISABLE TRIGGER USER;
  ALTER TABLE crm_messages DISABLE TRIGGER USER;
  ALTER TABLE crm_inbound_messages DISABLE TRIGGER USER;

  -- 1. Trash and merge flags.
  UPDATE crm_accounts a SET deleted_at=(c.row_data->>'deleted_at')::timestamptz,merged_into_id=(c.row_data->>'merged_into_id')::bigint
  FROM spec111_carryover c WHERE c.source='crm_accounts' AND c.row_key=a.id::text;
  GET DIAGNOSTICS restored = ROW_COUNT;
  SELECT count(*) INTO expected FROM spec111_carryover WHERE source='crm_accounts';
  IF restored<>expected THEN RAISE EXCEPTION 'Spec 111: se restauraron % de % marcas de papelera/fusión',restored,expected; END IF;

  -- 2. Merge records and the business journal. Every merge record must end where its source is merged.
  INSERT INTO crm_account_merges SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::crm_account_merges,c.row_data) r WHERE c.source='crm_account_merges';
  SELECT count(*) INTO expected FROM crm_account_merges m JOIN crm_accounts a ON a.id=m.source_id WHERE a.merged_into_id IS DISTINCT FROM m.destination_id;
  IF expected<>0 THEN RAISE EXCEPTION 'Spec 111: % registros de fusión no coinciden con merged_into_id de su origen',expected; END IF;
  INSERT INTO crm_commercial_journal SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::crm_commercial_journal,c.row_data) r WHERE c.source='crm_commercial_journal';

  -- 3. La Comarca's messages. Circular links (outbox → inbound → message → outbox): outbox first without its inbound, then fixed.
  INSERT INTO email_outbox SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::email_outbox,c.row_data-'inbound_message_id') r WHERE c.source='email_outbox';
  INSERT INTO crm_email_events SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::crm_email_events,c.row_data) r WHERE c.source='crm_email_events';
  INSERT INTO crm_messages SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::crm_messages,c.row_data) r WHERE c.source='crm_messages';
  INSERT INTO crm_inbound_messages SELECT r.* FROM spec111_carryover c,jsonb_populate_record(NULL::crm_inbound_messages,c.row_data) r WHERE c.source='crm_inbound_messages';
  UPDATE email_outbox o SET inbound_message_id=(c.row_data->>'inbound_message_id')::uuid
  FROM spec111_carryover c WHERE c.source='email_outbox' AND c.row_key=o.id::text AND c.row_data->>'inbound_message_id' IS NOT NULL;

  ALTER TABLE crm_accounts ENABLE TRIGGER USER;
  ALTER TABLE crm_account_merges ENABLE TRIGGER USER;
  ALTER TABLE crm_commercial_journal ENABLE TRIGGER USER;
  ALTER TABLE email_outbox ENABLE TRIGGER USER;
  ALTER TABLE crm_email_events ENABLE TRIGGER USER;
  ALTER TABLE crm_messages ENABLE TRIGGER USER;
  ALTER TABLE crm_inbound_messages ENABLE TRIGGER USER;

  -- 4. Every parked row is back (ids are kept, so a missing one would show here).
  SELECT count(*) INTO expected FROM spec111_carryover c WHERE
    (c.source='crm_account_merges' AND NOT EXISTS(SELECT 1 FROM crm_account_merges x WHERE x.id::text=c.row_key))
    OR (c.source='crm_commercial_journal' AND NOT EXISTS(SELECT 1 FROM crm_commercial_journal x WHERE x.id::text=c.row_key))
    OR (c.source='email_outbox' AND NOT EXISTS(SELECT 1 FROM email_outbox x WHERE x.id::text=c.row_key))
    OR (c.source='crm_email_events' AND NOT EXISTS(SELECT 1 FROM crm_email_events x WHERE x.fingerprint=c.row_key))
    OR (c.source='crm_messages' AND NOT EXISTS(SELECT 1 FROM crm_messages x WHERE x.id::text=c.row_key))
    OR (c.source='crm_inbound_messages' AND NOT EXISTS(SELECT 1 FROM crm_inbound_messages x WHERE x.id::text=c.row_key));
  IF expected<>0 THEN RAISE EXCEPTION 'Spec 111: faltan % filas de spec111_carryover',expected; END IF;

  -- Kept for the owner's smoke; a later step drops it.
  ALTER TABLE spec111_carryover RENAME TO spec111_carryover_done;
END $$;
