-- Owner decision 2026-12-24: the business status separates «we wrote» from «they answered».
--   contacted       = we wrote or called and the business has not answered (before: «ya hablamos»).
--   in_conversation = the business answered or we talked, without a definition yet (new).
--   sold_pending    = shown as «Aceptó»; the stored key does not change.
-- A confirmed send moves Nuevo → Contactado by itself, whatever path confirmed it (composer, user script, Instagram echo, email).

-- 1. The new status.
ALTER TABLE crm_accounts DROP CONSTRAINT crm_accounts_status_check;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_status_check CHECK(status IN ('new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested'));
DO $$
DECLARE name text;
BEGIN
  FOR name IN SELECT conname FROM pg_constraint WHERE conrelid='crm_account_sales'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%previous_status%' LOOP
    EXECUTE format('ALTER TABLE crm_account_sales DROP CONSTRAINT %I',name);
  END LOOP;
END $$;
ALTER TABLE crm_account_sales ADD CONSTRAINT crm_account_sales_previous_status_check CHECK(previous_status IN ('new','contacted','in_conversation','interested','not_interested'));

-- 2. Which message statuses are a confirmed attempt: a send, or a call nobody answered. Opening a channel or a draft is not one.
CREATE FUNCTION crm_message_is_attempt(message_status text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT message_status IN ('manual_sent','manual_no_contact','accepted','delivery_confirmed','replied','rejected')
$$;

-- 3. Existing data. The trigger of section 4 does not exist yet, so nothing moves twice. The journal records each change (origin `system`).
SELECT set_config('crm.state_change_origin','system',true),set_config('crm.state_change_cause','migration:090',true);
-- A merged business is frozen by crm_active_account_guard: any update of its row fails, so it keeps what it had.
UPDATE crm_accounts SET status='in_conversation' WHERE status='contacted' AND merged_into_id IS NULL;
-- A Nuevo that already answered (before replies moved the status by themselves) goes straight to En conversación.
UPDATE crm_accounts a SET status='in_conversation' WHERE a.status='new' AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (
  EXISTS(SELECT 1 FROM crm_inbound_messages i WHERE i.account_id=a.id AND i.status IN ('pending_review','registered') AND NOT i.is_automatic AND NOT coalesce(i.is_outgoing,false))
  OR EXISTS(SELECT 1 FROM crm_messages m WHERE m.account_id=a.id AND m.status='replied'));
-- Only a pending sale can still go back to its previous status; decided ones keep what they recorded.
UPDATE crm_account_sales SET previous_status='in_conversation' WHERE previous_status='contacted' AND status='pending';
UPDATE crm_accounts a SET status='contacted' WHERE a.status='new' AND a.deleted_at IS NULL AND a.merged_into_id IS NULL AND (
  EXISTS(SELECT 1 FROM crm_messages m WHERE m.account_id=a.id AND crm_message_is_attempt(m.status))
  OR EXISTS(SELECT 1 FROM crm_activities x WHERE x.account_id=a.id AND x.deleted_at IS NULL AND x.how IS NOT NULL AND x.outcome='no_answer'));
-- Saved list views and team defaults that filtered by the old Contactado keep showing the same businesses.
UPDATE app_settings SET value=replace(replace(value,'"value":"contacted"','"value":"in_conversation"'),'\"value\":\"contacted\"','\"value\":\"in_conversation\"')
  WHERE (key LIKE 'lead\_saved\_views:%' OR key='business_list_team_defaults_v1') AND value LIKE '%contacted%';
SELECT set_config('crm.state_change_origin','',true),set_config('crm.state_change_cause','',true);

-- 4. Nuevo ⇄ Contactado follows the confirmed attempts. A later status is never touched. Undoing the last attempt (voided, bounced,
-- marked as not sent) returns to Nuevo only when the attempt itself (or this migration) had moved the business.
CREATE FUNCTION crm_message_attempt_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  is_attempt boolean := crm_message_is_attempt(NEW.status);
  was_attempt boolean := TG_OP='UPDATE' AND crm_message_is_attempt(OLD.status);
  previous_origin text := current_setting('crm.state_change_origin',true);
  previous_cause text := current_setting('crm.state_change_cause',true);
  last_cause text;
BEGIN
  IF NEW.account_id IS NULL OR is_attempt=was_attempt THEN RETURN NEW; END IF;
  IF is_attempt THEN
    PERFORM set_config('crm.state_change_origin','communication',true),set_config('crm.state_change_cause','message:'||NEW.id,true);
    UPDATE crm_accounts SET status='contacted',updated_at=now() WHERE id=NEW.account_id AND status='new' AND deleted_at IS NULL AND merged_into_id IS NULL;
  ELSE
    SELECT metadata->>'cause' INTO last_cause FROM crm_commercial_journal
      WHERE account_id=NEW.account_id AND metadata->'after' ? 'status' ORDER BY id DESC LIMIT 1;
    IF last_cause IS NULL OR NOT (last_cause LIKE 'message:%' OR last_cause='migration:090' OR last_cause LIKE 'void:inbound:%') THEN RETURN NEW; END IF;
    IF EXISTS(SELECT 1 FROM crm_messages m WHERE m.account_id=NEW.account_id AND m.id<>NEW.id AND crm_message_is_attempt(m.status))
      OR EXISTS(SELECT 1 FROM crm_activities x WHERE x.account_id=NEW.account_id AND x.deleted_at IS NULL AND x.how IS NOT NULL) THEN RETURN NEW; END IF;
    PERFORM set_config('crm.state_change_origin','communication',true),set_config('crm.state_change_cause','void:message:'||NEW.id,true);
    UPDATE crm_accounts SET status='new',updated_at=now() WHERE id=NEW.account_id AND status='contacted';
  END IF;
  PERFORM set_config('crm.state_change_origin',coalesce(previous_origin,''),true),set_config('crm.state_change_cause',coalesce(previous_cause,''),true);
  RETURN NEW;
END $$;
CREATE TRIGGER crm_message_attempt_status AFTER INSERT OR UPDATE OF status ON crm_messages
  FOR EACH ROW EXECUTE FUNCTION crm_message_attempt_status();
