-- Owner decision 2026-12-02 (spec 111, «Derivar al admin»): the seller chooses how she refers a business to the admin.
--   help     «Pedir ayuda al admin»: the business stays hers (responsible, lists, counters, tasks and sales); the admin may intervene
--            and closes the help when done.
--   handover «Pasárselo al admin»: the business and its pending tasks move to the admin (responsible = an admin); «Devolver al
--            vendedor» gives both back to referred_original_owner_email.
-- referral_mode is NULL while the business is not referred. In both modes the owner is assigned_user_email, so ownership,
-- visibility and counters read a single column again.
--
-- Runs after 074 (spec 111 carry-over restore, which only touches deleted_at / merged_into_id), so it is independent of
-- scripts/lib/spec111Reset.mjs: that step runs on the 066 schema, where this column does not exist yet.
ALTER TABLE crm_accounts ADD COLUMN referral_mode text;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_referral_mode_check CHECK(referral_mode IN ('help','handover'));
COMMENT ON COLUMN crm_accounts.referral_mode IS
  'How the business is referred to the admin while referred_to_leandro: help (stays with the seller) or handover (moved to an admin). NULL otherwise.';

-- Existing referrals become «Pedir ayuda», the closest to the old behaviour where the original seller kept the business. The old
-- model had moved the responsible to an admin and kept the seller in referred_original_owner_email. When that seller is still an
-- active user who accepted her invitation, she is the responsible again and the pending automatic tasks the referral had moved to
-- that admin go back to her (manual and admin-created tasks stay). Otherwise the responsible does not change. Merged businesses are
-- skipped (their rows are frozen by crm_active_account_guard). Runs before the trigger below watches the column, so the backfill
-- writes no journal rows.
UPDATE crm_tasks t SET assigned_user_email=a.referred_original_owner_email,updated_at=now()
  FROM crm_accounts a JOIN users u ON u.email=a.referred_original_owner_email
  WHERE t.account_id=a.id AND a.referred_to_leandro AND a.merged_into_id IS NULL
    AND a.assigned_user_email IS DISTINCT FROM a.referred_original_owner_email
    AND u.deactivated_at IS NULL AND EXISTS (SELECT 1 FROM user_passwords p WHERE p.user_id=u.id)
    AND t.status='pending' AND t.deleted_at IS NULL AND t.kind IN ('next_contact','retake','sold_followup')
    AND t.assigned_user_email IS NOT DISTINCT FROM a.assigned_user_email;
UPDATE crm_accounts a SET assigned_user_email=a.referred_original_owner_email
  FROM users u
  WHERE u.email=a.referred_original_owner_email AND a.referred_to_leandro AND a.merged_into_id IS NULL
    AND a.assigned_user_email IS DISTINCT FROM a.referred_original_owner_email
    AND u.deactivated_at IS NULL AND EXISTS (SELECT 1 FROM user_passwords p WHERE p.user_id=u.id);
UPDATE crm_accounts SET referral_mode='help' WHERE referred_to_leandro AND merged_into_id IS NULL;

-- The business-state journal also records a mode change (help ↔ handover) as `leandro_referral_changed`, with referral_mode in
-- before/after next to referred_to_leandro. Otherwise identical to migration 068.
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
  IF NEW.referred_to_leandro IS DISTINCT FROM OLD.referred_to_leandro OR NEW.referral_mode IS DISTINCT FROM OLD.referral_mode THEN
    changes_before := changes_before || jsonb_build_object('referred_to_leandro',OLD.referred_to_leandro,'referral_mode',OLD.referral_mode);
    changes_after := changes_after || jsonb_build_object('referred_to_leandro',NEW.referred_to_leandro,'referral_mode',NEW.referral_mode);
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
    ELSIF OLD.referred_to_leandro IS DISTINCT FROM NEW.referred_to_leandro OR OLD.referral_mode IS DISTINCT FROM NEW.referral_mode THEN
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
DROP TRIGGER crm_business_state_journal ON crm_accounts;
CREATE TRIGGER crm_business_state_journal AFTER UPDATE OF status,is_client,commercial_status,do_not_contact,referred_to_leandro,referral_mode,verified_at ON crm_accounts
  FOR EACH ROW EXECUTE FUNCTION crm_audit_business_state();

-- The seller is told when the admin closes her help, gives the business back or switches the mode (`referral_changed`).
ALTER TABLE crm_notices DROP CONSTRAINT crm_notices_kind_check;
ALTER TABLE crm_notices ADD CONSTRAINT crm_notices_kind_check
  CHECK(kind IN ('business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned','referral_changed'));
