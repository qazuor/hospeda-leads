-- Spec 111 (open question 2, owner decision 2026-12-02): «Es otro negocio, pedirle al admin». When «Agregar negocio» blocks a seller,
-- she can ask an admin to create the business anyway. The request reuses crm_business_requests with a third kind, `new_business`:
-- account_id is the business that blocked her and new_business holds the draft the admin creates on approval.
ALTER TABLE crm_business_requests DROP CONSTRAINT crm_business_requests_kind_check;
ALTER TABLE crm_business_requests ADD CONSTRAINT crm_business_requests_kind_check CHECK(kind IN ('transfer','assign','new_business'));
ALTER TABLE crm_business_requests ADD COLUMN new_business jsonb;
ALTER TABLE crm_business_requests ADD CONSTRAINT crm_business_requests_new_business_payload
  CHECK((kind='new_business')=(new_business IS NOT NULL AND jsonb_typeof(new_business)='object'));
-- One pending «pasámelo/asignámelo» and one pending «es otro negocio» per business and requester; they no longer collide.
DROP INDEX crm_business_requests_one_pending;
CREATE UNIQUE INDEX crm_business_requests_one_pending ON crm_business_requests(account_id,requester_email,(kind='new_business')) WHERE status='pending';
