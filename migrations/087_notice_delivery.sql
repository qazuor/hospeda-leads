-- Spec 115: notices delivered as Web Push and as a fallback email.

-- Per-channel preferences, same shape as notice_preferences (kind -> boolean, missing = on).
ALTER TABLE users
  ADD COLUMN notice_push_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN notice_email_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Delivery state. Rows created before this migration have email_due_at NULL (never mailed) and are marked pushed (never pushed).
ALTER TABLE crm_notices
  ADD COLUMN push_claimed_at timestamptz,
  ADD COLUMN pushed_at timestamptz,
  ADD COLUMN email_due_at timestamptz,
  ADD COLUMN email_claimed_at timestamptz,
  ADD COLUMN emailed_at timestamptz,
  ADD COLUMN email_failed_at timestamptz,
  ADD COLUMN email_attempts smallint NOT NULL DEFAULT 0;
-- Existing notices are already delivered as far as push goes; the partial index starts empty.
UPDATE crm_notices SET pushed_at = created_at WHERE pushed_at IS NULL;
CREATE INDEX crm_notices_push_pending ON crm_notices (created_at) WHERE pushed_at IS NULL;
CREATE INDEX crm_notices_email_due ON crm_notices (email_due_at) WHERE emailed_at IS NULL AND email_failed_at IS NULL AND email_due_at IS NOT NULL;

-- The live trigger (070:91) is FOR EACH STATEMENT and fires even when an UPDATE touches 0 rows: the sweeps would bump
-- crm_live_version:work every 30 s and every client would refetch its tasks. Only user-visible columns bump it now:
-- a visible column added to crm_notices later needs a migration that recreates crm_notices_live_update.
DROP TRIGGER crm_notices_live ON crm_notices;
CREATE TRIGGER crm_notices_live AFTER INSERT OR DELETE ON crm_notices FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');
CREATE TRIGGER crm_notices_live_update AFTER UPDATE OF read_at, title, body, link, kind, account_id, day, user_email, created_at ON crm_notices FOR EACH STATEMENT EXECUTE FUNCTION bump_crm_live_domain('work');

-- One row per device that accepted notifications.
CREATE TABLE crm_push_subscriptions (
  id bigserial PRIMARY KEY,
  user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  -- The session that turned it on: logging out deletes the session and, with it, the subscription.
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  failure_count smallint NOT NULL DEFAULT 0
);
CREATE INDEX crm_push_subscriptions_user ON crm_push_subscriptions (user_email);
CREATE INDEX crm_push_subscriptions_session ON crm_push_subscriptions (session_id);

-- The 08:00 summary, one per user and Argentina day (claim before sending).
CREATE TABLE crm_notice_digests (
  user_email text NOT NULL REFERENCES users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  day date NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  failed_at timestamptz,
  PRIMARY KEY (user_email, day)
);
