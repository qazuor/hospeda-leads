-- Spec 111: sales pending admin confirmation, seller notes, business requests («Pedir que me lo pasen / asignen»), «no existe»
-- reports, in-CRM notices and notice preferences.

-- Sales: a seller marks «Vendido»; an admin confirms (→ client) or rejects (→ previous status).
CREATE TABLE crm_account_sales(
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  seller_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  sold_at timestamptz NOT NULL DEFAULT now(),
  previous_status text NOT NULL CHECK(previous_status IN ('new','contacted','interested','not_interested')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected')),
  decided_by_email text,
  decided_at timestamptz,
  reject_reason text CHECK(reject_reason IS NULL OR length(btrim(reject_reason)) BETWEEN 3 AND 500),
  activity_id bigint REFERENCES crm_activities(id) ON DELETE SET NULL,
  CHECK((status='pending')=(decided_at IS NULL)),
  CHECK(status<>'rejected' OR reject_reason IS NOT NULL)
);
CREATE UNIQUE INDEX crm_account_sales_one_pending ON crm_account_sales(account_id) WHERE status='pending';
CREATE INDEX crm_account_sales_seller_sold ON crm_account_sales(seller_email,sold_at);

-- Notes: free text about the business; not a contact.
CREATE TABLE crm_account_notes(
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  author_email text NOT NULL,
  body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_account_notes_account ON crm_account_notes(account_id,created_at DESC) WHERE deleted_at IS NULL;
-- Exactly normalizeSearchSql() in src/helpers/searchSql.ts, like the indexes of 032.
CREATE INDEX crm_account_notes_search_trgm ON crm_account_notes USING gin (
  (normalize(regexp_replace(normalize(lower(coalesce(body, '')), NFD), E'[̀-̂̄-ͯ]', '', 'g'), NFC)) gin_trgm_ops
);

-- Business requests: transfer (it has a responsible) or assign (it has none). The admin decides.
CREATE TABLE crm_business_requests(
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  requester_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('transfer','assign')),
  owner_at_request text,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
  decided_by_email text,
  decided_at timestamptz,
  decision_reason text CHECK(decision_reason IS NULL OR length(decision_reason)<=500),
  request_key uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_business_requests_one_pending ON crm_business_requests(account_id,requester_email) WHERE status='pending';

-- «Avisar que no existe» reports.
CREATE TABLE crm_account_reports(
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES crm_accounts(id) ON DELETE CASCADE,
  reporter_email text NOT NULL,
  kind text NOT NULL DEFAULT 'not_exists' CHECK(kind IN ('not_exists')),
  note text CHECK(note IS NULL OR length(note)<=500),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','archived','trashed','dismissed')),
  decided_by_email text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_account_reports_one_pending ON crm_account_reports(account_id,reporter_email) WHERE status='pending';

-- In-CRM notices (no email in 111). Daily notices are unique per user and Argentine day.
CREATE TABLE crm_notices(
  id bigserial PRIMARY KEY,
  user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned')),
  account_id bigint REFERENCES crm_accounts(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text,
  day date,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_notices_unread ON crm_notices(user_email,created_at DESC) WHERE read_at IS NULL;
CREATE UNIQUE INDEX crm_notices_daily ON crm_notices(user_email,kind,day) WHERE kind IN ('tasks_today','task_overdue');

-- Notice preferences: a missing key means «on».
ALTER TABLE users ADD COLUMN notice_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Live domains and resource audit.
CREATE TRIGGER crm_account_sales_live AFTER INSERT OR UPDATE OR DELETE ON crm_account_sales FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('business');
CREATE TRIGGER crm_account_notes_live AFTER INSERT OR UPDATE OR DELETE ON crm_account_notes FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('business');
CREATE TRIGGER crm_business_requests_live AFTER INSERT OR UPDATE OR DELETE ON crm_business_requests FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('business');
CREATE TRIGGER crm_account_reports_live AFTER INSERT OR UPDATE OR DELETE ON crm_account_reports FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('business');
CREATE TRIGGER crm_notices_live AFTER INSERT OR UPDATE OR DELETE ON crm_notices FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');
CREATE TRIGGER resource_audit AFTER INSERT OR UPDATE OR DELETE ON crm_business_requests FOR EACH ROW EXECUTE FUNCTION crm_audit_resource();
CREATE TRIGGER resource_audit AFTER INSERT OR UPDATE OR DELETE ON crm_account_reports FOR EACH ROW EXECUTE FUNCTION crm_audit_resource();
