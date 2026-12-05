-- Spec 114 «Imágenes, documentos y audios de WhatsApp en el historial», phase 1: data only. Creates new tables and one column;
-- it reads, moves or deletes no existing rows and runs no cleanups.
-- One row per WhatsApp message that carried a file. Exactly one of inbound_message_id / message_id is set.
CREATE TABLE crm_message_media (
 id uuid PRIMARY KEY,
 inbound_message_id uuid UNIQUE REFERENCES crm_inbound_messages(id) ON DELETE CASCADE,
 message_id uuid UNIQUE REFERENCES crm_messages(id) ON DELETE CASCADE,
 account_id bigint NOT NULL REFERENCES crm_accounts(id),
 kind text NOT NULL CHECK(kind IN ('image','document','video','audio')),
 file_name text CHECK(file_name IS NULL OR length(file_name)<=300),
 duration_seconds integer CHECK(duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 3600),
 transcribed boolean NOT NULL DEFAULT false,
 dhash text CHECK(dhash IS NULL OR dhash ~ '^[0-9a-f]{16}$'),
 material_id uuid REFERENCES crm_sales_materials(id),
 material_version integer,
 match_source text CHECK(match_source IS NULL OR match_source IN ('share','file_name','dhash','manual')),
 matched_by_email text, matched_at timestamptz,
 copy_object_key text UNIQUE, copy_mime text, copy_bytes integer CHECK(copy_bytes IS NULL OR copy_bytes BETWEEN 1 AND 2097152),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((inbound_message_id IS NULL)<>(message_id IS NULL)),
 CHECK((material_id IS NULL)=(match_source IS NULL))
);
CREATE INDEX crm_message_media_account ON crm_message_media(account_id);
CREATE INDEX crm_message_media_material ON crm_message_media(material_id) WHERE material_id IS NOT NULL;
-- Perceptual hash of image material versions (64-bit dHash, 16 hex chars). Null for non-images and until computed.
ALTER TABLE crm_sales_material_versions ADD COLUMN dhash text CHECK(dhash IS NULL OR dhash ~ '^[0-9a-f]{16}$');
-- Pending image copies uploaded by the script, confirmed by /register. Swept like crm_sales_material_uploads.
CREATE TABLE crm_message_media_uploads (
 id uuid PRIMARY KEY, object_key text NOT NULL UNIQUE, account_id bigint NOT NULL REFERENCES crm_accounts(id),
 external_id text NOT NULL, actor_email text NOT NULL, mime text NOT NULL CHECK(mime='image/jpeg'),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 2097152),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','discarded')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX crm_message_media_uploads_pending ON crm_message_media_uploads(status,expires_at) WHERE status='pending';
-- One row per successful transcription: rate limit, cost tracking and proof of origin for /register. Never the text or the audio.
CREATE TABLE crm_message_transcriptions (
 id uuid PRIMARY KEY, user_email text NOT NULL, account_id bigint NOT NULL REFERENCES crm_accounts(id),
 external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 300),
 duration_seconds integer CHECK(duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 600),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_message_transcriptions_user_time ON crm_message_transcriptions(user_email,created_at DESC);
