-- Spec 111 (D3, D6): business status new → contacted → interested → sold_pending → client, plus not_interested. «Verificado» is a
-- mark (verified_at), not a status. The status is the only source of truth: is_client, commercial_status and client_since follow it.
-- The value conversion below is required by the new CHECK; it never deletes rows.

-- 1. Old status triggers.
DROP TRIGGER crm_sync_client_indicator ON crm_accounts;
DROP TRIGGER crm_business_state_journal ON crm_accounts;
DROP FUNCTION crm_sync_client_indicator();

-- 2. Old CHECK (default name of the inline CHECK from 018); fail if it is not there.
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='crm_accounts'::regclass AND conname='crm_accounts_status_check' AND contype='c') THEN
    RAISE EXCEPTION 'Spec 111: no existe crm_accounts_status_check';
  END IF;
END $$;
ALTER TABLE crm_accounts DROP CONSTRAINT crm_accounts_status_check;

-- 3. New columns.
ALTER TABLE crm_accounts
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN verified_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  ADD COLUMN no_answer_streak integer NOT NULL DEFAULT 0 CHECK(no_answer_streak >= 0);

-- 4. Conversion: «Filtrado»/reviewed states become Verificado; every business becomes Nuevo, clients stay Cliente.
UPDATE crm_accounts SET verified_at=now() WHERE review_status='filtered' OR status IN ('reviewed','in_management','no_follow_up_scheduled','recontact');
UPDATE crm_accounts SET status=CASE WHEN is_client THEN 'client' ELSE 'new' END;

-- 5. New CHECK. status stays NOT NULL DEFAULT 'new'.
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_status_check CHECK(status IN ('new','contacted','interested','sold_pending','client','not_interested'));

-- 6. Columns of the old model.
ALTER TABLE crm_accounts DROP COLUMN recontact_at, DROP COLUMN review_status;

-- 7. Client indicators derived from the status.
CREATE FUNCTION crm_account_status_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND (NEW.is_client IS DISTINCT FROM OLD.is_client OR NEW.commercial_status IS DISTINCT FROM OLD.commercial_status) THEN
    RAISE EXCEPTION 'El estado Cliente se cambia desde el estado del negocio';
  END IF;
  NEW.is_client := NEW.status='client';
  NEW.commercial_status := CASE WHEN NEW.status='client' THEN 'client' ELSE 'prospect' END;
  NEW.client_since := CASE WHEN NEW.status='client' THEN coalesce(NEW.client_since,now()) ELSE NULL END;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_account_status_sync BEFORE INSERT OR UPDATE OF status,is_client,commercial_status ON crm_accounts
  FOR EACH ROW EXECUTE FUNCTION crm_account_status_sync();

-- 8. Business state audit, without recontact_at and with the verification mark. `origin` comes from crm.state_change_origin
-- (communication, manual, sale_confirmed, sale_rejected, system) and `actor_role` from the actor's user row. A verification change
-- is journaled as its own `business_verified` / `business_unverified` row so the timeline shows it apart from the status change.
CREATE OR REPLACE FUNCTION crm_audit_business_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  changes_before jsonb := '{}'::jsonb;
  changes_after jsonb := '{}'::jsonb;
  actor text := nullif(current_setting('crm.actor_email',true),'');
  origin text := coalesce(nullif(current_setting('crm.state_change_origin',true),''),'system');
  cause text := nullif(current_setting('crm.state_change_cause',true),'');
  journal_action text := 'business_state_changed';
  changed boolean := false;
  actor_label text;
  actor_role text;
BEGIN
  SELECT u.display_name,u.role::text INTO actor_label,actor_role FROM users u WHERE u.email=actor;
  actor_label := coalesce(actor_label,actor,'Sistema');
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    changes_before := changes_before || jsonb_build_object('status',OLD.status);
    changes_after := changes_after || jsonb_build_object('status',NEW.status);
    changed := true;
  END IF;
  IF NEW.is_client IS DISTINCT FROM OLD.is_client THEN
    changes_before := changes_before || jsonb_build_object('is_client',OLD.is_client);
    changes_after := changes_after || jsonb_build_object('is_client',NEW.is_client);
    changed := true;
  END IF;
  IF NEW.commercial_status IS DISTINCT FROM OLD.commercial_status THEN
    changes_before := changes_before || jsonb_build_object('commercial_status',OLD.commercial_status);
    changes_after := changes_after || jsonb_build_object('commercial_status',NEW.commercial_status);
    changed := true;
  END IF;
  IF NEW.do_not_contact IS DISTINCT FROM OLD.do_not_contact THEN
    changes_before := changes_before || jsonb_build_object('do_not_contact',OLD.do_not_contact);
    changes_after := changes_after || jsonb_build_object('do_not_contact',NEW.do_not_contact);
    changed := true;
  END IF;
  IF NEW.referred_to_leandro IS DISTINCT FROM OLD.referred_to_leandro THEN
    changes_before := changes_before || jsonb_build_object('referred_to_leandro',OLD.referred_to_leandro);
    changes_after := changes_after || jsonb_build_object('referred_to_leandro',NEW.referred_to_leandro);
    changed := true;
  END IF;

  IF changed THEN
    IF OLD.commercial_status IS DISTINCT FROM NEW.commercial_status AND NEW.commercial_status='client' THEN
      journal_action := 'converted_to_client';
    ELSIF OLD.commercial_status IS DISTINCT FROM NEW.commercial_status AND NEW.commercial_status='prospect' THEN
      journal_action := 'client_unmarked';
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      journal_action := 'business_status_changed';
    ELSIF OLD.do_not_contact IS DISTINCT FROM NEW.do_not_contact THEN
      journal_action := 'contact_policy';
    ELSIF OLD.referred_to_leandro IS DISTINCT FROM NEW.referred_to_leandro THEN
      journal_action := 'leandro_referral_changed';
    END IF;
    INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata)
    VALUES(NEW.id,journal_action,actor,actor_label,
      jsonb_build_object('before',changes_before,'after',changes_after,'origin',origin,'cause',cause,'actor_role',actor_role));
  END IF;

  IF NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata)
    VALUES(NEW.id,CASE WHEN NEW.verified_at IS NULL THEN 'business_unverified' ELSE 'business_verified' END,actor,actor_label,
      jsonb_build_object('before',jsonb_build_object('verified_at',OLD.verified_at,'verified_by_email',OLD.verified_by_email),
        'after',jsonb_build_object('verified_at',NEW.verified_at,'verified_by_email',NEW.verified_by_email),
        'origin',origin,'cause',cause,'actor_role',actor_role));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_business_state_journal AFTER UPDATE OF status,is_client,commercial_status,do_not_contact,referred_to_leandro,verified_at ON crm_accounts
  FOR EACH ROW EXECUTE FUNCTION crm_audit_business_state();
