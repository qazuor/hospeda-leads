-- Owner decision 2026-12-02 (spec 111 N16): «Registrar comunicación» offers Instagram as a way the contact happened
-- (En persona / Llamada / WhatsApp / Instagram / Otro). Replaces the inline CHECK that 069 added on crm_activities.how
-- (auto-named crm_activities_how_check). Existing rows keep their value; no backfill. Registering Instagram is the seller's
-- statement, like the other options: it is not evidence of a reply, interest or payment.
ALTER TABLE crm_activities DROP CONSTRAINT crm_activities_how_check;
ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_how_check CHECK(how IN ('in_person','call','whatsapp','instagram','other'));
