-- Spec 111 (D1): the business is the only commercial object. Drops managements (`leads`), their notes, journal, pipeline events,
-- objections, stage/reason catalogs, every `lead_id` column and the triggers that derived business state from managements.
-- Schema-only and fail-closed: it never deletes business data. A database with commercial activity must first run the reviewed
-- production data step (docs/spec111-runbook-datos-produccion.md); on a fresh database (CI, new local DB) the guard passes.
-- No CASCADE anywhere: an unexpected dependent object must make the migration fail.

-- 1. Guard: abort while any activity table still has rows.
DO $$
DECLARE
  t text;
  found boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','lead_notes','lead_journal','crm_tasks','crm_activities','crm_work_journal','crm_pipeline_events',
    'crm_objections','crm_messages','email_outbox','crm_email_events','crm_communication_responses','crm_communication_response_corrections',
    'crm_communication_interaction_corrections','crm_communication_journal','crm_inbound_messages','crm_auto_registrations',
    'crm_sales_material_shares','crm_sales_material_share_attempts','crm_document_links','crm_commercial_journal','crm_account_merges'] LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I)',t) INTO found;
    IF found THEN
      RAISE EXCEPTION 'Spec 111: ejecutá antes el paso de datos (docs/spec111-runbook-datos-produccion.md). Tabla % con filas.',t;
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM crm_accounts WHERE merged_into_id IS NOT NULL OR deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Spec 111: ejecutá antes el paso de datos (docs/spec111-runbook-datos-produccion.md). Tabla % con filas.','crm_accounts (papelera o fusionados)';
  END IF;
  IF EXISTS(SELECT 1 FROM crm_contact_restrictions WHERE lead_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Spec 111: ejecutá antes el paso de datos (docs/spec111-runbook-datos-produccion.md). Tabla % con filas.','crm_contact_restrictions (con lead_id)';
  END IF;
END $$;

-- 2. Triggers on surviving tables that project management data (the rest fall with their tables).
DROP TRIGGER crm_account_projection_sync ON crm_accounts;
DROP TRIGGER crm_task_next_action ON crm_tasks;
DROP TRIGGER crm_activity_contact ON crm_activities;
DROP TRIGGER crm_rules_config_audit ON app_settings;

-- 3. Management columns on surviving tables. Indexes and FKs that involve them drop with the column.
ALTER TABLE crm_activities DROP COLUMN lead_id;
ALTER TABLE crm_communication_interaction_corrections DROP COLUMN lead_id;
ALTER TABLE crm_communication_journal DROP COLUMN lead_id;
ALTER TABLE crm_communication_response_corrections DROP COLUMN lead_id;
ALTER TABLE crm_communication_responses DROP COLUMN lead_id;
ALTER TABLE crm_contact_restrictions DROP COLUMN lead_id;
ALTER TABLE crm_data_evidence DROP COLUMN lead_id;
ALTER TABLE crm_document_links DROP COLUMN lead_id;
ALTER TABLE crm_documents DROP COLUMN lead_id;
ALTER TABLE crm_inbound_messages DROP COLUMN lead_id;
ALTER TABLE crm_messages DROP COLUMN lead_id;
ALTER TABLE crm_sales_material_shares DROP COLUMN lead_id;
ALTER TABLE crm_tasks DROP COLUMN lead_id, DROP COLUMN legacy;
ALTER TABLE email_outbox DROP COLUMN lead_id;
ALTER TABLE crm_accounts DROP COLUMN source_lead_id;
ALTER TABLE crm_contacts DROP COLUMN source_lead_id;
ALTER TABLE message_templates DROP COLUMN management_type;

-- 4. Indexes that included lead_id, recreated without it.
CREATE UNIQUE INDEX crm_document_link_unique ON crm_document_links(document_id,account_id,coalesce(activity_id,0));
CREATE INDEX crm_restrictions_active ON crm_contact_restrictions(account_id,contact_id) WHERE lifted_at IS NULL;

-- 5. Management tables and catalogs (dependents first).
DROP TABLE crm_objections;
DROP TABLE crm_pipeline_events;
DROP TABLE crm_objection_types;
DROP TABLE crm_loss_reasons;
DROP TABLE crm_pipeline_config_journal;
DROP TABLE lead_notes;
DROP TABLE lead_journal;
DROP TABLE leads;
DROP TABLE crm_management_reasons;
DROP TABLE crm_stages;

-- 6. Functions left without triggers (signatures from migrations 004, 006, 007, 009, 010, 014 and 019).
DROP FUNCTION IF EXISTS crm_journal_account();
DROP FUNCTION IF EXISTS crm_lead_account();
DROP FUNCTION IF EXISTS crm_account_projection();
DROP FUNCTION IF EXISTS crm_lead_person();
DROP FUNCTION IF EXISTS crm_task_projection();
DROP FUNCTION IF EXISTS crm_project_next_action(bigint);
DROP FUNCTION IF EXISTS crm_legacy_next_action();
DROP FUNCTION IF EXISTS crm_activity_contact();
DROP FUNCTION IF EXISTS crm_project_contact(bigint);
DROP FUNCTION IF EXISTS crm_assignment_date();
DROP FUNCTION IF EXISTS crm_contact_baseline();
DROP FUNCTION IF EXISTS crm_pipeline_guard();
DROP FUNCTION IF EXISTS crm_pipeline_audit();
DROP FUNCTION IF EXISTS crm_pipeline_catalog_guard();
DROP FUNCTION IF EXISTS crm_objection_audit();
DROP FUNCTION IF EXISTS crm_pipeline_config_audit();
DROP FUNCTION IF EXISTS crm_catalog_history_guard();
DROP FUNCTION IF EXISTS crm_event_origin();
DROP FUNCTION IF EXISTS crm_adapt_attachment();
DROP FUNCTION IF EXISTS crm_require_management_account();
DROP FUNCTION IF EXISTS crm_management_stage_guard();
DROP FUNCTION IF EXISTS crm_sync_business_management_status();

-- 7. Management configuration (not business data).
DELETE FROM app_settings WHERE key IN ('crm_opportunity_stages','crm_priority_rules','crm_contact_outcome_since');
