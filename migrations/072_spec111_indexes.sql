-- Spec 111: indexes for «Mis negocios», last contact and next task. Plain CREATE INDEX (each migration runs in one transaction,
-- like 024). Checked against 024, 029–034 and 043 before creating; two of the listed indexes already exist and are not duplicated:
-- crm_tasks_account_pending = crm_tasks_account_pending_idx (024, same columns and predicate) and crm_activities_account_occurred
-- ≈ crm_activities_account_occurred_idx (024, same columns over every live activity, a superset of `how IS NOT NULL`).
CREATE INDEX crm_messages_account_sent ON crm_messages(account_id,coalesce(completed_at,created_at) DESC)
  WHERE status IN ('manual_sent','accepted','delivery_confirmed','replied');
CREATE INDEX crm_tasks_kind_pending ON crm_tasks(account_id,kind,due_date)
  WHERE status='pending' AND deleted_at IS NULL AND kind IN ('next_contact','retake');
CREATE INDEX crm_accounts_owner_status ON crm_accounts(assigned_user_email,status)
  WHERE deleted_at IS NULL AND merged_into_id IS NULL AND archived_at IS NULL;
CREATE INDEX crm_accounts_unverified ON crm_accounts(assigned_user_email)
  WHERE verified_at IS NULL AND deleted_at IS NULL;
