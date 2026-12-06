-- Spec 113 phase 1a: reception of Hospeda platform events (docs/crm-roadmap/113-contrato-hospeda.md) and their projections.
-- Events are stored as received (push or pull) and processed in seq order per subject (user_id + vertical). Projections follow
-- occurred_at / the natural key of each fact, never the arrival order. Earnings, catalog and payouts tables come in phase 2.
-- Only admins read these tables: they hold personal data from Hospeda (pseudonymised on account.closed).

-- 1. Raw events. `skipped_*` records who skipped a poisoned event and why (admin diagnostics).
CREATE TABLE hospeda_events(
  event_id uuid PRIMARY KEY,
  seq bigint NOT NULL UNIQUE CHECK(seq >= 0),
  type text NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  occurred_at timestamptz NOT NULL,
  emitted_at timestamptz,
  historical boolean NOT NULL DEFAULT false,
  natural_key text UNIQUE,
  subject_user_id text,
  subject_vertical text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_via text NOT NULL CHECK(received_via IN ('push','pull')),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  process_error text,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at timestamptz,
  skipped_at timestamptz,
  skipped_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  skip_reason text,
  CHECK((skipped_at IS NULL) = (skip_reason IS NULL)),
  CHECK(skipped_at IS NULL OR processed_at IS NOT NULL)
);
CREATE INDEX hospeda_events_pending ON hospeda_events(seq) WHERE processed_at IS NULL;
CREATE INDEX hospeda_events_subject ON hospeda_events(subject_user_id,subject_vertical,seq);

-- 2. Pull cursor and health (a single row).
CREATE TABLE hospeda_sync_state(
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  last_seq bigint NOT NULL DEFAULT 0 CHECK(last_seq >= 0),
  last_pull_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO hospeda_sync_state(id) VALUES(true);

-- 3. Projections. `source_occurred_at` is the occurred_at of the event that last wrote the row: an older event never overwrites it.
CREATE TABLE hospeda_users(
  user_id text PRIMARY KEY,
  email text,
  display_name text,
  first_name text,
  last_name text,
  mobile_phone text,
  whatsapp text,
  work_phone text,
  home_phone text,
  city text,
  region text,
  hospeda_created_at timestamptz,
  closed boolean NOT NULL DEFAULT false,
  closed_at timestamptz,
  source_occurred_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hospeda_listings(
  listing_id text PRIMARY KEY,
  vertical text NOT NULL,
  owner_user_id text NOT NULL,
  name text,
  slug text,
  public_url text,
  city text,
  destination_name text,
  email text,
  phone text,
  whatsapp text,
  status text NOT NULL,
  previous_status text,
  source_occurred_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hospeda_listings_owner ON hospeda_listings(owner_user_id,vertical);

-- A client is (user_id, vertical). Trial, subscription and plan are guarded by their own occurred_at; first_payment_at is derived
-- from the non-released PRINCIPAL period credits in hospeda_payments.
CREATE TABLE hospeda_clients(
  user_id text NOT NULL,
  vertical text NOT NULL,
  trial_id text,
  trial_status text CHECK(trial_status IN ('active','expired','converted')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  trial_ended_at timestamptz,
  trial_occurred_at timestamptz,
  subscription_id text,
  chain_id text,
  subscription_status text,
  payment_method text,
  cancellation_reason text,
  service_ends_at timestamptz,
  subscription_occurred_at timestamptz,
  plan_id text,
  plan_slug text,
  plan_name text,
  plan_version_id text,
  billing_cycle text,
  cycle_months integer CHECK(cycle_months > 0),
  list_amount_minor bigint,
  monthly_list_amount_minor bigint,
  currency text,
  plan_occurred_at timestamptz,
  first_payment_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,vertical)
);

-- One row per credited period (creditId). Rules use only rows with released_at IS NULL.
CREATE TABLE hospeda_payments(
  credit_id text PRIMARY KEY,
  user_id text NOT NULL,
  vertical text NOT NULL,
  payment_id text,
  manual_payment_id text,
  source text NOT NULL CHECK(source IN ('card','manual')),
  subscription_id text NOT NULL,
  chain_id text NOT NULL,
  subscription_class text NOT NULL CHECK(subscription_class IN ('PRINCIPAL','COMPLEMENTO')),
  sequence integer NOT NULL CHECK(sequence > 0),
  kind text NOT NULL CHECK(kind IN ('period','proration')),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  credited_at timestamptz NOT NULL,
  plan_id text,
  plan_slug text,
  plan_name text,
  plan_version_id text,
  billing_cycle text,
  cycle_months integer CHECK(cycle_months > 0),
  list_amount_minor bigint,
  monthly_list_amount_minor bigint,
  addon_instance_id text,
  charged_amount_minor bigint NOT NULL,
  currency text NOT NULL,
  historical boolean NOT NULL DEFAULT false,
  released_at timestamptz,
  release_reason text CHECK(release_reason IN ('refund','reimputed','other')),
  refunded_amount_minor bigint NOT NULL DEFAULT 0 CHECK(refunded_amount_minor >= 0),
  refund_event_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hospeda_payments_client ON hospeda_payments(user_id,vertical,credited_at);

-- 4. Links (phase 1b fills them): a Hospeda client → a CRM business. Never confirmed automatically (owner decision I2).
CREATE TABLE hospeda_links(
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  vertical text NOT NULL,
  account_id bigint REFERENCES crm_accounts(id),
  status text NOT NULL DEFAULT 'suggested' CHECK(status IN ('suggested','confirmed','dismissed')),
  candidates jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(candidates)='array'),
  attribution text CHECK(attribution IN ('seller','none')),
  seller_email text REFERENCES users(email) ON UPDATE CASCADE,
  commission_base text NOT NULL DEFAULT 'list' CHECK(commission_base IN ('list','charged')),
  ficha_completa boolean NOT NULL DEFAULT false,
  decided_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  decided_at timestamptz,
  note text,
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,vertical),
  CHECK(status<>'confirmed' OR (account_id IS NOT NULL AND attribution IS NOT NULL)),
  CHECK((attribution='seller') = (seller_email IS NOT NULL))
);
CREATE INDEX hospeda_links_account ON hospeda_links(account_id) WHERE account_id IS NOT NULL;

-- Admin decisions per complement / upgrade of a linked client: did the seller cause it (D2, R7)?
CREATE TABLE hospeda_link_marks(
  id bigserial PRIMARY KEY,
  link_id bigint NOT NULL REFERENCES hospeda_links(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('complement','upgrade')),
  subject_key text NOT NULL,
  seller_caused boolean NOT NULL,
  decided_by_email text REFERENCES users(email) ON UPDATE CASCADE ON DELETE SET NULL,
  decided_at timestamptz NOT NULL DEFAULT now(),
  note text,
  UNIQUE(link_id,kind,subject_key)
);

-- 5. Business status «En prueba» (trial), between sold_pending and client. crm_account_status_sync (migration 068) already derives
-- is_client / commercial_status / client_since from status='client' only, so trial is a prospect without changing the function.
-- The new automatic origin `hospeda` goes through crm.state_change_origin, which the journal trigger stores without a CHECK.
ALTER TABLE crm_accounts DROP CONSTRAINT crm_accounts_status_check;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_status_check CHECK(status IN ('new','contacted','interested','sold_pending','trial','client','not_interested'));

-- 6. Task «Se le terminó la prueba sin pagar» and the notices of a decided link and of a recorded payout.
ALTER TABLE crm_tasks DROP CONSTRAINT crm_tasks_kind_check;
ALTER TABLE crm_tasks ADD CONSTRAINT crm_tasks_kind_check CHECK(kind IN ('manual','next_contact','retake','sold_followup','trial_ended'));
ALTER TABLE crm_notices DROP CONSTRAINT crm_notices_kind_check;
ALTER TABLE crm_notices ADD CONSTRAINT crm_notices_kind_check
  CHECK(kind IN ('business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned','referral_changed','hospeda_link_decided','payout_recorded'));
