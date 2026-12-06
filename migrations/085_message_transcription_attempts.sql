-- Spec 114 phase 3: every transcription attempt reserves a row BEFORE the provider is called, so the hourly limit counts failed attempts and
-- concurrent requests cannot bypass it. Only status='succeeded' rows are proof of origin for /register. Rows that already exist (phase 1 tests only)
-- were written as proofs, so they become 'succeeded'; every new insert must state its status, and the default is the safe one.
ALTER TABLE crm_message_transcriptions ADD COLUMN status text NOT NULL DEFAULT 'succeeded' CHECK (status IN ('pending','succeeded','failed'));
ALTER TABLE crm_message_transcriptions ALTER COLUMN status SET DEFAULT 'pending';
