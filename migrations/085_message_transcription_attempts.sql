-- Spec 114 phase 3: every transcription attempt reserves a row BEFORE the provider is called, so the hourly limit counts failed attempts and
-- concurrent requests cannot bypass it. Only status='succeeded' rows are proof of origin for /register. Adds one column; existing rows
-- (none can exist before this phase) default to succeeded.
ALTER TABLE crm_message_transcriptions ADD COLUMN status text NOT NULL DEFAULT 'succeeded' CHECK (status IN ('pending','succeeded','failed'));
