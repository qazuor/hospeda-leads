-- Spec 111 (D4, D15): general tasks (without business), task kind/origin, multi-seller assignment batches, postponements with a
-- reason, and «Registrar comunicación» on crm_activities (how + outcome). The «¿Cómo salió? / ¿Cómo sigue?» columns are retired;
-- the tables are empty at this point (guard of 067).

-- 1. Tasks.
ALTER TABLE crm_tasks ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE crm_tasks
  ADD COLUMN kind text NOT NULL DEFAULT 'manual' CHECK(kind IN ('manual','next_contact','retake','sold_followup')),
  ADD COLUMN origin text NOT NULL DEFAULT 'self' CHECK(origin IN ('self','admin','automatic')),
  ADD COLUMN created_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  ADD COLUMN assignment_batch_id uuid,
  ADD COLUMN request_key uuid UNIQUE,
  ADD CONSTRAINT crm_tasks_general_manual_check CHECK(account_id IS NOT NULL OR kind='manual');
ALTER TABLE crm_tasks DROP COLUMN outcome, DROP COLUMN continuation, DROP COLUMN continuation_reason, DROP COLUMN purpose,
  DROP COLUMN communication_response_id;
CREATE INDEX crm_tasks_assignment_batch ON crm_tasks(assignment_batch_id) WHERE assignment_batch_id IS NOT NULL;

-- 2. Postponements («Posponer» requires a reason and a later date).
CREATE TABLE crm_task_postponements(
  id bigserial PRIMARY KEY,
  task_id bigint NOT NULL REFERENCES crm_tasks(id) ON DELETE CASCADE,
  account_id bigint REFERENCES crm_accounts(id),
  from_date date NOT NULL,
  to_date date NOT NULL,
  reason_code text NOT NULL CHECK(reason_code IN ('no_answer','asked_other_day','not_reached','other')),
  reason_text text CHECK(reason_text IS NULL OR length(btrim(reason_text)) BETWEEN 3 AND 300),
  actor_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(reason_code<>'other' OR reason_text IS NOT NULL),
  CHECK(to_date > from_date)
);
CREATE INDEX crm_task_postponements_task ON crm_task_postponements(task_id);
CREATE TRIGGER crm_task_postponements_live AFTER INSERT OR UPDATE OR DELETE ON crm_task_postponements
  FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');

-- 3. The work journal also records general tasks.
ALTER TABLE crm_work_journal ALTER COLUMN account_id DROP NOT NULL;

-- 4. A general task has no business to check; everything else keeps the merged-business guard of 009.
CREATE OR REPLACE FUNCTION crm_active_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='crm_accounts' THEN
  IF TG_OP='UPDATE' AND OLD.merged_into_id IS NOT NULL THEN RAISE EXCEPTION 'Negocio fusionado: abrí el destino'; END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='crm_tasks' AND NEW.account_id IS NULL THEN RETURN NEW; END IF;
 PERFORM id FROM crm_accounts WHERE id=NEW.account_id AND merged_into_id IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Negocio fusionado: abrí el destino'; END IF;
 RETURN NEW;
END $$;

-- 5. Registered communications.
ALTER TABLE crm_activities
  ADD COLUMN how text CHECK(how IN ('in_person','call','whatsapp','other')),
  ADD COLUMN request_key uuid UNIQUE;
ALTER TABLE crm_activities DROP COLUMN continuation, DROP COLUMN continuation_reason, DROP COLUMN purpose, DROP COLUMN outcome_response_id;
ALTER TABLE crm_activities DROP CONSTRAINT crm_activities_outcome_check;
ALTER TABLE crm_activities
  ADD CONSTRAINT crm_activities_outcome_check CHECK(outcome IS NULL OR outcome IN ('no_answer','talked','interested','not_interested','sold')),
  ADD CONSTRAINT crm_activities_how_outcome_check CHECK((how IS NULL) = (outcome IS NULL));
