-- Spec 114 phase 4 review: the hourly upload limit counts a user's recent rows (any status), so it needs a lookup by user and time.
CREATE INDEX crm_message_media_uploads_user_time ON crm_message_media_uploads(actor_email,created_at DESC);
